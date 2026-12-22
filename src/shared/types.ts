import type { LinuxPad } from './linuxPads'

export const PLATFORMS = ['twitch', 'youtube', 'kick', 'rumble', 'x'] as const
export type Platform = (typeof PLATFORMS)[number]

export const PLATFORM_LABEL: Record<Platform, string> = {
  twitch: 'Twitch',
  youtube: 'YouTube',
  kick: 'Kick',
  rumble: 'Rumble',
  x: 'X'
}

export interface Channel {
  /** `${platform}:${id}` — stable across follows refreshes */
  key: string
  platform: Platform
  /** twitch login, YouTube UC… id, kick slug, rumble path ("c/Name" or "user/Name"), X account id (numeric) */
  id: string
  displayName: string
  avatarUrl?: string
}

export interface LiveInfo {
  key: string
  title: string
  viewers?: number
  thumbnail?: string
  category?: string
  startedAt?: string
  /** YouTube video id / Rumble embed id (e.g. "v7f8h0u") / X broadcast id */
  streamId?: string
  /** Rumble numeric video id used by the chat popup */
  chatId?: string
  /** Rumble: the stream's video page (where its description is read from) */
  pageUrl?: string
  /** X: the stream's own HLS link, played by StreamHub's player rather than a player page. */
  hlsUrl?: string
}

export type MediaKind = 'vod' | 'video' | 'clip' | 'short'
export type MediaCategory = 'streams' | 'videos' | 'clips'

/** A past stream, upload, clip or Short shown on a channel page. */
export interface MediaItem {
  /** Platform id: Twitch video id / clip slug, YouTube video id, Kick video uuid / clip id, Rumble numeric id */
  id: string
  kind: MediaKind
  title: string
  thumbnail?: string
  durationText?: string
  viewCountText?: string
  /** Human-readable age ("3 days ago"). */
  publishedText?: string
  /** ISO date (exact or estimated from the age text), used to sort/filter clips. */
  publishedAt?: string
  /** Player page loaded in a webview. */
  playUrl?: string
  /** Direct HLS stream (Kick), played with hls.js. */
  hlsUrl?: string
}

/** A chapter of a video (YouTube). */
export interface VideoChapter {
  title: string
  /** Start, in seconds. */
  start: number
  thumbnail?: string
}

/** Everything on a channel's page: past streams, uploads and clips/Shorts, each with a paging cursor. */
export interface ChannelPageData {
  /** The channel's own banner (YouTube); other platforms get a brand banner. */
  bannerUrl?: string
  streams: MediaItem[]
  videos: MediaItem[]
  clips: MediaItem[]
  /** Opaque "load more" cursor per category; null when there's nothing further. */
  cursors: Record<MediaCategory, string | null>
  /** Whether the platform separates regular uploads from past streams (YouTube, Rumble). */
  hasVideos: boolean
  /** Short-form tab label, or null when the platform has none (Rumble). */
  clipsLabel: 'Clips' | 'Shorts' | null
}

/** A link or image panel from a channel's About section. */
export interface AboutPanel {
  title?: string
  /** Plain text; may contain bare URLs and markdown-style [text](url) links. */
  text?: string
  imageUrl?: string
  linkUrl?: string
}

/**
 * What's shown under a live stream: the channel's About section (Twitch, Kick) or the stream's own
 * description box (YouTube, Rumble).
 */
export interface ChannelAbout {
  kind: 'about' | 'description'
  /** The bio or description; may contain bare URLs and markdown-style links. */
  text?: string
  /** Social links. */
  links: Array<{ title: string; url: string }>
  panels: AboutPanel[]
}

/** A channel streaming with the one being watched (Twitch shared chat / Stream Together), or @mentioned in its title. */
export interface TogetherChannel {
  platform: Platform
  login: string
  displayName: string
  avatarUrl?: string
  live: boolean
  reason: 'together' | 'mention'
}

