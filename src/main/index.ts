import { iconForNewWindow, startAppIcon } from './appIcon'
import { app, BrowserWindow, ipcMain, nativeImage, powerSaveBlocker, session, shell, systemPreferences } from 'electron'
import path from 'node:path'
import { PLATFORMS, channelKey, type Channel, type ChatTarget, type MediaCategory, type Platform, type Settings, type WallpaperState } from '@shared/types'
import { setupAppMenu } from './appMenu'
import { flushCookies, startSessionKeeper } from './sessionKeeper'
import { captureLog, recentLog } from './log'
import { actions, emit, pollSignedOutMembers, setPhoneSignIn, showMainWindow, start, state } from './hub'
import { cleanSaved } from './watchLater'
import { store } from './store'
import { startLinuxPads } from './linuxPads'
import { checkForUpdates, downloadUpdate, installUpdate, isSteamCopy, startUpdater } from './updater'
import { cancelPhoneSignIn, phoneSignInConfigured, signInOnPhone } from './googleAuth'
import { normalizeBindings } from '@shared/shortcuts'
import { hasTray, hidePopup, initMenubar, syncMenubar } from './menubar'
import { browserUserAgent, partition, sessionFor } from './net'
import { guardFullScreen, playerClosed, setAppFullScreen, windowOf } from './fullscreen'
import { closePip, openPip, registerPipControls, setPipRenderer, setupAutoPip } from './pip'
import { closeCast, registerCast } from './cast'
import { youtubeChapters } from './providers/youtube'
import { quietly, syncNow, syncOnFocus, syncSignIn, syncSignOut } from './sync'
import { adoptWallpapers, setWallpapers, wallpaperState } from './wallpapers'
import { setX11DesktopFile } from './x11DesktopFile'
import { getEvents } from './events'
import { installTwitchAdFilter, prepareTwitchPlayer, twitchPlayerStalled } from './twitchAds'
import { xChatMessages, xPostDetail } from './providers/x'
import { downloadMedia } from './download'
import { X_TABS, type XTab } from '@shared/types'
import { chatEmotes, prepareChat, rememberYouTubeEmotes, sendChat } from './chat'
import { LINKS_PARTITION, TWITCH_PLAYER_PARTITION } from '@shared/urls'
import { version } from '../../package.json'
import { applyNativeTheme, getSettings, onSettingsChange, updateSettings, validateShortcuts } from './settings'

// Embedded players (notably Rumble's) otherwise wait for a click inside the webview before playing.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

// Global shortcuts (the menu-bar popup's) in a Wayland session: there an app can't watch the keyboard
// itself, so Chromium asks the desktop through its GlobalShortcuts portal (KDE asks once to confirm
// them, and lists them in System Settings → Shortcuts). On X11 the old way still works.
if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')

// The Flatpak's launcher entry is <its id>.desktop. Electron names the window after this (its X11
// WM_CLASS, or Wayland app_id), which is how the dock and task switcher match a window to its entry
// and show its icon; and it's who the desktop's portals (the shortcuts one) take StreamHub to be.
if (process.platform === 'linux' && process.env.FLATPAK_ID) app.setDesktopName(`${process.env.FLATPAK_ID}.desktop`)

// Kept from the start, for bug reports (see log.ts).
captureLog()

const ALLOWED_PARTITIONS = new Set([...PLATFORMS.map(partition), TWITCH_PLAYER_PARTITION, LINKS_PARTITION])
const ICON = path.join(__dirname, '../../resources/icon.png')
const isMac = process.platform === 'darwin'
/**
 * Open in Big Picture this time: `--big-picture` on the command line, or launched from Steam's
 * Game Mode (gamepad UI, e.g. on a Steam Deck), where there's only a controller.
 */
const LAUNCH_BIG_PICTURE = process.argv.includes('--big-picture') || process.env.SteamGamepadUI === '1' || process.env.XDG_CURRENT_DESKTOP === 'gamescope'
/**
 * Big Picture is the whole app: the copy the Steam installer put in your Steam library (made for the
 * TV and the controller, with its own Settings screen). `--big-picture-only` or
 * STREAMHUB_BIG_PICTURE_ONLY=1 does the same anywhere (for trying it out).
 */
