import { useEffect, useRef, useState } from 'react'
import { ArrowLeftIcon, ExternalLinkIcon, GlobeIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { LINKS_PARTITION } from '@shared/urls'
import { Button } from './ui'

interface LinkWebview extends HTMLElement {
  getURL(): string
  getTitle(): string
  canGoBack(): boolean
  goBack(): void
  reload(): void
}

/** The chat column's width: the panel starts out covering just the chat. */
const MIN_WIDTH = 340
/** Room always left for the stream when the panel is dragged wider. */
const STREAM_ROOM = 240
const WIDTH_KEY = 'linkPanelWidth'

function savedWidth(): number {
  try {
    return Math.max(MIN_WIDTH, Number(localStorage.getItem(WIDTH_KEY)) || MIN_WIDTH)
  } catch {
    return MIN_WIDTH
  }
}

/**
 * A page opened from a link in a live stream's description (Watch.tsx), in front of the chat so the
 * stream keeps playing beside it. Drag its left edge to make it wider or narrower (remembered). Its
 * own session, apart from the platforms' sign-ins; links it opens in new windows go to the browser,
 * as everywhere in the app.
 */
export function LinkPanel({ url, onClose }: { url: string; onClose(): void }): React.JSX.Element {
  const ref = useRef<LinkWebview>(null)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(savedWidth)
  const [dragging, setDragging] = useState(false)

  const startDrag = (e: React.PointerEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = box.current?.offsetWidth ?? width
    const room = (box.current?.parentElement?.clientWidth ?? window.innerWidth) - STREAM_ROOM
    const clamp = (w: number): number => Math.round(Math.min(Math.max(MIN_WIDTH, w), Math.max(MIN_WIDTH, room)))
    let last = startWidth
    const move = (ev: PointerEvent): void => {
      last = clamp(startWidth + startX - ev.clientX)
      setWidth(last)
    }
    const up = (): void => {
      setDragging(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      try {
        localStorage.setItem(WIDTH_KEY, String(last))
      } catch {
        // Not remembered this time.
      }
    }
    setDragging(true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const [current, setCurrent] = useState(url)
  const [title, setTitle] = useState('')
  const [loading, setLoading] = useState(true)
  const [canGoBack, setCanGoBack] = useState(false)

  useEffect(() => {
    setCurrent(url)
    setTitle('')
  }, [url])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = (): void => {
      try {
        setCurrent(el.getURL() || url)
        setTitle(el.getTitle())
        setCanGoBack(el.canGoBack())
      } catch {
        // Not attached yet.
      }
    }
    const start = (): void => setLoading(true)
    const stop = (): void => {
      setLoading(false)
      update()
    }
    const events: Array<[string, () => void]> = [
      ['did-start-loading', start],
      ['did-stop-loading', stop],
      ['did-navigate', update],
      ['did-navigate-in-page', update],
      ['page-title-updated', update]
    ]
    for (const [name, fn] of events) el.addEventListener(name, fn)
    return () => {
      for (const [name, fn] of events) el.removeEventListener(name, fn)
    }
  }, [url])

  let host = current
  try {
    host = new URL(current).host.replace(/^www\./, '')
  } catch {
    // Keep the raw address.
  }

  return (
    <div ref={box} className="absolute inset-y-0 right-0 z-30 flex p-2" style={{ width, maxWidth: `calc(100% - ${STREAM_ROOM}px)` }}>
      {/* Pages (the stream, this one) swallow the pointer, so a cover catches it while dragging. */}
      {dragging && <div className="fixed inset-0 z-50 cursor-ew-resize" />}
      <div
        onPointerDown={startDrag}
        onDoubleClick={() => {
          setWidth(MIN_WIDTH)
          try {
            localStorage.setItem(WIDTH_KEY, String(MIN_WIDTH))
          } catch {
            // Not remembered this time.
          }
        }}
        title="Drag to resize (double-click to reset)"
        className="group absolute inset-y-2 left-0 z-10 flex w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center"
      >
        <div className={`h-10 w-1 rounded-full transition-colors ${dragging ? 'bg-accent' : 'bg-separator group-hover:bg-tertiary'}`} />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-panel bg-background shadow-2xl ring-1 ring-separator">
        <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-separator px-1">
          <Button variant="plain" onClick={() => ref.current?.goBack()} disabled={!canGoBack} title="Back" aria-label="Back">
            <ArrowLeftIcon className="size-3.5" />
          </Button>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1" title={current}>
            <GlobeIcon className="size-3.5 shrink-0 text-tertiary" />
            <span className="truncate text-small-strong text-secondary">{title || host}</span>
          </div>
          <Button variant="plain" onClick={() => ref.current?.reload()} title="Reload" aria-label="Reload">
            <RotateCwIcon className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="plain" onClick={() => void window.api.openExternal(current)} title="Open in your browser" aria-label="Open in your browser">
            <ExternalLinkIcon className="size-3.5" />
          </Button>
          <Button variant="plain" onClick={onClose} title="Close" aria-label="Close">
            <XIcon className="size-3.5" />
          </Button>
        </div>
        <div className="relative min-h-0 flex-1 bg-white">
          <webview
            key={url}
            ref={ref as unknown as React.Ref<HTMLWebViewElement>}
            src={url}
            partition={LINKS_PARTITION}
            className="absolute inset-0 h-full w-full"
          />
        </div>
      </div>
    </div>
  )
}
