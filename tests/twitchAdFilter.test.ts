import { describe, expect, it } from 'vitest'
import { BACKUP_TYPES, createTwitchAdFilter, type FilterFetch } from '../src/shared/twitchAdFilter'

// The whole filter against a fake Twitch: token requests, a master playlist, and media playlists
// with and without stitched ad breaks.

const USHER = 'https://usher.ttvnw.net/api/channel/hls/somechannel.m3u8?sig=a&token=b'
const PLAYER_720 = 'https://use15.playlist.ttvnw.net/v1/playlist/player-720.m3u8'
const BACKUP_720 = 'https://use15.playlist.ttvnw.net/v1/playlist/backup-720.m3u8'

const masterWith = (url720: string): string =>
  ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=3400000,RESOLUTION=1280x720,FRAME-RATE=60.000', url720].join('\n')

const head = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:10'
const seg = (copy: string, t: number, title = 'live'): string =>
  `#EXT-X-PROGRAM-DATE-TIME:2026-11-02T10:00:${String(t).padStart(2, '0')}.000Z\n#EXTINF:2.000,${title}\nhttps://video-edge.example/${copy}${t}.ts`
const adBreak = '#EXT-X-DATERANGE:ID="stitched-ad-1",CLASS="twitch-stitched-ad",DURATION=30'

/** Fake network: one backup token kind works (or none), and its 720p copy has the given playlist. */
function fakeTwitch(backupPlaylist: string | null): { fetch: FilterFetch; tokenBodies: string[] } {
  const tokenBodies: string[] = []
  const fetch: FilterFetch = async (input, init) => {
    if (input.startsWith('https://gql.twitch.tv/gql')) {
      tokenBodies.push(String(init?.body))
      const ok = backupPlaylist !== null && JSON.parse(String(init?.body)).variables.playerType === 'embed'
      return new Response(JSON.stringify({ data: { streamPlaybackAccessToken: ok ? { value: 'tok', signature: 'sig' } : null } }))
    }
    if (input.startsWith('https://usher.ttvnw.net/')) return new Response(masterWith(BACKUP_720))
    if (input === BACKUP_720 && backupPlaylist) return new Response(backupPlaylist)
    return new Response('', { status: 404 })
  }
  return { fetch, tokenBodies }
}

async function started(backupPlaylist: string | null): Promise<{ filter: ReturnType<typeof createTwitchAdFilter>; tokenBodies: string[]; log: string[] }> {
  const { fetch, tokenBodies } = fakeTwitch(backupPlaylist)
  const log: string[] = []
  const filter = createTwitchAdFilter(fetch, (m) => log.push(m))
  filter.onMaster(USHER, masterWith(PLAYER_720))
  await new Promise((r) => setTimeout(r, 10)) // backup copies get ready in the background
  return { filter, tokenBodies, log }
}