const BIG_PICTURE_ONLY = isSteamCopy() || process.argv.includes('--big-picture-only') || process.env.STREAMHUB_BIG_PICTURE_ONLY === '1'
/** Steam's Game Mode (gamescope): the app is alone on screen, with only a controller. */
const GAME_MODE = process.platform === 'linux' && (process.env.SteamGamepadUI === '1' || process.env.XDG_CURRENT_DESKTOP === 'gamescope' || Boolean(process.env.GAMESCOPE_WAYLAND_DISPLAY))
const PRELOAD = path.join(__dirname, '../preload/index.js')
// The Steam copy runs in Desktop Mode (KDE, where Chromium keeps its encryption key in KWallet) and
// in Game Mode (no wallet there, so a built-in key). Sign-ins saved in one mode couldn't be read in
// the other: Sync with Google and YouTube looked on but failed, with no way back. One key for both.
if (isSteamCopy()) app.commandLine.appendSwitch('password-store', 'basic')
let mainWindow: BrowserWindow | null = null

/** Loads the renderer bundle; `view` selects an alternate root (e.g. the menu-bar popup). */
function loadRenderer(win: BrowserWindow, view?: string, extra: Record<string, string> = {}): Promise<void> {
  const query = view ? { view, ...extra } : extra
  if (process.env.ELECTRON_RENDERER_URL) {
    const qs = new URLSearchParams(query).toString()
    return win.loadURL(process.env.ELECTRON_RENDERER_URL + (qs ? `?${qs}` : ''))
  }
  return win.loadFile(path.join(__dirname, '../renderer/index.html'), { query })
}

function setupSessions(): void {
  const ua = browserUserAgent()
  app.userAgentFallback = ua
  for (const p of PLATFORMS) sessionFor(p).setUserAgent(ua)
  installTwitchAdFilter(ua)

  // Streams the app's own <video> plays (hls.js, or native HLS when the UI is served over http in dev):
  // - Kick's clip host sends no CORS header, so clip playlists couldn't be read;
  // - X's video host (pscp.tv) only answers x.com's pages: it turns any other Origin away, and its
  //   CORS header names x.com. Its requests go out as x.com's, and the answer is opened to the app.
  // One listener per session and event, so both are here.
  const X_VIDEO = ['https://*.pscp.tv/*', 'https://*.video.pscp.tv/*']
  const isXVideo = (url: string): boolean => /^https:\/\/[\w.-]+\.pscp\.tv\//.test(url)
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: X_VIDEO }, (details, cb) => {
    const headers = details.requestHeaders
    for (const k of Object.keys(headers)) if (/^(origin|referer)$/i.test(k)) delete headers[k]
    headers.Origin = 'https://x.com'
    headers.Referer = 'https://x.com/'
    cb({ requestHeaders: headers })
  })
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://clips.kick.com/*', ...X_VIDEO] }, (details, cb) => {
    const headers = details.responseHeaders ?? {}
    if (isXVideo(details.url)) {
      for (const k of Object.keys(headers)) if (/^access-control-allow-(origin|credentials)$/i.test(k)) delete headers[k]
      headers['Access-Control-Allow-Origin'] = ['*']
    } else if (!Object.keys(headers).some((k) => k.toLowerCase() === 'access-control-allow-origin')) headers['Access-Control-Allow-Origin'] = ['*']
    cb({ responseHeaders: headers })
  })

  // YouTube's embed player rejects playback (error 153) without a referrer identifying the embedder.
  sessionFor('youtube').webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*'] }, (details, cb) => {
    details.requestHeaders.Referer ||= 'https://streamhub.app/'
    cb({ requestHeaders: details.requestHeaders })
  })
}

/**
 * The Flatpak runs on X11 (XWayland under a Wayland desktop, see package.json's flatpak args), where
 * the window names its launcher entry itself before it first shows (x11DesktopFile.ts): that's how
 * the dock knows it's StreamHub and shows its icon.
 */
