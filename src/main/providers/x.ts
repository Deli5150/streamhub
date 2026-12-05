import { channelKey, X_BIRTHDAY_ERROR, type Channel, type ChannelAbout, type ChannelPageData, type ChatSendResult, type LiveInfo, type MediaItem, type XChatMessage, type XPost, type XPostDetail, type XTab } from '@shared/types'
import { AuthError, browserUserAgent, getJson, getText, mapLimit, request, sessionFor, streamLines } from '../net'
import { store } from '../store'
import { parseFleetline, parseXBroadcasts, parseXChat, parseXOperations, parseXPostDetail, parseXTimeline, type FleetVideo, type XOperation } from './parsers'
import { loginWindow, type Provider } from './types'

// X (Twitter) has no free API for any of this, so StreamHub uses the same internal endpoints x.com's
// own pages call, signed in with the session from the sign-in window:
// - who you follow: the followed accounts list (1.1/friends/list), 200 at a time;
// - who's live: the "fleetline", the row of live rings at the top of the home timeline, which lists
//   the live video broadcasts of accounts you follow (title, viewers, thumbnail);
// - the video: a broadcast's HLS link (1.1/live_video_stream/status), played by StreamHub's own
//   player (and handed to a TV as is when casting);
// - chat: x.com's live chat feed (/live-chat, one JSON message per line, held open for new ones) and
//   its sendLiveChat GraphQL call.
// A channel's id is the account's numeric id, which stays the same when its @handle changes.

/** The public bearer token every x.com page uses for its own API calls (it's in x.com's main script). */
const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA'
const API = 'https://x.com/i/api'
/** x.com's sendLiveChat GraphQL query id (from its broadcast page). */
const SEND_CHAT_QUERY = 'igfzSylm2VIW-ooc4Eh7nA'

async function cookie(name: string): Promise<string | undefined> {
  const [c] = await sessionFor('x').cookies.get({ url: 'https://x.com', name })
  return c?.value
}

/** Signed-in API headers: the bearer token, and the anti-forgery token x.com also keeps in a cookie. */
async function headers(): Promise<Record<string, string>> {
  const csrf = await cookie('ct0')
  if (!csrf) throw new AuthError('x: not signed in')
  return {
    Authorization: `Bearer ${BEARER}`,
    'x-csrf-token': csrf,
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'en'
  }
}

async function xApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  return getJson<T>('x', `${API}${path}`, { ...init, headers: { ...(await headers()), ...(init.headers as Record<string, string> | undefined) } })
}

/** An avatar at a useful size (the API hands out 48 px "_normal" ones). */
const bigAvatar = (url: string | undefined): string | undefined => url?.replace(/_normal(\.\w+)$/, '_200x200$1')

interface XUser {
  id_str: string
  name?: string
  screen_name?: string
  profile_image_url_https?: string
  description?: string
}

async function fetchFollows(): Promise<Channel[]> {
  const channels: Channel[] = []
  let cursor = '-1'
  for (let guard = 0; cursor !== '0' && guard < 40; guard++) {
    const page = await xApi<{ users?: XUser[]; next_cursor_str?: string }>(
      `/1.1/friends/list.json?count=200&skip_status=true&include_user_entities=false&cursor=${cursor}`
    )
    for (const u of page.users ?? []) {
      channels.push({ key: channelKey('x', u.id_str), platform: 'x', id: u.id_str, displayName: u.name || u.screen_name || u.id_str, avatarUrl: bigAvatar(u.profile_image_url_https) })
      if (u.screen_name) handles.set(u.id_str, u.screen_name)
      if (u.description) bios.set(u.id_str, u.description)
    }
    cursor = page.next_cursor_str || '0'
  }
  return channels
}

/** @handles and bios by account id, from the follows list (for links and the About section). */
const handles = new Map<string, string>()
const bios = new Map<string, string>()