/** A Watch Later entry: a live stream (becomes its recording once it ends) or a past video. */
export interface SavedItem {
  /** `channel:<channelKey>` or `vod:<platform>:<media id>` */
  id: string
  kind: 'channel' | 'vod'
  channelKey: string
  platform: Platform
  displayName: string
  avatarUrl?: string
  /** Stream title at save time, or the video's title. */
  title?: string
  thumbnail?: string
  /** Video entries: what to play. */
  media?: MediaItem
  /**
   * Channel entries: the channel's newest past stream while the saved stream was still live, so the
   * stream's own recording can be told apart once it ends. "" = none; undefined = not read yet.
   */
  baselineId?: string
  savedAt: number
}

/** One of the signed-in account's YouTube playlists, as listed in the import picker. */
export interface YouTubePlaylistSummary {
  id: string
  title: string
  thumbnail?: string
  /** Number of videos, when YouTube says. */
  count?: number
}

/** One of a YouTube channel's public playlists, as listed on its channel page. */
export interface ChannelPlaylist {
  id: string
  title: string
  thumbnail?: string
  /** "12 videos", as YouTube shows it. */
  videoCountText?: string
}

/** A page of videos, with the cursor for the next one (null at the end). */
export interface MediaPage {
  items: MediaItem[]
  cursor: string | null
}

/** A YouTube playlist imported in Settings: shown on Home and played like Watch Later (read-only). */
export interface ImportedPlaylist {
  id: string
  title: string
  thumbnail?: string
  /** Its videos, in the playlist's order ('vod' entries). */
  items: SavedItem[]
  importedAt: number
  /** When its videos were last read from YouTube. */
  refreshedAt: number
}

export interface AccountInfo {
  platform: Platform
  connected: boolean
  username?: string
  error?: string
  /**
   * Desktop, YouTube: why your messages can't go out in YouTube chats as this account (the sign-in
   * can only read). Fixed by connecting YouTube again.
   */
  chatError?: string
}

/** Whose chat a message goes to: the channel (login, slug or id) and, for YouTube and Rumble, the stream's chat. */
export interface ChatTarget {
  platform: Platform
  channelId: string
  /** YouTube: the live video id. X: the broadcast id. */
  streamId?: string
  /** Rumble: the stream's chat id. */
  chatId?: string
  /** The channel's name, for its emotes' heading in the picker. */
  channelName?: string
}

/** A photo, video or GIF in an X post. */
export interface XMedia {
  type: 'photo' | 'video' | 'gif'
  /** The photo, or the video's poster frame. */
  url: string
  /** Videos and GIFs: an MP4 to play. */
  videoUrl?: string
  width?: number
  height?: number
  durationMs?: number
}

/**
 * The error X profiles fail with when X holds them back because the signed-in X account has no
 * birthday (X's error 409, "BirthdateRequired"). Screens check for it with isXBirthdayError and show
 * a notice with a link to X_BIRTHDAY_URL instead of an empty page.
 */
export const X_BIRTHDAY_ERROR = 'X is holding back posts until your X account has a birthday'
/** Where a birthday is added on x.com: Edit profile, which has the Birth date field. */
export const X_BIRTHDAY_URL = 'https://x.com/settings/profile'
export const isXBirthdayError = (message: string | null | undefined): boolean => Boolean(message?.includes(X_BIRTHDAY_ERROR))

/** A post on an X profile (its Posts, Replies, Reposts and Photos tabs). */
export interface XPost {
  id: string
  /** The post on x.com. */
  url: string
  author: { name: string; handle: string; avatar?: string }
  text: string
  /** ISO date. */
  createdAt?: string
  /** The @handle this answers. */
  replyTo?: string
  /** A repost: the name of the account that reposted it (the post itself is someone else's). */
  repostedBy?: string
  /** Replies tab: posts in the same conversation share this, oldest first. */
  thread?: string
  counts: { replies?: number; reposts?: number; likes?: number; views?: number }
  media: XMedia[]
  /** A quoted post. */
  quoted?: Omit<XPost, 'quoted' | 'thread' | 'repostedBy' | 'counts'>
}

/** A post opened on its own: the posts it answers, the post, and its replies (see Api.xPostDetail). */
export interface XPostDetail {
  /** The posts it answers, oldest first. */
  parents: XPost[]
  /** The post itself (null if X didn't return it, e.g. deleted). */
  post: XPost | null
  /** Replies; a conversation's posts share a `thread`, in order. */
  replies: XPost[]
  /** More replies. */
  cursor: string | null
}

