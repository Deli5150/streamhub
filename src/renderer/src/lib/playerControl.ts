import type { Platform } from '@shared/types'

// StreamHub's own player controls (components/PlayerOverlay.tsx) drive each platform's official
// player from inside its page: YouTube through its player API, Twitch and Kick through their video
// player object (Amazon IVS, found in the page's React tree), and anything else through the
// <video> itself. The platform's own controls are hidden (NATIVE_CONTROLS_CSS); its gates, ads and
// error screens are not.

/** What the overlay shows. Times are in seconds on the player's own timeline. */
export interface PlayerState {
  paused: boolean
  live: boolean
  /** Live: playing at (or within a few seconds of) the newest part of the stream. */
  atLive: boolean
  /** The progress bar: the video, or for a live stream the part that can be rewound. */
  canSeek: boolean
  time: number
  start: number
  end: number
  /** Qualities the player offers ('auto' first when it can choose by itself). */
  qualities: { id: string; label: string }[]
  quality: string | null
  rates: number[]
  rate: number
  /** The page shows something to click (a content warning, an error): the overlay lets clicks through. */
  blocked: boolean
  /** Subtitles, when the video has any: its tracks, the one showing ('' for off), and (YouTube) their look. */
  captions: { tracks: { id: string; label: string }[]; track: string; style: CaptionStyle | null } | null
}

/** YouTube's caption display settings (its Subtitles/CC → Options). */
export interface CaptionStyle {
  fontFamily: number
  color: string
  fontSizeIncrement: number
  textOpacity: number
  background: string
  backgroundOpacity: number
  windowColor: string
  windowOpacity: number
  charEdgeStyle: number
}

/** 'captions' takes a track id ('' turns them off); 'captionStyle' a JSON patch of CaptionStyle. */
export type PlayerCommand = 'toggle' | 'play' | 'pause' | 'seek' | 'live' | 'quality' | 'rate' | 'captions' | 'captionStyle' | 'captionReset'

export interface PlayerDriver {
  state(): Promise<PlayerState | null>
  run(cmd: PlayerCommand, arg?: string | number): Promise<void>
}

/** Hides the platform player's own controls (its title bar, control bar and big play button). */
export const NATIVE_CONTROLS_CSS: Partial<Record<Platform, string>> = {
  twitch: `.video-player__overlay > .tw-transition:has([data-a-target=player-controls]),
    .video-player__overlay > .tw-transition:has(.stream-info-card) { display: none !important }`,
  youtube: `.ytp-chrome-bottom, .ytp-chrome-top, .ytp-gradient-top, .ytp-gradient-bottom, .ytp-large-play-button,
    .ytp-pause-overlay, .ytp-watermark, .ytp-show-cards-title, .ytp-paid-content-overlay,
    #player-controls, .ytPlayerControlsContainerHost { display: none !important }`,
  kick: `.z-controls { display: none !important }`,
  // Rumble's player has no class names on its controls: everything beside the video, but its ad and
  // members-only layers.
  rumble: `div:has(> div > video) > :not(:first-child):not(#pac):not(#pacui):not(#pause-ads__container):not(#pause-ads__canvas):not(.js-premium-player-lock) { display: none !important }`
}

const YT_LABELS: Record<string, string> = {
  highres: '4320p',
  hd2880: '2880p',
  hd2160: '2160p',
  hd1440: '1440p',
  hd1080: '1080p',
  hd720: '720p',
  large: '480p',
  medium: '360p',
  small: '240p',
  tiny: '144p',
  auto: 'Auto'
}

