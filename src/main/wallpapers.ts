import { app } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { wallpaperFileName, type SyncedWallpapers } from '@shared/sync'
import type { DriveFile } from '@shared/syncDrive'
import type { WallpaperState } from '@shared/types'
import { store } from './store'

// The home screen's wallpapers, for Sync with Google. The page keeps them (as data URLs, in its
// IndexedDB) and tells this side whenever they change; here each image is kept as a file named after
// its content (userData/wallpapers/<id>), and the store holds the ids and how they're shown, which
// sync as one field. In Google Drive each image is a file of its own next to the sync file, so the
// sync file stays small and an image goes up once.

const MIME_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' }
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]))
const PREFIX = wallpaperFileName('')
/** Unused images are removed from Drive only once they're this old (another device may be about to use one it just sent). */
const KEEP_UNUSED_MS = 24 * 60 * 60_000

const dir = (): string => path.join(app.getPath('userData'), 'wallpapers')
const file = (id: string): string => path.join(dir(), id)

/** Saves a data URL's image (if new) and returns its id: a hash of its bytes, with its type as the extension. */
function save(dataUrl: string): string | null {
  const m = /^data:([^;,]+)(;base64)?,/.exec(dataUrl)
  if (!m) return null
  const raw = dataUrl.slice(m[0].length)
  const bytes = m[2] ? Buffer.from(raw, 'base64') : Buffer.from(decodeURIComponent(raw))
  const id = `${createHash('sha256').update(bytes).digest('hex').slice(0, 40)}.${MIME_EXT[m[1]] ?? 'img'}`
  if (!fs.existsSync(file(id))) {
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(file(id), bytes)
  }
  return id
}

function dataUrl(id: string): string | null {
  try {
    const mime = EXT_MIME[id.split('.').pop() ?? ''] ?? 'application/octet-stream'
    return `data:${mime};base64,${fs.readFileSync(file(id)).toString('base64')}`
  } catch {
    return null
  }
}

/** The page's wallpapers as the store keeps them. */
function toSynced(w: WallpaperState): SyncedWallpapers {
  return { images: w.images.map(save).filter((id): id is string => Boolean(id)), fit: w.fit, zoom: w.zoom, rotation: w.rotation, multiEnabled: w.multiEnabled }
}

/** The stored wallpapers for the page, or null if there are none yet or an image is still missing. */
export function wallpaperState(): WallpaperState | null {
  const w = store.get('wallpapers')
  if (!w) return null
  const images = w.images.map(dataUrl)
  if (images.some((i) => !i)) return null
  return { images: images as string[], fit: w.fit as WallpaperState['fit'], zoom: w.zoom, rotation: w.rotation, multiEnabled: w.multiEnabled }
}

/** The user changed the wallpapers on this computer (a change Sync sends to the other devices). */
export function setWallpapers(w: WallpaperState): void {
  store.set('wallpapers', toSynced(w))
}

/**
 * The page's wallpapers from before they synced. Kept without counting as a change, so another
 * device's wallpapers win where there are any (like a new device taking on your settings), and
 * these go up where there aren't. `quietly` runs a store change that Sync shouldn't count.
 */
export function adoptWallpapers(w: WallpaperState, quietly: (fn: () => void) => void): void {
  if (store.get('wallpapers') || !w.images.length) return
  const synced = toSynced(w)
  quietly(() => store.set('wallpapers', synced))
}

/** Sends this computer's images that Drive doesn't have yet (before the sync file that uses them). */
export async function uploadWallpapers(drive: DriveFile): Promise<void> {
  const w = store.get('wallpapers')
  if (!w?.images.length) return
  const there = new Set((await drive.listFiles(PREFIX)).map((f) => f.name))
  for (const id of new Set(w.images)) {
    if (there.has(wallpaperFileName(id)) || !fs.existsSync(file(id))) continue
    await drive.uploadFile(wallpaperFileName(id), fs.readFileSync(file(id)), EXT_MIME[id.split('.').pop() ?? ''] ?? 'application/octet-stream')
  }
}

/**
 * Fetches images the synced wallpapers use that this computer doesn't have, and clears out old
 * images nothing uses anymore. Returns whether any arrived.
 */
export async function downloadWallpapers(drive: DriveFile): Promise<boolean> {
  const w = store.get('wallpapers')
  const missing = (w?.images ?? []).filter((id) => !fs.existsSync(file(id)))
  const files = await drive.listFiles(PREFIX)
  let got = false
  for (const id of new Set(missing)) {
    const f = files.find((x) => x.name === wallpaperFileName(id))
    if (!f) continue
    const { bytes } = await drive.downloadFile(f.id)
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(file(id), bytes)
    got = true
  }
  const used = new Set((w?.images ?? []).map(wallpaperFileName))
  for (const f of files) {
    if (!used.has(f.name) && Date.now() - Date.parse(f.createdTime) > KEEP_UNUSED_MS) await drive.deleteFile(f.id).catch(() => undefined)
  }
  // This computer's own copies of images no longer used.
  const keep = new Set(w?.images ?? [])
  for (const name of fs.existsSync(dir()) ? fs.readdirSync(dir()) : []) if (!keep.has(name)) fs.rmSync(file(name), { force: true })
  return got
}