/** A broadcast's HLS link (stays the same for the whole broadcast, so it's kept). */
const hlsCache = new Map<string, string>()
async function hlsUrl(broadcastId: string): Promise<string | undefined> {
  const hit = hlsCache.get(broadcastId)
  if (hit) return hit
  const shown = await xApi<{ broadcasts?: Record<string, { media_key?: string }> }>(`/1.1/broadcasts/show.json?ids=${broadcastId}&include_events=false`)
  const mediaKey = shown.broadcasts?.[broadcastId]?.media_key
  if (!mediaKey) return undefined
  const status = await xApi<{ source?: { noRedirectPlaybackUrl?: string; location?: string } }>(
    `/1.1/live_video_stream/status/${mediaKey}?client=web&use_syndication_guest_id=false&cookie_set_host=x.com`
  )
  const url = status.source?.noRedirectPlaybackUrl || status.source?.location
  if (url) hlsCache.set(broadcastId, url)
  return url
}

/** A broadcast's replay (an HLS link), when X kept one. */
async function replayUrl(mediaKey: string): Promise<string | undefined> {
  const status = await xApi<{ source?: { noRedirectPlaybackUrl?: string; location?: string } }>(
    `/1.1/live_video_stream/status/${mediaKey}?client=web&use_syndication_guest_id=false&cookie_set_host=x.com`
  )
  return status.source?.noRedirectPlaybackUrl || status.source?.location
}

async function liveInfo(videos: FleetVideo[]): Promise<LiveInfo[]> {
  const live = await mapLimit(videos, 4, async (v): Promise<LiveInfo> => {
    if (v.twitter_username) handles.set(v.twitter_id!, v.twitter_username)
    return {
      key: channelKey('x', v.twitter_id!),
      title: v.status || `${v.user_display_name ?? v.twitter_username ?? 'X'} is live`,
      viewers: v.n_total_watching,
      thumbnail: v.image_url,
      startedAt: v.start,
      streamId: v.id,
      hlsUrl: await hlsUrl(v.id).catch(() => undefined)
    }
  })
  // Gone from the fleetline: forget their links.
  const now = new Set(videos.map((v) => v.id))
  for (const id of hlsCache.keys()) if (!now.has(id)) hlsCache.delete(id)
  return live
}

/** The followed accounts that are live, as channels (a live one followed after the last follows refresh still shows). */
let lastLive: FleetVideo[] = []

export const x: Provider = {
  platform: 'x',
  liveIntervalMs: 60_000,
  isConnected: () => Boolean(store.get('usernames').x),
  username: () => store.get('usernames').x,

  async login() {
    let username: string | undefined
    await loginWindow(
      'x',
      'https://x.com/i/flow/login',
      async () => {
        if (!(await cookie('auth_token')) || !(await cookie('ct0'))) return false
        const me = await xApi<{ users?: Array<{ screen_name?: string }> }>('/1.1/account/multi/list.json').catch(() => null)
        username = me?.users?.[0]?.screen_name ? `@${me.users[0].screen_name}` : 'Signed in'
        return true
      },
      browserUserAgent() || undefined
    )
    store.set('usernames', { ...store.get('usernames'), x: username })
  },

  async logout() {
    const { x: _, ...rest } = store.get('usernames')
    store.set('usernames', rest)
    await sessionFor('x').clearStorageData()
  },

  async getFollows() {
    const follows = await fetchFollows()
    const known = new Set(follows.map((c) => c.id))
    // Someone live that the list doesn't have yet (just followed).
    for (const v of lastLive) {
      if (!known.has(v.twitter_id!)) {
        follows.push({ key: channelKey('x', v.twitter_id!), platform: 'x', id: v.twitter_id!, displayName: v.user_display_name || v.twitter_username || v.twitter_id!, avatarUrl: bigAvatar(v.profile_image_url) })
      }
    }
    return follows
  },

  async getLive() {
    lastLive = parseFleetline(await xApi(`/fleets/v1/fleetline?only_spaces=false`))
    return liveInfo(lastLive)
  },

  async getChannelPage(ch) {
    // Past broadcasts (the profile's Live tab) and videos (its Videos tab) fill the usual Past streams
    // and Videos tabs; posts, replies, reposts and photos are drawn by StreamHub (xTimeline).
    const [streams, videos, bannerUrl] = await Promise.all([pastBroadcasts(ch.id), videoPosts(ch.id), bannerFor(ch.id)])
    return {
      bannerUrl,
      streams: streams.items,
      videos: videos.items,
      clips: [],
      cursors: { streams: streams.cursor, videos: videos.cursor, clips: null },
      hasVideos: true,
      clipsLabel: null
    } satisfies ChannelPageData
  },

  async loadMore(ch, category, cursor) {
    if (category === 'streams') return pastBroadcasts(ch.id, cursor)
    if (category === 'videos') return videoPosts(ch.id, cursor)
    return { items: [], cursor: null }
  },

  async getAbout(ch): Promise<ChannelAbout> {
    const bio = bios.get(ch.id)
    const handle = handles.get(ch.id)
    return {
      kind: 'about',
      text: bio,
      links: handle ? [{ title: `@${handle} on X`, url: `https://x.com/${handle}` }] : [],
      panels: []
    }
  }
}