/** Page-side script: carries out `cmd` (if any) and returns the player's state. */
export function controlScript(cmd?: PlayerCommand, arg?: string | number): string {
  return `(() => {
  const cmd = ${JSON.stringify(cmd ?? null)}, arg = ${JSON.stringify(arg ?? null)}
  const YT_LABELS = ${JSON.stringify(YT_LABELS)}
  const fin = (x) => Number.isFinite(x) ? x : 0
  const area = (el) => el.clientWidth * el.clientHeight
  const video = [...document.querySelectorAll('video')].filter((v) => v.readyState > 0 && area(v) > 0).sort((a, b) => area(b) - area(a))[0]
  const blocked = Boolean(document.querySelector('.content-overlay-gate, [data-a-target=player-overlay-mature-accept], .ytp-error, .js-premium-player-lock:not(.hidden)'))
  if (!video) return blocked ? { blocked: true } : null
  const yt = document.getElementById('movie_player')
  if (yt && typeof yt.getPlayerState === 'function') {
    const ps = yt.getProgressState ? yt.getProgressState() : null
    const live = Boolean(yt.getVideoData && yt.getVideoData().isLive)
    if (cmd === 'toggle') yt.getPlayerState() === 1 || yt.getPlayerState() === 3 ? yt.pauseVideo() : yt.playVideo()
    if (cmd === 'play') yt.playVideo()
    if (cmd === 'pause') yt.pauseVideo()
    if (cmd === 'seek') yt.seekTo(Number(arg), true)
    if (cmd === 'live') { yt.seekToLiveHead ? yt.seekToLiveHead() : yt.seekTo(ps ? ps.seekableEnd : yt.getDuration(), true); yt.playVideo() }
    if (cmd === 'quality') yt.setPlaybackQualityRange(arg, arg)
    if (cmd === 'rate') yt.setPlaybackRate(Number(arg))
    // Captions: the module is loaded once per video to read its track list (that doesn't show them).
    const vid = (yt.getVideoData() || {}).video_id
    if (window.__shCc !== vid) { window.__shCc = vid; try { yt.loadModule('captions') } catch {} }
    const tracks = (() => { try { return yt.getOption('captions', 'tracklist') || [] } catch { return [] } })()
    const trackId = (t) => t.vss_id || t.languageCode
    if (cmd === 'captions') {
      const t = tracks.find((t) => trackId(t) === arg)
      if (t) { if (yt.loadModule) yt.loadModule('captions'); yt.setOption('captions', 'track', t) }
      else { yt.setOption('captions', 'track', {}); if (yt.unloadModule) yt.unloadModule('captions'); window.__shCc = null }
    }
    if (cmd === 'captionStyle') yt.updateSubtitlesUserSettings(JSON.parse(arg))
    if (cmd === 'captionReset') yt.resetSubtitlesUserSettings()
    const current = (() => { try { return yt.getOption('captions', 'track') || {} } catch { return {} } })()
    const captions = tracks.length
      ? {
          tracks: tracks.map((t) => ({ id: trackId(t), label: t.displayName || t.languageName || t.languageCode })),
          track: current.languageCode ? trackId(current) : '',
          style: yt.getSubtitlesUserSettings ? yt.getSubtitlesUserSettings() : null
        }
      : null
    const st = yt.getPlayerState()
    const start = live && ps ? ps.seekableStart : 0
    const end = live && ps ? ps.seekableEnd : fin(yt.getDuration())
    const pref = yt.getUserPlaybackQualityPreference ? yt.getUserPlaybackQualityPreference() : 'auto'
    const levels = yt.getAvailableQualityLevels()
    return {
      paused: !(st === 1 || st === 3),
      live,
      atLive: live && (ps ? ps.isAtLiveHead : true),
      canSeek: live ? Boolean(ps && ps.allowSeeking && end - start > 60) : end > 0,
      time: live && ps ? ps.current : yt.getCurrentTime(),
      start,
      end,
      qualities: levels.map((q) => ({ id: q, label: YT_LABELS[q] || q })).sort((a, b) => (a.id === 'auto' ? -1 : b.id === 'auto' ? 1 : 0)),
      quality: levels.includes(pref) ? pref : 'auto',
      rates: live ? [] : yt.getAvailablePlaybackRates(),
      rate: yt.getPlaybackRate(),
      blocked,
      captions
    }
  }
  // Other players: the <video>'s own subtitle tracks, if it has any.
  function textCaptions() {
    const list = [...video.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions')
    if (cmd === 'captions') list.forEach((t, i) => (t.mode = String(i) === arg ? 'showing' : 'disabled'))
    if (!list.length) return null
    const on = list.findIndex((t) => t.mode === 'showing')
    return { tracks: list.map((t, i) => ({ id: String(i), label: t.label || t.language || 'Subtitles ' + (i + 1) })), track: on < 0 ? '' : String(on), style: null }
  }
  // Twitch and Kick: the IVS player object, in a prop or a ref of a component above the <video>.
  const ivs = (() => {
    const c = window.__shIvs
    if (c && c.video === video && (c.player || Date.now() - c.at < 5000)) return c.player
    const isPlayer = (x) => x && typeof x === 'object' && typeof x.getQualities === 'function' && typeof x.getPosition === 'function'
    const look = (bag) => {
      if (!bag || typeof bag !== 'object') return null
      if (isPlayer(bag)) return bag
      if (isPlayer(bag.current)) return bag.current
      for (const k of Object.keys(bag)) { const v = bag[k]; if (isPlayer(v)) return v; if (v && typeof v === 'object' && isPlayer(v.current)) return v.current }
      return null
    }
    let found = null
    // The <video> may be the player's own (Twitch), outside React: start from its nearest React parent.
    let el = video, key
    while (el && !(key = Object.keys(el).find((k) => k.startsWith('__reactFiber')))) el = el.parentElement
    for (let f = el && key && el[key], i = 0; f && i < 80 && !found; f = f.return, i++) {
      found = look(f.memoizedProps)
      for (let h = f.memoizedState, j = 0; !found && h && typeof h === 'object' && 'next' in h && j < 40; h = h.next, j++) found = look(h.memoizedState)
    }
    window.__shIvs = { video, player: found, at: Date.now() }
    return found
  })()
  if (ivs) {
    const live = !Number.isFinite(ivs.getDuration()) || ivs.getDuration() <= 0 || ivs.getDuration() > 1e7
    if (cmd === 'toggle') ivs.isPaused() ? ivs.play() : ivs.pause()
    if (cmd === 'play') ivs.play()
    if (cmd === 'pause') ivs.pause()
    if (cmd === 'seek') ivs.seekTo(Number(arg))
    if (cmd === 'live') {
      const end = video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0
      if (end) video.currentTime = Math.max(video.currentTime, end - 1.5)
      ivs.play()
    }
    if (cmd === 'quality') {
      if (arg === 'auto') ivs.setAutoQualityMode(true)
      else { const q = ivs.getQualities().find((q) => (q.group || q.name) === arg); if (q) ivs.setQuality(q) }
    }
    if (cmd === 'rate') ivs.setPlaybackRate(Number(arg))
    const qs = ivs.getQualities() || []
    const cur = ivs.getQuality()
    const latency = typeof ivs.getLiveLatency === 'function' ? ivs.getLiveLatency() : 0
    return {
      paused: ivs.isPaused(),
      live,
      atLive: live && !ivs.isPaused() && latency < 10,
      canSeek: !live,
      time: live ? 0 : ivs.getPosition(),
      start: 0,
      end: live ? 0 : ivs.getDuration(),
      qualities: [{ id: 'auto', label: 'Auto' }, ...qs.map((q) => ({ id: q.group || q.name, label: q.name }))],
      quality: ivs.isAutoQualityMode() ? 'auto' : cur ? cur.group || cur.name : null,
      rates: live ? [] : [0.5, 0.75, 1, 1.25, 1.5, 2],
      rate: ivs.getPlaybackRate(),
      blocked,
      captions: textCaptions()
    }
  }
  // Anything else: the <video> itself. Live streams played through Media Source report a huge
  // duration (2^30 s) rather than Infinity.
  const live = !Number.isFinite(video.duration) || video.duration > 1e7
  const s = video.seekable
  const start = live && s.length ? s.start(0) : 0
  const end = live ? (s.length ? s.end(s.length - 1) : 0) : fin(video.duration)
  if (cmd === 'toggle') video.paused ? video.play().catch(() => {}) : video.pause()
  if (cmd === 'play') video.play().catch(() => {})
  if (cmd === 'pause') video.pause()
  if (cmd === 'seek') video.currentTime = Number(arg)
  if (cmd === 'live' && end) { video.currentTime = end - 1; video.play().catch(() => {}) }
  if (cmd === 'rate') video.playbackRate = Number(arg)
  return {
    paused: video.paused,
    live,
    atLive: live && !video.paused && end - video.currentTime < 10,
    canSeek: live ? end - start > 60 : end > 0,
    time: video.currentTime,
    start,
    end,
    qualities: [],
    quality: null,
    rates: live ? [] : [0.5, 0.75, 1, 1.25, 1.5, 2],
    rate: video.playbackRate,
    blocked,
    captions: textCaptions()
  }
})()`
}