describe('Twitch ad filter', () => {
  it('passes playlists without ads through', async () => {
    const { filter } = await started(null)
    const p = [head, seg('p', 1), seg('p', 2)].join('\n')
    expect(await filter.onMediaPlaylist(PLAYER_720, p)).toContain('p2.ts')
  })

  it('plays the ad-free backup copy during an ad break, at the same quality', async () => {
    const { filter, log } = await started([head, seg('b', 3), seg('b', 4)].join('\n'))
    await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 1), seg('p', 2)].join('\n'))
    const out = await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 2), adBreak, seg('p', 3, 'Amazon'), seg('p', 4, 'Amazon')].join('\n'))
    expect(out).toContain('b3.ts')
    expect(out).toContain('#EXT-X-DISCONTINUITY')
    expect(out).not.toMatch(/Amazon|stitched/)
    expect(log.some((m) => m.includes('playing the ad-free stream (embed/web)'))).toBe(true)
  })

  it('asks for backup tokens anonymously, with the player’s headers only if Twitch refuses', async () => {
    const { fetch } = fakeTwitch('')
    const headersSeen: Array<Record<string, string>> = []
    let refuse = false
    const filter = createTwitchAdFilter(async (input, init) => {
      if (input.startsWith('https://gql')) {
        const h = init?.headers as Record<string, string>
        headersSeen.push(h)
        expect(init?.credentials).toBe('omit')
        if (refuse && !h['client-integrity']) return new Response('{}', { status: 200 })
      }
      return fetch(input, init)
    })
    const body = JSON.stringify({ operationName: 'PlaybackAccessToken', variables: { login: 'SomeChannel', isLive: true } })
    const headers: Record<string, string> = { 'client-id': 'cid', 'client-integrity': 'integrity', 'x-device-id': 'dev', cookie: 'nope' }
    filter.rememberTokenRequest((h) => headers[h], body)
    expect(await filter.backupMasterUrl(USHER, BACKUP_TYPES[0])).toBeTruthy()
    // The player's device ID would bring its ads along.
    expect(headersSeen.at(-1)).toEqual({ 'client-id': 'cid', 'content-type': 'application/json' })
    refuse = true
    expect(await filter.backupMasterUrl(USHER, BACKUP_TYPES[0])).toBeTruthy()
    expect(headersSeen.at(-1)).toMatchObject({ 'client-id': 'cid', 'client-integrity': 'integrity', 'x-device-id': 'dev' })
    expect(headersSeen.at(-1)).not.toHaveProperty('cookie')
  })

  it('cuts the ads when every backup copy has ads too', async () => {
    const { filter, log } = await started([head, adBreak, seg('b', 3, 'Amazon')].join('\n'))
    const out = await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 1), adBreak, seg('p', 3, 'Amazon')].join('\n'))
    expect(out).toContain('p1.ts')
    expect(out).not.toContain('Amazon')
    expect(log.at(-1)).toMatch(/skipped 1 ad segment/)
  })

  it('holds the last ad-free playlist through a mid-roll that fills the whole playlist', async () => {
    const { filter } = await started(null)
    const before = await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 1), seg('p', 2)].join('\n'))
    const during = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 3, 'Amazon'), seg('p', 4, 'Amazon')].join('\n'))
    expect(during).toBe(before)
  })

  it('lets a pre-roll through so the stream starts, when nothing ad-free is available', async () => {
    const { filter } = await started(null)
    const preroll = [head, adBreak, seg('p', 1, 'Amazon')].join('\n')
    expect(await filter.onMediaPlaylist(PLAYER_720, preroll)).toContain('p1.ts')
  })

  it('keeps playing a let-through pre-roll as it grows, then the stream, so the player never sees it stop', async () => {
    const { filter } = await started(null)
    await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon')].join('\n'))
    // Two seconds on, the ad has another segment: the player gets it, not the old playlist again.
    const next = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon'), seg('p', 3, 'Amazon')].join('\n'))
    expect(next).toContain('p3.ts')
    // The break ends: the stream follows.
    const after = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 3, 'Amazon'), seg('p', 5)].join('\n'))
    expect(after).toContain('p5.ts')
    expect(after).not.toMatch(/p5\.ts[\s\S]*Amazon/)
  })

  it('keeps the break where a let-through pre-roll ends and the stream begins, so the player moves on to it', async () => {
    const { filter } = await started(null)
    await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon'), seg('p', 3, 'Amazon')].join('\n'))
    // Twitch marks the switch from the ad to the stream; without it the player stopped on the ad's last frame.
    const after = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 3, 'Amazon'), '#EXT-X-DISCONTINUITY', seg('p', 5), seg('p', 7)].join('\n'))
    expect(after).toMatch(/#EXT-X-DISCONTINUITY\n#EXT-X-PROGRAM-DATE-TIME:[^\n]*\n#EXTINF:2.000,live\nhttps:\/\/video-edge.example\/p5.ts/)
    expect(after.match(/#EXT-X-DISCONTINUITY/g)).toHaveLength(1)
    // ...and it stays there on later refreshes.
    const later = await filter.onMediaPlaylist(PLAYER_720, [head, '#EXT-X-DISCONTINUITY', seg('p', 5), seg('p', 7), seg('p', 9)].join('\n'))
    expect(later).toMatch(/#EXT-X-DISCONTINUITY\n[^\n]*\n[^\n]*\nhttps:\/\/video-edge.example\/p5.ts/)
  })

  it('says when an ad break is skipped, or reaches the player, and when it ends', async () => {
    const { fetch } = fakeTwitch(null)
    const events: string[] = []
    const filter = createTwitchAdFilter(
      fetch,
      () => {},
      (login, state) => events.push(`${login} ${state}`)
    )
    filter.onMaster(USHER, masterWith(PLAYER_720))
    await new Promise((r) => setTimeout(r, 10))
    await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon')].join('\n'))
    await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon'), seg('p', 3, 'Amazon')].join('\n'))
    expect(events).toEqual(['somechannel playing'])
    // Twitch still announces the break, but the stream is back: over.
    await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 3, 'Amazon'), seg('p', 5)].join('\n'))
    expect(events).toEqual(['somechannel playing', 'somechannel null'])
    await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 5), seg('p', 7)].join('\n'))
    // A mid-roll cut out of the stream.
    await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 7), adBreak, seg('p', 9, 'Amazon')].join('\n'))
    expect(events.at(-1)).toBe('somechannel skipped')
    await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 11), seg('p', 13)].join('\n'))
    expect(events.at(-1)).toBe('somechannel null')
  })

  it('skips a pre-roll with the copies got going before the player, though later ones come with it', async () => {
    let preroll = false
    const fetched: string[] = []
    const { fetch } = fakeTwitch([head, seg('b', 3), seg('b', 5)].join('\n'))
    const filter = createTwitchAdFilter(async (input, init) => {
      fetched.push(input)
      // Once the player has its pre-roll, every copy asked for gets it too.
      if (preroll && input.startsWith('https://gql')) return new Response(JSON.stringify({ data: { streamPlaybackAccessToken: null } }))
      return fetch(input, init)
    })
    await filter.prepare('SomeChannel')
    expect(fetched).toContain(BACKUP_720) // already being watched
    preroll = true
    filter.onMaster(USHER, masterWith(PLAYER_720))
    const out = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon')].join('\n'))
    expect(out).toContain('b5.ts')
    expect(out).not.toContain('Amazon')
  })

  it("switches a let-through pre-roll to an ad-free copy as soon as there's one", async () => {
    let backup: string | null = null
    const { fetch } = fakeTwitch('')
    const filter = createTwitchAdFilter(async (input, init) => {
      if (input === BACKUP_720) return backup ? new Response(backup) : new Response('', { status: 404 })
      return fetch(input, init)
    })
    filter.onMaster(USHER, masterWith(PLAYER_720))
    await new Promise((r) => setTimeout(r, 10))
    expect(await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon')].join('\n'))).toContain('p1.ts')
    backup = [head, seg('b', 3), seg('b', 4)].join('\n')
    await new Promise((r) => setTimeout(r, 5_100)) // the filter asks for copies again after a failed try
    const out = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon'), seg('p', 3, 'Amazon')].join('\n'))
    expect(out).toContain('b4.ts')
  }, 10_000)

  it("doesn't take a pre-roll for a mid-roll when the stream is opened again soon after", async () => {
    const { filter } = await started(null)
    await filter.onMediaPlaylist(PLAYER_720, [head, seg('p', 1), seg('p', 2)].join('\n'))
    // Left and came back: a new player, a new usher request, its own playlist URL, and a pre-roll.
    const again = 'https://use15.playlist.ttvnw.net/v1/playlist/player-720-again.m3u8'
    filter.onMaster(USHER, masterWith(again))
    const out = await filter.onMediaPlaylist(again, [head, adBreak, seg('p', 7, 'Amazon')].join('\n'))
    expect(out).toContain('p7.ts') // something to play, not an empty playlist that reads as offline
  })

  it('lets a pre-roll through at the next quality the player tries too, instead of cutting it to nothing', async () => {
    const PLAYER_360 = 'https://use15.playlist.ttvnw.net/v1/playlist/player-360.m3u8'
    const { filter } = await started(null)
    filter.onMaster(USHER, ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=3400000,RESOLUTION=1280x720,FRAME-RATE=60.000', PLAYER_720, '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360,FRAME-RATE=30.000', PLAYER_360].join('\n'))
    await filter.onMediaPlaylist(PLAYER_360, [head, adBreak, seg('p', 1, 'Amazon')].join('\n'))
    const at720 = await filter.onMediaPlaylist(PLAYER_720, [head, adBreak, seg('p', 1, 'Amazon'), seg('p', 3, 'Amazon')].join('\n'))
    expect(at720).toContain('p3.ts')
  })

  it('builds a backup master URL with the new token for the same channel', async () => {
    const { filter } = await started('')
    const url = await filter.backupMasterUrl(USHER, { playerType: 'embed', platform: 'web' })
    expect(url).toMatch(/^https:\/\/usher\.ttvnw\.net\/api\/channel\/hls\/somechannel\.m3u8\?/)
    expect(new URL(url!).searchParams.get('token')).toBe('tok')
    expect(await filter.backupMasterUrl('https://example.com/x.m3u8', { playerType: 'embed', platform: 'web' })).toBeNull()
  })
})
