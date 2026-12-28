# Changelog

What changed in each version of StreamHub. Each version's downloads are on its [GitHub Release](../../releases).

## [2.0.6]

Everything from 2.0.6-beta.1, for everyone, plus:

### New

- **See which past videos you've saved or queued.** On a channel's page, a video that's in your queue shows a "Queued" badge on its thumbnail, and one that's in your Watch Later playlist shows "Saved". The badges come and go as you add and remove videos. This works in StreamHub's usual view, in Big Picture mode and on your phone.

### Fixed

- **No more "A JavaScript error occurred" when your disk is full.** StreamHub showed this error each time it saved your settings while the disk had no space left. Now it keeps your changes and saves them once there's space again. A save that fails also no longer risks cutting your saved data short.
- **Clicking a "… is live" notification after closing StreamHub's window works.** It showed "Object has been destroyed" instead. Now it opens the window again with that channel. Picking a channel in the menu bar popup with the window closed does the same.

## [2.0.6-beta.1]

### Fixed

- **No more "A JavaScript error occurred" when your disk is full.** StreamHub showed this error each time it saved your settings while the disk had no space left. Now it keeps your changes and saves them once there's space again. A save that fails also no longer risks cutting your saved data short.
- **Clicking a "… is live" notification after closing StreamHub's window works.** It showed "Object has been destroyed" instead. Now it opens the window again with that channel. Picking a channel in the menu bar popup with the window closed does the same.

## [2.0.5]

Everything from the 2.0.5 betas, for everyone.

### Changed

- **The Linux download is the AppImage again** (`StreamHub-2.0.5-x86_64.AppImage`). The Flatpak from 2.0.4 is gone. If you installed the Flatpak, it won't update anymore: download the AppImage from this release, then remove the Flatpak (`flatpak uninstall app.streamhub.StreamHub`). You'll need to sign in again in the AppImage. AppImage copies and the Steam Deck installer's copies update as before.

### New

- **Your home screen wallpapers sync with Google.** Wallpapers you've added, and how they're shown (fit, zoom, rotation, several wallpapers at once), now follow you to your other computers with Sync with Google. The images are kept in StreamHub's private folder in your Google Drive, next to the sync file. Wallpapers you already had come along the first time you sync with this version. On a computer that already syncs, another computer's wallpapers take the place of its own. Phones keep their own wallpapers.

### Fixed