/** The X profile tabs StreamHub draws as posts (past broadcasts and videos are the usual Past streams and Videos tabs). */
export type XTab = 'posts' | 'replies' | 'reposts' | 'photos'
export const X_TABS: XTab[] = ['posts', 'replies', 'reposts', 'photos']

/** A message in an X stream's chat (drawn by StreamHub; X has no chat page to show). */
export interface XChatMessage {
  /** X's timestamp id (nanoseconds), also the feed's cursor. */
  id: string
  user: string
  handle?: string
  avatar?: string
  text: string
}

export type ChatSendResult = { ok: true } | { ok: false; error: string; reconnect?: boolean }

/** An emote in the chat box's picker. Without `url` it's an emoji, shown as its text. */
export interface ChatEmote {
  /** What goes in the message. */
  code: string
  /** The name shown on hover (and searched). */
  name: string
  url?: string
  /** Subscribers only (you may not be able to use it). */
  locked?: boolean
}

export interface ChatEmoteSet {
  title: string
  emotes: ChatEmote[]
}

/** One streamer's channels across platforms, shown as a single sidebar profile. */
export interface CombinedGroup {
  id: string
  /** Member shown in the sidebar (avatar + name). */
  mainKey: string
  /** Member opened to watch when the profile is clicked. */
  defaultKey: string
  memberKeys: string[]
}

export const SHORTCUT_ACTIONS = ['toggleSidebar', 'toggleChannels', 'multiView', 'pip', 'returnHome', 'toggleMenubarApp'] as const
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]

export const MENUBAR_THEMES = ['default', 'operagx', 'gummy', 'terminal', 'shortcuts'] as const
export type MenubarTheme = (typeof MENUBAR_THEMES)[number]

export interface Settings {
  /** Colorway id ("default" follows the system appearance). */
  theme: string
  menubar: {
    enabled: boolean
    /** Open picked channels on the platform's website instead of in StreamHub. */
    openInBrowser: boolean
    theme: MenubarTheme
  }
  /** Desktop notification when a followed channel goes live. */
  notifyLive: boolean
  /** Skip the ads Twitch stitches into streams (see main/twitchAds.ts). */
  blockTwitchAds: boolean
  /** 0–100: the volume every player starts at, the last one set in any of them (renderer lib/volume.ts). */
  volume?: number
  /** Move the playing video to picture-in-picture when the window is minimized or hidden. */
  pipOnMinimize: boolean
  /** Desktop: open straight into Big Picture mode when the app starts. */
  bigPictureOnStartup: boolean
  /** Look for a new version on launch and every few hours (main/updater.ts). */
  checkUpdates: boolean
  /** Also offer betas (GitHub pre-releases). A beta install gets them whatever this says. */
  betaUpdates?: boolean
  /** Accelerator overrides, any number per action, e.g. { toggleSidebar: ["Control+Command+S", "F5"] }. */
  shortcuts: Partial<Record<ShortcutAction, string[]>>
  combined: CombinedGroup[]
  /** Android: the dock's look, Android's own navigation bar or a floating one like the iPhone's. */
  androidDock?: 'bar' | 'floating'
  /** The app icon picked in Customization → App Icon (shared/appIcons.ts); "default" when unset. */
  appIcon?: string
  /** Holiday icons switch on by themselves on their dates (on unless turned off). */
  holidayIcons?: boolean
  /**
   * Desktop: links in a live stream's description open in a panel above the chat rather than in the
   * browser (on unless turned off).
   */
  linksInApp?: boolean
}

/** Sync with Google (main/sync.ts). */
export interface SyncStatus {
  signedIn: boolean
  /** The Google account syncing. */
  email?: string
  lastSync?: number
  syncing: boolean
  error?: string
}

/** The in-app updater (main/updater.ts). */
export interface UpdateStatus {
  /** This version. */
  current: string
  state: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  /** The newer version, once found. */
  version?: string
  notes?: string
  /** Its release page. */
  page?: string
  /** The newer version is a beta. */
  prerelease?: boolean
  /** 0–1 while downloading. */
  progress?: number
  error?: string
  /**
   * Whether this install can update itself in place; otherwise the update button opens the release
   * page (a development build, or a Linux install StreamHub can't find).
   */
  inApp: boolean
  /** Steam's Game Mode: installing closes StreamHub (start it again from the library) rather than restarting. */
  closesToInstall?: boolean
  lastCheck?: number
}