const NAME_X11_ENTRY = process.platform === 'linux' && Boolean(process.env.FLATPAK_ID)

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: !NAME_X11_ENTRY,
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    title: 'StreamHub',
    // Linux: at most 256 px. The window carries its icon itself on X11 (the dock's fallback), and the
    // full 1024 px one is too big to fit there, which left the window with no icon at all.
    icon: process.platform === 'linux' ? nativeImage.createFromPath(ICON).resize({ width: 256, height: 256, quality: 'best' }) : ICON,
    // macOS: translucent window over the native material, like the Glaze app.
    ...(isMac
      ? { vibrancy: 'under-window' as const, visualEffectState: 'active' as const, backgroundColor: '#00000000' }
      : { backgroundColor: '#1c1c1e' }),
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 15 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      webviewTag: true
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  if (NAME_X11_ENTRY) {
    const handle = win.getNativeWindowHandle()
    const named = setX11DesktopFile(handle.length >= 4 ? handle.readUInt32LE(0) : 0, process.env.FLATPAK_ID!)
    // Shown either way, and without waiting long on an X server that doesn't answer.
    void Promise.race([named, new Promise((r) => setTimeout(r, 1500))])
      .catch((e) => console.warn('[window] couldn’t name the launcher entry:', (e as Error).message))
      .finally(() => !win.isDestroyed() && win.show())
  }
  loadRenderer(win)
  mainWindow = win
  iconForNewWindow(win)
  setupAutoPip(win)
  guardFullScreen(win, win.webContents)
  win.on('focus', syncOnFocus)
  // Linux with the Steam copy, or in Game Mode: controllers are also read from the input devices.
  if (process.platform === 'linux' && (GAME_MODE || BIG_PICTURE_ONLY)) {
    const stopPads = startLinuxPads(win.webContents)
    // What the Steam keyboard sends to Big Picture's text boxes (lib/bigPicture.ts), and the
    // player's rebuilds when its picture is lost (BpPlayer.tsx), into the log.
    win.webContents.on('console-message', (e) => {
      if (e.message.startsWith('[bp-typing]') || e.message.startsWith('[bp-player]')) console.log(e.message)
    })
    win.on('closed', stopPads)
  }
  // Windows/Linux: with the tray on, closing the window hides it to the tray (as tray apps do there),
  // so the app keeps running and reopens instantly; quitting from the tray menu really quits.
  win.on('close', (e) => {
    if (!isMac && !quitting && hasTray()) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  return win
}

app.on('web-contents-created', (_, contents) => {
  // Only allow <webview>s on the per-platform partitions, and never with a preload script.
  // A player <webview>'s fullscreen takes over its window; see fullscreen.ts.
  contents.on('did-attach-webview', (_, guest) => {
    const win = windowOf(contents)
    if (win) guardFullScreen(win, guest)
  })
  contents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    if (!ALLOWED_PARTITIONS.has(params.partition) || !/^https:\/\//.test(params.src)) e.preventDefault()
  })
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (openYouTubeChatInBrowser(contents, url)) return { action: 'deny' }
      if (/^https?:/.test(url)) shell.openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (e, url) => {
      if (openYouTubeChatInBrowser(contents, url)) e.preventDefault()
    })
  }
})

/**
 * YouTube's chat page in StreamHub isn't signed in (Google refuses sign-ins inside apps), so what
 * needs it there (voting in a poll, the page's own chat box) leads to Google's sign-in. Instead, the
 * stream's chat opens in the browser, which is signed in, to vote or chat there. True if handled.
 */
function openYouTubeChatInBrowser(contents: Electron.WebContents, url: string): boolean {
  if (!/^https:\/\/(accounts\.google\.com\/|(www\.|m\.)?youtube\.com\/signin)/.test(url)) return false
  const page = contents.getURL()
  if (!/^https:\/\/www\.youtube\.com\/live_chat/.test(page)) return false
  const v = new URL(page).searchParams.get('v')
  if (!v || !/^[\w-]{11}$/.test(v)) return false
  void shell.openExternal(`https://www.youtube.com/live_chat?is_popout=1&v=${v}`)
  return true
}

const isPlatform = (p: unknown): p is Platform => PLATFORMS.includes(p as Platform)
const ID = /^[\w.-]{1,64}$/
const isChatTarget = (t: unknown): t is ChatTarget => {
  const c = t as ChatTarget | null
  return Boolean(c) && isPlatform(c!.platform) && ID.test(String(c!.channelId)) && (c!.streamId === undefined || ID.test(c!.streamId)) && (c!.chatId === undefined || ID.test(c!.chatId)) && (c!.channelName === undefined || (typeof c!.channelName === 'string' && c!.channelName.length <= 100))
}

