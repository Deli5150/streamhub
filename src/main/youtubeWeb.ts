import { createHash } from 'node:crypto'
import { browserUserAgent, getJson, sessionFor } from './net'
import { youtubeAccountChannel } from './providers/youtube'
import { loginWindow } from './providers/types'

// YouTube's chat page (a <webview> on the youtube partition) only knows youtube.com's own sign-in,
// not the Google sign-in under Accounts (that one reads subscriptions and sends chat messages through
// YouTube's API). This computer signs youtube.com in by itself: Google ties a website sign-in to the
// device it was made on, so it's never copied from another device (see SYNCED_LOGINS). It has to be
// the same account as YouTube under Accounts; another one is signed back out.

/** Google's sign-in, coming back to youtube.com, which sets its own sign-in cookies. */
const SIGN_IN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=' +
  encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=%2F')

/** A youtube.com or Google page that signs in (the chat page's own "Sign in" goes to these). */
export const isYouTubeSignInUrl = (url: string): boolean => /^https:\/\/(accounts\.google\.com\/|(www\.|m\.)?youtube\.com\/signin)/.test(url)

/** YouTube chat's sign-in on this computer, for Accounts and the chat panel. */
export interface YouTubeChatStatus {
  signedIn: boolean
  /** Why it isn't (signed in as another account than YouTube under Accounts). */
  error?: string
}

let status: YouTubeChatStatus = { signedIn: false }
let watching = false
let onChange: () => void = () => {}

export const youtubeChatStatus = (): YouTubeChatStatus => status

async function cookie(name: string): Promise<string | undefined> {
  const [c] = await sessionFor('youtube').cookies.get({ url: 'https://www.youtube.com', name })
  return c?.value
}

async function hasSignInCookies(): Promise<boolean> {
  const cookies = await sessionFor('youtube').cookies.get({ domain: 'youtube.com' })
  const has = (name: string): boolean => cookies.some((c) => c.name === name)
  return has('LOGIN_INFO') && (has('SAPISID') || has('__Secure-3PAPISID'))
}

/** youtube.com's signed-in API header: a hash of the sign-in cookie, as youtube.com's pages send. */
async function sapisidHash(): Promise<string | undefined> {
  const sapisid = (await cookie('SAPISID')) ?? (await cookie('__Secure-3PAPISID'))
  if (!sapisid) return undefined
  const ts = Math.floor(Date.now() / 1000)
  return `SAPISIDHASH ${ts}_${createHash('sha1').update(`${ts} ${sapisid} https://www.youtube.com`).digest('hex')}`
}

/**
 * The account youtube.com is signed in as on this computer: every channel id and @handle in its
 * account menu (the active account's own among them). Null when it can't be told.
 */
async function webAccount(): Promise<{ ids: Set<string>; handle?: string; name?: string } | null> {
  const auth = await sapisidHash()
  if (!auth) return null
  const res = await getJson<unknown>('youtube', 'https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth, 'X-Origin': 'https://www.youtube.com', Origin: 'https://www.youtube.com' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20251001.00.00', hl: 'en' } } })
  }).catch(() => null)
  if (!res) return null
  return readAccountMenu(res)
}

/** The active account in youtube.com's account menu (exported for tests). */
export function readAccountMenu(res: unknown): { ids: Set<string>; handle?: string; name?: string } | null {
  const ids = new Set<string>()
  let handle: string | undefined
  let name: string | undefined
  const text = (t: unknown): string | undefined => {
    const o = t as { simpleText?: string; runs?: Array<{ text?: string }> } | undefined
    return o?.simpleText ?? o?.runs?.map((r) => r.text ?? '').join('')
  }
  const visit = (node: unknown, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 40) return
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1))
    const o = node as Record<string, unknown>
    if (o.activeAccountHeaderRenderer) {
      const h = o.activeAccountHeaderRenderer as Record<string, unknown>
      handle = text(h.channelHandle) ?? handle
      name = text(h.accountName) ?? name
    }
    if (typeof o.browseId === 'string' && /^UC[\w-]{22}$/.test(o.browseId)) ids.add(o.browseId)
    for (const v of Object.values(o)) visit(v, depth + 1)
  }
  visit(res)
  return ids.size || handle ? { ids, handle, name } : null
}