/** A Google sign-in waiting to be approved on a phone: enter `code` at `url` (google.com/device). */
export interface PhoneSignIn {
  target: 'sync' | 'youtube'
  code: string
  url: string
  expiresAt: number
}

export interface AppState {
  channels: Channel[]
  /** Channels you don't follow, opened to watch from a link (see Api.watchGuest). */
  guests?: Channel[]
  live: Record<string, LiveInfo>
  accounts: AccountInfo[]
  muted: string[]
  syncing: Platform[]
  settings: Settings
  shortcutDefaults: Record<ShortcutAction, string[]>
  /** Watch Later playlist, in the user's order. */
  watchLater: SavedItem[]
  /** Imported YouTube playlists, in import order. */
  ytPlaylists: ImportedPlaylist[]
  sync: SyncStatus
  update: UpdateStatus
  phoneSignIn: PhoneSignIn | null
}

export const channelKey = (platform: Platform, id: string): string => `${platform}:${id}`

/** An event the home page announces (main/events.ts, shared/events.json). Times are ISO dates. */
export interface StreamEvent {
  id: string
  name: string
  /** e.g. the year */
  edition?: string
  logo?: string
  /** The banner shows from here (a countdown) to endsAt. */
  announceFrom?: string
  startsAt: string
  endsAt: string
  /** A line about the schedule, e.g. "Opening act 4:30 PM PT · Show 5 PM PT". */
  schedule?: string
  /** The official streams, in order of preference: each can be watched, followed or not. */
  channels: { platform: Platform; id: string; displayName: string; avatarUrl?: string }[]
}

/** A follow list with each channel once (the first time it appears), however the platform paged it. */
export function uniqueChannels(channels: Channel[]): Channel[] {
  const seen = new Set<string>()
  return channels.filter((c) => !seen.has(c.key) && Boolean(seen.add(c.key)))
}

/** The home screen's wallpapers, as the page shows them (see renderer lib/background.ts). */
export interface WallpaperState {
  /** Data URLs. */
  images: string[]
  fit: 'cover' | 'contain' | 'fill'
  zoom: number
  rotation: number
  multiEnabled: boolean
}