function registerIpc(): void {
  ipcMain.handle('state', () => state())
  ipcMain.handle('login', (_, p) => isPlatform(p) && actions.login(p))
  ipcMain.handle('logout', (_, p) => isPlatform(p) && actions.logout(p))
  ipcMain.handle('refresh', () => actions.refresh())
  ipcMain.handle('channel-page', (_, key: string) => actions.getChannelPage(String(key)))
  ipcMain.handle('load-more', (_, key: string, category: MediaCategory, cursor: string) =>
    ['streams', 'videos', 'clips'].includes(category) ? actions.loadMore(String(key), category, String(cursor)) : { items: [], cursor: null }
  )
  ipcMain.handle('channel-about', (_, key: string) => actions.getAbout(String(key)))
  ipcMain.handle('channel-search', (_, key: string, query: string, cursor?: string) =>
    actions.searchChannel(String(key), String(query), cursor ? String(cursor) : undefined)
  )
  ipcMain.handle('channel-playlists', (_, key: string, cursor?: string) => actions.getChannelPlaylists(String(key), cursor ? String(cursor) : undefined))
  ipcMain.handle('playlist-page', (_, id: string, cursor?: string) => actions.getPlaylistPage(String(id), cursor ? String(cursor) : undefined))
  ipcMain.handle('channel-together', (_, key: string) => actions.getTogether(String(key)))
  ipcMain.handle('watch-guest', (_, ch: Partial<Channel> | null) => {
    if (!ch || !isPlatform(ch.platform) || !ID.test(String(ch.id))) throw new Error('Not a channel')
    const avatarUrl = typeof ch.avatarUrl === 'string' && /^https:\/\//.test(ch.avatarUrl) ? ch.avatarUrl : undefined
    const displayName = typeof ch.displayName === 'string' && ch.displayName.trim() ? ch.displayName.slice(0, 100) : String(ch.id)
    return actions.watchGuest({ key: channelKey(ch.platform, String(ch.id)), platform: ch.platform, id: String(ch.id), displayName, avatarUrl })
  })
  ipcMain.handle('follow-channel', (_, key: string) => actions.follow(String(key)))
  ipcMain.handle('toggle-mute', (_, key: string) => actions.toggleMute(String(key)))
  ipcMain.handle('accent-color', () =>
    isMac || process.platform === 'win32' ? `#${systemPreferences.getAccentColor().slice(0, 6)}` : null
  )
  ipcMain.handle('open-external', (_, url: string) => /^https:\/\//.test(url) && shell.openExternal(url))
  ipcMain.handle('feedback-info', () => ({ version, steam: isSteamCopy(), log: recentLog() }))
  ipcMain.handle('wallpapers-get', () => wallpaperState())
  ipcMain.handle('wallpapers-set', (_, w: WallpaperState, adopt?: boolean) => (adopt ? adoptWallpapers(w, quietly) : setWallpapers(w)))
  ipcMain.handle('update-settings', (_, patch: Partial<Settings>) => {
    // Shortcuts go through set-shortcuts (validated); everything else is merged as-is.
    const { shortcuts: _ignored, ...rest } = patch ?? {}
    updateSettings(rest)
  })
  ipcMain.handle('set-shortcuts', (_, bindings: unknown) => {
    const clean = normalizeBindings(bindings)
    const error = validateShortcuts(clean)
    if (error) return { success: false, error }
    updateSettings({ shortcuts: clean })
    return { success: true }
  })
  ipcMain.handle('open-pip', (_, t: { platform?: unknown; url?: unknown; hls?: unknown; startAt?: unknown; live?: unknown }) => {
    if (!isPlatform(t?.platform) || typeof t.url !== 'string' || !/^https:\/\//.test(t.url)) return false
    return openPip({ platform: t.platform, url: t.url, hls: t.hls === true, startAt: Number(t.startAt) || 0, live: t.live === true })
  })
  ipcMain.handle('menubar-pick', (_, key: string) => {
    hidePopup()
    return actions.pickFromMenubar(String(key))
  })
  ipcMain.handle('menubar-hide', () => hidePopup())
  ipcMain.handle('close-pip', () => void closePip())
  ipcMain.handle('get-events', () => getEvents())
  // A player is on screen and playing (Big Picture): the screen stays on (no dimming or sleep).
  ipcMain.on('keep-awake', (e, on: unknown) => keepAwake(e.sender, on === true))
  ipcMain.on('twitch-prepare', (_, login: unknown) => typeof login === 'string' && prepareTwitchPlayer(login))
  ipcMain.handle('twitch-stalled', (_, login: unknown, reason: unknown) => typeof login === 'string' && twitchPlayerStalled(login, String(reason)))
  ipcMain.handle('chat-send', (_, t: unknown, text: unknown) =>
    isChatTarget(t) && typeof text === 'string' ? sendChat(t, text) : { ok: false, error: 'Bad request' }
  )
  ipcMain.on('chat-prepare', (_, t: unknown) => {
    if (isChatTarget(t)) void prepareChat(t).catch(() => undefined)
  })
  ipcMain.handle('x-chat', (_, id: unknown, cursor: unknown) =>
    typeof id === 'string' && /^\w+$/.test(id) ? xChatMessages(id, typeof cursor === 'string' && /^\d+$/.test(cursor) ? cursor : undefined) : { messages: [], cursor: undefined }
  )
  ipcMain.handle('x-post-detail', (_, id: unknown, cursor: unknown) => {
    if (typeof id !== 'string' || !/^\d{1,25}$/.test(id)) throw new Error('Not a post')
    return xPostDetail(id, typeof cursor === 'string' && cursor.length < 500 ? cursor : undefined)
  })
  ipcMain.handle('download-media', (e, url: unknown, filename: unknown) =>
    typeof url === 'string' && typeof filename === 'string' ? downloadMedia(BrowserWindow.fromWebContents(e.sender), url, filename) : false
  )
  ipcMain.handle('x-timeline', (_, key: unknown, tab: unknown, cursor: unknown) =>
    typeof key === 'string' && X_TABS.includes(tab as XTab)
      ? actions.xTimeline(key, tab as XTab, typeof cursor === 'string' && cursor.length < 500 ? cursor : undefined)
      : { posts: [], cursor: null }
  )
  ipcMain.handle('chat-emotes', (_, t: unknown) => (isChatTarget(t) ? chatEmotes(t).catch(() => []) : []))
  ipcMain.on('chat-emotes-seen', (_, t: unknown, seen: unknown) => {
    if (isChatTarget(t) && t.platform === 'youtube' && Array.isArray(seen)) {
      rememberYouTubeEmotes(
        t.channelId,
        seen.slice(0, 200).filter((e): e is { code: string; url: string } => typeof e?.code === 'string' && typeof e?.url === 'string')
      )
    }
  })
  ipcMain.handle('launch-big-picture', () => LAUNCH_BIG_PICTURE || BIG_PICTURE_ONLY)
  ipcMain.handle('big-picture-only', () => BIG_PICTURE_ONLY)
  ipcMain.handle('game-mode', () => GAME_MODE)
  ipcMain.handle('phone-sign-in-available', () => phoneSignInConfigured())
  ipcMain.handle('quit-app', () => app.quit())
  // Google sign-in (Sync, or YouTube) approved on a phone: the code to show goes out in the state.
  ipcMain.handle('google-phone-signin', (_, target: unknown) => {
    const what = target === 'sync' ? 'sync' : 'youtube'
    return signInOnPhone(
      (code) => setPhoneSignIn({ target: what, ...code }),
      () => (what === 'sync' ? syncSignIn() : actions.login('youtube'))
    ).finally(() => setPhoneSignIn(null))
  })
  ipcMain.handle('google-phone-cancel', () => cancelPhoneSignIn())
  ipcMain.handle('player-closed', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) playerClosed(win)
  })
  ipcMain.handle('set-fullscreen', (e, on: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win && !win.isDestroyed()) setAppFullScreen(win, on === true)
  })
  ipcMain.handle('saved-toggle', (_, item: unknown) => {
    const clean = cleanSaved(item)
    if (clean) actions.saved.toggle(clean)
  })
  ipcMain.handle('saved-remove', (_, id: string) => actions.saved.remove(String(id)))
  ipcMain.handle('update-check', () => checkForUpdates())
  ipcMain.handle('update-download', () => downloadUpdate())
  ipcMain.handle('update-install', () => installUpdate())
  ipcMain.handle('yt-playlists-list', () => actions.playlists.list())
  ipcMain.handle('yt-playlists-import', (_, ids: unknown) => actions.playlists.import(Array.isArray(ids) ? ids.map(String) : []))
  ipcMain.handle('yt-playlists-refresh', (_, id?: string) => actions.playlists.refresh(id ? String(id) : undefined))
  ipcMain.handle('yt-playlists-remove', (_, id: string) => actions.playlists.remove(String(id)))
  ipcMain.handle('saved-reorder', (_, sourceId: string, targetId: string) => actions.saved.reorder(String(sourceId), String(targetId)))
  ipcMain.handle('video-chapters', (_, platform: unknown, mediaId: unknown) =>
    platform === 'youtube' && typeof mediaId === 'string' && /^[\w-]{11}$/.test(mediaId) ? youtubeChapters(mediaId) : []
  )
  ipcMain.handle('sync-sign-in', () => syncSignIn())
  ipcMain.handle('sync-sign-out', () => syncSignOut())
  ipcMain.handle('sync-now', () => syncNow())
  registerPipControls()
  registerCast()
}

