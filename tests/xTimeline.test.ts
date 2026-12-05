import { describe, expect, it } from 'vitest'
import { parseXBroadcasts, parseXOperations, parseXPostDetail, parseXTimeline } from '../src/main/providers/parsers'

const user = (screen_name: string, name: string) => ({ result: { __typename: 'User', core: { screen_name, name }, avatar: { image_url: `https://pbs.twimg.com/profile_images/1/${screen_name}_normal.jpg` } } })

const tweet = (id: string, by: ReturnType<typeof user>, legacy: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  __typename: 'Tweet',
  rest_id: id,
  core: { user_results: by },
  views: { count: '1500' },
  legacy: { id_str: id, created_at: 'Wed Dec 02 02:21:34 +0000 2026', full_text: 'hello', reply_count: 3, retweet_count: 4, favorite_count: 5, ...legacy },
  ...extra
})

const timeline = (instructions: unknown[]) => ({ data: { user: { result: { timeline: { timeline: { instructions } } } } } })
const item = (entryId: string, result: unknown) => ({ entryId, content: { __typename: 'TimelineTimelineItem', itemContent: { tweet_results: { result } } } })
const cursor = (value: string) => ({ entryId: `cursor-bottom-${value}`, content: { cursorType: 'Bottom', value } })

const alice = user('alice', 'Alice')
const bob = user('bob', 'Bob')

