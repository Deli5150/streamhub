import { useEffect, useRef, useState } from 'react'
import { Platform as OS } from 'react-native'
import type * as GoogleCastModule from 'react-native-google-cast'
import { castTarget, type CastTarget } from '@shared/cast'
import { resolveCastMedia as resolveShared, YouTubeCastError, type CastMedia } from '@shared/castMedia'
import type { Platform } from '@shared/types'
import { getJson } from '../desktop/net'
import { connectNative, useConnect } from './connect'

// Casting on Android. The cast button (ui/CastButton) opens StreamHub's TV picker: Apple TV, Roku,
// LG and DLNA TVs through Connect SDK (lib/connect.ts), and Chromecast and Google TV through Google's
// Cast framework, kept as the second way in. Once a TV is connected, whichever player is on screen
// sends its stream there (useCastPlayback) and shows "Playing on <TV>" instead of playing itself.

/** react-native-google-cast, on Android only (it isn't linked into the iPhone app). */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on Android only
export const GoogleCast: typeof GoogleCastModule | null = OS.OS === 'android' ? (require('react-native-google-cast') as typeof GoogleCastModule) : null

export { YouTubeCastError, type CastMedia }

/** The stream link a TV can play for this video. */
export const resolveCastMedia = (t: CastTarget): Promise<CastMedia> => resolveShared(t, getJson)

export interface CastInfo {
  title?: string
  subtitle?: string
  thumbnail?: string
}

export interface CastPlayback {
  /** The TV it's playing on. */
  device: string
  state: 'loading' | 'playing' | 'error'
  error?: string
  /** Set when the video is from YouTube (only the YouTube app can cast it). */
  youtubeId?: string
}

/** Stops casting, whichever way the TV is connected, and plays on the phone again. */
export function stopCasting(): void {
  if (useConnect.getState().connection) {
    useConnect.setState({ connection: null })
    void connectNative?.disconnect().catch(() => undefined)
  }
  void GoogleCast?.default.getSessionManager().endCurrentSession(true)
}

type SendState = Omit<CastPlayback, 'device'> & { for: string }

/** The latest title and start position, read when a video is sent (changes to them don't resend it). */
function useLatest(info: CastInfo, resumeAt: number): React.RefObject<{ info: CastInfo; resumeAt: number }> {
  const ref = useRef({ info, resumeAt })
  useEffect(() => {
    ref.current = { info, resumeAt }
  })
  return ref
}

function sendFailed(e: unknown, url: string): SendState {
  console.log('[cast]', (e as Error).message)
  return { for: url, state: 'error', error: (e as Error).message, youtubeId: e instanceof YouTubeCastError ? e.videoId : undefined }
}

/**
 * While a TV is connected, sends this player's video to it (once per video) and reports how that
 * went; null when nothing is connected, so the player plays on the phone as usual. A TV picked in
 * StreamHub's own list (Connect SDK) comes first; a Google Cast session otherwise.
 */
export function useCastPlayback(platform: Platform, url: string, hls: boolean, resumeAt: number, info: CastInfo = {}): CastPlayback | null {
  const tv = useConnectPlayback(platform, url, hls, resumeAt, info)
  const google = useGoogleCastPlayback(platform, url, hls, resumeAt, info, tv != null)
  return tv ?? google
}

/** Apple TV, Roku, LG and DLNA TVs, through Connect SDK. */
function useConnectPlayback(platform: Platform, url: string, hls: boolean, resumeAt: number, info: CastInfo): CastPlayback | null {
  const connection = useConnect((s) => s.connection)
  const connected = connection?.state === 'connected' ? connection.device : null
  const latest = useLatest(info, resumeAt)
  const [state, setState] = useState<SendState>({ for: '', state: 'loading' })

  useEffect(() => {
    if (!connected || !connectNative) return
    let cancelled = false
    const target = castTarget(platform, url, hls)
    ;(async () => {
      if (!target) throw new Error('This video can’t be cast')
      const media = await resolveCastMedia(target)
      if (cancelled) return
      const { info: i, resumeAt: at } = latest.current
      await connectNative!.play({
        url: media.url,
        contentType: media.contentType,
        title: i.title,
        subtitle: i.subtitle,
        thumbnail: i.thumbnail,
        live: media.live,
        startAt: media.live ? 0 : at
      })
      if (!cancelled) setState({ for: url, state: 'playing' })
    })().catch((e: unknown) => {
      if (!cancelled) setState(sendFailed(e, url))
    })
    return () => {
      cancelled = true
    }
    // The TV is identified by its id; a new connection object for the same TV doesn't resend.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected?.id, platform, url, hls])

  if (!connection) return null
  const device = connection.device.name
  if (!connected) return { device, state: 'loading' }
  return { device, ...(state.for === url ? state : { state: 'loading' }) }
}

/** Chromecast and Google TV, through Google's Cast framework (the second way in). */
function useGoogleCastPlayback(platform: Platform, url: string, hls: boolean, resumeAt: number, info: CastInfo, otherTv: boolean): CastPlayback | null {
  const session = GoogleCast?.useCastSession() ?? null
  const device = GoogleCast?.useCastDevice() ?? null
  const client = otherTv ? null : (session?.client ?? null)
  const latest = useLatest(info, resumeAt)
  const [state, setState] = useState<SendState>({ for: '', state: 'loading' })

  useEffect(() => {
    if (!client) return
    let cancelled = false
    const target = castTarget(platform, url, hls)
    ;(async () => {
      if (!target) throw new Error('This video can’t be cast')
      const media = await resolveCastMedia(target)
      if (cancelled) return
      const { info: i, resumeAt: at } = latest.current
      await client.loadMedia({
        autoplay: true,
        startTime: media.live ? undefined : at || undefined,
        mediaInfo: {
          contentUrl: media.url,
          contentType: media.contentType,
          streamType: media.live ? GoogleCast!.MediaStreamType.LIVE : GoogleCast!.MediaStreamType.BUFFERED,
          metadata: { type: 'movie', title: i.title ?? 'StreamHub', subtitle: i.subtitle, images: i.thumbnail ? [{ url: i.thumbnail }] : undefined }
        }
      })
      if (!cancelled) setState({ for: url, state: 'playing' })
    })().catch((e: unknown) => {
      if (!cancelled) setState(sendFailed(e, url))
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, platform, url, hls])

  if (!client || !device) return null
  return { device: device.friendlyName, ...(state.for === url ? state : { state: 'loading' }) }
}