onSettingsChange((next, prev) => {
  if (next.theme !== prev.theme) applyNativeTheme(next.theme)
  // A newly combined channel's other members may be on a platform not signed in here.
  if (JSON.stringify(next.combined) !== JSON.stringify(prev.combined)) void pollSignedOutMembers(true)
  if (JSON.stringify(next.shortcuts) !== JSON.stringify(prev.shortcuts)) setupAppMenu(() => mainWindow)
  if (JSON.stringify(next.shortcuts) !== JSON.stringify(prev.shortcuts) || JSON.stringify(next.menubar) !== JSON.stringify(prev.menubar))
    syncMenubar()
  emit()
})

// One StreamHub at a time: opening it again while it runs (say from the Start menu, with the window
// closed to the tray) brings back the window that's already running instead of a second copy.
if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (!app.isReady()) return
  if (mainWindow) showMainWindow()
  else start(createWindow())
})

/** Players keeping the screen on, by the page that asked (one blocker for all of them). */
const awake = new Set<number>()
let awakeBlocker: number | null = null
function keepAwake(sender: Electron.WebContents, on: boolean): void {
  if (on && !awake.has(sender.id)) {
    awake.add(sender.id)
    sender.once('destroyed', () => keepAwake(sender, false))
  } else if (!on) awake.delete(sender.id)
  if (awake.size && awakeBlocker === null) awakeBlocker = powerSaveBlocker.start('prevent-display-sleep')
  else if (!awake.size && awakeBlocker !== null) {
    powerSaveBlocker.stop(awakeBlocker)
    awakeBlocker = null
  }
}

