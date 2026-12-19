// Skips the ads Twitch stitches into live streams. Twitch puts ad breaks into the stream itself
// (server-side), so blocking ad servers doesn't help. When a stream playlist announces an ad break,
// we fetch a second copy of the same stream under an access token of a kind that isn't served ads
// (same headers as the player's own token request) and hand the player that copy until the break
// ends, so the stream keeps playing. If no ad-free copy can be had, the ad segments are cut out.
//
// Shared by both apps: the desktop runs it on the Twitch player's network traffic
// (main/twitchAds.ts); the phone app runs it inside the Twitch player page itself, so this file must
// stay self-contained — no imports, and nothing but standard web APIs (fetch, URL, timers).

export interface BackupType {
  playerType: string
  platform: string
}
/**
 * Access-token kinds to try for an ad-free copy, in order of preference. Measured over 354 checks
 * during real ad breaks (Oct 2026): embed on web was ad-free ~58% of the time at full quality;
 * autoplay on android was ad-free every time but only offers up to 360p, so it's the last resort (a
 * tile drops to 360p for the length of the break). Since Nov 2026 picture-by-picture on web also
 * tops out at 360p. Popout on web (added Dec 2026) is full quality.
 */
export const BACKUP_TYPES: BackupType[] = [
  { playerType: 'embed', platform: 'web' },
  { playerType: 'popout', platform: 'web' },
  { playerType: 'picture-by-picture', platform: 'web' },
  { playerType: 'autoplay', platform: 'android' }
]
export const typeName = (t: BackupType): string => `${t.playerType}/${t.platform}`
/** Backup copies (and the access tokens in their URLs) are reused for this long before being fetched again. */
const BACKUP_TTL_MS = 10 * 60_000
/** How long a playlist request may wait for the backup before falling back to cutting the ads. */
const BACKUP_WAIT_MS = 4_000
/** After no backup token kind gave a copy, wait this long before trying them all again. */
const BACKUP_RETRY_MS = 5_000
/** During a break whose backup copies all have ads too, fresh copies are fetched this often. */
const FRESH_COPIES_MS = 15_000
/** A player given segments this recently is mid-stream, so an all-ad playlist is a mid-roll. */
const PLAYING_WINDOW_MS = 30_000

/** Markers Twitch puts in a playlist while an ad break is stitched in. */
const AD_MARKER = /stitched-ad|twitch-stitched-ad|X-TV-TWITCH-AD|twitch-ad-quartile|twitch-maf-ad/i

export const hasAds = (playlist: string): boolean => AD_MARKER.test(playlist)

/**
 * Whether the newest segment of a playlist is an ad: the break is still on. Twitch keeps announcing
 * a break for a while after its last ad segment, while the stream already plays again.
 */
