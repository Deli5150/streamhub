import { BrowserWindow, session } from 'electron'
import { TWITCH_PLAYER_PARTITION } from '@shared/urls'
import { asksAdDecline, createTwitchAdFilter, declineClientAds, isGql, isMediaPlaylist, isUsher } from '@shared/twitchAdFilter'
import { getSettings } from './settings'

// With "Block Twitch ads" on, the Twitch video player runs in its own session whose HTTPS traffic
// passes through the ad filter (shared/twitchAdFilter.ts, which explains how ad breaks are skipped).
// Chat and follows keep using the signed-in Twitch session, which is never touched.

export {
  BACKUP_TYPES,
  accessTokenBody,
  hasAds,
  hasSegments,
  parseMaster,
  pickVariant,
  stitchPlaylist,
  stripTwitchAds,
  type BackupType,
  type Stitch,
  type Variant
} from '@shared/twitchAdFilter'

let installed = false
let filter: ReturnType<typeof createTwitchAdFilter> | null = null

/** Routes the Twitch player session's HTTPS through the ad filter (once). */
export function installTwitchAdFilter(userAgent: string): void {
  if (installed) return
  installed = true
  const ses = session.fromPartition(TWITCH_PLAYER_PARTITION)
  ses.setUserAgent(userAgent)
  // The filter's own requests (backup tokens and copies) skip the filter.
  // Ad breaks show a "skipping ad" badge on the player (WebView.tsx).
  const f = (filter = createTwitchAdFilter(
    (input, init) => ses.fetch(input, { ...init, bypassCustomProtocolHandlers: true }),
    (message) => console.log(`[twitch] ${message}`),
    (login, state) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('twitch-ad', { login, state })
    }
  ))

  ses.protocol.handle('https', async (req) => {
    const blocking = getSettings().blockTwitchAds
    const url = req.url
    let declining = false
    if (blocking && isGql(url) && req.method === 'POST') {
      const body = await req.clone().text()
      f.rememberTokenRequest((h) => req.headers.get(h), body)
      declining = asksAdDecline(body)
    }

    const res = await ses.fetch(req, { bypassCustomProtocolHandlers: true })
    if (!blocking || !res.ok) return res

    // Past broadcasts' ads (and other client-side ads): see declineClientAds.
    if (declining) {
      const text = await res.text()
      const declined = declineClientAds(text)
      if (declined) console.log('[twitch] declined a client-side ad (VOD pre-roll or mid-roll)')
      return replaceBody(res, declined ?? text)
    }

    if (isUsher(url)) {
      const text = await res.text()
      f.onMaster(url, text)
      return replaceBody(res, text)
    }
    if (!isMediaPlaylist(url)) return res
    return replaceBody(res, await f.onMediaPlaylist(url, await res.text()))
  })
}

/** A Twitch player is about to open (see TwitchAdFilter.prepare). */
export function prepareTwitchPlayer(login: string): void {
  if (getSettings().blockTwitchAds) filter?.prepare(login).catch(() => {})
}

/**
 * A Twitch player stopped playing (frozen picture or an error screen) and the renderer wants to
 * reload it. Not while the ad filter is holding it through an ad break on purpose: a reload would
 * only land in the same break.
 */
export function twitchPlayerStalled(login: string, reason: string): boolean {
  if (filter?.holding(login)) return false
  console.log(`[twitch] ${login}: player ${reason} — reloading it`)
  return true
}

/** Same response with a new body (the original length/encoding headers no longer apply). */
function replaceBody(res: Response, body: string): Response {
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return new Response(body, { status: res.status, statusText: res.statusText, headers })
}