export interface Api {
  getState(): Promise<AppState>
  login(p: Platform): Promise<void>
  logout(p: Platform): Promise<void>
  refresh(): Promise<void>
  getChannelPage(key: string): Promise<ChannelPageData>
  loadMore(key: string, category: MediaCategory, cursor: string): Promise<{ items: MediaItem[]; cursor: string | null }>
  /** The live channel's About section or stream description (see ChannelAbout). */
  getAbout(key: string): Promise<ChannelAbout>
  /** YouTube: the channel's videos matching `query` (YouTube's channel search), a page at a time. */
  searchChannel(key: string, query: string, cursor?: string): Promise<MediaPage>
  /** YouTube: the channel's public playlists, a page at a time. */
  getChannelPlaylists(key: string, cursor?: string): Promise<{ playlists: ChannelPlaylist[]; cursor: string | null }>
  /** YouTube: a public playlist's videos, in order, a page at a time. */
  getPlaylistPage(id: string, cursor?: string): Promise<MediaPage>
  /** Channels the live channel is streaming with, or mentions in its title (Twitch). */
  getTogether(key: string): Promise<TogetherChannel[]>
  /** Opens a channel you don't follow for watching (its key works like a followed one's until StreamHub quits). */
  watchGuest(channel: Channel): Promise<string>
  /** Follows a channel opened with watchGuest, on its platform (Twitch). */
  followChannel(key: string): Promise<{ ok: boolean; error?: string }>
  toggleMute(key: string): Promise<void>
  openExternal(url: string): Promise<void>
  /** For the Feedback button: the app's version, whether this is the Steam copy, and the recent log (safe to post). */
  feedbackInfo(): Promise<{ version: string; steam: boolean; log: string }>
  /** macOS/Windows system accent as #rrggbb, or null where unavailable */
  getAccentColor(): Promise<string | null>
  platform: string
  /** Merges a partial settings object (top-level keys replace, `menubar` merges). */
  updateSettings(patch: Partial<Omit<Settings, 'menubar'>> & { menubar?: Partial<Settings['menubar']> }): Promise<void>
  /** Validates and saves a shortcut; rebuilds the app menu and global shortcut. */
  setShortcuts(bindings: Partial<Record<ShortcutAction, string[]>>): Promise<{ success: boolean; error?: string }>
  /**
   * Plays a player URL (or, with `hls`, a direct HLS stream) in the native picture-in-picture window,
   * optionally starting at `startAt` seconds. Resolves false if it couldn't start.
   */
  /** Big Picture mode: full screen on or off for the window. */
  setFullScreen(on: boolean): Promise<void>
  /** A video player is being removed: the window leaves any fullscreen it had (see main/fullscreen.ts). */
  playerClosed(): Promise<void>
  /** Whether this launch should open in Big Picture (`--big-picture`, or Steam's Game Mode). */
  launchBigPicture(): Promise<boolean>
  /** The Steam copy: Big Picture is the whole app (no way out to the usual window). */
  bigPictureOnly(): Promise<boolean>
  /** Running in Steam's Game Mode (gamescope), where the app is all that's on screen. */
  gameMode(): Promise<boolean>
  /** Whether Google sign-in on a phone (QR code) is set up in this copy: YouTube only (Google doesn't allow Sync's Drive folder there). */
  phoneSignInAvailable(): Promise<boolean>
  quitApp(): Promise<void>
  /**
   * Signs in to Google (Sync, or YouTube) on a phone: the code to enter shows up in the state
   * (phoneSignIn) and this resolves once it's approved. Rejects if cancelled or it fails.
   */
  phoneSignIn(target: 'sync' | 'youtube'): Promise<void>
  cancelPhoneSignIn(): Promise<void>
  /** `live`: a live stream (no seeking controls). */
  openPip(target: { platform: Platform; url: string; hls?: boolean; startAt?: number; live?: boolean }): Promise<boolean>
  /**
   * X: a stream's chat messages after `cursor` (the last one's id; none for the recent ones). Waits a
   * couple of seconds for new ones; call again with the returned cursor to keep up.
   */
  xChat(broadcastId: string, cursor?: string): Promise<{ messages: XChatMessage[]; cursor?: string }>
  /** An X profile's posts, replies, reposts or photos, a page at a time (`cursor` from the last page). */
  xTimeline(key: string, tab: XTab, cursor?: string): Promise<{ posts: XPost[]; cursor: string | null }>
  /** An X post with its replies (`cursor`: more replies, from the last answer). */
  xPostDetail(id: string, cursor?: string): Promise<XPostDetail>
  /** Saves a photo or video from X (pbs.twimg.com, video.twimg.com) where the user picks. */
  downloadMedia(url: string, filename: string): Promise<boolean>
  /** Sends a message in a stream's chat as your account on its platform. `reconnect`: sign in (again) first. */
  sendChat(target: ChatTarget, text: string): Promise<ChatSendResult>
  /** Gets a stream's chat ready to send (connects and looks things up), so messages go out at once. */
  prepareChat(target: ChatTarget): void
  /** The emotes you can pick for a stream's chat, in sets (yours, the channel's, global, emoji). */
  chatEmotes(target: ChatTarget): Promise<ChatEmoteSet[]>
  /** YouTube: emotes seen in a chat's messages, kept for its picker (YouTube doesn't list them). */
  reportChatEmotes(target: ChatTarget, seen: Array<{ code: string; url: string }>): void
  /** Closes the PiP window (the in-app player resumes). */
  closePip(): Promise<void>
  /** TVs on the network to cast to (looks for a couple of seconds). */
  castDevices(): Promise<CastDevice[]>
  castStatus(): Promise<CastStatus>
  castPlay(device: CastDevice, req: CastPlayRequest): Promise<void>
  castStop(): Promise<void>
  onCastStatus(cb: (s: CastStatus) => void): () => void
  /** A live Twitch player froze or showed an error; resolves true when it should be reloaded. */
  twitchStalled(login: string, reason: string): Promise<boolean>
  /** Events for the home page's banner (main/events.ts). */
  getEvents(): Promise<StreamEvent[]>
  /** A Twitch channel's ad break started, ended, or changed between skipped and not (see shared/twitchAdFilter.ts). */
  onTwitchAd(cb: (e: { login: string; state: 'skipped' | 'playing' | null }) => void): () => void
  /** A Twitch player is about to open: the ad filter gets ad-free copies of the stream ready first. */
  twitchPrepare(login: string): void
  /** Keeps the screen on (no dimming or sleep) while true: a player is playing in Big Picture. */
  keepAwake(on: boolean): void
  /** Chromium's GPU process went away (and restarts): players may need rebuilding to show a picture again. */
  onGpuGone(cb: () => void): () => void
  /** ⌘R / Ctrl+R from the View menu: reload the stream being watched. */
  onReloadStream(cb: () => void): () => void
  /** The wallpapers as synced, or null if this computer has none on record yet. */
  getWallpapers(): Promise<WallpaperState | null>
  /** The user changed the wallpapers here; `adopt`: the page's own from before they synced (not a change). */
  setWallpapers(w: WallpaperState, adopt?: boolean): Promise<void>
  /** Wallpapers from another device, through Sync. */
  onWallpapers(cb: (w: WallpaperState) => void): () => void
  /** Adds the item to Watch Later, or removes it if it's already there. */
  toggleSaved(item: Omit<SavedItem, 'savedAt'>): Promise<void>
  removeSaved(id: string): Promise<void>
  /** Moves `sourceId` to `targetId`'s position. */
  reorderSaved(sourceId: string, targetId: string): Promise<void>
  /** A YouTube video's chapters (empty when it has none). */
  getChapters(platform: Platform, mediaId: string): Promise<VideoChapter[]>
  /** The YouTube account's playlists, for the import picker (needs YouTube connected). */
  listYouTubePlaylists(): Promise<YouTubePlaylistSummary[]>
  /** Imports these playlists (with their videos); already imported ones are refreshed. */
  importYouTubePlaylists(ids: string[]): Promise<void>
  /** Re-reads an imported playlist's videos from YouTube (all of them without an id). */
  refreshYouTubePlaylist(id?: string): Promise<void>
  removeYouTubePlaylist(id: string): Promise<void>
  /** Updater: look for a new version now, download it, then install it and restart. */
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  /** Sync with Google: sign in (opens the browser), sign out, sync now. */
  syncSignIn(): Promise<void>
  syncSignOut(): Promise<void>
  syncNow(): Promise<void>
  /** Menu-bar popup: open a channel (in StreamHub or the browser, per settings) and close the popup. */
  pickFromMenubar(key: string): Promise<void>
  hideMenubar(): Promise<void>
  onState(cb: (s: AppState) => void): () => void
  onOpenChannel(cb: (key: string) => void): () => void
  onShortcut(cb: (action: ShortcutAction) => void): () => void
  /** Player URL currently in picture-in-picture, or null when PiP closes. */
  onPipState(cb: (url: string | null) => void): () => void
  /** Controllers read from Linux's input devices (Steam copy and Game Mode; main/linuxPads.ts). */
  onLinuxPads(cb: (pads: LinuxPad[]) => void): () => void
  /** A channel page was (re)loaded from the site; pushes its fresh data. */
  onChannelPage(cb: (key: string, data: ChannelPageData) => void): () => void
}

/** A TV to cast to (Chromecast, Google TV, TV with Chromecast built in), found on the network. */
export interface CastDevice {
  id: string
  name: string
  model?: string
  host: string
  port: number
}

/** A video for the TV: what a player plays, and what the TV shows about it. */
export interface CastPlayRequest {
  platform: Platform
  url: string
  hls?: boolean
  startAt?: number
  title?: string
  subtitle?: string
  thumbnail?: string
}

/** What's being cast, and how it went. `device` null means not casting. */
export interface CastStatus {
  device: CastDevice | null
  state: 'idle' | 'loading' | 'playing' | 'error'
  /** The player URL the state is about. */
  url?: string
  error?: string
  /** Set when the video is from YouTube (only YouTube's own apps can cast it). */
  youtubeId?: string
}