export const endsInAd = (playlist: string): boolean => {
  const last = playlist.match(/^#EXTINF:.*$/gm)?.pop()
  return Boolean(last && !/,live\s*$/.test(last))
}

/** Whether a media playlist has any segments left to play. */
export const hasSegments = (playlist: string): boolean => /^#EXTINF/m.test(playlist)

/** Usher (master playlist) URL → [url, channel login]. */
export const isUsher = (url: string): RegExpMatchArray | null => url.match(/^https:\/\/usher\.ttvnw\.net\/api\/channel\/hls\/([^/.?]+)\.m3u8/)
export const isMediaPlaylist = (url: string): boolean => /^https:\/\/[^/]+\.ttvnw\.net\/.*\.m3u8(\?|$)/.test(url) && !url.includes('usher.ttvnw.net')
export const isGql = (url: string): boolean => url.startsWith('https://gql.twitch.tv/gql')

/**
 * Ads that aren't in the stream: past broadcasts (VODs), and the odd client-side ad on a live
 * stream. Before one, the player asks Twitch whether to skip it (the VideoAdRequestDecline query)
 * and declines on any reason it's given, the way it does for Turbo or an ad-free sub. The player
 * session isn't signed in, so those never apply there; with ad blocking on, every answer says the
 * video's ads are off instead. (Blocking Amazon's ad servers outright would trip Twitch's ad-blocker
 * check, which probes them.)
 */
export const asksAdDecline = (body: string): boolean => body.includes('"VideoAdRequestDecline"')

/** The VideoAdRequestDecline answer with every ad declined, or null if there's nothing to change. */
export function declineClientAds(response: string): string | null {
  try {
    const parsed = JSON.parse(response) as unknown
    let changed = false
    for (const item of (Array.isArray(parsed) ? parsed : [parsed]) as { data?: { adContext?: { declineState?: Record<string, unknown> } } }[]) {
      const state = item?.data?.adContext?.declineState
      if (!state) continue
      state.shouldDecline = true
      state.reason = 'reason_vod_ads_disabled'
      changed = true
    }
    return changed ? JSON.stringify(parsed) : null
  } catch {
    return null
  }
}

/**
 * Removes stitched ad segments from a Twitch media playlist. Only touches playlists that announce an
 * ad break; real segments are titled "live", ads aren't. Returns how many segments were dropped.
 */
export function stripTwitchAds(playlist: string): { text: string; removed: number } {
  if (!hasAds(playlist)) return { text: playlist, removed: 0 }
  const lines = playlist.split('\n')
  const out: string[] = []
  let removed = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('#EXTINF') && !/,live\s*$/.test(line)) {
      // Drop the segment (its #EXTINF and URI) and the timestamp that introduced it.
      if (out[out.length - 1]?.startsWith('#EXT-X-PROGRAM-DATE-TIME')) out.pop()
      i++
      removed++
      continue
    }
    // Low-latency prefetch hints point at upcoming ad segments during a break; ad metadata drives
    // the player's "commercial break" overlay.
    if (line.startsWith('#EXT-X-TWITCH-PREFETCH') || (line.startsWith('#EXT-X-DATERANGE') && hasAds(line))) continue
    out.push(line)
  }
  return { text: out.join('\n'), removed }
}

/** Numbering state of one media playlist as the player sees it (see stitchPlaylist). */
export interface Stitch {
  /** segment URI → the sequence number the player knows it by */
  seqOf: Map<string, number>
  lastSeq: number
  /** PROGRAM-DATE-TIME (ms) of the newest segment given to the player */
  lastTime: number
  /** where the newest segment came from: 'twitch' (the player's own stream) or a backup copy */
  source: string
  /** URIs of segments that start a new source, which get a discontinuity tag */
  breaks: Set<string>
}

/**
 * Gives the player one continuous playlist while its segments come from different copies of the
 * stream (its own, or a backup during an ad break). Each copy numbers its segments independently, so
 * passing them through as-is can make the numbering jump backwards, and the player then waits
 * forever for a segment it believes it hasn't reached. Instead every segment gets a number when it's
 * first served and keeps it; a segment from another copy that covers time the player already has
 * (by PROGRAM-DATE-TIME) is dropped; and the first segment from each new copy is marked as a
 * discontinuity so the decoder resets (copies can differ in resolution), as are the copy's own
 * discontinuities (where an ad it carries ends). Returns null when nothing in
 * the playlist is new to the player.
 */
