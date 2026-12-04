import { describe, expect, it } from 'vitest'
import { parseFleetline, parseXChat } from '../src/main/providers/parsers'

describe('X: who is live (fleetline)', () => {
  it('keeps running live video broadcasts only', () => {
    const res = {
      threads: [
        { live_content: { livevideo: { id: 'b1', state: 'RUNNING', status: 'Playing games', twitter_id: '42', twitter_username: 'someone', n_total_watching: 110 } } },
        { live_content: { livevideo: { id: 'b2', state: 'ENDED', twitter_id: '43' } } },
        { live_content: { audiospace: { id: 's1' } } },
        { live_content: { livevideo: { id: 'b3' } } }
      ]
    }
    const live = parseFleetline(res as Parameters<typeof parseFleetline>[0])
    expect(live.map((v) => v.id)).toEqual(['b1'])
    expect(live[0].n_total_watching).toBe(110)
  })

  it('is empty without threads', () => {
    expect(parseFleetline({})).toEqual([])
  })
})

describe('X: live chat feed', () => {
  it('reads chat messages and skips the rest', () => {
    const lines = [
      JSON.stringify({ ts: '1796360282769000000', chatType: 1, userId: '7', message: 'ayooo', userInfo: { displayName: 'Jam', username: 'jam_', profileImageUrl: 'https://pbs.twimg.com/a.jpg' }, isBackfill: true }),
      JSON.stringify({ ts: '1796360282769000001', chatType: 2, userId: '7' }),
      'not json',
      JSON.stringify({ ts: '1796360282769000002', chatType: 1, message: 'hi' })
    ]
    expect(parseXChat(lines)).toEqual([
      { id: '1796360282769000000', user: 'Jam', handle: 'jam_', avatar: 'https://pbs.twimg.com/a.jpg', text: 'ayooo' },
      { id: '1796360282769000002', user: 'Someone', handle: undefined, avatar: undefined, text: 'hi' }
    ])
  })
})
