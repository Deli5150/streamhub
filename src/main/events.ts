import { net } from 'electron'
import type { StreamEvent } from '@shared/types'
import bundled from '../shared/events.json'

// Events the home page announces with a banner (renderer EventBanner.tsx): a countdown, then a
// button into the official stream. The list is read from the repository, so a new event (next
// year's The Game Awards) shows up without an app update; the copy built into the app is the
// fallback when that can't be read.

const URL = 'https://raw.githubusercontent.com/Deli5150/streamhub/main/src/shared/events.json'
const FRESH_MS = 6 * 60 * 60_000
const RETRY_MS = 30 * 60_000

let cache: { events: StreamEvent[]; at: number } = { events: valid(bundled), at: 0 }

function valid(json: unknown): StreamEvent[] {
  const list = (json as { events?: unknown })?.events
  if (!Array.isArray(list)) return []
  return list.filter(
    (e): e is StreamEvent =>
      Boolean(e) &&
      typeof e.id === 'string' &&
      typeof e.name === 'string' &&
      !Number.isNaN(Date.parse(e.startsAt)) &&
      !Number.isNaN(Date.parse(e.endsAt)) &&
      Array.isArray(e.channels) &&
      e.channels.every(
        (c: StreamEvent['channels'][number]) => (c?.platform === 'twitch' || c?.platform === 'youtube' || c?.platform === 'kick') && typeof c.id === 'string'
      )
  )
}

export async function getEvents(): Promise<StreamEvent[]> {
  if (Date.now() - cache.at < FRESH_MS) return cache.events
  try {
    const res = await net.fetch(URL, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const events = valid(await res.json())
    cache = { events, at: Date.now() }
  } catch (e) {
    console.log(`[events] couldn't read the event list (${(e as Error).message}); using the last one`)
    cache = { events: cache.events, at: Date.now() - FRESH_MS + RETRY_MS }
  }
  return cache.events
}