/**
 * Chromium's processes going away: into the log (last-run.log on Steam, and Feedback), and the
 * windows are told when the GPU process goes, since a player's picture can stay black after it
 * restarts (Steam's Game Mode) until the player is rebuilt. A window's own page is reloaded.
 */
function watchProcesses(): void {
  app.on('child-process-gone', (_, d) => {
    console.warn(`[process] ${d.type}${d.name ? ` (${d.name})` : ''} ${d.reason}, exit code ${d.exitCode}`)
    if (d.type === 'GPU') for (const w of BrowserWindow.getAllWindows()) if (!w.webContents.isDestroyed()) w.webContents.send('gpu-gone')
  })
  app.on('render-process-gone', (_, contents, d) => {
    console.warn(`[process] page ${d.reason} (exit code ${d.exitCode}): ${contents.getType()} ${contents.getURL().slice(0, 80)}`)
    const win = BrowserWindow.fromWebContents(contents)
    if (win && win.webContents === contents && d.reason !== 'clean-exit') setTimeout(() => !contents.isDestroyed() && contents.reload(), 500)
  })
}

app.whenReady().then(() => {
  watchProcesses()
  // The keychain read for saved sign-ins (Google) runs alongside startup rather than when first needed.
  store.warmSecrets()
  setupSessions()
  registerIpc()
  applyNativeTheme(getSettings().theme)
  setupAppMenu(() => mainWindow)
  const win = createWindow()
  start(win)
  startAppIcon(() => mainWindow)
  // Sign-ins don't run out: sites are visited now and then, and a signed-out answer is recovered
  // from (a visit, then the newest sign-in from Sync with Google) before it's reported.
  startSessionKeeper((p) => Boolean(store.get('usernames')[p]), () => syncNow())
  startUpdater(emit)
  setPipRenderer((win, query) => loadRenderer(win, 'pip', query))
  initMenubar({
    preload: PRELOAD,
    loadRenderer,
    showMain: () => (mainWindow ? showMainWindow() : start(createWindow()))
  })
  app.on('activate', () => {
    if (!mainWindow) start(createWindow())
  })
})

let quitting = false
app.on('before-quit', () => {
  quitting = true
  closeCast()
  void flushCookies()
})

app.on('window-all-closed', () => {
  // Like macOS, keep running (live alerts, tray popup) in the Windows/Linux system tray while it's on;
  // "Open StreamHub" in the tray brings the window back and "Quit StreamHub" quits.
  if (process.platform !== 'darwin' && !hasTray()) app.quit()
})