/**
 * Whether the account youtube.com is signed in as is YouTube's under Accounts: a definite "no" only
 * when both are known and differ (an answer that can't be read doesn't sign anyone out).
 */
async function otherAccount(): Promise<string | null> {
  const [mine, web] = await Promise.all([youtubeAccountChannel().catch(() => null), webAccount()])
  return chatAccountMismatch(mine, web)
}

/** Why youtube.com's account isn't the one under Accounts, or null if it is (or either is unknown). */
export function chatAccountMismatch(
  mine: { id: string; title?: string; handle?: string } | null,
  web: { ids: Set<string>; handle?: string; name?: string } | null
): string | null {
  if (!mine || !web) return null
  const same = web.ids.has(mine.id) || (Boolean(mine.handle) && web.handle?.toLowerCase() === mine.handle!.toLowerCase())
  if (same) return null
  const as = web.handle ?? web.name ?? 'another account'
  const want = mine.handle ?? mine.title ?? 'the account under Accounts'
  return `YouTube chat was signed in as ${as}, not ${want} (YouTube under Accounts). Sign in to chat with ${want}.`
}

/** Checks YouTube chat's sign-in again (after YouTube under Accounts signs in, or syncs). */
export const recheckYouTubeChat = (): Promise<void> => recheck()

async function recheck(): Promise<void> {
  const signedIn = await hasSignInCookies().catch(() => status.signedIn)
  let next: YouTubeChatStatus = { signedIn }
  if (signedIn) {
    const other = await otherAccount().catch(() => null)
    if (other) {
      await clearWebSignIn()
      next = { signedIn: false, error: other }
    }
  } else if (status.error) next = { signedIn: false, error: status.error }
  if (next.signedIn === status.signedIn && next.error === status.error) return
  status = next
  onChange()
}

/** Keeps youtubeChatStatus up to date and calls `changed` when it changes (to publish the new state). */
export function watchYouTubeWeb(changed: () => void): void {
  onChange = changed
  if (watching) return
  watching = true
  void recheck()
  let timer: NodeJS.Timeout | null = null
  sessionFor('youtube').cookies.on('changed', (_e, c) => {
    if (!/youtube\.com$/.test(c.domain ?? '') || !/^(LOGIN_INFO|SAPISID|__Secure-3PAPISID)$/.test(c.name)) return
    // A sign-in sets several at once: check once they've all landed.
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void recheck(), 1500)
  })
}

let running: Promise<YouTubeChatStatus> | null = null

/**
 * Signs YouTube's chat in on this computer (youtube.com, in a sign-in window that presents itself as
 * Chrome: Google refuses sign-ins in windows it takes for an embedded browser), then checks it's the
 * account under Accounts. Resolves with the outcome; closing the window first leaves it signed out.
 */
export function signInYouTubeWeb(): Promise<YouTubeChatStatus> {
  running ??= (async () => {
    // A sign-in to another account is cleared first, so the window asks which account to use.
    status = { signedIn: status.signedIn }
    await loginWindow('youtube', SIGN_IN_URL, hasSignInCookies, browserUserAgent()).catch(() => undefined)
    await recheck()
    return status
  })().finally(() => {
    running = null
  })
  return running
}

async function clearWebSignIn(): Promise<void> {
  const jar = sessionFor('youtube').cookies
  for (const c of await jar.get({})) {
    const host = (c.domain ?? '').replace(/^\./, '')
    if (/(^|\.)(youtube|google)\.com$/.test(host)) await jar.remove(`https://${host}${c.path ?? '/'}`, c.name).catch(() => undefined)
  }
  await jar.flushStore().catch(() => undefined)
}

/** Signs YouTube's chat out on this computer (with YouTube under Accounts). */
export async function signOutYouTubeWeb(): Promise<void> {
  await clearWebSignIn()
  status = { signedIn: false }
  onChange()
}
