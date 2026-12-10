import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CaptionsIcon,
  CaptionsOffIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PictureInPicture2Icon,
  PlayIcon,
  RectangleHorizontalIcon,
  SettingsIcon,
  Volume1Icon,
  Volume2Icon,
  VolumeXIcon
} from 'lucide-react'
import type { CaptionStyle, PlayerCommand, PlayerDriver, PlayerState } from '../lib/playerControl'

// StreamHub's own controls over a video, the same for every platform (lib/playerControl.ts drives
// the platform's player underneath). Shown while the mouse is over the video, and hidden again
// after a few still seconds while it plays.

/** The buttons beside full screen, from the page around the player. */
export interface OverlayExtras {
  theater?: boolean
  onTheater?(): void
  onPip?(): void
}

interface Props extends OverlayExtras {
  driver: PlayerDriver
  /** 0–100 */
  volume: number
  muted: boolean
  onVolume(pct: number): void
  onMute(muted: boolean): void
  /** What full screen shows: the player with these controls. */
  fullscreenRef: React.RefObject<HTMLElement | null>
}

const IDLE_MS = 3000

export function formatTime(s: number): string {
  const t = Math.max(0, Math.floor(s))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const sec = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export function PlayerOverlay({ driver, volume, muted, onVolume, onMute, fullscreenRef, theater, onTheater, onPip }: Props): React.JSX.Element {
  const [state, setState] = useState<PlayerState | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [hover, setHover] = useState(false)
  const [active, setActive] = useState(false)
  const [menu, setMenu] = useState<null | { kind: 'settings' | 'captions'; page: string }>(null)
  const openMenu = (kind: 'settings' | 'captions'): void => setMenu(menu?.kind === kind ? null : { kind, page: 'main' })
  const [fullscreen, setFullscreen] = useState(false)
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)

  const refresh = useCallback(async (): Promise<void> => {
    const s = (await driver.state().catch(() => null)) as (PlayerState & { blocked?: boolean }) | { blocked: true } | null
    setBlocked(Boolean(s?.blocked))
    setState(s && 'paused' in s ? s : null)
  }, [driver])
  const run = (cmd: Parameters<PlayerDriver['run']>[0], arg?: string | number): void => {
    void driver
      .run(cmd, arg)
      .catch(() => {})
      .then(refresh)
  }

  // Often while the controls can be seen; now and then otherwise, to know when the page shows
  // something to click (then clicks go through to it).
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), hover ? 500 : 2000)
    return () => clearInterval(timer)
  }, [hover, refresh])

  useEffect(() => {
    const onChange = (): void => setFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === fullscreenRef.current))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [fullscreenRef])
  const toggleFullscreen = (): void => {
    const el = fullscreenRef.current
    if (!el) return
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {})
    else void el.requestFullscreen().catch(() => {})
  }

  const wake = (): void => {
    setActive(true)
    clearTimeout(idle.current)
    idle.current = setTimeout(() => setActive(false), IDLE_MS)
  }
  useEffect(() => () => clearTimeout(idle.current), [])

  const shown = hover && state !== null && (active || state.paused || menu !== null)

  // Seeking: the bar follows the pointer while it's held down, and the player seeks on release.
  const bar = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [hoverAt, setHoverAt] = useState<number | null>(null)
  const timeAt = (clientX: number): number => {
    const r = bar.current!.getBoundingClientRect()
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    return state ? state.start + f * (state.end - state.start) : 0
  }

  if (!state) {
    // Nothing to control yet (still loading), or the page shows something to click.
    return <div className="pointer-events-none absolute inset-0" />
  }

  const span = Math.max(0.001, state.end - state.start)
  const shownTime = drag ?? state.time
  const played = Math.max(0, Math.min(1, (shownTime - state.start) / span))
  const behind = state.live ? state.end - shownTime : 0
  const VolumeIcon = muted || volume === 0 ? VolumeXIcon : volume < 50 ? Volume1Icon : Volume2Icon
  const button = 'grid size-9 place-items-center rounded-full text-white/90 transition-colors hover:bg-white/15 hover:text-white'

  return (
    <div
      className={`absolute inset-0 z-10 select-none ${blocked ? 'pointer-events-none' : ''} ${hover && !shown ? 'cursor-none' : ''}`}
      onMouseEnter={() => {
        setHover(true)
        wake()
      }}
      onMouseMove={wake}
      onMouseLeave={() => {
        setHover(false)
        setHoverAt(null)
        if (menu) setMenu(null)
      }}
    >
      {/* The video itself: click to play or pause, double-click for full screen. */}
      <div className="absolute inset-0" onClick={() => (menu ? setMenu(null) : run('toggle'))} onDoubleClick={toggleFullscreen} />

      <div className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}>
        <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/50 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/75 to-transparent" />
      </div>

      {/* Top right: captions (when the video has any) and the official player's settings. */}
      <div className={`absolute top-2 right-2 flex gap-1 transition-opacity duration-200 ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        {state.captions && (
          <button
            type="button"
            className={`${button} ${state.captions.track ? 'text-accent hover:text-accent' : ''}`}
            title="Subtitles/CC"
            aria-label="Subtitles/CC"
            aria-pressed={Boolean(state.captions.track)}
            onClick={() => openMenu('captions')}
          >
            {state.captions.track ? <CaptionsIcon className="size-[18px]" /> : <CaptionsOffIcon className="size-[18px]" />}
          </button>
        )}
        <button type="button" className={button} title="Settings" aria-label="Settings" onClick={() => openMenu('settings')}>
          <SettingsIcon className={`size-[18px] transition-transform ${menu?.kind === 'settings' ? 'rotate-45' : ''}`} />
        </button>
        {menu && (menu.kind === 'settings' || state.captions) && (
          <PlayerMenu pages={menuPages(menu.kind, state, run)} page={menu.page} setPage={(page) => setMenu({ ...menu, page })} />
        )}
      </div>

      {/* Bottom: progress bar, then the controls. */}
      <div className={`absolute inset-x-0 bottom-0 px-3 pb-2 transition-opacity duration-200 ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        {state.canSeek && (
          <div
            ref={bar}
            className="group/bar relative flex h-4 cursor-pointer items-center"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDrag(timeAt(e.clientX))
            }}
            onPointerMove={(e) => {
              setHoverAt(timeAt(e.clientX))
              if (drag !== null) setDrag(timeAt(e.clientX))
            }}
            onPointerUp={(e) => {
              if (drag === null) return
              const t = timeAt(e.clientX)
              setDrag(null)
              run('seek', t)
            }}
            onPointerLeave={() => setHoverAt(null)}
          >
            <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5">
              <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${played * 100}%` }} />
            </div>
            <div
              className="absolute size-3 -translate-x-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/bar:opacity-100"
              style={{ left: `${played * 100}%` }}
            />
            {hoverAt !== null && (
              <div
                className="absolute bottom-5 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 text-small-strong text-white tabular-nums"
                style={{ left: `${((hoverAt - state.start) / span) * 100}%` }}
              >
                {state.live ? `-${formatTime(state.end - hoverAt)}` : formatTime(hoverAt)}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={button}
            title={state.paused ? 'Play' : 'Pause'}
            aria-label={state.paused ? 'Play' : 'Pause'}
            onClick={() => run('toggle')}
          >
            {state.paused ? <PlayIcon className="size-[18px] fill-current" /> : <PauseIcon className="size-[18px] fill-current" />}
          </button>
          <div className="group/vol flex items-center">
            <button type="button" className={button} title={muted ? 'Unmute' : 'Mute'} aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => onMute(!muted)}>
              <VolumeIcon className="size-[18px]" />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              aria-label="Volume"
              title={`Volume ${muted ? 0 : volume}%`}
              onChange={(e) => {
                const v = Number(e.target.value)
                onVolume(v)
                if (muted && v > 0) onMute(false)
              }}
              className="ui-slider h-1 w-0 cursor-pointer appearance-none rounded-full opacity-0 transition-all duration-200 group-hover/vol:mr-2 group-hover/vol:w-20 group-hover/vol:opacity-100 focus-visible:mr-2 focus-visible:w-20 focus-visible:opacity-100 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
              style={{ background: `linear-gradient(to right, white ${muted ? 0 : volume}%, rgb(255 255 255 / 0.3) ${muted ? 0 : volume}%)` }}
            />
          </div>
          {!state.live && state.end > 0 && (
            <span className="px-1 text-small-strong text-white/90 tabular-nums">
              {formatTime(shownTime)} / {formatTime(state.end)}
            </span>
          )}
          {state.live && (
            <button
              type="button"
              onClick={() => !state.atLive && run('live')}
              title={state.atLive ? 'Watching live' : 'Jump to live'}
              className={`ml-1 flex h-7 items-center gap-1.5 rounded-full px-2.5 text-small-strong transition-colors ${
                state.atLive ? 'text-white' : 'bg-white/15 text-white/80 hover:bg-white/25 hover:text-white'
              }`}
            >
              <span className={`size-2 rounded-full ${state.atLive ? 'bg-support-red' : 'bg-white/50'}`} />
              LIVE
              {!state.atLive && state.canSeek && behind > 1 && <span className="tabular-nums text-white/60">-{formatTime(behind)}</span>}
            </button>
          )}
          <div className="flex-1" />
          {onPip && (
            <button type="button" className={button} title="Picture in Picture" aria-label="Picture in Picture" onClick={onPip}>
              <PictureInPicture2Icon className="size-[18px]" />
            </button>
          )}
          {onTheater && (
            <button
              type="button"
              className={`${button} ${theater ? 'text-accent hover:text-accent' : ''}`}
              title={theater ? 'Exit theater mode (Esc)' : 'Theater mode'}
              aria-label="Theater mode"
              aria-pressed={theater}
              onClick={onTheater}
            >
              <RectangleHorizontalIcon className="size-[18px]" />
            </button>
          )}
          <button type="button" className={button} title={fullscreen ? 'Exit full screen' : 'Full screen'} aria-label="Full screen" onClick={toggleFullscreen}>
            {fullscreen ? <MinimizeIcon className="size-[18px]" /> : <MaximizeIcon className="size-[18px]" />}
          </button>
        </div>
      </div>
    </div>
  )
}

type Run = (cmd: PlayerCommand, arg?: string | number) => void
interface Row {
  label: string
  value?: string
  checked?: boolean
  /** Opens another page of the menu. */
  page?: string
  onSelect?(): void
  disabled?: boolean
}
interface Page {
  title?: string
  back?: string
  rows: Row[]
}

const pct = (x: number): string => `${Math.round(x * 100)}%`
const COLORS: [string, string][] = [
  ['#fff', 'White'],
  ['#ff0', 'Yellow'],
  ['#0f0', 'Green'],
  ['#0ff', 'Cyan'],
  ['#00f', 'Blue'],
  ['#f0f', 'Magenta'],
  ['#f00', 'Red'],
  ['#080808', 'Black']
]
const OPACITY: [number, string][] = [0, 0.25, 0.5, 0.75, 1].map((o) => [o, pct(o)])
/** YouTube's caption options, as its own Subtitles/CC → Options menu lists them. */
const CAPTION_OPTIONS: { key: keyof CaptionStyle; label: string; options: [string | number, string][] }[] = [
  {
    key: 'fontFamily',
    label: 'Font family',
    options: [
      [1, 'Monospaced serif'],
      [2, 'Proportional serif'],
      [3, 'Monospaced sans-serif'],
      [4, 'Proportional sans-serif'],
      [5, 'Casual'],
      [6, 'Cursive'],
      [7, 'Small capitals']
    ]
  },
  { key: 'color', label: 'Font color', options: COLORS },
  {
    key: 'fontSizeIncrement',
    label: 'Font size',
    options: [
      [-2, '50%'],
      [-1, '75%'],
      [0, '100%'],
      [1, '150%'],
      [2, '200%'],
      [3, '300%'],
      [4, '400%']
    ]
  },
  { key: 'textOpacity', label: 'Font opacity', options: OPACITY.slice(1) },
  { key: 'background', label: 'Background color', options: COLORS },
  { key: 'backgroundOpacity', label: 'Background opacity', options: OPACITY },
  { key: 'windowColor', label: 'Window color', options: COLORS },
  { key: 'windowOpacity', label: 'Window opacity', options: OPACITY },
  {
    key: 'charEdgeStyle',
    label: 'Character edge style',
    options: [
      [0, 'None'],
      [4, 'Drop shadow'],
      [1, 'Raised'],
      [2, 'Depressed'],
      [3, 'Outline']
    ]
  }
]
/** '#fff' and '#ffffff' are the same color. */
const sameValue = (a: string | number, b: string | number): boolean => {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b)
  const long = (c: string): string => (c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c).toLowerCase()
  return long(a) === long(b)
}

/** The menu's pages: the official player's settings (quality, speed) or its captions. */
function menuPages(kind: 'settings' | 'captions', state: PlayerState, run: Run): Record<string, Page> {
  if (kind === 'settings') {
    const rateLabel = (r: number): string => (r === 1 ? 'Normal' : `${r}×`)
    return {
      main: {
        rows: [
          state.qualities.length
            ? { label: 'Quality', value: state.qualities.find((q) => q.id === state.quality)?.label ?? 'Auto', page: 'quality' }
            : { label: 'Quality', value: 'Not offered', disabled: true },
          ...(state.rates.length ? [{ label: 'Playback speed', value: rateLabel(state.rate), page: 'rate' }] : [])
        ]
      },
      quality: {
        title: 'Quality',
        back: 'main',
        rows: state.qualities.map((q) => ({ label: q.label, checked: q.id === state.quality, onSelect: () => run('quality', q.id) }))
      },
      rate: {
        title: 'Playback speed',
        back: 'main',
        rows: state.rates.map((r) => ({ label: rateLabel(r), checked: r === state.rate, onSelect: () => run('rate', r) }))
      }
    }
  }
  const cc = state.captions!
  const style = cc.style
  const pages: Record<string, Page> = {
    main: {
      title: 'Subtitles/CC',
      rows: [
        { label: 'Off', checked: cc.track === '', onSelect: () => run('captions', '') },
        ...cc.tracks.map((t) => ({ label: t.label, checked: t.id === cc.track, onSelect: () => run('captions', t.id) })),
        ...(style ? [{ label: 'Options', page: 'options' }] : [])
      ]
    }
  }
  if (style) {
    pages.options = {
      title: 'Options',
      back: 'main',
      rows: [
        ...CAPTION_OPTIONS.map((o) => ({
          label: o.label,
          value: o.options.find(([v]) => sameValue(v, style[o.key]))?.[1] ?? String(style[o.key]),
          page: o.key
        })),
        { label: 'Reset', onSelect: () => run('captionReset') }
      ]
    }
    for (const o of CAPTION_OPTIONS) {
      pages[o.key] = {
        title: o.label,
        back: 'options',
        rows: o.options.map(([v, label]) => ({
          label,
          checked: sameValue(v, style[o.key]),
          onSelect: () => run('captionStyle', JSON.stringify({ [o.key]: v }))
        }))
      }
    }
  }
  return pages
}

/** A menu in the top right corner, page by page like the platforms' own. */
function PlayerMenu({ pages, page, setPage }: { pages: Record<string, Page>; page: string; setPage(p: string): void }): React.JSX.Element {
  const current = pages[page] ?? pages.main
  const row =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-regular text-white hover:bg-white/15 disabled:opacity-50 disabled:hover:bg-transparent'
  return (
    <div className="ui-pop-in absolute top-11 right-0 max-h-[min(340px,70vh)] w-60 overflow-y-auto rounded-popover bg-black/85 p-1 shadow-2xl ring-1 ring-white/15 backdrop-blur-xl">
      {current.title && (
        <>
          <button
            type="button"
            className={`${row} text-small-strong text-white/70`}
            disabled={!current.back}
            onClick={() => current.back && setPage(current.back)}
          >
            {current.back && <ChevronLeftIcon className="size-3.5" />}
            {current.title}
          </button>
          <div className="mx-2 my-1 h-px bg-white/15" />
        </>
      )}
      {current.rows.map((r) => (
        <button key={r.label} type="button" className={row} disabled={r.disabled} onClick={() => (r.page ? setPage(r.page) : r.onSelect?.())}>
          <span className="flex-1 truncate">{r.label}</span>
          {r.value && <span className="truncate text-white/60">{r.value}</span>}
          {r.checked && <CheckIcon className="size-3.5 shrink-0 text-accent" />}
          {r.page && <ChevronRightIcon className="size-3.5 shrink-0 text-white/60" />}
        </button>
      ))}
    </div>
  )
}