export function stitchPlaylist(state: Stitch | undefined, source: string, playlist: string): { text: string; state: Stitch } | null {
  const lines = playlist.split('\n')
  const header: string[] = []
  const segments: { tags: string[]; uri: string; time: number; discontinuity: boolean }[] = []
  const trailer: string[] = []
  let tags: string[] = []
  let seenSegment = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('#EXTINF')) {
      const uri = lines[i + 1]?.trim() ?? ''
      const pdt = tags.find((t) => t.startsWith('#EXT-X-PROGRAM-DATE-TIME:'))
      segments.push({
        tags: [...tags.filter((t) => t !== '#EXT-X-DISCONTINUITY'), line],
        uri,
        time: pdt ? Date.parse(pdt.slice(25)) || 0 : 0,
        discontinuity: tags.includes('#EXT-X-DISCONTINUITY')
      })
      tags = []
      seenSegment = true
      i++
    } else if (!seenSegment && !line.startsWith('#EXT-X-PROGRAM-DATE-TIME') && !line.startsWith('#EXT-X-DISCONTINUITY') && !line.startsWith('#EXT-X-DATERANGE')) {
      header.push(line)
    } else if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME') || line.startsWith('#EXT-X-DATERANGE') || line === '#EXT-X-DISCONTINUITY') {
      tags.push(line)
    } else {
      trailer.push(line)
    }
  }
  trailer.unshift(...tags)
  const firstSeq = Number(header.find((l) => l.startsWith('#EXT-X-MEDIA-SEQUENCE:'))?.slice(22)) || 0
  const st: Stitch = state ?? { seqOf: new Map(), lastSeq: firstSeq - 1, lastTime: 0, source, breaks: new Set() }
  const kept: { tags: string[]; uri: string; seq: number }[] = []
  for (const seg of segments) {
    const known = st.seqOf.get(seg.uri)
    if (known !== undefined) {
      kept.push({ ...seg, seq: known })
      continue
    }
    if (seg.time && seg.time <= st.lastTime) continue // this moment already came from another copy
    // A new copy, or the copy's own break (e.g. where a pre-roll ends and the stream begins: without
    // it the player stops on the ad's last frame).
    if ((state && source !== st.source) || (seg.discontinuity && st.seqOf.size)) st.breaks.add(seg.uri)
    st.source = source
    st.lastSeq++
    st.seqOf.set(seg.uri, st.lastSeq)
    if (seg.time) st.lastTime = seg.time
    kept.push({ ...seg, seq: st.lastSeq })
  }
  if (!kept.length) return null
  // Forget segments long gone from the window.
  for (const [uri, seq] of st.seqOf) {
    if (seq < st.lastSeq - 60) {
      st.seqOf.delete(uri)
      st.breaks.delete(uri)
    }
  }
  const out = header.map((l) => (l.startsWith('#EXT-X-MEDIA-SEQUENCE:') ? `#EXT-X-MEDIA-SEQUENCE:${kept[0].seq}` : l))
  for (const seg of kept) {
    if (st.breaks.has(seg.uri)) out.push('#EXT-X-DISCONTINUITY')
    out.push(...seg.tags, seg.uri)
  }
  out.push(...trailer)
  return { text: out.join('\n'), state: st }
}

export interface Variant {
  url: string
  /** "1920x1080", or "" for audio-only */
  resolution: string
  frameRate: number
  bandwidth: number
  /** video codec family ("avc1", "hvc1", "av01"), or "" when the playlist doesn't say */
  codec: string
}

/** "avc1.64002A" → "avc1"; HEVC's two tags count as one family. */
export const codecFamily = (codecs: string): string => {
  const f = codecs.split('.')[0].trim().toLowerCase()
  return f === 'hev1' ? 'hvc1' : f.startsWith('mp4a') ? '' : f
}

/** Variant streams of a master (usher) playlist. */
export function parseMaster(master: string): Variant[] {
  const lines = master.split('\n').map((l) => l.trim())
  const out: Variant[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue
    const attr = (name: string): string => lines[i].match(new RegExp(`[:,]${name}=("?)([^",]*)\\1`))?.[2] ?? ''
    const url = lines.slice(i + 1).find((l) => l && !l.startsWith('#'))
    if (url) out.push({ url, resolution: attr('RESOLUTION'), frameRate: Number(attr('FRAME-RATE')) || 0, bandwidth: Number(attr('BANDWIDTH')) || 0, codec: codecFamily(lines[i].match(/[:,]CODECS="?([^",]*)/)?.[1] ?? '') })
  }
  return out
}

/**
 * The variant closest to `want` (same resolution and frame rate if offered, else nearest height).
 * Only variants in the same video codec count: the player decodes one playlist with one decoder, so
 * switching a 1440p HEVC/AV1 stream to an H.264 copy mid-playlist fails with "The browser
 * encountered an error while loading video" (#18).
 */
export function pickVariant(variants: Variant[], want: Pick<Variant, 'resolution' | 'frameRate'> & { codec?: string }): Variant | undefined {
  const height = (v: { resolution: string }): number => Number(v.resolution.split('x')[1]) || 0
  if (want.codec) variants = variants.filter((v) => !v.codec || v.codec === want.codec)
  return (
    variants.find((v) => v.resolution === want.resolution && Math.round(v.frameRate) === Math.round(want.frameRate)) ??
    variants.find((v) => v.resolution === want.resolution) ??
    [...variants].filter((v) => height(v) > 0).sort((a, b) => Math.abs(height(a) - height(want)) - Math.abs(height(b) - height(want)))[0]
  )
}

/**
 * GQL body for a live access token of the given kind. Built from scratch rather than by editing the
 * player's own request, whose persisted query can't change the platform.
 */
