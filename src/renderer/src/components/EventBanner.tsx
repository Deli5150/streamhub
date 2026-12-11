import { useEffect, useState } from 'react'
import { PlayIcon, XIcon } from 'lucide-react'
import { channelKey, type StreamEvent } from '@shared/types'
import { PLATFORM_META } from './platform'
import { useUi } from '../store'

// An event announced in the top right corner of the home page (the list comes from main/events.ts):
// its logo and a countdown to the start, then, once it has started, a button into its official
// stream, which opens in StreamHub with a tab per platform, whether you follow the channel or not.

const DAY = 86_400_000

/** The event to show now: the first between its announcement and its end. */
function current(events: StreamEvent[], now: number): StreamEvent | null {
  return (
    events.find((e) => {
      const from = e.announceFrom ? Date.parse(e.announceFrom) : Date.parse(e.startsAt) - 14 * DAY
      return now >= from && now < Date.parse(e.endsAt)
    }) ?? null
  )
}

const dismissedKey = (e: StreamEvent, live: boolean): string => `event-dismissed:${e.id}:${live ? 'live' : 'soon'}`
const isDismissed = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/** Opens the event's stream: its official channels become guests if you don't follow them. */
async function join(e: StreamEvent, platform?: string): Promise<void> {
  const keys: string[] = []
  for (const c of e.channels) {
    const key = channelKey(c.platform, c.id)
    const followed = useUi.getState().app?.channels.some((ch) => ch.key === key)
    if (!followed) await window.api.watchGuest({ key, platform: c.platform, id: c.id, displayName: c.displayName, avatarUrl: c.avatarUrl }).catch(() => {})
    keys.push(key)
  }
  const live = useUi.getState().app?.live ?? {}
  const pick = keys.find((k) => k.startsWith(`${platform}:`) && live[k]) ?? keys.find((k) => live[k]) ?? keys[0]
  useUi.getState().go({ kind: 'watch', key: pick, with: keys })
}

export function EventBanner(): React.JSX.Element | null {
  const [events, setEvents] = useState<StreamEvent[]>([])
  const [now, setNow] = useState(Date.now())
  const [, setDismissals] = useState(0)
  const [joining, setJoining] = useState(false)

  useEffect(() => {
    void window.api
      .getEvents()
      .then(setEvents)
      .catch(() => {})
  }, [])
  const event = current(events, now)
  useEffect(() => {
    if (!event) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [event])

  if (!event) return null
  const start = Date.parse(event.startsAt)
  const live = now >= start
  const key = dismissedKey(event, live)
  if (isDismissed(key)) return null

  const left = Math.max(0, start - now)
  const parts: [number, string][] = [
    [Math.floor(left / DAY), 'Days'],
    [Math.floor((left % DAY) / 3_600_000), 'Hours'],
    [Math.floor((left % 3_600_000) / 60_000), 'Min'],
    [Math.floor((left % 60_000) / 1000), 'Sec']
  ]
  const when = new Date(start).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const title = `${event.name}${event.edition ? ` ${event.edition}` : ''}`
  const go = (platform?: string): void => {
    setJoining(true)
    void join(event, platform).finally(() => setJoining(false))
  }

  return (
    <div
      className="ui-pop-in absolute top-3 right-4 z-30 w-80 overflow-hidden rounded-panel bg-popover/90 shadow-2xl ring-1 ring-separator backdrop-blur-xl"
      role="region"
      aria-label={title}
    >
      <div className="flex items-start gap-3 p-3">
        {event.logo && <img src={event.logo} alt="" className="size-12 shrink-0 rounded-xl object-cover ring-1 ring-separator" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-small-strong">
            {live ? (
              <span className="flex items-center gap-1 text-support-red">
                <span className="size-2 animate-pulse rounded-full bg-support-red" />
                LIVE NOW
              </span>
            ) : (
              <span className="text-tertiary">EVENT</span>
            )}
          </div>
          <p className="truncate text-strong text-primary">{title}</p>
          <p className="truncate text-small text-secondary">{live ? event.schedule : when}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(key, '1')
            } catch {
              // no storage: it stays this session
            }
            setDismissals((n) => n + 1)
          }}
          className="grid size-6 shrink-0 place-items-center rounded-full text-tertiary hover:bg-control hover:text-primary"
          title="Hide"
          aria-label="Hide"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>

      {!live ? (
        <div className="px-3 pb-3">
          <div className="grid grid-cols-4 gap-1.5" aria-label={`Starts in ${parts.map(([n, l]) => `${n} ${l}`).join(' ')}`}>
            {parts.map(([n, label]) => (
              <div key={label} className="flex flex-col items-center rounded-lg bg-control-subtle py-1.5 ring-1 ring-separator">
                <span className="text-[22px] leading-7 font-semibold text-primary tabular-nums">{String(n).padStart(2, '0')}</span>
                <span className="text-[10px] font-semibold tracking-wide text-tertiary uppercase">{label}</span>
              </div>
            ))}
          </div>
          {event.schedule && <p className="mt-2 text-center text-small text-tertiary">{event.schedule}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <button
            type="button"
            disabled={joining}
            onClick={() => go()}
            className="flex h-9 items-center justify-center gap-2 rounded-lg bg-accent text-regular font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <PlayIcon className="size-4 fill-current" />
            {joining ? 'Opening…' : `Join ${event.name} live stream`}
          </button>
          {event.channels.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 text-small text-tertiary">
              <span>or watch on</span>
              {event.channels.map((c) => {
                const meta = PLATFORM_META[c.platform]
                return (
                  <button
                    key={c.platform}
                    type="button"
                    disabled={joining}
                    onClick={() => go(c.platform)}
                    className={`flex h-6 items-center gap-1 rounded-md px-2 text-small-strong text-white ${meta.activeBg} hover:opacity-90`}
                  >
                    <meta.Icon className={`${meta.iconClass === 'size-3.5' ? 'size-3' : 'size-3.5'} shrink-0`} strokeWidth={2.5} />
                    {meta.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
