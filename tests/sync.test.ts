import { describe, expect, it } from 'vitest'
import type { Platform, SavedItem, Settings } from '@shared/types'
import {
  emptyDoc,
  emptyMeta,
  fromFields,
  incomingFields,
  localDoc,
  mergeDocs,
  mergeLogins,
  mergeWatchLater,
  noteStoreChange,
  stampChanges,
  syncOnce,
  type SyncCookie,
  type SyncDevice,
  type SyncDoc,
  type SyncedData,
  type SyncMeta
} from '@shared/sync'

const data = (over: Partial<SyncedData> = {}): SyncedData => ({ settings: { theme: 'default', notifyLive: true }, muted: [], follows: {}, ...over })
const item = (id: string, savedAt: number): SavedItem => ({ id, kind: 'vod', channelKey: 'twitch:a', platform: 'twitch', displayName: 'A', savedAt })

describe('sync fields', () => {
  it('syncs the wallpapers as one field, stamped only when they change', () => {
    const w = { images: ['abc.jpg'], fit: 'cover', zoom: 1, rotation: 0, multiEnabled: false }
    const meta = emptyMeta()
    // A device's own wallpapers on record for the first time (adopted, not stamped) go up as never changed…
    const local = localDoc(data({ wallpapers: w }), [], meta)
    expect(local.fields.wallpapers).toEqual({ at: 0, value: w })
    // …so the cloud's, where there are some, win.
    const cloud = { ...emptyDoc(), fields: { wallpapers: { at: 5, value: { ...w, images: ['def.png'] } } } }
    expect(incomingFields(local, mergeDocs(local, cloud)).wallpapers.value).toEqual({ ...w, images: ['def.png'] })
    // A change made here is stamped, and wins.
    const changed = { ...w, zoom: 2 }
    expect(noteStoreChange(meta, 'wallpapers', w, changed, { data: data({ wallpapers: changed }), watchLater: [] }, 9)).toBe(true)
    expect(meta.fieldAt.wallpapers).toBe(9)
    expect(fromFields({ wallpapers: changed }, data()).wallpapers).toEqual(changed)
  })

  it("doesn't count a fresh device's defaults as changes (so they can't replace combined channels)", () => {
    // A device that never saved settings writes them all out on its first change (here the theme).
    const defaults = { theme: 'default', notifyLive: true, combined: [] } as unknown as Settings
    const after = { ...defaults, theme: 'ocean' } as Settings
    const current = { data: data({ settings: after }), watchLater: [] }
    // Compared with the settings in effect before (defaults filled in), only the theme changed.
    const meta = emptyMeta()
    expect(noteStoreChange(meta, 'settings', defaults, after, current, 100)).toBe(true)
    expect(meta.fieldAt).toEqual({ 'settings.theme': 100 })
    // The cloud's combined channels (older) then still win over this device's empty default.
    const local = localDoc(current.data, [], meta)
    const remote = { ...emptyDoc(), fields: { 'settings.combined': { at: 50, value: [{ id: 'g', memberKeys: ['twitch:a', 'youtube:a'], mainKey: 'twitch:a', defaultKey: 'twitch:a' }] } } }
    expect(incomingFields(local, mergeDocs(local, remote))).toHaveProperty(['settings.combined'])
  })

  it('stamps only what changed', () => {
    const meta = emptyMeta()
    stampChanges(meta, { data: data(), watchLater: [] }, { data: data({ settings: { theme: 'ocean', notifyLive: true } }), watchLater: [] }, 100)
    expect(meta.fieldAt).toEqual({ 'settings.theme': 100 })
  })

  it('keeps the newer value of each field, from either side', () => {
    const meta = emptyMeta()
    meta.fieldAt['settings.theme'] = 200
    const local = localDoc(data({ settings: { theme: 'ocean', notifyLive: true } }), [], meta)
    const remote = localDoc(data({ settings: { theme: 'default', notifyLive: false } }), [], { ...emptyMeta(), fieldAt: { 'settings.theme': 100, 'settings.notifyLive': 150 } })
    const merged = mergeDocs(local, remote)
    expect(merged.fields['settings.theme'].value).toBe('ocean')
    expect(merged.fields['settings.notifyLive'].value).toBe(false)
    const incoming = incomingFields(local, merged)
    expect(Object.keys(incoming)).toEqual(['settings.notifyLive'])
    expect(fromFields({ 'settings.notifyLive': false, 'follows.kick': [], bogus: 1 }, data()).settings.notifyLive).toBe(false)
  })

  it('lets the cloud win on a new device (never-changed local values)', () => {
    const local = localDoc(data(), [], emptyMeta())
    const remote = localDoc(data({ muted: ['twitch:x'] }), [], { ...emptyMeta(), fieldAt: { muted: 5 } })
    expect(mergeDocs(local, remote).fields.muted.value).toEqual(['twitch:x'])
  })
})

