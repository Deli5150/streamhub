import { useEffect, useMemo, useRef, useState } from 'react'
import { PictureInPicture2Icon, ShieldCheckIcon } from 'lucide-react'
import type { Platform } from '@shared/types'
import { partitionFor } from '@shared/urls'
import { useUi } from '../store'
import { setVolume, useVolume } from '../lib/volume'
import { NATIVE_CONTROLS_CSS, controlScript, type PlayerDriver, type PlayerState } from '../lib/playerControl'
import { PlayerOverlay, type OverlayExtras } from './PlayerOverlay'

interface WebviewElement extends HTMLElement {
  setAudioMuted(muted: boolean): void
  executeJavaScript(code: string): Promise<unknown>
  insertCSS(css: string): Promise<string>
  reload(): void
  sendInputEvent(event: { type: 'mouseDown' | 'mouseUp' | 'mouseLeave'; x: number; y: number; button?: 'left'; clickCount?: number }): void
}

/** A loaded page, for running scripts in it. */
export interface PageHandle {
  run(code: string): Promise<unknown>
}

interface Props {
  platform: Platform
  src: string
  muted?: boolean
  /**
   * 0–1. Multi-view's mixer level, kept in sync both ways with the page's own player: changes here
   * move the player's slider (and mute), and changes made in the player come back via onVolumeChange.
   */
  volume?: number
  onVolumeChange?(volume: number, muted: boolean): void
  /** VODs: seek here once the video has loaded, then report progress every few seconds. */
  resumeAt?: number
  onProgress?(t: number, d: number): void
  /** VODs: the video played to the end (e.g. to advance a playlist). */
  onEnded?(): void
  /** Jump to `to` seconds (a new object each time, e.g. from a chapter list). */
  seek?: { to: number }
  /** Styles added to the page each time it loads (e.g. Big Picture hides chat's message box). */
  css?: string
  /**
   * A video player that plays at the volume shared by every player (lib/volume.ts) and sets it when
   * the volume is changed in the player. Ignored when `volume` is given (Multi-View's mixer).
   */
  sharedVolume?: boolean
  /**
   * StreamHub's own controls over the video instead of the platform's (PlayerOverlay), with the
   * buttons the page around it wants. Goes with sharedVolume.
   */
  controls?: OverlayExtras
  /** Set once the page has loaded: runs a script in it (e.g. the chat box's channel-points button). */
  pageRef?: React.MutableRefObject<PageHandle | null>
  className?: string
}

const PAUSE_VIDEOS = `document.querySelectorAll('video').forEach((v) => v.pause())`
const PLAY_VIDEOS = `document.querySelectorAll('video').forEach((v) => v.play().catch(() => {}))`