- **Sync with Google no longer erases your combined channels and settings.** When you turned on Sync on a new device (or one where you'd never changed a setting), the first setting you changed there sent all of that device's default settings to your other devices: no combined channels, the default theme, shortcuts and menu bar settings. Now only what you actually change is synced.
- **Linux: the live channels popup opens in the bottom right corner** of the screen, whether you open it from the tray icon or with its keyboard shortcut, on desktops that let apps place their windows.

## [2.0.5-beta.5]

### Fixed

- **Linux: StreamHub's icon shows in the dock on KDE Plasma** while it's open. In 2.0.5-beta.4, the dock button for StreamHub's window was still blank.

## [2.0.5-beta.4]

### New

- **Your home screen wallpapers sync with Google.** Wallpapers you've added, and how they're shown (fit, zoom, rotation, several wallpapers at once), now follow you to your other computers with Sync with Google. The images are kept in StreamHub's private folder in your Google Drive, next to the sync file. Wallpapers you already had come along the first time you sync with this version. On a computer that already syncs, another computer's wallpapers take the place of its own. Phones keep their own wallpapers.

### Fixed

- **Linux: StreamHub's icon shows in the dock** while it's open. Since 2.0.5-beta.3, the dock showed StreamHub's window without its icon.

## [2.0.5-beta.3]

### Fixed

- **Linux: the live channels popup opens in the bottom right corner** instead of the middle of the screen, whether you open it from the tray icon or with its keyboard shortcut.
- **Linux: the keyboard shortcut for the live channels popup works** (Ctrl+Alt+B unless you changed it). On KDE Plasma and other Wayland desktops, the desktop asks you once to allow StreamHub's shortcut; it's then listed under System Settings → Shortcuts.

## [2.0.5-beta.2]

### Fixed

- **Sync with Google no longer erases your combined channels and settings.** When you turned on Sync on a new device (or one where you'd never changed a setting), the first setting you changed there sent all of that device's default settings to your other devices: no combined channels, the default theme, shortcuts and menu bar settings. Now only what you actually change is synced.

## [2.0.5-beta.1]

### Fixed

- **YouTube sign-in works in the Linux Flatpak.** In the 2.0.4 Flatpak, signing in to YouTube said it "isn't set up in this copy of StreamHub". Twitch, Kick and Rumble sign-in were not affected.
- **StreamHub's icon shows in the Linux app launcher.** The Flatpak's launcher entry had no icon; only the running window did.

## [2.0.4]

### Changed

- **StreamHub for Linux is now a Flatpak** (`StreamHub-2.0.4-x86_64.flatpak`) instead of an AppImage. Double-click it to install it with your software center (Discover on a Steam Deck, or GNOME Software), or run `flatpak install --user StreamHub-2.0.4-x86_64.flatpak`. It shows up in your app menu and updates itself from inside the app, like on the other platforms. The Flatpak is added to this release a few minutes after the other downloads.
- If you already use the AppImage, it keeps updating as before, so there's no need to switch. If you do switch, you'll need to sign in again. The Steam Deck installer hasn't changed.

## [2.0.3]

Everything from the 2.0.3 betas (2.0.3-beta.1 to 2.0.3-beta.4), for everyone.

### New

- **⌘R (Ctrl+R on Windows and Linux) reloads the stream you're watching**, the same as Reload stream in the stream's menu. It works even while you've clicked into the stream, and in Big Picture too. Away from a stream, it reloads the page as before.

### Changed

- **The colour app icons are now exact copies of the original icon, just in other colours.** Ember, Toxic, Amethyst, Gold, Sakura, Silver, Arctic and Daylight now have the original's exact shape, size, glow and margins, on desktop, iPhone and Android. In Settings → App Icon they also show at the same size as the original.

### Fixed

- **No more ads on Twitch past broadcasts with "Block Twitch ads" on.** Past broadcasts (VODs) get their ads differently from live streams, and the ad blocker only covered live streams. Now these ads are skipped too.
- **YouTube streams in picture-in-picture no longer pause after a few seconds.** The stream used to freeze after about 30 seconds and then go blank. It now keeps playing.
- **Big Picture on SteamOS: streams no longer go black after a minute.** In Steam's Game Mode, a stream could play for a minute or so and then turn into a black screen. Big Picture now rebuilds a stream's player by itself within a few seconds if no new frames reach the screen, and videos pick up where they were. The screen is also kept on while something plays.

## [2.0.3-beta.4]

### Fixed

- **No more ads on Twitch past broadcasts with "Block Twitch ads" on.** Past broadcasts (VODs) get their ads differently from live streams, and the ad blocker only covered live streams; with it on, the Twitch player also isn't signed in, so Turbo or an ad-free sub didn't skip them either. Now these ads are skipped too.
- **YouTube streams in picture-in-picture no longer pause after a few seconds.** YouTube stopped sending the video to the picture-in-picture window after about 30 seconds, so the stream froze and then went blank. It now keeps playing.

## [2.0.3-beta.3]

### New

- **⌘R (Ctrl+R on Windows and Linux) reloads the stream you're watching**, the same as Reload stream in the stream's menu. It works even while you've clicked into the stream, and in Big Picture too. Away from a stream, it reloads the page as before.

## [2.0.3-beta.2]

### Changed

- **The colour app icons are now exact copies of the original icon, just in other colours.** Ember, Toxic, Amethyst, Gold, Sakura, Silver, Arctic and Daylight now have the original's exact shape, size, glow and margins, on desktop, iPhone and Android. Before, their bubble was drawn smaller than the original's. In Settings → App Icon they also show at the same size as the original.

## [2.0.3-beta.1]

### Fixed

- **Big Picture on SteamOS: streams no longer go black after a minute.** In Steam's Game Mode, a stream could play for a minute or so and then turn into a black screen. Big Picture now keeps an eye on the picture: if a stream is still playing but no new frames reach the screen, its player is rebuilt by itself within a few seconds, and videos pick up where they were. The same happens right away if the graphics part of StreamHub restarts. The screen is also kept on while something plays.
- On the Steam version, these recoveries are written to `last-run.log` (in `~/.local/share/StreamHub`), so a stream that still goes black can be looked into.

## [2.0.2]

Everything from the 2.0.2 betas (2.0.2-beta.1 to 2.0.2-beta.4), for everyone.

### New

- **StreamHub's own video controls, the same on every platform.** Twitch, YouTube, Kick, Rumble and X streams and videos now share one set of controls instead of each platform's own. They show while your mouse is over the video and fade after a few still seconds. Play/pause and volume are at the bottom left, then the time and a progress bar when the video can be scrubbed through (videos, and YouTube live streams you can rewind). A **LIVE** button jumps back to the live part of a stream if you've rewound or paused. Picture in Picture, Theater mode and Full screen are at the bottom right. Click the video to play or pause, or double-click it for full screen.
- **Player settings** in the top right corner of the video: the platform player's own quality options and playback speed.
- **Subtitles on YouTube**: a CC button beside the settings when a video has subtitles. Pick a language or turn them off, and change how they look under Options: font, color, size and opacity, background, window and edge style.
- **One volume for every stream.** Set the volume on any stream, on any platform, and every stream you open after that plays at the same level. StreamHub remembers it when you quit. Muting a stream stays with that stream.
- **Multi-View starts at your volume.** Every stream in Multi-View starts at the last volume you set. The mixer's **All streams** slider is that same volume, and changing one stream's level there makes it the level for the next streams you open, while the others keep theirs.
- **Event banner on the home page.** Big streaming events pop up in the top right corner of Home, starting with **The Game Awards**: its logo and a countdown to the official livestream, in your own time zone. Once the show starts, **Join The Game Awards live stream** opens the official stream in StreamHub, even if you don't follow the channel, with Twitch and YouTube tabs to switch between. New events, like next year's show, are added online without an app update.

### Changed

- Picture in Picture and Theater mode moved from the stream's ⋯ menu onto the video's controls.

### Fixed

- **Twitch ads playing with the ad blocker on.** When Twitch opened a stream with an ad, it put that ad on every copy of the stream your connection asked for at that moment, so there was no ad-free copy to switch to. StreamHub now starts an ad-free copy of the stream the moment you open a channel and plays it right away, with a small **Skipping ad** badge in the top-left corner while Twitch's ad would have been playing.
- **Twitch streams showing "offline" after an ad**, or when coming back to a stream soon after leaving it. If the player still says a live channel is offline, the stream reloads itself.
- **The stream not starting after a Twitch ad that couldn't be skipped.** The player could stop on the ad's last frame instead of going on to the stream.

## [2.0.2-beta.4]

### New

- **Event banner on the home page.** Big streaming events pop up in the top right corner of Home. The first is **The Game Awards**: its logo and a countdown to the official livestream, in your own time zone. Once the show starts, **Join The Game Awards live stream** opens the official stream in StreamHub, even if you don't follow the channel, with Twitch and YouTube tabs to switch between. You can also pick a platform straight from the banner. Close the banner with its ×. New events, like next year's show, are added online without an app update.

## [2.0.2-beta.3]

### New

- **StreamHub's own video controls, the same on every platform.** Twitch, YouTube, Kick, Rumble and X streams and videos now share one set of controls instead of each platform's own. They show while your mouse is over the video and fade after a few still seconds. Play/pause and volume are at the bottom left, then the time and a progress bar when the video can be scrubbed through (videos, and YouTube live streams you can rewind). A **LIVE** button jumps back to the live part of a stream if you've rewound or paused. Picture in Picture, Theater mode and Full screen are at the bottom right. Click the video to play or pause, or double-click it for full screen.
- **Player settings** in the top right corner: the platform player's own quality options and playback speed.
- **Subtitles on YouTube**: a CC button beside the settings when a video has subtitles. Pick a language or turn them off, and change how they look under Options: font, color, size and opacity, background, window and edge style.
- **One volume for every stream.** Set the volume on any stream, whether Twitch, YouTube, Kick, Rumble or X, and every stream you open after that plays at the same level, on any platform. StreamHub remembers it when you quit. Muting a stream stays with that stream.
- **Multi-View starts at your volume.** Every stream in Multi-View starts at the last volume you set. The mixer's **All streams** slider is that same volume, and changing one stream's level there makes it the level for the next streams you open, while the others keep theirs.

### Changed

- Picture in Picture and Theater mode moved from the stream's ⋯ menu onto the video's controls.

## [2.0.2-beta.2]

### Fixed

- **Twitch ads playing with the ad blocker on.** When Twitch opened a stream with an ad, it put that ad on every copy of the stream your connection asked for at that moment, so there was no ad-free copy to switch to and the ad played. StreamHub now starts an ad-free copy of the stream the moment you open a channel, before Twitch's player asks for its own, and plays that copy right away. The stream starts at once, and a small **Skipping ad** badge in the top-left corner of the player shows while Twitch's ad would have been playing. Ad-free copies are also now requested without your player's device ID, which Twitch used to attach your ads to them.
- **The stream not starting after a Twitch ad that couldn't be skipped.** The player could stop on the ad's last frame instead of going on to the stream.

## [2.0.2-beta.1]

### Fixed

- **Twitch streams showing "offline" after an ad.** When StreamHub couldn't skip the ad a Twitch stream opens with, the player got a few seconds of it and then nothing, and showed the channel as offline; leaving and coming back soon after could do the same. The opening ad now runs straight into the stream, coming back to a stream starts afresh, and StreamHub keeps looking for an ad-free copy while the ad plays and switches to it as soon as there is one, which cuts the ad short. If the player still says a live channel is offline, the stream reloads itself.

## [2.0.1]

Everything from the 2.0.1 betas (2.0.1-beta.1 to 2.0.1-beta.18), for everyone.

### New

- **X (Twitter)**, a fifth platform, on the desktop, the phones and Steam Big Picture. Sign in on x.com and everyone you follow there is listed. Their live broadcasts show up like any other stream, with title, viewers and go-live notifications, and play in StreamHub's player, picture in picture, Multi-View and on a TV, with X's chat beside them, read and sent as you.
- **X channel pages**: Posts, Replies, Reposts, Videos and Photos tabs, the account's banner, and Past streams when the account has broadcast replays. Posts show their photos, videos, quotes and counts. Click or tap a post to open it with its replies, as in the X app. Photos and videos from X have a Replies button and a ⋯ menu with Download, Copy link to post and Open on X.
- **Links in a stream's description open inside StreamHub**, in a panel in front of the chat, so the stream keeps playing beside them. Drag its left edge to resize it (double-click to reset). Turn it off in Settings → Playback → Open description links in StreamHub.
- **Mentioned streamers open in StreamHub**: the Mentioned and Streaming together channels under a Twitch stream open in the app, even ones you don't follow, with a **Follow** option that follows them on Twitch.
- **Reload stream**, for when a stream stops or freezes. Live YouTube streams that freeze, show an error or stop by themselves now also reload on their own, and YouTube's "Continue watching?" is answered for you.
- Steam Big Picture: **Sign in with phone** for YouTube. Scan the QR code and approve on your phone.
- Phones: **Live now** is a grid of large cards, and **Settings** is split into sections that each open their own page.

### Changed

- **A tidier row under the stream** (desktop). Show/hide chat and Open on the platform stay; Follow, Add to multi-view, Save for later, Cast to a TV, Picture in Picture, Theater mode, go-live alerts and Reload stream are in the **⋯** menu beside them.
- **YouTube chat goes with your YouTube account under Accounts** (desktop). Google doesn't allow signing in to youtube.com inside apps, so messages you send go out as the account your subscriptions sync from (the chat box says "Chat as …"). The YouTube card shows "Chat connected", or Reconnect when the sign-in can't send messages, and syncing YouTube checks chat too. Voting in a YouTube chat poll opens that stream's chat in your browser.
- Starting multi-view while watching a stream keeps that stream in it, beside the channel you added.
- Platform buttons and tabs show each platform's logo instead of its name, and the sidebar's platform buttons scroll sideways with the mouse wheel.
- Phones: streams start faster (chat loads once the video plays, the Twitch and Kick players are warmed up early, and live Kick plays in the phone's own player).

### Fixed

- **Every channel you follow shows up.** YouTube's alphabetical list skipped some subscriptions; StreamHub now reads them in YouTube's own order. Follow lists on every platform drop repeated channels.
- **Rumble follows** stopped showing after Rumble changed its pages and sign-in. StreamHub reads them from Rumble's Followed Channels page and offers **Sign in again** if Rumble signed you out. A platform with no follows is checked again after 2 minutes instead of 30.
- YouTube chat no longer reports a problem with your cookies: Sync with Google stopped carrying the YouTube website sign-in between devices.
- X channel pages showing nothing or 0 videos: pages load when opened, and StreamHub says when X asks to wait.
- Phones: casting to an Apple TV stuck on a black loading screen (now uses AirPlay 2).
- Steam: Sync with Google stopped working after switching between Desktop Mode and Game Mode, and Steam's on-screen keyboard typed letters two or three times.

## [2.0.1-beta.18]

### Changed

- **A tidier row under the stream.** Show/hide chat and Open on the platform stay where they are; everything else (Follow, Add to multi-view, Save for later, Cast to a TV, Picture in Picture, Theater mode, go-live alerts and Reload stream) is in the new **⋯** menu beside them. Save for later and Theater mode show a tick when they're on.

## [2.0.1-beta.17]

### Fixed

- **YouTube live streams that stop by themselves restart.** A live YouTube stream whose picture freezes for 20 seconds, shows an error or drops into "ended" reloads, and YouTube's "Video paused. Continue watching?" is answered for you. Streams you pause stay paused.
- **Voting in YouTube chat polls**: YouTube's chat in StreamHub isn't signed in (Google doesn't allow it inside apps), so choosing a poll option used to open Google's sign-in in your browser. It now opens the stream's chat in your browser, where you're signed in, to vote there.

## [2.0.1-beta.16]

### Changed

- **YouTube chat goes with your YouTube account under Accounts.** Google doesn't allow signing in to youtube.com inside StreamHub, so 2.0.1-beta.15's Reconnect chat is gone. Messages you send in YouTube chats go out as the account your subscriptions sync from (the chat box says "Chat as …"), and syncing or reconnecting YouTube checks chat too: the YouTube card shows "Chat connected", or Reconnect when the sign-in can't send messages. YouTube's chat page itself shows signed out, so members-only chat isn't shown.

## [2.0.1-beta.15]

### Fixed

- **YouTube chat signs in on the computer, as your YouTube account.** Since 2.0.1-beta.13 the desktop's YouTube chat was left signed out (its sign-in used to come from another device through Sync). When it's signed out, the YouTube card under Accounts says so and has **Reconnect chat** beside Sync following, and the chat shows the same button. It has to be the same account as YouTube under Accounts: another account is signed back out, and StreamHub says which one to use. StreamHub keeps the chat's sign-in renewed in the background, and disconnecting YouTube signs the chat out too.

## [2.0.1-beta.14]

### New

- **Links in a stream's description open inside StreamHub**, in a panel in front of the chat, so the stream keeps playing beside them. Drag the panel's left edge to make it wider or narrower (double-click the edge to reset); it has back, reload, open in your browser and close. Turn it off in Settings → Playback → Open description links in StreamHub to open links in your browser as before.

### Fixed

- **Every YouTube subscription shows up.** YouTube's alphabetical list repeats some channels and skips others between pages, so some subscriptions were missing (a different set each time). StreamHub now reads the list in YouTube's own order, which has them all. Follow lists on every platform also drop repeated channels.
- Android: reading YouTube subscriptions waits for a slow next batch instead of stopping early.

## [2.0.1-beta.13]

### Fixed

- YouTube chat no longer reports a problem with your cookies. Sync with Google stopped carrying the YouTube website sign-in between devices (Google ties it to the device it was made on, and sharing it mixed up the cookies); each device keeps its own. On a computer whose copy came through Sync it's cleared once, so YouTube chat signs in afresh there; YouTube under Accounts stays connected.

## [2.0.1-beta.12]

### Changed

- Desktop: starting multi-view from a stream you're watching (Add to multi-view on another live channel) keeps that stream in it, beside the channel you added.

## [2.0.1-beta.11]

### Changed

- Desktop: on X photos and videos, the Replies and ⋯ buttons sit down the right side of the photo or video (shown while the pointer is over it), like the buttons on other platforms' videos; Close stays in the top corner.

## [2.0.1-beta.10]

### New

- **X posts open with their replies**, as in the X app: click (or tap) a post to see what it answers, the post itself and its replies; open a reply the same way. More replies load as you go.
- **Replies beside photos and videos from X**: on the desktop a Replies button slides the post's replies in to the right of the photo or video; on phones the Replies button sits at the bottom right and the replies slide up from the bottom.
- **⋯ menu on X photos and videos**: Download (desktop: choose where to save; phones: saved to your gallery), Copy link to post and Open on X.
- **X channel pages show the account's banner.**
- **Phones: Settings in sections.** Sync, Accounts, Notifications, Playback & casting, YouTube playlists, Appearance, Updates and Feedback each open their own page.

### Changed

- Combined channels: the buttons that switch between a channel's platforms on its page show each platform's logo instead of the channel name (desktop and phones).
- Desktop: the platform buttons at the top of the live sidebar and the Channels panel show only the platform's logo, without the count.
- Phones: streams start faster. Chat loads once the video is playing (it held the player up), the Twitch and Kick players are warmed up shortly after StreamHub opens, and live Kick streams play in the phone's own video player (about 1 second instead of 3).

### Fixed

- Phones: casting to an Apple TV stuck on a black loading screen. Apple TVs on current tvOS no longer play a video sent the old AirPlay way; StreamHub now uses AirPlay 2's. The Apple TV shows a new code to type in the first time. Past broadcasts cast to an Apple TV start from the beginning.

## [2.0.1-beta.9]

### New

- Phones: X channel pages have Posts, Replies, Reposts, Videos and Photos tabs, like the desktop. Photos open full screen and swipe sideways; videos play in the player at the top.

### Fixed

- X channel pages showing 0 videos (or nothing): StreamHub was refreshing every followed X account's page in the background, which went past how often X lets profiles be read. X pages now load when opened, and when X says to wait, StreamHub says so instead of showing an empty page.
- X: the Past streams tab is hidden on phones too when an account has no past broadcasts.

## [2.0.1-beta.8]

### New

- **Reload a stream**: a ↻ button on the stream page starts the player fresh, for when a stream stops or freezes.
- **Mentioned streamers open in StreamHub**: the Mentioned and Streaming together channels under a Twitch stream open in the app instead of the browser, even ones you don't follow. Those get a **Follow** button, which follows them on Twitch and adds them to your sidebar.
- **X channel pages**: Posts, Replies, Reposts, Videos and Photos tabs, plus Past streams (broadcast replays) when the account has any. Posts show their photos, videos, quotes and counts; photos open full size, videos play in place. On phones, X channel pages get Past streams and Videos.

## [2.0.1-beta.7]

### Changed

- Phones: the platform tabs on the Live and Channels pages show each platform's logo instead of its name.

## [2.0.1-beta.6]

### Changed

- Phones: **Live now** is a grid of cards, two across (three or four on landscape phones and tablets), each with a large preview, instead of a list of rows.

## [2.0.1-beta.5]

### Fixed

- Rumble (and any platform) showing no followed channels for up to half an hour after an update: a platform with none is now checked again after 2 minutes, not 30. Rumble's older way of reading follows no longer reports "none" when it couldn't read anything.

## [2.0.1-beta.4]

### New

- The platform buttons at the top of the sidebar and the Channels panel scroll sideways with the mouse wheel while the pointer is over them. The sidebar's buttons now keep a usable width and scroll when they don't all fit (with X there are five).

## [2.0.1-beta.3]

### Fixed

- Rumble: the channels you follow stopped showing. Rumble's pages no longer list them, so StreamHub reads them from Rumble's Followed Channels page and its following feed, which also says who's live. If Rumble signed you out when it moved its sign-in to auth.rumble.com, StreamHub now says so and offers **Sign in again**, instead of showing an empty list.

## [2.0.1-beta.2]

### New

- **X (Twitter)**, a fifth platform, on the desktop, the phones and Steam Big Picture. Sign in on x.com and everyone you follow there is listed. Their live broadcasts show up like any other stream, with title, viewers and go-live notifications. They play in StreamHub's player, picture in picture, Multi-View and on a TV. The chat beside them is X's, read and sent as you.

## [2.0.1-beta.1]

### Fixed

- Steam Big Picture: typing with Steam's on-screen keyboard put in each letter two or three times.
- Steam: Sync with Google (and YouTube) stopped working after switching between Desktop Mode and Game Mode, with no way to sign in again. Sign-ins now work in both. A sign-in that can't be read shows as signed out, with **Sign in**, instead of failing. Sign in once more after updating if you signed in in Desktop Mode.

### New

- Steam Big Picture: **Sign in with phone** for YouTube. Scan the QR code and approve on your phone, without a browser on the Deck.

## [2.0.0]

StreamHub's first main release. Every version before it (1.0.0 to 1.0.22) was a beta, and they're now marked that way on GitHub.

### New
- **Beta updates.** Turn on **Settings → Updates → Beta updates** to get betas: early versions with the newest changes, which may still have bugs. Betas are numbered like 2.0.1-beta.1. A beta install keeps getting betas; with the switch off you get the next main release instead.
- **One Feedback button.** Report a Bug and Suggest a Feature are now one **Send feedback** screen, as in Delta Notes, where you choose **Report a Bug** or **Request a Feature**. On Android it's in Settings → Feedback; on the desktop it's the speech-bubble button; in Big Picture mode it's one QR code that switches between the two.
- **Attach an image to feedback.** Add a screenshot of the problem, or a sketch of your idea. GitHub's form can't take a picture through a link, so StreamHub copies the image when GitHub opens; paste it into the description there. On the desktop you can also paste or drop an image into the Feedback window.

### Fixed
- **Android: casting to an Apple TV stayed loading.** The Apple TV showed a spinner and never played. StreamHub now tells the Apple TV to start playing once the video is loaded, as Apple's own apps do, and keeps the connection alive the way newer Apple TVs expect.

## [1.0.22]

### New
- **Android: cast to Apple TV, Roku, LG and smart TVs.** The cast button now opens StreamHub's own list of the TVs on your Wi-Fi: Apple TV and AirPlay TVs, Roku, LG TVs, and smart TVs that accept DLNA (many Samsung, Sony, Panasonic and Philips TVs), found through [Connect SDK](https://github.com/ConnectSDK/Connect-SDK-Android). Pick one and the TV plays Twitch, Kick and Rumble streams and videos itself; videos pick up where you were. The first time, an Apple TV shows a code to type into StreamHub, and an LG TV asks you to allow StreamHub. Chromecast and Google TV are still in the same list, through Google Cast as before. YouTube videos still open in the YouTube app to cast from there, and Fire TV isn't supported yet.

## [1.0.21]

### Fixed
- **Shorts: the title and channel hidden behind the phone's status bar.** When a Short paused, YouTube's own title bar came up at the very top of the screen, under the clock and notification icons, along with YouTube's buttons and "More videos" row. They're gone now. The channel's profile picture, name and the Short's title sit at the bottom, as in the YouTube app, and a tap still pauses and resumes. ([#26](../../issues/26))

## [1.0.20]

### Changed
- **No more iPhone app.** StreamHub is now made for Mac, Windows, Linux, Steam Deck and Android. Copies already on an iPhone keep working until their signature runs out, but they won't get updates.

### New
- **YouTube Shorts play like they do in the YouTube app.** On a phone, tapping a Short opens it full screen. Swipe up for the next Short and down for the one before; tap to pause. **Save** and **Queue** are at the side, and more Shorts load in as you go. On desktop a Short has up and down buttons next to it, and **↑**/**↓** or the scroll wheel move between Shorts too. Shorts now loop, as on YouTube. ([#25](../../issues/25))

### Fixed
- **Android: feedback still arriving on GitHub without its description.** StreamHub now opens the feedback form in your browser by name, so the GitHub app can't take it over and drop the description. It's still copied too, in case. ([#22](../../issues/22))

## [1.0.19]

### New
- **@mentions in chat on iPhone and Android.** Type **@** in a chat's message box to see the people who've been chatting, narrowed as you type; tap one to put their name in. On Kick, YouTube and Rumble it’s StreamHub’s list, just above the message box; Twitch's chat already has its own, so it keeps that. ([#23](../../issues/23))

### Fixed
- **@mentions left out anyone with an "s" in their name** (desktop). The list of people to mention skipped every name containing the letter s.

## [1.0.18]

### New
- **Cast to a TV from Mac, Windows and Linux.** The cast button (next to Picture in Picture under a live stream, and over a video on a channel page or in a playlist) lists the Chromecasts, Google TVs and TVs with Chromecast built in on your Wi-Fi. Pick one and the TV plays the stream itself; StreamHub shows what's playing where, with **Stop casting**. While you're casting, whatever you open next goes to the TV too. Twitch, Kick and Rumble streams and videos can be cast, as on Android. YouTube only lets its own apps cast its videos, so for YouTube StreamHub offers **Open on YouTube** (Chrome can cast it from there).

## [1.0.17]

### New
- **App icons.** Pick a new icon in **Customization → App Icon** on desktop, or **Settings → App Icon** on phones. Choose from eight recolours of the StreamHub bubble (Ember, Toxic, Amethyst, Gold, Sakura, Silver, Arctic, Daylight) and eight art styles (Pixel Art, Watercolour, Oil Paint, Neon Sign, Paper Cut-Out, Blueprint, Stained Glass, Synthwave). On desktop it changes the dock or taskbar icon. On Android the new icon shows once you leave the app. On an iPhone it changes right away, with iOS's short notice.
- **Holiday icons.** From Oct 24 to Nov 1 the icon turns into a white bubble on a Halloween night, and from Dec 1 to Dec 26 the bubble sits in falling snow. Afterwards it switches back to your icon by itself. Turn **Holiday icons** off to keep yours all year.
- **@mentions in chat (desktop).** Type **@** in the chat box to see the people who've been chatting, narrowed as you type. Pick one with the mouse, or with the arrow keys and Tab or Enter. Works on Twitch, Kick, YouTube and Rumble. ([#23](../../issues/23))
- **Phones: Back and Home take less room over videos.** The two buttons in the corner of a playing video are now one button. Tap it to show Back and Home; they fold away again after a few seconds. ([#24](../../issues/24))

### Fixed
- **iPhone: YouTube loading forever after its sign-in expired.** If Google's sign-in stopped answering, YouTube stayed on "Syncing…" and **Reconnect** never got the chance to work. It now gives up after a while and shows the account as expired, and **Reconnect** goes straight to Google's sign-in. ([#21](../../issues/21))
- **Android: feedback arriving on GitHub without its description.** Android could still hand the feedback form to the GitHub app, which keeps only the title. Your description is now also copied, so you can paste it if it's missing. ([#22](../../issues/22))

## [1.0.16]

### New
- **Search a YouTube channel's videos.** On a YouTube channel's **Videos** tab there's now a search box. It uses YouTube's own channel search, so it finds older videos too, not just the ones already loaded. Clear the box, press Esc or press the back arrow to return to the channel's uploads. ([#20](../../issues/20))
- **A YouTube channel's playlists.** Next to the search box, **Playlists** lists the channel's public playlists with how many videos each has. Open one to see its videos in order, play them or add them to Watch Later or the queue. Long playlists load 100 more at a time. ([#20](../../issues/20))
- **Search and playlists in Big Picture too.** A YouTube channel's page has **Search** and **Playlists** buttons. Type with a keyboard, or press A on the search box for the on-screen keyboard. A playlist's videos open in a row under the playlists, and B steps back. Coming back from a video, the search or playlist is where you left it.
- **Phones: feedback is written in the app.** **Report a bug** and **Suggest a feature** in Settings now open a feedback screen like the desktop's, with a title, a description and (for bugs) the option to include the recent app log. **Continue** opens the GitHub form with everything filled in, in the in-app browser, so the GitHub app can't drop the description.

### Fixed
- **Android: Cancel and Combine couldn't be tapped on the Combine channels screen.** The screen's top bar sat under the phone's status bar, which takes those taps. The same went for **Import YouTube playlists**. Both bars now start below the status bar.

## [1.0.15]

### New
- **Phones: stream and chat sources are now dropdowns.** On a combined channel, the row under the stream is split between two buttons, **Stream** and **Chat**, each showing the platform in use. Tap one to pick another platform from a list. The pills no longer scroll sideways.

### Fixed
- **Twitch streams stopping with "The browser encountered an error while loading video".** During an ad break StreamHub plays an ad-free copy of the stream. When that copy got ads too, it switched to another backup copy, and Twitch now caps that one at 360p in a different video format. A high-quality stream (1440p) switched to it partway through broke the player. StreamHub now only switches to copies the player can keep playing, and holds the stream through the rest of the break otherwise. ([#18](../../issues/18))
- **Twitch streams freezing until you reload them.** If a Twitch player shows an error or its picture stops for 20 seconds while it should be playing, StreamHub now reloads it by itself. This doesn't happen while the stream is paused, or while StreamHub is waiting out an ad break on purpose. ([#17](../../issues/17))
- **Android: the app icon now matches the iPhone and desktop icons.** The launcher showed the speech bubble zoomed in and cut off at the edges. Themed (monochrome) icons now show the StreamHub bubble too, not a placeholder. ([#19](../../issues/19))

## [1.0.14]

### New
- **Phones: a new update screen.** When a new version is out, a sheet slides up with what changed and **Update**, **Later** and **Skip this version**. A skipped version doesn't come back, unless you check for updates in Settings. On Android, **Update** downloads the new version and opens the installer. On an iPhone, it asks how you'd like to install it: in **AltStore**, **SideStore** or **Feather** (they fetch and install the new version themselves), in **FlareStore** (StreamHub downloads it and hands it over), or as a plain **.ipa download** to install your own way. A sideloading app that isn't on your phone says so and links to where to get it.

### Fixed
- **Reconnect did nothing after a sign-in expired.** Two things went wrong. The *Session expired* message and its **Reconnect** button vanished a moment after showing up, because a live-status check that works without signing in (Twitch's) cleared them. And the expired sign-in was still saved, so StreamHub thought you were signed in and closed the sign-in screen before you could use it (on Android, YouTube skipped the screen entirely). Now the message stays until you reconnect, Reconnect clears the expired sign-in first so the platform's sign-in page shows, and StreamHub stops rereading your follows every 15 seconds while the sign-in is expired. ([#15](../../issues/15))
- **Combined channels' platform dots no longer run under the name.** With more than two channels combined, the dots under the picture are now one short badge in their colors with the number of channels. This applies on phones, on the desktop, in the menu bar app and in Big Picture. ([#16](../../issues/16))

## [1.0.13]

### New
- **Chat messages send the moment you press Enter.** The chat box clears right away and you can type the next message while this one goes out. StreamHub now connects to the chat when it opens rather than on your first message, so nothing waits on that either. If a platform turns a message down (slow mode, followers-only, signed out), the reason shows and your message comes back in the box.
- **Fewer buttons at the top right.** **Customization** (the palette) holds the color themes and the home screen wallpapers, with a switch between them. **Settings** (the gear) holds the menu bar (or system tray) app, keyboard shortcuts and updates.
- **Phones: the stream and chat switchers share one row.** On a combined channel, the stream's switcher is on the left and the chat's on the right, which gives the chat a little more room. ([#12](../../issues/12))
- **Combined channels in picture in picture.** Switching the stream to another platform while it plays in picture in picture now moves the floating window to the new source, in the same place on screen. Before, the old source kept playing in the window and the new one started in the app.

### Fixed
- **iPhone: chatting on YouTube streams.** YouTube's chat said *Sign in to chat* with no message box. StreamHub now puts its own message box under the chat, which sends as the YouTube account connected under Accounts. If you connected YouTube before this version, the first message asks Google once for permission to chat. ([#11](../../issues/11))
- **Mute in picture in picture now stays on.** Muting a Twitch stream in the floating window unmuted it again a few seconds later. ([#14](../../issues/14))
- **Videos skipping and the player's controls staying on screen** (seen on Windows in full screen). StreamHub clicks a player to start it when it won't start by itself, and it could also do that later on, during an ad in the middle of a YouTube video. That paused or skipped the video, and left the player thinking the mouse was over it, so its controls never hid. It now only does it before the video starts. ([#13](../../issues/13))

## [1.0.12]

### New
- **One chat box for every platform.** Twitch, Kick, Rumble and YouTube chats now share StreamHub's own message box, which sends as your account on that platform. Long messages wrap and the box grows upward as you type, so you can see everything you've written. If a platform turns a message down for a reason StreamHub doesn't know, **Use its box** brings back the platform's own message box.
- **An emote picker.** The smiley button in the chat box opens the channel's emotes, then the platform's own and emoji, with search. Subscriber-only emotes are grayed out with a lock. On YouTube, the picker shows the channel's member emotes under the channel's name, YouTube's own emotes, and emoji. The member emotes always show a lock, because YouTube doesn't tell apps which ones you've unlocked, but members can still pick and send them.
- **Twitch channel points.** A button floats above the chat box with your points for the channel. When a bonus is ready, it glows: press it to collect.

### Fixed
- **YouTube chat:** sending a message failed with *YouTube said no: HTTP 404*. ([#9](../../issues/9))

## [1.0.11]

### New
- **Chat on YouTube streams as your connected account.** YouTube's chat used to say *Sign in to chat* even with YouTube connected, and its sign-in link opened your browser instead. StreamHub now puts its own message box under the chat, which sends as the YouTube account connected under Accounts. If you connected YouTube before this version, connect it once more: StreamHub now also asks permission to send chat messages. ([#9](../../issues/9))
- **Download iPhone updates from the app.** When a new version is out, the iPhone's update notice offers **Download**, then **Save**, which opens the share sheet so you can save the app file to Files (Downloads, say) and sideload it as before. ([#10](../../issues/10))

### Fixed
- **Picture in picture with Rumble streams.** It never opened: Rumble's player only starts after a click on its play button, so the floating window waited, then gave up. It now presses play itself. This also fixes picture in picture when the window is minimized while a Rumble stream plays. ([#8](../../issues/8))
- **Android:** full-screen video in landscape is now really centered whichever way the phone is turned. On phones with the camera hole on one side, the video was still pushed over by the hole's width one way round. ([#6](../../issues/6))

## [1.0.10]

### New
- **A queue on iPhone and Android.** Line up videos to play one after another, as on the desktop. On a channel page, press and hold a video and pick **Add to queue**, or tap the **+** under the video that's playing. The queue sits on Home next to Watch Later. Its page lets you play from any video, reorder or remove them, or clear it. ([#4](../../issues/4))
- **Playlists as a grid on iPhone and Android.** Once you have more than one playlist (Watch Later, the queue, imported YouTube playlists), Home shows them as a grid of tiles instead of stacked rows. A tile opens the playlist's page with its videos: **Play** starts from the top, or tap a video to start there.
- **A floating dock on Android.** Settings → Dock: keep Android's navigation bar, or switch to a rounded dock that floats over the screen, like the iPhone's.

### Fixed
- **Windows:** opening StreamHub while it was running in the system tray started a second copy. Now only one copy runs: opening it again brings back the window that's already running. ([#3](../../issues/3))
- **Steam version:** the controller wasn't detected in Game Mode. StreamHub now reads controllers directly from the system when the browser engine doesn't pass them on, and no longer ignores the controller when Game Mode doesn't count the app as focused.
- **Steam version:** Updates is now at the top of Settings.
- **iPhone and Android:** Back while a video plays on a channel page now closes the video and keeps you on the channel, instead of jumping back to the Channels tab. ([#7](../../issues/7))
- **iPhone and Android:** turned sideways, a video on a channel page, in Watch Later, the queue or a playlist now fills the screen and shows the whole picture. It was too zoomed in, with its bottom cut off. ([#5](../../issues/5))
- **Android:** full-screen video in landscape is centered whichever way the phone is turned. One way round, it sat against one side next to a wide black bar. ([#6](../../issues/6))
- **Android:** the ring around live channels' pictures is round again, not square.
- **iPhone and Android:** in landscape with the chat hidden, the button to bring the chat back is now on the right, where the chat opens.
- **Android:** Settings explains which TVs the cast button can reach: Google Cast devices (Chromecast, Google TV, TVs with Chromecast built in). Apple TVs, Macs and Fire TV don't accept Google Cast.

## [1.0.9]

### New
- **Send feedback.** A new Feedback button (the speech bubble at the top right) lets you report a bug or suggest a feature. Write it in the app and it opens on GitHub with everything filled in: the version, your system and, for bugs, the recent app log, with sign-in tokens, emails and your user name taken out. Check it over and submit it there (a free GitHub account is needed). In Big Picture it's in Settings, as a QR code that opens the form on your phone. On iPhone and Android it's in Settings too.
- **Nothing and Pixel themes.** They restyle the whole app after each phone's own interface, not just its colors. **Nothing Dark** and **Nothing Light**: black or white with red only for what's live or on, dot-matrix headings, counts and header icons, capital monospaced labels, inverted pill tabs and buttons, Nothing's red toggle, and dotted rules over a faint dot grid. **Pixel Dark**, **Pixel Light**, **Pixel Mint** and **Pixel Blossom** follow Material 3 Expressive: Google Sans Flex, Material Symbols icons (filled when selected), a pill indicator behind the selected tab, Material switches with a check, segmented buttons, a bar-handle slider, settings as separate rounded rows, and tonal cards and dialogs. On iPhone and Android, titles take the theme's font, Pixel uses Material icons, and buttons and cards take the theme's shapes. Find them under *Styled themes*, next to OGX.
- **A launch animation on iPhone and Android**, in Big Picture's colors. Instead of a still icon, the app opens on near-black, a violet-blue glow blooms behind **StreamHub**, and a wave of blue rises from the bottom, fills the screen, then sweeps on up and away to reveal the app. With Reduce Motion on, it just fades.
- **Cast on Android.** The cast button now works on Android: it finds Chromecasts and Google TVs on your Wi-Fi and sends Twitch, Kick and Rumble streams and videos to the TV. The phone shows what's playing where, with *Stop casting*. YouTube only lets its own app cast its videos, so for YouTube StreamHub offers to open the video in the YouTube app. iPhone keeps AirPlay.

### Fixed
- **Windows:** the whole app could get stuck in full screen, with no way out but closing it. This happened when the queue (or Watch Later) auto-played into the next video while a video was full screen, or when leaving full screen with Esc. Now the finished video leaves full screen before the next one starts, and as a safeguard the window always leaves full screen when a player closes or Esc is pressed.
- **Windows:** Twitch kept re-syncing every few seconds and asking for a passkey again and again. The hidden pages StreamHub reads your follows from can no longer ask for a passkey (that's for the sign-in window). And when a platform's follows can't be read, StreamHub now waits longer before each retry (1, 2, 5, 15, then 30 minutes) instead of retrying every 15 seconds, and says so on the account.
- **Sign-ins no longer run out.** Platforms signed in through their websites (Twitch, Kick, Rumble) could show *Session expired* after a while. StreamHub now opens each signed-in site in the background at launch and every 12 hours, which renews its sign-in as using it in a browser does, and keeps sign-in cookies across restarts. Before reporting an account as expired, it renews the session and retries. With Sync with Google, a sign-in renewed on one device goes to your other devices too, so none of them is left with an outdated copy.
- **Windows and Linux:** the default keyboard shortcuts are now **Ctrl+Alt** combinations (Ctrl+Alt+C for the Channels panel, Ctrl+Alt+S for the sidebar, and so on), as ⌃⌘ ones are on Mac. They used Ctrl+Win, and Windows keeps many of those for itself. Shortcuts you set yourself stay as they are.
- The platform buttons at the top of the sidebar now share the full width, so one or two signed-in platforms no longer sit bunched in the corner.
- **Steam version:** Sync with Google and YouTube now sign in with the usual **Sign in** button, as the other platforms do (sign-in on your phone isn't available).

## [1.0.8]

### New
- **A new Home.** Home and the Channels tab are now one page. Watch Later and your imported YouTube playlists sit side by side along the top, as carousels you can scroll through. The three most-watched live channels come next, numbered, and everyone else who's live fills a grid of tiles below them. Every channel you follow, live or not, is in a **Channels** panel that slides out from the right edge, with search and platform filters. Open it from anywhere with **⌃⌘C** (Ctrl+Win+C on Windows), or set your own shortcut in Keyboard shortcuts.
- **The Steam version is all Big Picture.** The copy in your Steam library stays in Big Picture, with **Quit** in place of Exit, and a new **Settings** screen (the gear, or Start). It covers accounts, Sync with Google, YouTube playlists, Twitch ad blocking, go-live alerts and updates, all with the controller. Google sign-ins (Sync and YouTube) happen on your phone: scan the QR code, enter the code shown and approve. Other platforms' sign-ins come over through Sync from your phone or computer, or you can sign in on the Deck. Big Picture on Mac and Windows gets the same Settings screen.
- **What's new, any time.** The Updates button always shows what's new in the version you have, with a link to every version's notes.
- **In-app updates.** StreamHub checks for new versions on launch and every few hours. Click **Update**, and the app downloads the new version and restarts into it. No installer needed on Mac, Windows, Linux (AppImage) or Steam Deck. Android downloads the update and opens the system installer. iPhone shows when a new version is out. There's also a new Updates section in Settings: *Check now*, auto-check on or off, and what's new.
- **Theater mode in Watch Later and the Queue.** It hides the sidebar and the list so the video gets the whole window. Esc exits.
- **Import your YouTube playlists.** Settings → YouTube playlists → *Import playlists…* lists every playlist on your account (plus Liked videos), so you pick the ones you want and confirm. They show on Home under *Your playlists* (a carousel like Watch Later's), play like Watch Later (theater mode included), keep up with changes on YouTube, and come over to your other devices with Sync with Google. They're on iPhone and Android too.
- **More themes.** Dark: Ocean, Grape, Slate, Ember and Arctic. Light: Peach, Sage, Blush and Cloud.

### Faster and smoother
- **Live status loads much sooner.** Twitch takes about 0.3 seconds instead of 5.6: it asks Twitch's API instead of loading its Following page. YouTube takes about 2 seconds instead of 7–9: it checks many channels at once, and shows who's live before its viewer counts arrive. Your saved sign-ins are read while the app starts instead of when they're first needed. On phones, Twitch's background check gets the same speedup.
- **The app starts lighter:** the video player library and Big Picture load the first time they're used, which makes the app's startup code about 60% smaller.
- **Cleaner motion:** menus, popovers and dialogs pop in, messages rise in, screens fade in, and thumbnails fade in as they load. All of it respects the system's reduce-motion setting. Avatars load as they scroll into view.

### Fixed
- Adding the first video to an empty queue no longer starts playing it and takes you away from the channel. Videos are just added: a message confirms each one, with a *Play queue* button.
- On Windows (and Linux) the menu bar settings are now called **System tray**.
- Themes now color the whole app. The light themes were nearly white, and the sidebar, channel search bars, buttons and popovers stayed gray or white in every theme. Light themes were re-tuned to match.
- Android now uses a proper version code, so each update installs over the last.

## [1.0.7]

### New
- **Big Picture mode** (Mac, Windows, Linux). A full-screen, TV-style interface you can use entirely with a game controller. It has search (with an on-screen keyboard), combined channels, a platform switcher, a Y-button menu (Watch Later, queue, go to channel), read-only chat with a QR code for chatting from your phone, an intro animation, and an *Open in Big Picture at startup* setting.
- **Theater mode** for live streams: no sidebar, no chat.
- **New picture-in-picture window** on Mac and Windows, with iPhone-style controls: ±15 s, speed, volume, back to the app, and a scrubber.
- **Linux AppImage** and a **Steam Deck / SteamOS installer** that adds StreamHub to your Steam library with artwork. It opens in Big Picture from Game Mode.

### Fixed
- Picture in picture no longer pauses after a while.
- *Picture in picture when minimized* is now a setting, off by default.
- Combined channels on Windows can switch video and chat sources while live, even on platforms you aren't signed in to.
- On phones, the chat moves above the keyboard while you type.

## [1.0.6]

### New
- **Sync with Google.** Settings, follows, combined channels, Watch Later and platform sign-ins stay in step across computers and phones, through a private folder in your Google Drive.
- **Video queue:** line up past streams and videos to play one after another.
- **Auto picture in picture** when the app is minimized or hidden.
- **YouTube chapters**, and resuming videos where you left off.
- *Combine with another channel* starts with the channel's name filled in.
- Windows key names in keyboard shortcuts.

## [1.0.5]

### New
- **iPhone and Android apps**, with the desktop app's features: Twitch ad blocking, Watch Later, wallpapers, multi-platform follows, and picture in picture on Android.
