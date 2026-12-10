import { useEffect, useMemo, useRef, useState } from 'react'
import type Hls from 'hls.js'
import { setVolume, useVolume } from '../lib/volume'
import type { PlayerDriver } from '../lib/playerControl'
import { PlayerOverlay, type OverlayExtras } from './PlayerOverlay'

/** Native <video> for direct HLS streams (Kick VODs and clips), with resume and progress reporting. */
export function HlsVideo({
  src,
  startAt = 0,
  onProgress,
  onEnded,
  controls = true,
  muted,
  volume,
  sharedVolume = false,
  overlay,
  className = ''
}: {
  src: string
  startAt?: number
  onProgress?(t: number, d: number): void
  onEnded?(): void
  /** The browser's own controls (the PiP window draws its own). */
  controls?: boolean
  /** Sound, for players that set it from outside (Multi-View). */
  muted?: boolean
  volume?: number
  /** Plays at the volume shared by every player, and sets it (lib/volume.ts). Ignored when `volume` is given. */
  sharedVolume?: boolean
  /** StreamHub's own controls instead of the browser's (PlayerOverlay); goes with sharedVolume. */
  overlay?: OverlayExtras
  className?: string
}): React.JSX.Element {
  const shared = sharedVolume && volume === undefined
  const sharedPct = useVolume((s) => s.pct)
  const [ownMuted, setOwnMuted] = useState(false)
  const hlsRef = useRef<Hls | null>(null)
  const ref = useRef<HTMLVideoElement>(null)
  const progressRef = useRef(onProgress)
  progressRef.current = onProgress
  const endedRef = useRef(onEnded)
  endedRef.current = onEnded
  // A player removed while fullscreen (the queue moving on, another video picked) takes its
  // fullscreen along; on Windows the window otherwise stayed fullscreen (see main/fullscreen.ts).
  useEffect(() => () => void window.api.playerClosed(), [])

  useEffect(() => {
    const video = ref.current
    if (!video) return
    let hls: Hls | null = null
    hlsRef.current = null
    let gone = false
    const seek = (): void => {
      if (startAt > 0) video.currentTime = startAt
      video.play().catch(() => {})
    }
    // hls.js first: Chromium's newer built-in HLS support can't play Kick clips (it rejects their
    // byte-range playlists when the UI is served over http, as in dev). Native is the fallback.
    // Loaded on first use, so it isn't part of starting the app.
    void import('hls.js').then(({ default: HlsJs }) => {
      if (gone) return
      if (HlsJs.isSupported()) {
        hls = new HlsJs({ startPosition: startAt > 0 ? startAt : -1 })
        hlsRef.current = hls
        hls.loadSource(src)
        hls.attachMedia(video)
        hls.on(HlsJs.Events.MANIFEST_PARSED, () => video.play().catch(() => {}))
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src
        video.addEventListener('loadedmetadata', seek, { once: true })
      }
    })
    const report = (): void => {
      if (video.duration && Number.isFinite(video.duration)) progressRef.current?.(video.currentTime, video.duration)
    }
    const timer = setInterval(report, 5000)
    const ended = (): void => endedRef.current?.()
    video.addEventListener('pause', report)
    video.addEventListener('ended', ended)
    return () => {
      gone = true
      video.removeEventListener('ended', ended)
      report()
      clearInterval(timer)
      video.removeEventListener('pause', report)
      hls?.destroy()
    }
  }, [src, startAt])

  useEffect(() => {
    const video = ref.current
    if (!video) return
    if (muted !== undefined) video.muted = muted
    else if (shared) video.muted = ownMuted
    const level = shared ? sharedPct / 100 : volume
    if (level !== undefined) video.volume = Math.max(0, Math.min(1, level))
  }, [muted, volume, shared, sharedPct, ownMuted])

  // The volume set with this player's own controls becomes the shared one.
  useEffect(() => {
    const video = ref.current
    if (!video || !shared) return
    const changed = (): void => {
      if (!video.muted) setVolume(video.volume * 100)
    }
    video.addEventListener('volumechange', changed)
    return () => video.removeEventListener('volumechange', changed)
  }, [shared])

  const box = useRef<HTMLDivElement>(null)
  const driver = useMemo<PlayerDriver>(() => videoDriver(ref, hlsRef), [])
  if (!overlay) return <video ref={ref} controls={controls} autoPlay data-hls-src={src} playsInline className={`h-full w-full bg-black ${className}`} />
  return (
    <div ref={box} className={`relative bg-black ${className}`}>
      <video ref={ref} autoPlay data-hls-src={src} playsInline className="h-full w-full" />
      <PlayerOverlay
        driver={driver}
        volume={sharedPct}
        muted={ownMuted}
        onVolume={setVolume}
        onMute={setOwnMuted}
        fullscreenRef={box}
        theater={overlay.theater}
        onTheater={overlay.onTheater}
        onPip={overlay.onPip}
      />
    </div>
  )
}

/** PlayerOverlay's driver for a <video> of ours, with hls.js's quality levels when it plays through it. */
function videoDriver(ref: React.RefObject<HTMLVideoElement | null>, hlsRef: React.RefObject<Hls | null>): PlayerDriver {
  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]
  const range = (v: HTMLVideoElement): { live: boolean; start: number; end: number } => {
    const live = !Number.isFinite(v.duration) || v.duration > 1e7
    const s = v.seekable
    return live ? { live, start: s.length ? s.start(0) : 0, end: s.length ? s.end(s.length - 1) : 0 } : { live, start: 0, end: v.duration || 0 }
  }
  return {
    async state() {
      const v = ref.current
      if (!v || v.readyState === 0) return null
      const { live, start, end } = range(v)
      const hls = hlsRef.current
      const levels = hls?.levels ?? []
      return {
        paused: v.paused,
        live,
        atLive: live && !v.paused && end - v.currentTime < 10,
        canSeek: live ? end - start > 60 : end > 0,
        time: v.currentTime,
        start,
        end,
        // Highest first, as the platforms list them.
        qualities:
          levels.length > 1
            ? [
                { id: 'auto', label: 'Auto' },
                ...levels.map((l, i) => ({ id: String(i), label: l.height ? `${l.height}p` : `${Math.round(l.bitrate / 1000)} kbps` })).reverse()
              ]
            : [],
        quality: hls && levels.length > 1 ? (hls.autoLevelEnabled ? 'auto' : String(hls.currentLevel)) : null,
        rates: live ? [] : RATES,
        rate: v.playbackRate,
        blocked: false,
        captions: null
      }
    },
    async run(cmd, arg) {
      const v = ref.current
      if (!v) return
      const { end } = range(v)
      if (cmd === 'toggle') v.paused ? void v.play().catch(() => {}) : v.pause()
      if (cmd === 'play') void v.play().catch(() => {})
      if (cmd === 'pause') v.pause()
      if (cmd === 'seek') v.currentTime = Number(arg)
      if (cmd === 'live' && end) {
        v.currentTime = end - 1
        void v.play().catch(() => {})
      }
      if (cmd === 'rate') v.playbackRate = Number(arg)
      if (cmd === 'quality' && hlsRef.current) hlsRef.current.currentLevel = arg === 'auto' ? -1 : Number(arg)
    }
  }
}
