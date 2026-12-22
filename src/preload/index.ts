import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { LinuxPad } from '@shared/linuxPads'
import type { Api, AppState, CastStatus, ChannelPageData, ShortcutAction, WallpaperState } from '@shared/types'

function subscribe<T>(channel: string, cb: (v: T) => void): () => void {
  const handler = (_: IpcRendererEvent, v: T): void => cb(v)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: Api = {
  getState: () => ipcRenderer.invoke('state'),
  login: (p) => ipcRenderer.invoke('login', p),
  logout: (p) => ipcRenderer.invoke('logout', p),
  refresh: () => ipcRenderer.invoke('refresh'),
  getChannelPage: (key) => ipcRenderer.invoke('channel-page', key),
  loadMore: (key, category, cursor) => ipcRenderer.invoke('load-more', key, category, cursor),
  getAbout: (key) => ipcRenderer.invoke('channel-about', key),
  searchChannel: (key, query, cursor) => ipcRenderer.invoke('channel-search', key, query, cursor),
  getChannelPlaylists: (key, cursor) => ipcRenderer.invoke('channel-playlists', key, cursor),
  getPlaylistPage: (id, cursor) => ipcRenderer.invoke('playlist-page', id, cursor),
  getTogether: (key) => ipcRenderer.invoke('channel-together', key),
  watchGuest: (channel) => ipcRenderer.invoke('watch-guest', channel),
  followChannel: (key) => ipcRenderer.invoke('follow-channel', key),
  toggleMute: (key) => ipcRenderer.invoke('toggle-mute', key),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  feedbackInfo: () => ipcRenderer.invoke('feedback-info'),
  getAccentColor: () => ipcRenderer.invoke('accent-color'),
  platform: process.platform,
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  setShortcuts: (bindings) => ipcRenderer.invoke('set-shortcuts', bindings),
  openPip: (target) => ipcRenderer.invoke('open-pip', target),
  xChat: (broadcastId, cursor) => ipcRenderer.invoke('x-chat', broadcastId, cursor),
  xTimeline: (key, tab, cursor) => ipcRenderer.invoke('x-timeline', key, tab, cursor),
  xPostDetail: (id, cursor) => ipcRenderer.invoke('x-post-detail', id, cursor),
  downloadMedia: (url, filename) => ipcRenderer.invoke('download-media', url, filename),
  sendChat: (target, text) => ipcRenderer.invoke('chat-send', target, text),
  prepareChat: (target) => ipcRenderer.send('chat-prepare', target),
  chatEmotes: (target) => ipcRenderer.invoke('chat-emotes', target),
  reportChatEmotes: (target, seen) => ipcRenderer.send('chat-emotes-seen', target, seen),
  closePip: () => ipcRenderer.invoke('close-pip'),
  castDevices: () => ipcRenderer.invoke('cast-devices'),
  castStatus: () => ipcRenderer.invoke('cast-status'),
  castPlay: (device, req) => ipcRenderer.invoke('cast-play', device, req),
  castStop: () => ipcRenderer.invoke('cast-stop'),
  onCastStatus: (cb) => subscribe<CastStatus>('cast-status', cb),
  twitchStalled: (login, reason) => ipcRenderer.invoke('twitch-stalled', login, reason),
  getEvents: () => ipcRenderer.invoke('get-events'),
  onTwitchAd: (cb) => subscribe<{ login: string; state: 'skipped' | 'playing' | null }>('twitch-ad', cb),
  twitchPrepare: (login) => ipcRenderer.send('twitch-prepare', login),
  keepAwake: (on) => ipcRenderer.send('keep-awake', on),
  onGpuGone: (cb) => subscribe<void>('gpu-gone', cb),
  onReloadStream: (cb) => subscribe<void>('reload-stream', cb),
  getWallpapers: () => ipcRenderer.invoke('wallpapers-get'),
  setWallpapers: (w, adopt) => ipcRenderer.invoke('wallpapers-set', w, adopt),
  onWallpapers: (cb) => subscribe<WallpaperState>('wallpapers', cb),
  setFullScreen: (on) => ipcRenderer.invoke('set-fullscreen', on),
  playerClosed: () => ipcRenderer.invoke('player-closed'),
  launchBigPicture: () => ipcRenderer.invoke('launch-big-picture'),
  bigPictureOnly: () => ipcRenderer.invoke('big-picture-only'),
  gameMode: () => ipcRenderer.invoke('game-mode'),
  phoneSignInAvailable: () => ipcRenderer.invoke('phone-sign-in-available'),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  phoneSignIn: (target) => ipcRenderer.invoke('google-phone-signin', target),
  cancelPhoneSignIn: () => ipcRenderer.invoke('google-phone-cancel'),
  toggleSaved: (item) => ipcRenderer.invoke('saved-toggle', item),
  removeSaved: (id) => ipcRenderer.invoke('saved-remove', id),
  reorderSaved: (sourceId, targetId) => ipcRenderer.invoke('saved-reorder', sourceId, targetId),
  checkForUpdates: () => ipcRenderer.invoke('update-check'),
  downloadUpdate: () => ipcRenderer.invoke('update-download'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  listYouTubePlaylists: () => ipcRenderer.invoke('yt-playlists-list'),
  importYouTubePlaylists: (ids) => ipcRenderer.invoke('yt-playlists-import', ids),
  refreshYouTubePlaylist: (id) => ipcRenderer.invoke('yt-playlists-refresh', id),
  removeYouTubePlaylist: (id) => ipcRenderer.invoke('yt-playlists-remove', id),
  getChapters: (platform, mediaId) => ipcRenderer.invoke('video-chapters', platform, mediaId),
  syncSignIn: () => ipcRenderer.invoke('sync-sign-in'),
  syncSignOut: () => ipcRenderer.invoke('sync-sign-out'),
  syncNow: () => ipcRenderer.invoke('sync-now'),
  pickFromMenubar: (key) => ipcRenderer.invoke('menubar-pick', key),
  hideMenubar: () => ipcRenderer.invoke('menubar-hide'),
  onState: (cb) => subscribe<AppState>('state', cb),
  onOpenChannel: (cb) => subscribe<string>('open-channel', cb),
  onShortcut: (cb) => subscribe<ShortcutAction>('shortcut', cb),
  onPipState: (cb) => subscribe<string | null>('pip-state', cb),
  onLinuxPads: (cb) => subscribe<LinuxPad[]>('linux-pad', cb),
  onChannelPage: (cb) => {
    const handler = (_: IpcRendererEvent, key: string, data: ChannelPageData): void => cb(key, data)
    ipcRenderer.on('channel-page', handler)
    return () => ipcRenderer.removeListener('channel-page', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)