// ---------- Profile timelines ----------

/** The profile tabs StreamHub reads, by x.com's GraphQL operation names. */
const TIMELINES = {
  posts: 'UserOriginalsTimeline',
  replies: 'UserRepliesTimeline',
  reposts: 'UserRepostsTimeline',
  photos: 'UserPhotoTimeline',
  videos: 'UserVideoTimeline',
  live: 'UserLiveTimeline'
} as const

/** The other GraphQL operations StreamHub uses: an account (for its banner) and a post with its replies. */
const OTHER_OPS = { user: 'UserByRestId', detail: 'TweetDetail' } as const

/**
 * x.com's GraphQL operations, read from its main script: their query ids change with each release
 * of x.com. Read once per run, and again after a call stops working (a new release).
 */
let operations: Promise<Record<string, XOperation>> | null = null
function loadOperations(): Promise<Record<string, XOperation>> {
  operations ??= (async () => {
    const home = await getText('x', 'https://x.com/home', { headers: { 'User-Agent': browserUserAgent() } })
    const main = home.match(/https:\/\/abs\.twimg\.com\/responsive-web\/client-web[\w-]*\/main\.[\w]+\.js/)?.[0]
    if (!main) throw new Error("x: couldn't find x.com's main script")
    const found = parseXOperations(await getText('x', main), [...Object.values(TIMELINES), ...Object.values(OTHER_OPS)])
    if (!Object.keys(found).length) throw new Error("x: x.com's main script has no profile timelines")
    return found
  })()
  operations.catch(() => (operations = null))
  return operations
}

/** A page of a profile timeline: the raw GraphQL answer. */
/** A GraphQL query by operation name (x.com's current query id, all its feature flags on). */
async function graphql<T>(name: string, variables: Record<string, unknown>, retried = false): Promise<T> {
  const op = (await loadOperations())[name]
  if (!op) throw new Error(`x: ${name} isn't available`)
  const on = (keys: string[]): string => encodeURIComponent(JSON.stringify(Object.fromEntries(keys.map((k) => [k, true]))))
  let res: T
  try {
    res = await xApi<T>(`/graphql/${op.queryId}/${name}?variables=${encodeURIComponent(JSON.stringify(variables))}&features=${on(op.features)}&fieldToggles=${on(op.fieldToggles)}`)
  } catch (e) {
    const message = (e as Error).message
    if (/HTTP 429/.test(message)) throw new Error('X is limiting how often StreamHub can read profiles. Try again in a few minutes.')
    if (/HTTP 409/.test(message)) throw new Error(X_BIRTHDAY_ERROR)
    // An old query id (x.com updated while StreamHub ran): read the new ones and try once more.
    if (retried || e instanceof AuthError || !/HTTP (400|404)/.test(message)) throw e
    operations = null
    return graphql<T>(name, variables, true)
  }
  if (needsBirthday((res as { errors?: XError[] }).errors)) throw new Error(X_BIRTHDAY_ERROR)
  return res
}

interface XError {
  code?: number
  message?: string
  extensions?: { code?: number }
}

/** X's error 409 ("BirthdateRequired"): the signed-in account has no birthday, so X holds content back. */
const needsBirthday = (errors: XError[] | undefined): boolean =>
  Boolean(errors?.some((e) => e.code === 409 || e.extensions?.code === 409 || /birth ?date|birthday/i.test(e.message ?? '')))

