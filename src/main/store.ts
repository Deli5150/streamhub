import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { emptyMeta, type SyncedWallpapers, type SyncMeta } from '@shared/sync'
import type { Channel, ImportedPlaylist, LiveInfo, Platform, SavedItem, Settings } from '@shared/types'

interface Data {
  follows: Partial<Record<Platform, Channel[]>>
  muted: string[]
  usernames: Partial<Record<Platform, string>>
  /** When each platform's follows were last synced (survives restarts). */
  followsSyncedAt: Partial<Record<Platform, number>>
  /** Last known live status, shown immediately on launch while fresh status loads. */
  liveCache: { at: number; live: Record<string, LiveInfo> }
  /** User settings (see main/settings.ts for defaults). */
  settings: Partial<Settings>
  /** Watch Later playlist (see main/watchLater.ts). */
  watchLater: SavedItem[]
  /** Imported YouTube playlists (see ytPlaylists.ts). */
  ytPlaylists: ImportedPlaylist[]
  /** YouTube emotes seen in chats (main/chat.ts): YouTube's own, and each channel's, as code → picture. */
  ytEmotes: { youtube: Record<string, string>; channels: Record<string, Record<string, string>> }
  /** base64 of safeStorage-encrypted JSON values */
  secrets: Record<string, string>
  /** Sync with Google bookkeeping (see sync.ts). */
  syncMeta: SyncMeta
  /** The home screen's wallpapers, as synced (images in userData/wallpapers; see wallpapers.ts). */
  wallpapers?: SyncedWallpapers
}

type ChangeListener = <K extends keyof Data>(key: K, prev: Data[K], next: Data[K]) => void
const listeners: ChangeListener[] = []
/** Decrypted secrets, by their encrypted value (a new value is decrypted afresh). */
const decrypted = new Map<string, Promise<unknown>>()

const file = (): string => path.join(app.getPath('userData'), 'streamhub.json')
let data: Data | null = null
let saveTimer: NodeJS.Timeout | null = null

const defaults = (): Data => ({
  follows: {},
  muted: [],
  usernames: {},
  followsSyncedAt: {},
  liveCache: { at: 0, live: {} },
  settings: {},
  watchLater: [],
  ytPlaylists: [],
  ytEmotes: { youtube: {}, channels: {} },
  secrets: {},
  syncMeta: emptyMeta()
})

function load(): Data {
  if (data) return data
  try {
    data = { ...defaults(), ...(JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<Data>) }
  } catch {
    data = defaults()
  }
  return data
}

/** How long to wait before trying again after a save failed (the disk was full, say). */
const RETRY_SAVE_MS = 30_000

function save(delay = 200): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    // Written next to it and then swapped in, so a failed write (a full disk) never leaves a cut-off
    // file: the last good one stays until a whole new one is written. Everything is still in memory,
    // so a failed save is only tried again later, never an error.
    const tmp = `${file()}.tmp`
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true })
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
      fs.renameSync(tmp, file())
    } catch (e) {
      console.error('[store] couldn’t save, trying again in 30 s:', (e as Error).message)
      try {
        fs.rmSync(tmp, { force: true })
      } catch {
        // Nothing to clean up.
      }
      if (!saveTimer) save(RETRY_SAVE_MS)
    }
  }, delay)
}

export const store = {
  get<K extends keyof Data>(k: K): Data[K] {
    return load()[k]
  },
  set<K extends keyof Data>(k: K, v: Data[K]): void {
    const prev = load()[k]
    load()[k] = v
    save()
    for (const fn of listeners) fn(k, prev, v)
  },
  /** Called after every set, with the key's previous and new value. */
  onChange(fn: ChangeListener): void {
    listeners.push(fn)
  },
  /** Whether a secret is saved, without decrypting it (so without touching the OS keychain). */
  hasSecret(name: string): boolean {
    return Boolean(load().secrets[name])
  },
  /**
   * Decrypts a saved secret. Asynchronous on purpose: on macOS this reads the keychain, which can
   * show a password prompt (e.g. after an update changes the app's signature), and the synchronous
   * API froze the whole app until it was answered.
   */
  getSecret<T>(name: string): Promise<T | undefined> {
    const raw = load().secrets[name]
    if (!raw) return Promise.resolve(undefined)
    // Each saved value is decrypted once per run and kept in memory: the first keychain read can
    // take seconds, and the sign-ins are needed again every hour.
    let cached = decrypted.get(raw)
    if (!cached) {
      cached = (async () => {
        try {
          const text = (await safeStorage.isAsyncEncryptionAvailable())
            ? (await safeStorage.decryptStringAsync(Buffer.from(raw, 'base64'))).result
            : Buffer.from(raw, 'base64').toString('utf8')
          return JSON.parse(text) as unknown
        } catch (e) {
          decrypted.delete(raw)
          // Linux: saved with another key (Desktop Mode's KWallet vs Game Mode's, on a Steam Deck)
          // and unreadable for good. Forget it, so it shows as signed out with Sign in, rather than
          // signed in and failing. (macOS: a keychain prompt that was declined; ask again next time.)
          if (process.platform === 'linux' && load().secrets[name] === raw) {
            console.warn(`[store] the saved ${name} sign-in can't be read here; sign in again`, (e as Error).message)
            delete load().secrets[name]
            save()
          }
          return undefined
        }
      })()
      decrypted.set(raw, cached)
    }
    return cached as Promise<T | undefined>
  },
  /** Starts decrypting every saved secret now (at launch), so the keychain read is out of the way by the time one is needed. */
  warmSecrets(): void {
    for (const name of Object.keys(load().secrets)) void this.getSecret(name)
  },
  async setSecret(name: string, value: unknown): Promise<void> {
    const d = load()
    if (value === undefined || value === null) delete d.secrets[name]
    else {
      const text = JSON.stringify(value)
      d.secrets[name] = (await safeStorage.isAsyncEncryptionAvailable())
        ? (await safeStorage.encryptStringAsync(text)).toString('base64')
        : Buffer.from(text).toString('base64')
    }
    save()
  }
}
