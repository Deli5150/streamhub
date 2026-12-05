import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isXBirthdayError } from '../src/shared/types'

// The X provider, with X's answers faked: what a profile looks like to an X account without a birthday.

const net = vi.hoisted(() => ({ answers: {} as Record<string, () => unknown> }))

vi.mock('../src/main/net', () => ({
  AuthError: class AuthError extends Error {},
  browserUserAgent: () => 'test',
  mapLimit: async <T, R>(items: T[], _n: number, fn: (i: T) => Promise<R>) => Promise.all(items.map(fn)),
  sessionFor: () => ({ cookies: { get: async () => [{ value: 'csrf' }] } }),
  request: async () => new Response(''),
  streamLines: async () => [],
  getText: async (_p: string, url: string) =>
    url === 'https://x.com/home'
      ? '<script src="https://abs.twimg.com/responsive-web/client-web/main.abc123.js"></script>'
      : ['UserOriginalsTimeline', 'UserRepliesTimeline', 'UserRepostsTimeline', 'UserPhotoTimeline', 'UserVideoTimeline', 'UserLiveTimeline', 'UserByRestId', 'TweetDetail']
          .map((n) => `{queryId:"q-${n}",operationName:"${n}",operationType:"query",metadata:{featureSwitches:[],fieldToggles:[]}}`)
          .join(','),
  getJson: async (_p: string, url: string) => {
    const name = url.match(/\/graphql\/q-(\w+)\//)?.[1] ?? ''
    const answer = net.answers[name]
    if (!answer) throw new Error(`x: HTTP 404 for ${url}`)
    return answer()
  }
}))
vi.mock('../src/main/store', () => ({ store: { get: () => ({}), set: () => {} } }))

const { xTimeline } = await import('../src/main/providers/x')

const empty = { data: { user: { result: { timeline: { timeline: { instructions: [] } } } } } }
const profile = (posts: number) => () => ({ data: { user: { result: { legacy: { statuses_count: posts } } } } })
const post = {
  data: {
    user: {
      result: {
        timeline: {
          timeline: {
            instructions: [
              {
                type: 'TimelineAddEntries',
                entries: [
                  {
                    entryId: 'tweet-1',
                    content: {
                      __typename: 'TimelineTimelineItem',
                      itemContent: {
                        tweet_results: {
                          result: { __typename: 'Tweet', rest_id: '1', core: { user_results: { result: { core: { screen_name: 'a', name: 'A' } } } }, legacy: { id_str: '1', full_text: 'hi' } }
                        }
                      }
                    }
                  }
                ]
              }
            ]
          }
        }
      }
    }
  }
}

const reason = (p: Promise<unknown>): Promise<string> => p.then(() => 'loaded', (e: Error) => e.message)

describe('X profiles held back for an account without a birthday', () => {
  beforeEach(() => (net.answers = {}))

  it("shows X's birthday error (409) as the birthday notice", async () => {
    net.answers.UserOriginalsTimeline = () => ({ errors: [{ code: 409, message: 'BirthdateRequired' }] })
    expect(isXBirthdayError(await reason(xTimeline('1', 'posts')))).toBe(true)
  })

  it('takes empty posts, replies and reposts from an account that has posts as held back', async () => {
    net.answers.UserOriginalsTimeline = () => empty
    net.answers.UserRepliesTimeline = () => empty
    net.answers.UserRepostsTimeline = () => empty
    net.answers.UserByRestId = profile(250)
    expect(isXBirthdayError(await reason(xTimeline('2', 'posts')))).toBe(true)
  })

  it('leaves an account with no posts, or posts only in other tabs, as empty', async () => {
    net.answers.UserOriginalsTimeline = () => empty
    net.answers.UserRepliesTimeline = () => empty
    net.answers.UserRepostsTimeline = () => empty
    net.answers.UserByRestId = profile(0)
    expect((await xTimeline('3', 'posts')).posts).toEqual([])

    net.answers.UserByRestId = profile(40)
    net.answers.UserRepostsTimeline = () => post
    expect((await xTimeline('4', 'posts')).posts).toEqual([])
  })

  it("doesn't mistake other errors for it", async () => {
    net.answers.UserOriginalsTimeline = () => ({ errors: [{ code: 63, message: 'User has been suspended.' }] })
    const why = await reason(xTimeline('5', 'posts'))
    expect(why).toBe('User has been suspended.')
    expect(isXBirthdayError(why)).toBe(false)
  })
})
