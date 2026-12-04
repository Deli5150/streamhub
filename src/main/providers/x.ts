import { channelKey, type Channel, type ChannelAbout, type ChannelPageData, type ChatSendResult, type LiveInfo, type XChatMessage } from '@shared/types'
import { AuthError, browserUserAgent, getJson, mapLimit, request, sessionFor, streamLines } from '../net'
import { store } from '../store'
import { parseFleetline, parseXChat, type FleetVideo } from './parsers'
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

  async getChannelPage() {
    // X keeps past broadcasts as posts on the profile; StreamHub shows the live one only.
    return { streams: [], videos: [], clips: [], cursors: { streams: null, videos: null, clips: null }, hasVideos: false, clipsLabel: null } satisfies ChannelPageData
  },

  async loadMore() {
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