describe('Watch Later merge', () => {
  it('unions items and honours removals', () => {
    const a = { items: [item('1', 10), item('2', 20)], removed: {}, orderAt: 50 }
    const b = { items: [item('2', 20), item('3', 30)], removed: { '1': 40 }, orderAt: 40 }
    const merged = mergeWatchLater(a, b)
    expect(merged.items.map((i) => i.id)).toEqual(['2', '3'])
  })

  it('brings back an item saved again after it was removed', () => {
    const merged = mergeWatchLater({ items: [item('1', 90)], removed: {}, orderAt: 90 }, { items: [], removed: { '1': 40 }, orderAt: 40 })
    expect(merged.items.map((i) => i.id)).toEqual(['1'])
  })

  it('records removals and reorders locally', () => {
    const meta = emptyMeta()
    stampChanges(meta, { data: data(), watchLater: [item('1', 1), item('2', 2)] }, { data: data(), watchLater: [item('2', 2)] }, 77)
    expect(meta.removed).toEqual({ '1': 77 })
    expect(meta.orderAt).toBe(77)
  })
})

describe('logins', () => {
  const cookie = (value: string): SyncCookie[] => [{ name: 'auth-token', value, domain: '.twitch.tv', path: '/', secure: true, httpOnly: false }]
  const signedIn = (...ps: Platform[]) => (p: Platform) => ps.includes(p)

  it('takes the newer sign-in per platform', () => {
    const remote = { twitch: { at: 100, cookies: cookie('r') }, kick: { at: 50, cookies: cookie('rk') } }
    const { entries, apply } = mergeLogins(remote, { kick: { at: 80, cookies: cookie('lk') } }, { twitch: 20, kick: 80 }, signedIn('twitch', 'kick'))
    expect(entries.kick?.cookies?.[0].value).toBe('lk')
    expect(entries.twitch?.cookies?.[0].value).toBe('r')
    expect(apply).toEqual(['twitch'])
  })

  it('keeps a sign-in made here before sync, but takes a sign-out from elsewhere', () => {
    expect(mergeLogins({ twitch: { at: 100, cookies: cookie('r') } }, {}, {}, signedIn('twitch')).apply).toEqual([])
    expect(mergeLogins({ twitch: { at: 100, cookies: null } }, {}, {}, signedIn('twitch')).apply).toEqual(['twitch'])
    expect(mergeLogins({ twitch: { at: 100, cookies: cookie('r') } }, {}, {}, signedIn()).apply).toEqual(['twitch'])
  })

  /** A device over a shared in-memory "Drive" file. */
  function fakeDevice(cloud: { doc: SyncDoc }, usernames: Partial<Record<Platform, string>>, jar: Partial<Record<Platform, SyncCookie[]>>) {
    let meta: SyncMeta = emptyMeta()
    let settings: Partial<Settings> = { theme: 'default' }
    const device: SyncDevice = {
      download: async () => JSON.parse(JSON.stringify(cloud.doc)),
      upload: async (doc) => void (cloud.doc = JSON.parse(JSON.stringify(doc))),
      data: () => ({ settings, muted: [], follows: {} }),
      watchLater: () => [],
      meta: () => meta,
      saveMeta: (m) => void (meta = m),
      applyFields: (patch) => void (settings = { ...settings, ...patch.settings }),
      setWatchLater: () => {},
      usernames: () => usernames,
      cookies: async (p) => jar[p] ?? [],
      applyLogin: async (p, cookies, username) => {
        if (cookies) {
          jar[p] = cookies
          usernames[p] = username ?? 'Signed in'
        } else {
          delete jar[p]
          delete usernames[p]
        }
      }
    }
    return { device, jar, usernames, settings: () => settings }
  }

  it('signs a new device in to the platforms of the first, with no passphrase', async () => {
    const cloud = { doc: emptyDoc() }
    const desktop = fakeDevice(cloud, { twitch: 'delvisonm' }, { twitch: cookie('token-1') })
    await syncOnce(desktop.device)
    expect(cloud.doc.logins.entries.twitch?.cookies?.[0].value).toBe('token-1')

    const phone = fakeDevice(cloud, {}, {})
    await syncOnce(phone.device)
    expect(phone.usernames.twitch).toBe('delvisonm')
    expect(phone.jar.twitch?.[0].value).toBe('token-1')
  })

  it('passes a renewed sign-in on to the other devices', async () => {
    const cloud = { doc: emptyDoc() }
    const desktop = fakeDevice(cloud, { kick: 'me' }, { kick: cookie('token-1') })
    await syncOnce(desktop.device)
    const deck = fakeDevice(cloud, {}, {})
    await syncOnce(deck.device)
    expect(deck.jar.kick?.[0].value).toBe('token-1')
    await syncOnce(desktop.device)

    // Kick renews the sign-in on the computer: the new cookies go up, and the Deck takes them.
    desktop.jar.kick = cookie('token-2')
    await syncOnce(desktop.device)
    expect(cloud.doc.logins.entries.kick?.cookies?.[0].value).toBe('token-2')
    await syncOnce(deck.device)
    expect(deck.jar.kick?.[0].value).toBe('token-2')

    // Nothing renewed since: no device's cookies change, and the Deck's copy doesn't go up again.
    const before = JSON.stringify(cloud.doc.logins)
    await syncOnce(deck.device)
    await syncOnce(desktop.device)
    expect(JSON.stringify(cloud.doc.logins)).toBe(before)
    expect(desktop.jar.kick?.[0].value).toBe('token-2')
  })

  it("keeps YouTube's Google sign-in on the device that made it, and drops old copies from the cloud", async () => {
    const google = (value: string): SyncCookie[] => [{ name: '__Secure-1PSIDTS', value, domain: '.google.com', path: '/', secure: true, httpOnly: true }]
    const cloud = { doc: emptyDoc() }
    // A copy uploaded by an older version.
    cloud.doc.logins.entries.youtube = { at: 50, cookies: google('phone-1') }
    const phone = fakeDevice(cloud, { youtube: 'me', twitch: 'me' }, { youtube: google('phone-1'), twitch: cookie('t') })
    const desktop = fakeDevice(cloud, {}, { youtube: google('desktop-1') })

    await syncOnce(phone.device)
    expect(cloud.doc.logins.entries.youtube).toBeUndefined()
    expect(cloud.doc.logins.entries.twitch?.cookies?.[0].value).toBe('t')

    await syncOnce(desktop.device)
    expect(desktop.jar.youtube?.[0].value).toBe('desktop-1')
    expect(desktop.jar.twitch?.[0].value).toBe('t')

    // Renewed on the phone: it stays there.
    phone.jar.youtube = google('phone-2')
    await syncOnce(phone.device)
    await syncOnce(desktop.device)
    expect(cloud.doc.logins.entries.youtube).toBeUndefined()
    expect(desktop.jar.youtube?.[0].value).toBe('desktop-1')
  })
})

describe('imported YouTube playlists', () => {
  it('sync as one field, newest list winning', () => {
    const playlist = { id: 'PL1', title: 'Mix', items: [], importedAt: 1, refreshedAt: 1 }
    const data: SyncedData = { settings: {}, muted: [], follows: {}, ytPlaylists: [playlist] }
    const meta = emptyMeta()
    meta.fieldAt.ytPlaylists = 200
    const local = localDoc(data, [], meta)
    expect(local.fields.ytPlaylists).toEqual({ at: 200, value: [playlist] })
    const remote: SyncDoc = { ...emptyDoc(), fields: { ytPlaylists: { at: 300, value: [] } } }
    const merged = mergeDocs(local, remote)
    expect(incomingFields(local, merged)).toEqual({ ytPlaylists: { at: 300, value: [] } })
    expect(fromFields({ ytPlaylists: [] }, data).ytPlaylists).toEqual([])
  })
})