export function accessTokenBody(login: string, type: BackupType): string {
  const query =
    'query PlaybackAccessToken_Template($login: String!, $playerType: String!, $platform: String!) { ' +
    'streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) { value signature } }'
  return JSON.stringify({ operationName: 'PlaybackAccessToken_Template', query, variables: { login, ...type } })
}

/** Headers of the player's own token request that are reused for backup token requests. */
export const FORWARDED_HEADERS = ['authorization', 'client-id', 'client-integrity', 'client-session-id', 'client-version', 'device-id', 'x-device-id', 'content-type', 'accept-language']

/**
 * A channel's ad break as its player gets it: 'skipped' (it plays the stream from an ad-free copy, or
 * with the ads cut out), 'playing' (no ad-free copy: Twitch's ad reaches the player), or null.
 */
export type AdState = 'skipped' | 'playing' | null

/** One backup token kind's copy of a stream: its variants (their URLs carry its access token). */
export interface BackupCopy {
  type: BackupType
  variants: Variant[]
}

export type FilterFetch = (input: string, init?: RequestInit) => Promise<Response>

export interface TwitchAdFilter {
  /** A GQL request the player made; its headers are kept if it asks for a live access token. */
  rememberTokenRequest(header: (name: string) => string | null | undefined, body: string): void
  /** Same, for headers already picked out (e.g. passed along from another thread). */
  setTokenHeaders(login: string, headers: Record<string, string>): void
  /** The player loaded `login`'s master playlist; starts getting backup copies ready. */
  onMaster(url: string, master: string): void
  /** What the player should get instead of this media playlist. */
  onMediaPlaylist(url: string, playlist: string): Promise<string>
  /** Master playlist URL for the same stream under another token kind, or null if there's none. */
  backupMasterUrl(usherUrl: string, type: BackupType): Promise<string | null>
  /** Whether `login`'s player is being held through an ad break right now (a stall that's on purpose). */
  holding(login: string): boolean
  /**
   * The app is about to open `login`'s player: get backup copies going now, before the player asks
   * for its own stream (see prepare in createTwitchAdFilter). Resolves with them.
   */
  prepare(login: string): Promise<BackupCopy[]>
  /** Backup copies prepared by another filter instance (the phone's page, for its player's worker). */
  useCopies(login: string, copies: BackupCopy[]): void
}

/**
 * One filter instance per player environment. `fetch` makes the filter's own requests (backup
 * tokens and copies) without passing through the filter again; `log` reports what it did;
 * `onAd` hears when a channel's ad break starts and ends, and whether it's being skipped, for the
 * app's "skipping ad" badge.
 */