describe('X profile timelines', () => {
  it('reads posts with their text, counts, media and the next cursor', () => {
    const json = timeline([
      { type: 'TimelinePinEntry', entry: item('tweet-1', tweet('1', alice, { full_text: 'Pinned &amp; proud https://t.co/m', entities: { media: [{ url: 'https://t.co/m' }] }, extended_entities: { media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/a.jpg', original_info: { width: 800, height: 600 } }] } })) },
      {
        type: 'TimelineAddEntries',
        entries: [
          item('tweet-2', tweet('2', alice, {
            full_text: 'See https://t.co/x',
            entities: { urls: [{ url: 'https://t.co/x', expanded_url: 'https://example.com/page' }] },
            extended_entities: {
              media: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/thumb.jpg', video_info: { duration_millis: 20166, variants: [{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/pl.m3u8' }, { content_type: 'video/mp4', bitrate: 632000, url: 'https://video.twimg.com/low.mp4' }, { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/high.mp4' }] } }]
            }
          })),
          cursor('next-page')
        ]
      }
    ])
    const { posts, cursor: next } = parseXTimeline(json)
    expect(next).toBe('next-page')
    expect(posts.map((p) => p.id)).toEqual(['1', '2'])
    expect(posts[0]).toMatchObject({ text: 'Pinned & proud', url: 'https://x.com/alice/status/1', author: { name: 'Alice', handle: 'alice', avatar: 'https://pbs.twimg.com/profile_images/1/alice_bigger.jpg' } })
    expect(posts[0].media).toEqual([{ type: 'photo', url: 'https://pbs.twimg.com/media/a.jpg', width: 800, height: 600 }])
    expect(posts[1].text).toBe('See https://example.com/page')
    expect(posts[1].media[0]).toMatchObject({ type: 'video', videoUrl: 'https://video.twimg.com/high.mp4', durationMs: 20166 })
    expect(posts[1].counts).toEqual({ replies: 3, reposts: 4, likes: 5, views: 1500 })
    expect(posts[1].createdAt).toBe('2026-12-02T02:21:34.000Z')
  })

  it('shows a repost as the original post, marked with who reposted it', () => {
    const original = tweet('9', bob, { full_text: 'original words' })
    const json = timeline([{ type: 'TimelineAddEntries', entries: [item('tweet-10', tweet('10', alice, { full_text: 'RT @bob: original…', retweeted_status_result: { result: original } }))] }])
    const [post] = parseXTimeline(json).posts
    expect(post).toMatchObject({ id: '9', text: 'original words', author: { handle: 'bob' }, repostedBy: 'Alice' })
  })

  it('keeps reply conversations together and drops the leading @mentions', () => {
    const json = timeline([
      {
        type: 'TimelineAddEntries',
        entries: [
          {
            entryId: 'profile-conversation-1',
            content: {
              __typename: 'TimelineTimelineModule',
              items: [
                { entryId: 'a', item: { itemContent: { tweet_results: { result: tweet('20', bob, { full_text: 'question?' }) } } } },
                { entryId: 'b', item: { itemContent: { tweet_results: { result: { __typename: 'TweetWithVisibilityResults', tweet: tweet('21', alice, { full_text: '@bob answer', display_text_range: [5, 11], in_reply_to_screen_name: 'bob' }) } } } } }
              ]
            }
          }
        ]
      }
    ])
    const { posts } = parseXTimeline(json, { threads: true })
    expect(posts.map((p) => [p.id, p.thread, p.text, p.replyTo])).toEqual([
      ['20', 'profile-conversation-1', 'question?', undefined],
      ['21', 'profile-conversation-1', 'answer', 'bob']
    ])
  })

  it('reads later pages of the photo grid, which add to its module', () => {
    const photo = (id: string) => tweet(id, alice, { extended_entities: { media: [{ type: 'photo', media_url_https: `https://pbs.twimg.com/media/${id}.jpg` }] } })
    const json = timeline([
      { type: 'TimelineAddToModule', moduleEntryId: 'profile-photo-grid-0', moduleItems: [{ entryId: 'p1', item: { itemContent: { tweet_results: { result: photo('31') } } } }] },
      { type: 'TimelineAddEntries', entries: [cursor('more')] }
    ])
    const { posts, cursor: next } = parseXTimeline(json)
    expect(posts.map((p) => p.media[0].url)).toEqual(['https://pbs.twimg.com/media/31.jpg'])
    expect(next).toBe('more')
  })

  it('has no next page when a page brings no posts', () => {
    expect(parseXTimeline(timeline([{ type: 'TimelineAddEntries', entries: [cursor('again')] }]))).toEqual({ posts: [], cursor: null })
    expect(parseXTimeline({})).toEqual({ posts: [], cursor: null })
  })
})

describe('X past broadcasts', () => {
  it('reads broadcast cards from the Live tab', () => {
    const card = {
      legacy: {
        name: '745291183405076480:broadcast',
        binding_values: [
          { key: 'broadcast_id', value: { string_value: '1MYGNwBQDmpJw', type: 'STRING' } },
          { key: 'broadcast_media_key', value: { string_value: '28_1910215435523608576', type: 'STRING' } },
          { key: 'broadcast_title', value: { string_value: 'Latency Test', type: 'STRING' } },
          { key: 'broadcast_state', value: { string_value: 'ENDED', type: 'STRING' } },
          { key: 'broadcast_thumbnail_large', value: { image_value: { url: 'https://pbs.twimg.com/card_img/1/x?name=800x419' } } }
        ]
      }
    }
    const json = timeline([{ type: 'TimelineAddEntries', entries: [item('tweet-5', tweet('5', alice, {}, { card })), item('tweet-6', tweet('6', alice)), cursor('older')] }])
    expect(parseXBroadcasts(json)).toEqual({
      broadcasts: [{ broadcastId: '1MYGNwBQDmpJw', mediaKey: '28_1910215435523608576', tweetId: '5', title: 'Latency Test', thumbnail: 'https://pbs.twimg.com/card_img/1/x?name=800x419', state: 'ENDED', createdAt: '2026-12-02T02:21:34.000Z', views: 1500 }],
      cursor: 'older'
    })
  })
})

describe("x.com's GraphQL operations", () => {
  it('finds query ids, feature flags and field toggles by name', () => {
    const script = 'e.exports={queryId:"abc_123",operationName:"UserMedia",operationType:"query",metadata:{featureSwitches:["a_enabled","b_enabled"],fieldToggles:["withX"]}};e.exports={queryId:"zzz",operationName:"UserMediaOther",operationType:"query",metadata:{featureSwitches:[],fieldToggles:[]}}'
    expect(parseXOperations(script, ['UserMedia', 'UserTweets'])).toEqual({ UserMedia: { queryId: 'abc_123', features: ['a_enabled', 'b_enabled'], fieldToggles: ['withX'] } })
  })
})

describe('X post with replies (TweetDetail)', () => {
  const detail = (entries: unknown[]) => ({ data: { threaded_conversation_with_injections_v2: { instructions: [{ type: 'TimelineAddEntries', entries }] } } })
  const thread = (id: string, ...tweets: unknown[]) => ({
    entryId: `conversationthread-${id}`,
    content: { __typename: 'TimelineTimelineModule', items: tweets.map((t, i) => ({ entryId: `${id}-${i}`, item: { itemContent: { tweet_results: { result: t } } } })) }
  })

  it('splits the posts above, the post, and the reply conversations', () => {
    const json = detail([
      item('tweet-1', tweet('1', bob, { full_text: 'the question' })),
      item('tweet-2', tweet('2', alice, { full_text: '@bob the answer', display_text_range: [5, 15], in_reply_to_screen_name: 'bob' })),
      thread('10', tweet('3', bob, { full_text: 'thanks' }), tweet('4', alice, { full_text: 'np' })),
      thread('11', tweet('5', user('carol', 'Carol'), { full_text: 'me too' })),
      cursor('more-replies')
    ])
    const d = parseXPostDetail(json, '2')
    expect(d.parents.map((p) => p.id)).toEqual(['1'])
    expect(d.post).toMatchObject({ id: '2', text: 'the answer', replyTo: 'bob' })
    expect(d.replies.map((p) => [p.id, p.thread])).toEqual([
      ['3', 'conversationthread-10'],
      ['4', 'conversationthread-10'],
      ['5', 'conversationthread-11']
    ])
    expect(d.cursor).toBe('more-replies')
  })

  it('reads a later page of replies, which has no post', () => {
    const d = parseXPostDetail(detail([thread('12', tweet('6', bob))]), '2')
    expect(d).toMatchObject({ parents: [], post: null, cursor: null })
    expect(d.replies.map((p) => p.id)).toEqual(['6'])
  })
})