/** A page of a profile timeline: the raw GraphQL answer. */
async function timeline(name: (typeof TIMELINES)[keyof typeof TIMELINES], userId: string, cursor?: string): Promise<unknown> {
  const res = await graphql<{ data?: { user?: { result?: { timeline?: unknown } } }; errors?: Array<{ message?: string }> }>(name, {
    userId,
    count: 20,
    includePromotedContent: false,
    withVoice: true,
    ...(cursor ? { cursor } : {})
  })
  // An answer without the timeline (X refused, or the account is protected or suspended) is an error,
  // never a profile with nothing on it.
  if (!res.data?.user?.result?.timeline) throw new Error(res.errors?.[0]?.message || "X didn't return this profile")
  return res
}

/** An account's banner (the wide image across the top of its profile) and how many posts it has, kept for the run. */
const profiles = new Map<string, Promise<{ banner?: string; posts?: number }>>()
function profileFor(userId: string): Promise<{ banner?: string; posts?: number }> {
  let hit = profiles.get(userId)
  if (!hit) {
    hit = graphql<{ data?: { user?: { result?: { banner?: { image_url?: string }; legacy?: { profile_banner_url?: string; statuses_count?: number } } } } }>(OTHER_OPS.user, {
      userId,
      withSafetyModeUserFields: true
    })
      .then((r) => {
        const user = r.data?.user?.result
        const url = user?.banner?.image_url || user?.legacy?.profile_banner_url
        return { banner: url ? `${url}/1500x500` : undefined, posts: user?.legacy?.statuses_count }
      })
      .catch(() => {
        profiles.delete(userId)
        return {}
      })
    profiles.set(userId, hit)
  }
  return hit
}
const bannerFor = (userId: string): Promise<string | undefined> => profileFor(userId).then((p) => p.banner)

/**
 * A post with its replies, as x.com's post page shows it: the posts it answers (oldest first), the
 * post, then the replies (each conversation's posts share a `thread`). `cursor`: more replies.
 */
export async function xPostDetail(id: string, cursor?: string): Promise<XPostDetail> {
  const res = await graphql<unknown>(OTHER_OPS.detail, {
    focalTweetId: id,
    with_rux_injections: false,
    includePromotedContent: false,
    withCommunity: true,
    withQuickPromoteEligibilityTweetFields: false,
    withBirdwatchNotes: false,
    withVoice: true,
    ...(cursor ? { cursor, referrer: 'tweet' } : {})
  })
  return parseXPostDetail(res, id)
}