export function createTwitchAdFilter(fetch: FilterFetch, log: (message: string) => void = () => {}, onAd: (login: string, state: AdState) => void = () => {}): TwitchAdFilter {
  /** twitch.tv's public web client id, for token requests made before the player has made its own. */
  const TWITCH_WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko'
  /** login → headers of the player's latest live access-token request */
  const tokenHeaders = new Map<string, Record<string, string>>()
  /** login → the player's usher (master playlist) URL */
  const usherUrls = new Map<string, string>()
  /** The player's latest usher query, for copies of a channel it hasn't opened yet (see prepare). */
  let usherQuery =
    'allow_source=true&fast_bread=true&platform=web&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=true&supported_codecs=av1,h265,h264&cdm=wv'
  /** media playlist URL → its channel and quality */
  const mediaInfo = new Map<string, { login: string; resolution: string; frameRate: number; codec: string }>()
  /** login → the backup copies whose tokens worked, in BACKUP_TYPES order */
  const backups = new Map<string, { copies: BackupCopy[]; at: number }>()
  const pendingBackups = new Map<string, Promise<BackupCopy[]>>()
  /** login → when the last search for backup copies came up empty */
  const backupFailedAt = new Map<string, number>()
  /** media playlist URL → the last playlist with segments the player was given for it */
  const lastServed = new Map<string, string>()
  /** media playlist URL → its numbering as the player sees it */
  const stitches = new Map<string, Stitch>()
  /** login → when its player was last given a playlist with segments (it has started playing) */
  const lastPlayedAt = new Map<string, number>()
  /** login → when its player was last held (given no new segments) through an ad break */
  const heldAt = new Map<string, number>()
  /**
   * Channels (or, unknown, media playlists) whose pre-roll is being let through (no ad-free copy when
   * the stream opened): they keep getting Twitch's own playlist until the break ends, as it grows,
   * at every quality. Holding them like a mid-roll would give the player a few seconds of ad and then
   * nothing new, and it would decide the channel had gone offline.
   */
  const passingPreroll = new Set<string>()
  /** login → its ad break as last reported to onAd */
  const adStates = new Map<string, AdState>()
  const setAdState = (login: string | undefined, state: AdState): void => {
    if (!login || (adStates.get(login) ?? null) === state) return
    if (state) adStates.set(login, state)
    else adStates.delete(login)
    onAd(login, state)
  }

  const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))])

  /** Live-stream token from a GQL response (single or batched). */
  function streamToken(json: unknown): { value: string; signature: string } | null {
    for (const r of Array.isArray(json) ? json : [json]) {
      const t = (r as { data?: { streamPlaybackAccessToken?: { value?: string; signature?: string } } })?.data?.streamPlaybackAccessToken
      if (t?.value && t.signature) return { value: t.value, signature: t.signature }
    }
    return null
  }

  async function requestToken(login: string, type: BackupType, headers: Record<string, string>): Promise<{ value: string; signature: string } | null> {
    const res = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      credentials: 'omit',
      headers: { ...headers, 'content-type': 'application/json' },
      body: accessTokenBody(login, type)
    })
    return res.ok ? streamToken(await res.json()) : null
  }

  async function backupMasterUrl(usher: string, type: BackupType): Promise<string | null> {
    const login = isUsher(usher)?.[1].toLowerCase()
    if (!login) return null
    // Asked for as a viewer Twitch doesn't know: a token tied to the player's device ID comes with
    // that device's ads (Dec 2026: an embed copy had ads with any device ID, none without one). The
    // player's own headers are only the fallback, for when Twitch refuses the anonymous request.
    const player = tokenHeaders.get(login)
    const token =
      (await requestToken(login, type, { 'client-id': player?.['client-id'] ?? TWITCH_WEB_CLIENT_ID })) ??
      (player ? await requestToken(login, type, player) : null)
    if (!token) return null
    const url = new URL(usher)
    url.searchParams.set('sig', token.signature)
    url.searchParams.set('token', token.value)
    url.searchParams.set('p', String(Math.floor(Math.random() * 1e7)))
    return url.toString()
  }

  /**
   * Backup copies of `login`'s stream, one per backup token kind that works. Whether a copy is
   * ad-free is only checked during a break, at the quality the player is actually on: copies get
   * ads per quality, so an ad-free top quality says nothing about the 720p a small tile plays.
   */
  function backupCopies(login: string): Promise<BackupCopy[]> {
    const cached = backups.get(login)
    if (cached && Date.now() - cached.at < BACKUP_TTL_MS) return Promise.resolve(cached.copies)
    const pending = pendingBackups.get(login)
    if (pending) return pending
    if (Date.now() - (backupFailedAt.get(login) ?? 0) < BACKUP_RETRY_MS) return Promise.resolve([])
    const run = (async (): Promise<BackupCopy[]> => {
      const usher = usherUrls.get(login) ?? `https://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(login)}.m3u8?${usherQuery}`
      const attempts = BACKUP_TYPES.map(async (type): Promise<BackupCopy | null> => {
        try {
          const url = await backupMasterUrl(usher, type)
          if (!url) return null
          const masterRes = await fetch(url)
          if (!masterRes.ok) return null
          const variants = parseMaster(await masterRes.text())
          return variants.length ? { type, variants } : null
        } catch (e) {
          log(`backup stream (${typeName(type)}) failed: ${(e as Error)?.message ?? e}`)
          return null
        }
      })
      const copies = (await Promise.all(attempts)).filter((c): c is BackupCopy => c !== null)
      if (copies.length) {
        backups.set(login, { copies, at: Date.now() })
        backupFailedAt.delete(login)
        log(`${login}: backup streams ready (${copies.map((c) => typeName(c.type)).join(', ')})`)
      } else {
        backups.delete(login)
        backupFailedAt.set(login, Date.now())
      }
      return copies
    })().finally(() => pendingBackups.delete(login))
    pendingBackups.set(login, run)
    return run
  }

  /**
   * What the player is given for a media playlist, from `source` ('twitch' or a backup copy):
   * stitched into one continuous playlist (see stitchPlaylist) and recorded for adFreePlaylist.
   */
  function serve(url: string, playlist: string, source: string, ad: AdState = null): string {
    if (!hasSegments(playlist)) return playlist
    setAdState(mediaInfo.get(url)?.login, ad)
    const stitched = stitchPlaylist(stitches.get(url), source, playlist)
    // Nothing new (a copy that's behind the one just played): give the player what it had.
    if (!stitched) return lastServed.get(url) ?? playlist
    if (stitches.size > 200) stitches.clear()
    stitches.set(url, stitched.state)
    if (lastServed.size > 200) lastServed.clear()
    lastServed.set(url, stitched.text)
    // Only the stream itself counts as playing: a pre-roll let through at one quality isn't, or the
    // same pre-roll at the next quality the player tries would be taken for a mid-roll.
    const login = mediaInfo.get(url)?.login
    if (login && !hasAds(playlist)) lastPlayedAt.set(login, Date.now())
    return stitched.text
  }

  /**
   * Gets `login`'s backup copies and starts watching them (their playlists at every quality), ahead
   * of the player. Twitch deals a new viewer's pre-roll to the whole connection: every copy asked for
   * while it runs comes with it too, so there'd be nothing ad-free to switch to. A copy already being
   * watched when the player starts stays ad-free (Dec 2026: 4 of 4 pre-rolls skipped this way, 0 of
   * 8 with copies only asked for at the same time as the player's).
   */
  async function prepare(login: string): Promise<BackupCopy[]> {
    const copies = await backupCopies(login)
    const watch = (url: string): Promise<string> =>
      fetch(url)
        .then((r) => r.text())
        .catch(() => '')
    await Promise.all(copies.slice(0, 2).flatMap((c) => c.variants.filter((v) => v.resolution).map((v) => watch(v.url))))
    return copies
  }

  /**
   * During an ad break: the first backup copy that's ad-free at the player's quality, else the
   * playlist with the ads cut out. When cutting leaves nothing (the break fills the whole playlist):
   * at the start that's a pre-roll, which is let through so the stream starts instead of reading as
   * offline; mid-stream the player is handed its last ad-free playlist again, so it waits out the
   * break (a short stall) rather than playing the ads or thinking the channel went offline.
   */
  async function adFreePlaylist(url: string, playlist: string): Promise<string> {
    const info = mediaInfo.get(url)
    // What the app's badge says while the break lasts.
    const skipped: AdState = endsInAd(playlist) ? 'skipped' : null
    const playing: AdState = endsInAd(playlist) ? 'playing' : null
    // Why no backup copy was used, for the log.
    let why = 'unknown stream'
    if (info) {
      const copies = (await withTimeout(backupCopies(info.login), BACKUP_WAIT_MS)) ?? []
      why = 'no backup streams'
      // Every copy is checked at once; the first ad-free one in preference order is used.
      let failed = false
      const checks = copies.map(async (copy): Promise<string | null> => {
        const variant = pickVariant(copy.variants, info)
        if (!variant) return null
        try {
          const res = await fetch(variant.url)
          if (!res.ok) {
            failed = true
            return null
          }
          const text = await res.text()
          return hasAds(text) ? null : text
        } catch {
          failed = true
          return null
        }
      })
      for (const check of checks) {
        const text = await check
        if (text) {
          const type = typeName(copies[checks.indexOf(check)].type)
          // Logged when the copy changes, not on every playlist refresh (every ~2 s) of the break.
          if (stitches.get(url)?.source !== type) log(`${info.login} ${info.resolution || 'audio'}: ad break — playing the ad-free stream (${type})`)
          return serve(url, text, type, skipped)
        }
      }
      // A copy that no longer loads usually means its token expired, and one with ads may have been
      // dealt an ad break of its own: fetch fresh ones next time (each token is a new chance).
      // At most every 15 s, so a long break doesn't ask Twitch for tokens on every refresh; every 5 s
      // while a pre-roll plays, which Twitch tends to put on every copy for its first seconds.
      const freshAfter = passingPreroll.has(info.login) ? BACKUP_RETRY_MS : FRESH_COPIES_MS
      if (failed || (copies.length && Date.now() - (backups.get(info.login)?.at ?? 0) > freshAfter)) backups.delete(info.login)
      if (copies.length) why = `${copies.length === 1 ? 'the backup stream has' : `all ${copies.length} backup streams have`} ads too`
    }
    const who = info ? `${info.login} ${info.resolution || 'audio'}` : 'stream'
    const prerollKey = info?.login ?? url
    if (passingPreroll.has(prerollKey)) return serve(url, playlist, 'twitch', playing)
    const { text, removed } = stripTwitchAds(playlist)
    if (hasSegments(text)) {
      log(`${who}: no ad-free stream (${why}) — skipped ${removed} ad segment${removed === 1 ? '' : 's'}`)
      return serve(url, text, 'twitch', skipped)
    }
    const previous = lastServed.get(url)
    if (previous) {
      if (info) heldAt.set(info.login, Date.now())
      setAdState(info?.login, skipped)
      log(`${who}: no ad-free stream (${why}) — holding the stream through the ad break`)
      return previous
    }
    // Mid-stream at a quality not played yet (the player switched during the break): nothing of
    // this quality to hold, but the ads still mustn't play.
    if (info && Date.now() - (lastPlayedAt.get(info.login) ?? 0) < PLAYING_WINDOW_MS) {
      heldAt.set(info.login, Date.now())
      setAdState(info.login, skipped)
      log(`${who}: no ad-free stream (${why}) — cut the ad break`)
      return text
    }
    log(`${who}: no ad-free stream yet (${why}) — playing the pre-roll so the stream starts`)
    if (passingPreroll.size > 50) passingPreroll.clear()
    passingPreroll.add(prerollKey)
    return serve(url, playlist, 'twitch', playing)
  }

  return {
    rememberTokenRequest(header, body) {
      try {
        const parsed = JSON.parse(body) as unknown
        for (const op of (Array.isArray(parsed) ? parsed : [parsed]) as { operationName?: string; variables?: { login?: string; isLive?: boolean } }[]) {
          if (!op?.operationName?.startsWith('PlaybackAccessToken') || !op.variables?.isLive || !op.variables.login) continue
          const kept: Record<string, string> = {}
          for (const h of FORWARDED_HEADERS) {
            const v = header(h)
            if (v) kept[h] = v
          }
          tokenHeaders.set(op.variables.login.toLowerCase(), kept)
        }
      } catch {
        // not JSON: not a token request
      }
    },
    setTokenHeaders(login, headers) {
      tokenHeaders.set(login.toLowerCase(), headers)
    },
    onMaster(url, master) {
      const login = isUsher(url)?.[1].toLowerCase()
      if (!login) return
      usherUrls.set(login, url)
      const query = new URL(url).searchParams
      for (const k of ['sig', 'token', 'p', 'play_session_id']) query.delete(k)
      usherQuery = query.toString()
      // A new player (the stream opened again): what an earlier player of this channel was doing
      // doesn't apply, or a pre-roll right after coming back would be taken for a mid-roll and cut
      // to nothing, which the player shows as offline.
      lastPlayedAt.delete(login)
      heldAt.delete(login)
      passingPreroll.delete(login)
      setAdState(login, null)
      for (const v of parseMaster(master)) mediaInfo.set(v.url, { login, resolution: v.resolution, frameRate: v.frameRate, codec: v.codec })
      // Get the backup copies ready now, so a pre-roll (which comes with the very first playlist)
      // can be skipped at once instead of waiting on them while the player has nothing to show.
      backupCopies(login).catch(() => {})
    },
    async onMediaPlaylist(url, playlist) {
      if (hasAds(playlist)) return adFreePlaylist(url, playlist)
      passingPreroll.delete(mediaInfo.get(url)?.login ?? url)
      return serve(url, playlist, 'twitch')
    },
    backupMasterUrl,
    prepare(login) {
      return prepare(login.toLowerCase())
    },
    useCopies(login, copies) {
      backups.set(login.toLowerCase(), { copies, at: Date.now() })
    },
    holding(login) {
      // Playlists refresh every ~2 s, so a hold older than this has ended.
      return Date.now() - (heldAt.get(login.toLowerCase()) ?? 0) < 10_000
    }
  }
}
