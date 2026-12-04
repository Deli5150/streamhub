import { channelKey, type Channel, type ChannelAbout, type ChannelPageData, type LiveInfo, type MediaItem } from '@shared/types'
import { rumbleEmbedId } from '@shared/urls'
import { AuthError, getJson, getText, mapLimit, sessionFor } from '../net'
import { store } from '../store'
import { parseRumbleDescription, parseRumbleFollowedChannels, parseRumbleFollowing, parseRumbleGrid, parseRumbleMenu, parseRumbleVideoPage, type RumbleFollowingItem, type RumbleMenuChannel } from './parsers'
import { loginWindow, type Provider } from './types'

// Rumble has no public API. Its navigation menu lists followed channels with live state, signed in:
// since late 2026 the menu is drawn in the browser from Rumble's following API (read here first);
// before, every page rendered it (still read as a fallback).

/** Items per page of a Rumble channel's /livestreams and /videos grids. */
const GRID_PAGE_SIZE = 25

const MENU_PAGES = ['https://rumble.com/subscriptions', 'https://rumble.com/browse', 'https://rumble.com/']

/** Most the following API returns at once (it turns larger limits down). */
const FOLLOWING_PAGE = 50

async function fetchFollowing(): Promise<RumbleMenuChannel[]> {
  const out: RumbleMenuChannel[] = []
  const seen = new Set<string>()
  for (let offset = 0, guard = 0; guard < 40; guard++) {
    const res = await getJson<{ data?: { items?: RumbleFollowingItem[]; has_more?: boolean } }>(
      'rumble',
      `https://rumble.com/-api/user/following-latest?limit=${FOLLOWING_PAGE}&offset=${offset}`
    )
    const items = parseRumbleFollowing(res).filter((c) => c.id && !seen.has(c.id))
    for (const c of items) seen.add(c.id!)
    out.push(...items)
    // Stop when it's said all, or a page brings nothing new (it doesn't take an offset today).
    if (!res.data?.has_more || items.length === 0) break
    offset += res.data?.items?.length ?? 0
  }
  return out
}

/**
 * Followed channels with live state: the following API (live state, but only the 50 with the latest
 * activity, which the live ones are among) and the Followed Channels page (all of them).
 */
async function fetchFollowed(): Promise<RumbleMenuChannel[] | null> {
  const [api, page] = await Promise.allSettled([
    fetchFollowing(),
    getText('rumble', 'https://rumble.com/followed-channels').then(parseRumbleFollowedChannels)
  ])
  // Signed out: say so (the menu would just come back empty).
  for (const r of [api, page]) if (r.status === 'rejected' && r.reason instanceof AuthError) throw r.reason
  const byId = new Map<string, RumbleMenuChannel>()
  for (const c of page.status === 'fulfilled' ? page.value : []) byId.set(c.id!, c)
  for (const c of api.status === 'fulfilled' ? api.value : []) byId.set(c.id!, { ...byId.get(c.id!), ...c })
  if (api.status === 'rejected') console.warn('[rumble] following API:', (api.reason as Error).message)
  if (page.status === 'rejected') console.warn('[rumble] followed channels page:', (page.reason as Error).message)
  // Neither could be read: null, so the old menu is tried (an empty list would read as "follows nobody").
  if (api.status === 'rejected' && page.status === 'rejected') return null
  return [...byId.values()]
}