const ago = (iso?: string): string | undefined => {
  if (!iso) return undefined
  const s = (Date.now() - Date.parse(iso)) / 1000
  const [n, unit] = s < 3600 ? [s / 60, 'minute'] : s < 86400 ? [s / 3600, 'hour'] : s < 86400 * 30 ? [s / 86400, 'day'] : s < 86400 * 365 ? [s / (86400 * 30), 'month'] : [s / (86400 * 365), 'year']
  const k = Math.max(1, Math.floor(n))
  return `${k} ${unit}${k === 1 ? '' : 's'} ago`
}
const views = (n?: number): string | undefined => (n === undefined ? undefined : `${n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n} views`)
const duration = (ms?: number): string | undefined => {
  if (!ms) return undefined
  const t = Math.round(ms / 1000)
  const [h, m, s] = [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60]
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

/** Past broadcasts with a replay, as videos to play (the replay's HLS link). */
async function pastBroadcasts(userId: string, cursor?: string): Promise<{ items: MediaItem[]; cursor: string | null }> {
  const page = parseXBroadcasts(await timeline(TIMELINES.live, userId, cursor))
  const ended = page.broadcasts.filter((b) => b.state !== 'RUNNING' && b.mediaKey)
  const items = await mapLimit(ended, 6, async (b): Promise<MediaItem | null> => {
    const hls = await replayUrl(b.mediaKey!).catch(() => undefined)
    return hls
      ? { id: b.broadcastId, kind: 'vod', title: b.title, thumbnail: b.thumbnail, publishedAt: b.createdAt, publishedText: ago(b.createdAt), viewCountText: views(b.views), hlsUrl: hls }
      : null
  })
  return { items: items.filter((m): m is MediaItem => Boolean(m)), cursor: page.cursor }
}

/** The profile's videos (its Videos tab), each played from its MP4. */
async function videoPosts(userId: string, cursor?: string): Promise<{ items: MediaItem[]; cursor: string | null }> {
  const page = parseXTimeline(await timeline(TIMELINES.videos, userId, cursor))
  const items = page.posts.flatMap((p): MediaItem[] => {
    const v = p.media.find((m) => m.type === 'video' && m.videoUrl)
    return v ? [{ id: p.id, kind: 'video', title: p.text || 'Video', thumbnail: v.url, durationText: duration(v.durationMs), publishedAt: p.createdAt, publishedText: ago(p.createdAt), viewCountText: views(p.counts.views), playUrl: v.videoUrl }] : []
  })
  return { items, cursor: page.cursor }
}

/** A page of a profile's posts, replies, reposts or photos. */
export async function xTimeline(userId: string, tab: XTab, cursor?: string): Promise<{ posts: XPost[]; cursor: string | null }> {
  const page = parseXTimeline(await timeline(TIMELINES[tab], userId, cursor), { threads: tab === 'replies' })
  if (!cursor && tab === 'posts' && !page.posts.length && (await withheld(userId))) throw new Error(X_BIRTHDAY_ERROR)
  return page
}

/**
 * Whether X is holding back an account's posts: its first pages of posts, replies and reposts are all
 * empty though its profile counts posts. X does this, without an error, when the signed-in account
 * has no birthday. (An account with only replies or reposts has them in those tabs.)
 */
async function withheld(userId: string): Promise<boolean> {
  if (!((await profileFor(userId)).posts ?? 0)) return false
  const [replies, reposts] = await Promise.all(
    (['replies', 'reposts'] as const).map((t) => timeline(TIMELINES[t], userId).then((r) => parseXTimeline(r, { threads: t === 'replies' }).posts.length, () => 1))
  )
  return replies === 0 && reposts === 0
}

/** The @handle of a followed account, when known (for links to its profile). */
export const xHandle = (id: string): string | undefined => handles.get(id)

// ---------- Chat ----------

/** One random session id per run, as x.com's page uses for its chat feed. */
const chatSession = Math.floor(Math.random() * 2 ** 32)

/**
 * The chat messages after `cursor` (the last message's id; none for the recent backlog). The feed is
 * held open for new messages, so it's read for `waitMs` and then let go; call again with the new
 * cursor for more.
 */
export async function xChatMessages(broadcastId: string, cursor: string | undefined, waitMs = 2500): Promise<{ messages: XChatMessage[]; cursor: string | undefined }> {
  const url = `${API}/live-chat?broadcastId=${encodeURIComponent(broadcastId)}&sessionId=${chatSession}${cursor ? `&cursor=${cursor}` : ''}`
  const lines = await streamLines('x', url, { headers: await headers() }, waitMs)
  const messages = parseXChat(lines).filter((m) => !cursor || BigInt(m.id) > BigInt(cursor))
  return { messages, cursor: messages.at(-1)?.id ?? cursor }
}

export async function sendXChat(broadcastId: string, text: string): Promise<ChatSendResult> {
  if (!x.isConnected()) return { ok: false, error: 'Sign in to X to chat', reconnect: true }
  const res = await request('x', `${API}/graphql/${SEND_CHAT_QUERY}/sendLiveChatMutation`, {
    method: 'POST',
    headers: { ...(await headers()), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      variables: { input: { broadcast_id: broadcastId, chat_type: 1, message: text, session_id: chatSession } },
      queryId: SEND_CHAT_QUERY
    })
  })
  const body = (await res.json().catch(() => ({}))) as { errors?: Array<{ message?: string }> }
  const error = body.errors?.[0]?.message
  if (error) return { ok: false, error: /not ?found/i.test(error) ? 'This broadcast has ended' : error.replace(/^\w+: /, '') }
  return { ok: true }
}