/** Embedded platform page, sharing the platform's signed-in session with the main process. */
export function WebView({
  platform,
  src,
  muted = false,
  volume: mixerVolume,
  onVolumeChange,
  sharedVolume = false,
  controls,
  resumeAt,
  onProgress,
  onEnded,
  seek,
  css,
  pageRef,
  className
}: Props): React.JSX.Element {
  const ref = useRef<WebviewElement>(null)
  const [ready, setReady] = useState(false)
  // While this stream plays in picture-in-picture, the in-app copy is grayed out and silent.
  const inPip = useUi((s) => s.pip === src)
  const partition = partitionFor(platform, src, useUi((s) => s.app?.settings.blockTwitchAds ?? true))
  const wasInPip = useRef(false)
  const progressRef = useRef(onProgress)
  progressRef.current = onProgress
  const endedRef = useRef(onEnded)
  endedRef.current = onEnded
  // The shared volume: set in the player, and taken from the last one set anywhere. Muting stays this
  // player's own.
  const shared = sharedVolume && mixerVolume === undefined
  const sharedPct = useVolume((s) => s.pct)
  const [ownMuted, setOwnMuted] = useState(false)
  const volume = shared ? sharedPct / 100 : mixerVolume
  const playerMuted = shared ? ownMuted : muted
  const volumeChangeRef = useRef(onVolumeChange)
  volumeChangeRef.current = shared
    ? (v: number, m: boolean): void => {
        setOwnMuted(m)
        if (!m) setVolume(v * 100)
      }
    : onVolumeChange
  // A player removed while fullscreen (the queue moving on, another video picked) takes its
  // fullscreen along; on Windows the window otherwise stayed fullscreen (see main/fullscreen.ts).
  useEffect(() => () => void window.api.playerClosed(), [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onReady = (): void => setReady(true)
    el.addEventListener('dom-ready', onReady)
    return () => el.removeEventListener('dom-ready', onReady)
  }, [])

  useEffect(() => {
    if (!pageRef) return
    const el = ref.current
    pageRef.current = ready && el ? { run: (code) => el.executeJavaScript(code).catch(() => null) } : null
    return () => {
      pageRef.current = null
    }
  }, [ready, pageRef])

  // With StreamHub's controls, the platform player's own are hidden.
  const pageCss = [css, controls ? NATIVE_CONTROLS_CSS[platform] : undefined].filter(Boolean).join('\n')
  useEffect(() => {
    const el = ref.current
    if (!el || !pageCss) return
    const add = (): void => void el.insertCSS(pageCss).catch(() => {})
    if (ready) add()
    el.addEventListener('dom-ready', add)
    return () => el.removeEventListener('dom-ready', add)
  }, [pageCss, ready])

  const box = useRef<HTMLDivElement>(null)
  const driver = useMemo<PlayerDriver>(
    () => ({
      state: async () => ((await ref.current?.executeJavaScript(controlScript())) as PlayerState | null) ?? null,
      run: async (cmd, arg) => void (await ref.current?.executeJavaScript(controlScript(cmd, arg)))
    }),
    []
  )

  // Live Twitch: the ad filter gets ad-free copies of the stream ready before the player asks for its
  // own (an ad-free copy asked for after it tends to come with the same pre-roll), and says when an
  // ad break is on, for the badge. The badge never outlasts 3 minutes, in case word of the end is lost.
  const twitchLogin = platform === 'twitch' ? src.match(/^https:\/\/player\.twitch\.tv\/\?channel=([^&]+)/)?.[1].toLowerCase() : undefined
  const [adState, setAdState] = useState<'skipped' | 'playing' | null>(null)
  useEffect(() => {
    setAdState(null)
    if (!twitchLogin) return
    window.api.twitchPrepare(twitchLogin)
    return window.api.onTwitchAd((e) => {
      if (e.login === twitchLogin) setAdState(e.state)
    })
  }, [twitchLogin, partition])
  useEffect(() => {
    if (!adState) return
    const t = setTimeout(() => setAdState(null), 180_000)
    return () => clearTimeout(t)
  }, [adState])

  useEffect(() => {
    if (ready) ref.current?.setAudioMuted(muted || inPip)
  }, [ready, muted, inPip])

  useEffect(() => {
    if (!ready) return
    const el = ref.current
    if (inPip) {
      wasInPip.current = true
      // Players may resume themselves (e.g. after buffering), so keep them paused while PiP is open.
      const pause = (): void => void el?.executeJavaScript(PAUSE_VIDEOS).catch(() => {})
      pause()
      const timer = setInterval(pause, 1000)
      return () => clearInterval(timer)
    }
    if (wasInPip.current) {
      wasInPip.current = false
      el?.executeJavaScript(PLAY_VIDEOS).catch(() => {})
    }
  }, [ready, inPip])

  // Live Twitch: the player sometimes freezes for good or stops at an error screen ("The browser
  // encountered an error while loading video") and only a reload brings it back (#17, #18). Checked
  // every 5 seconds: an error screen, or a playing video whose time hasn't moved for 20 seconds,
  // reloads the page — unless the ad filter is holding it through an ad break, or it's paused. So
  // does the player's "is offline" screen while StreamHub knows the channel is live (up to 3 reloads
  // in a row, in case the channel has just ended).
  const twitchLive = platform === 'twitch' && src.match(/^https:\/\/player\.twitch\.tv\/\?channel=([^&]+)/)?.[1]
  const liveKeys = useUi((s) => s.app?.live)
  const twitchIsLive = useRef(false)
  twitchIsLive.current = Boolean(twitchLive && liveKeys?.[`twitch:${twitchLive.toLowerCase()}`])
  useEffect(() => {
    if (!ready || !twitchLive || inPip) return
    const el = ref.current
    let lastReload = 0
    let offlineReloads = 0
    const timer = setInterval(async () => {
      const r = (await el
        ?.executeJavaScript(
          `(() => {
            if (document.querySelector('.offline-embeds, .channel-status-info--offline')) return 'showed offline'
            const gate = document.querySelector('[data-a-target="player-overlay-content-gate"], .content-overlay-gate')
            if (gate && /error/i.test(gate.textContent || '')) return 'showed an error'
            const v = document.querySelector('video')
            if (!v || v.paused || v.ended) { window.__shStall = null; return null }
            const s = window.__shStall
            if (!s || s.t !== v.currentTime) { window.__shStall = { t: v.currentTime, at: Date.now() }; return s ? 'playing' : null }
            return Date.now() - s.at > 20000 ? 'froze' : null
          })()`
        )
        .catch(() => null)) as string | null
      if (r === 'playing') offlineReloads = 0
      if (!r || r === 'playing' || Date.now() - lastReload < 30_000) return
      if (r === 'showed offline') {
        if (!twitchIsLive.current || offlineReloads >= 3) return
        offlineReloads++
      }
      if (!(await window.api.twitchStalled(twitchLive, r))) return
      lastReload = Date.now()
      ref.current?.reload()
    }, 5000)
    return () => clearInterval(timer)
  }, [ready, twitchLive, inPip])

  // Live YouTube (the player's own getVideoData().isLive): the player sometimes stops on its own (frozen picture, an error screen, the stream
  // dropping into "ended", or YouTube's "Video paused. Continue watching?"). Checked every 5 seconds:
  // the prompt is answered, and a live player that froze for 20 seconds, errored or ended reloads.
  // A stream you paused stays paused, and reloads stop after 3 in a row that don't get it moving
  // (the stream really ended, or YouTube won't play it).
  const youtubeEmbed = platform === 'youtube' && /^https:\/\/www\.youtube\.com\/embed\//.test(src)
  useEffect(() => {
    if (!ready || !youtubeEmbed || inPip) return
    const el = ref.current
    let lastReload = 0
    let failedReloads = 0
    const timer = setInterval(async () => {
      const r = (await el
        ?.executeJavaScript(
          `(() => {
            const p = document.querySelector('.html5-video-player')
            const live = p && ((typeof p.getVideoData === 'function' && p.getVideoData()?.isLive) || p.classList.contains('ytp-livebadge-color'))
            if (!live) return null
            const v = document.querySelector('video')
            const prompt = [...document.querySelectorAll('yt-confirm-dialog-renderer, .ytp-confirm-dialog, tp-yt-paper-dialog, [role="dialog"]')]
              .find((d) => d.offsetParent !== null && /continue watching|still watching/i.test(d.textContent || ''))
            if (prompt) {
              const yes = [...prompt.querySelectorAll('button, [role="button"]')].find((b) => /^(yes|continue)/i.test((b.textContent || '').trim()))
              ;(yes || prompt.querySelector('button'))?.click()
              v?.play().catch(() => {})
              window.__shStall = null
              return 'continued'
            }
            const error = document.querySelector('.ytp-error')
            if (error && error.offsetParent !== null) return 'showed an error'
            if (p.classList.contains('ended-mode') || v?.ended) return 'ended'
            if (!v || v.paused) { window.__shStall = null; return null }
            const s = window.__shStall
            if (!s || s.t !== v.currentTime) { window.__shStall = { t: v.currentTime, at: Date.now() }; return s ? 'playing' : null }
            return Date.now() - s.at > 20000 ? 'froze' : null
          })()`
        )
        .catch(() => null)) as string | null
      if (r === 'playing') failedReloads = 0
      if (!r || r === 'playing' || r === 'continued') return
      if (Date.now() - lastReload < 30_000 || failedReloads >= 3) return
      console.log(`[youtube] live player ${r}; reloading it`)
      lastReload = Date.now()
      failedReloads++
      ref.current?.reload()
    }, 5000)
    return () => clearInterval(timer)
  }, [ready, youtubeEmbed, inPip])

  // VOD playback: once the main video has metadata, seek to the resume point and make sure it's
  // playing (leaving mute to the player: unmuting Twitch's VOD/clip player from a script stalls it); after that, report progress every 5 seconds. Some embeds (Rumble) only start
  // from a click on their play overlay, so if nothing has started after a few seconds we click the
  // middle of the player (a real input event, which counts as a user gesture).
  useEffect(() => {
    if (!ready || (resumeAt === undefined && !progressRef.current && !endedRef.current)) return
    const el = ref.current
    let started = false
    let ticks = 0
    let clicks = 0
    let ended = false
    const tick = async (): Promise<void> => {
      ticks++
      const start = started
        ? ''
        : `if (${resumeAt ?? 0} > 0 && v.currentTime < ${resumeAt ?? 0} - 5) v.currentTime = ${resumeAt ?? 0}; if (v.paused) v.play().catch(() => {});`
      // The main video is the longest one with a known length (pages can also hold ads and previews).
      // The end is caught by a hook on that video, checked every second: players often swap in
      // recommendations or loop (shorts) right after the end, so a slower look could miss it. It
      // counts as ended at the "ended" event, within a moment of the end, or when a loop wraps around.
      const r = (await el
        ?.executeJavaScript(
          `(() => { if (window.__shEnded) return 'ended'
            const vs = [...document.querySelectorAll('video')]; const v = vs.filter((x) => x.duration > 0 && Number.isFinite(x.duration)).sort((a, b) => b.duration - a.duration)[0];
            if (!v || v.duration < 60 && vs.some((x) => x.readyState === 0 && x.currentSrc)) return vs.some((x) => !x.paused) ? null : 'idle';
            if (!v.__shEndHook) {
              v.__shEndHook = true
              let last = 0
              const mark = () => { if (v.duration > 0 && Number.isFinite(v.duration)) window.__shEnded = true }
              v.addEventListener('ended', mark)
              v.addEventListener('timeupdate', () => {
                const t = v.currentTime, d = v.duration
                if (d > 30 && d - t < 0.75 && !v.paused) mark()
                else if (v.loop && last > d - 1.5 && t < last - 1) mark()
                last = t
              })
            }
            ${start} return [v.currentTime, v.duration, v.ended] })()`
        )
        .catch(() => null)) as [number, number, boolean] | 'idle' | 'ended' | null
      if (r === 'ended') {
        if (!ended) {
          ended = true
          endedRef.current?.()
        }
        return
      }
      if (r === 'idle') {
        // Only to get it going: later on, an ad between parts of a YouTube video also looks idle, and a
        // click there paused or skipped the video and left the player thinking the mouse sat over it.
        if (!started && ticks >= 3 && clicks < 2 && el) {
          clicks++
          const { width, height } = el.getBoundingClientRect()
          const at = { x: Math.round(width / 2), y: Math.round(height / 2) }
          el.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 })
          el.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 })
          // Moves the pretend mouse off the player so its controls can hide again.
          el.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 })
        }
        return
      }
      if (!r) return
      started = true
      // Every 2 seconds, so closing the player loses next to nothing of where you were.
      if (Number.isFinite(r[1]) && (ticks % 2 === 0 || r[2])) progressRef.current?.(r[0], r[1])
      if (r[2] && !ended) {
        ended = true
        endedRef.current?.()
      }
    }
    const timer = setInterval(() => void tick(), 1000)
    return () => clearInterval(timer)
  }, [ready, resumeAt])

  useEffect(() => {
    if (!ready || !seek) return
    // YouTube through its player API (so its UI follows); others through the main video.
    void ref.current
      ?.executeJavaScript(
        `(() => { const t = ${Number(seek.to) || 0}; const yt = document.getElementById('movie_player')
          if (yt && typeof yt.seekTo === 'function') { yt.seekTo(t, true); yt.playVideo && yt.playVideo(); return }
          const v = [...document.querySelectorAll('video')].filter((x) => x.duration > 0).sort((a, b) => b.duration - a.duration)[0]
          if (v) { v.currentTime = t; v.play().catch(() => {}) } })()`
      )
      .catch(() => {})
  }, [ready, seek])

  useEffect(() => {
    if (!ready || volume === undefined) return
    const want = { p: Math.round(Math.max(0, Math.min(1, volume)) * 100), m: playerMuted }
    // One script per tick does both directions inside the page, so they can't race: if the mixer
    // changed since it was last applied (window.__shApplied), push it to the player; otherwise, if the
    // player now differs from it, the viewer changed it there, so report that for the mixer to follow.
    // Each platform is driven through its own player controls so its slider and mute button show the
    // same level (setting the <video> alone changes the sound but leaves Twitch's and Kick's UI behind):
    //  - YouTube: its player API (setting its <video> would also skip its loudness normalization).
    //  - Twitch: its volume slider (a React input) and mute button.
    //  - Kick: the volume handlers of its React player controls.
    //  - Rumble and anything else: the main <video>, whose volume those players follow. Only the main
    //    (largest showing) video counts: Rumble also holds a muted scrubbing preview and ad slots. A
    //    video that becomes the main one (reload, ad) is set to the mixer level rather than read.
    // Players that mute by dropping the volume to 0 report "muted at the mixer's level", so unmuting
    // from the mixer brings the sound back instead of unmuting at 0.
    const script = `(() => {
      const want = ${JSON.stringify(want)}
      const same = (a, b) => Boolean(a && b && a.p === b.p && a.m === b.m)
      const pct = (x) => Math.round(Number(x) * 100)
      const player = (() => {
        const yt = document.getElementById('movie_player')
        if (yt && typeof yt.getVolume === 'function') {
          return {
            get: () => ({ p: Math.round(yt.getVolume()), m: Boolean(yt.isMuted()) }),
            set: (s) => { yt.setVolume(s.p); s.m ? yt.mute() : yt.unMute() }
          }
        }
        const twSlider = document.querySelector('input[data-a-target=player-volume-slider]')
        const twMute = document.querySelector('button[data-a-target=player-mute-unmute-button]')
        if (twSlider && twMute) {
          const get = () => ({ p: pct(twSlider.value), m: /^unmute/i.test(twMute.getAttribute('aria-label') || '') })
          return {
            get,
            set: (s) => {
              if (get().p !== s.p) {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(twSlider, String(s.p / 100))
                twSlider.dispatchEvent(new Event('input', { bubbles: true }))
                twSlider.dispatchEvent(new Event('change', { bubbles: true }))
              }
              if (get().m !== s.m) twMute.click()
            }
          }
        }
        const area = (el) => el.clientWidth * el.clientHeight
        const main = [...document.querySelectorAll('video')].filter((el) => el.readyState > 0 && area(el) > 0).sort((a, b) => area(b) - area(a))[0]
        if (!main) return null
        const fromVideo = () => ({ p: pct(main.volume), m: main.muted })
        if (location.hostname === 'player.kick.com') {
          // The props of Kick's volume control component, found from its (unlabelled) control buttons.
          const kickControls = () => {
            for (const b of document.querySelectorAll('button')) {
              let f = b[Object.keys(b).find((k) => k.startsWith('__reactFiber')) || '']
              for (let i = 0; f && i < 12; i++, f = f.return) {
                const pr = f.memoizedProps
                if (pr && typeof pr.onVolumeChange === 'function' && typeof pr.onToggleMute === 'function' && 'isMuted' in pr) return pr
              }
            }
            return null
          }
          if (kickControls()) {
            return {
              get: fromVideo,
              set: (s) => {
                if (fromVideo().p !== s.p) kickControls().onVolumeChange([s.p]) // takes the slider's [0–100] value
                if (fromVideo().m !== s.m) kickControls().onToggleMute()
              }
            }
          }
        }
        return {
          get: fromVideo,
          fresh: !main.dataset.shVol,
          set: (s) => { main.volume = s.p / 100; main.muted = s.m; main.dataset.shVol = '1' }
        }
      })()
      if (!player) return null
      // For its first seconds the player restores its own saved volume (Twitch, YouTube): that's
      // not the viewer choosing a level, so it's set back rather than reported.
      window.__shSince = window.__shSince || Date.now()
      const settling = Date.now() - window.__shSince < 6000
      if (!same(window.__shApplied, want) || player.fresh || (settling && !same(player.get(), want))) {
        player.set(want)
        window.__shApplied = want
        return null
      }
      const raw = player.get()
      const now = raw.m && raw.p === 0 ? { p: want.p, m: true } : raw
      if (same(now, want)) return null
      window.__shApplied = now
      return now
    })()`
    const tick = (): void => {
      ref.current
        ?.executeJavaScript(script)
        .then((r) => {
          const now = r as { p: number; m: boolean } | null
          if (now) volumeChangeRef.current?.(now.p / 100, now.m)
        })
        .catch(() => {})
    }
    tick()
    const timer = setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [ready, volume, playerMuted])

  return (
    <div ref={box} className={`relative bg-black ${className ?? ''}`}>
      <webview
        // A partition can't change after attach, so remount when it does (e.g. toggling ad blocking).
        key={partition}
        ref={ref as unknown as React.Ref<HTMLWebViewElement>}
        src={src}
        partition={partition}
        httpreferrer="https://streamhub.app/"
        style={inPip ? { filter: 'grayscale(1) brightness(0.35)' } : undefined}
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-tertiary">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-control border-t-accent" />
        </div>
      )}
      {controls && ready && !inPip && (
        <PlayerOverlay
          driver={driver}
          volume={sharedPct}
          muted={ownMuted}
          onVolume={setVolume}
          onMute={setOwnMuted}
          fullscreenRef={box}
          theater={controls.theater}
          onTheater={controls.onTheater}
          onPip={controls.onPip}
        />
      )}
      {adState && !inPip && (
        <div
          className="pointer-events-none absolute left-2 top-2 z-20 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-small-strong text-white ring-1 ring-white/15 backdrop-blur-md"
          title={adState === 'skipped' ? undefined : 'Twitch put this ad on every copy of the stream'}
        >
          <ShieldCheckIcon className="size-3.5 text-accent" />
          {adState === 'skipped' ? 'Skipping ad' : 'Ad couldn’t be skipped'}
        </div>
      )}
      {inPip && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 text-center">
          <PictureInPicture2Icon className="size-10 text-white/80" strokeWidth={1.5} />
          <div>
            <p className="text-strong text-white">Playing in Picture-in-Picture</p>
            <p className="mt-0.5 text-small text-white/60">Close the floating window to watch here again.</p>
          </div>
          <button
            type="button"
            onClick={() => void window.api.closePip()}
            className="mt-1 flex h-8 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-small-strong text-white ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-white/25"
          >
            Bring video back
          </button>
        </div>
      )}
    </div>
  )
}