async function fetchMenu(): Promise<RumbleMenuChannel[]> {
  const followed = await fetchFollowed()
  if (followed) return followed
  // The menu as pages rendered it before late 2026. Its styles name main-menu-item-channel on every
  // page now, so only a menu with channels in it counts; otherwise it's an error, not "follows nobody".
  let lastErr: unknown
  for (const url of MENU_PAGES) {
    try {
      const menu = parseRumbleMenu(await getText('rumble', url))
      if (menu.length) return menu
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr ?? new Error('rumble: could not read following list')
}

/** Live menu entries link to the stream, not the channel — resolve once per stream and cache. */
const videoCache = new Map<string, ReturnType<typeof parseRumbleVideoPage>>()
async function videoInfo(path: string): Promise<ReturnType<typeof parseRumbleVideoPage>> {
  const hit = videoCache.get(path)
  if (hit) return hit
  const info = parseRumbleVideoPage(await getText('rumble', `https://rumble.com${path}`))
  videoCache.set(path, info)
  return info
}

/**
 * Signed in: Rumble's following API answers (it says 401 signed out). Rumble's sign-in moved to
 * auth.rumble.com in late 2026, and its cookies may not be the ones the old one set, so the session
 * cookie check is only the quick first answer.
 */
async function hasSessionCookie(): Promise<boolean> {
  const cookies = await sessionFor('rumble').cookies.get({ domain: 'rumble.com' })
  if (cookies.some((c) => c.name === 'u_s' || c.name === 'a_s' || /sess/i.test(c.name))) return true
  return getJson('rumble', `https://rumble.com/-api/user/following-latest?limit=1`).then(
    () => true,
    () => false
  )
}

// A follows sync is immediately followed by a live poll; share one read between them.
let recent: { at: number; result: Promise<{ channels: Channel[]; live: LiveInfo[] }> } | null = null
function resolveMenu(): Promise<{ channels: Channel[]; live: LiveInfo[] }> {
  if (recent && Date.now() - recent.at < 10_000) return recent.result
  const result = resolveMenuUncached()
  recent = { at: Date.now(), result }
  result.catch(() => (recent = null))
  return result
}

async function resolveMenuUncached(): Promise<{ channels: Channel[]; live: LiveInfo[] }> {
  const entries = await fetchMenu()
  const channels: Channel[] = []
  const live: LiveInfo[] = []
  await mapLimit(entries, 4, async (e) => {
    let id = e.id
    let info: Awaited<ReturnType<typeof videoInfo>> | undefined
    if (e.live) {
      info = await videoInfo(e.live.videoPath).catch(() => undefined)
      id ??= info?.channelId
    }
    if (!id) return
    const key = channelKey('rumble', id)
    channels.push({ key, platform: 'rumble', id, displayName: e.displayName, avatarUrl: e.avatarUrl })
    if (e.live && info?.numericId) {
      live.push({
        key,
        title: info.title || e.displayName,
        viewers: e.live.viewers,
        thumbnail: info.thumbnail,
        streamId: rumbleEmbedId(info.numericId),
        chatId: info.numericId,
        pageUrl: new URL(e.live.videoPath, 'https://rumble.com').href
      })
    }
  })
  return { channels, live }
}

export const rumble: Provider = {
  platform: 'rumble',
  liveIntervalMs: 2 * 60_000,
  isConnected: () => Boolean(store.get('usernames').rumble),
  username: () => store.get('usernames').rumble,

  async login() {
    await loginWindow('rumble', 'https://rumble.com/login.php', hasSessionCookie)
    store.set('usernames', { ...store.get('usernames'), rumble: 'Signed in' })
  },

  async logout() {
    const { rumble: _, ...rest } = store.get('usernames')
    store.set('usernames', rest)
    await sessionFor('rumble').clearStorageData()
  },

  async getFollows() {
    return (await resolveMenu()).channels
  },

  async getLive() {
    return (await resolveMenu()).live
  },

  async getChannelPage(ch) {
    // Past streams and uploads live on separate tabs, each paged with ?page=N.
    const [streams, videos] = await Promise.all([readGrid(ch, 'streams', 1), readGrid(ch, 'videos', 1)])
    return {
      streams: streams.items,
      videos: videos.items,
      clips: [],
      cursors: { streams: streams.cursor, videos: videos.cursor, clips: null },
      hasVideos: true,
      clipsLabel: null
    } satisfies ChannelPageData
  },

  async loadMore(ch, category, cursor) {
    if (category === 'clips') return { items: [], cursor: null }
    return readGrid(ch, category, Math.max(2, Number(cursor) || 2))
  },

  async getAbout(_ch, live): Promise<ChannelAbout> {
    if (!live?.pageUrl) return { kind: 'description', links: [], panels: [] }
    return parseRumbleDescription(await getText('rumble', live.pageUrl))
  }
}

/** One page of a channel's /livestreams (past streams) or /videos (uploads) grid. */
async function readGrid(ch: Channel, category: 'streams' | 'videos', page: number): Promise<{ items: MediaItem[]; cursor: string | null }> {
  const tab = category === 'streams' ? 'livestreams' : 'videos'
  const html = await getText('rumble', `https://rumble.com/${ch.id}/${tab}${page > 1 ? `?page=${page}` : ''}`).catch(() => '')
  const grid = parseRumbleGrid(html)
  const items = category === 'streams' ? grid.streams : grid.videos
  return { items, cursor: grid.count >= GRID_PAGE_SIZE ? String(page + 1) : null }
}
