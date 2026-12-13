import { useEffect, useState } from 'react'
import { router } from 'expo-router'
import { BackHandler, Image, Platform as OS, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Constants from 'expo-constants'
import { Icon } from '../../ui/Icon'
import { PLATFORM_LABEL, type AccountInfo, type Platform, type SyncStatus, type UpdateStatus } from '@shared/types'
import { DEFAULT_THEME_ID, THEMES } from '@shared/themes'
import { APP_ICONS, appIconFor, holidayDates, PICKABLE_ICONS, type AppIconGroup } from '@shared/appIcons'
import { APP_ICON_IMAGES } from '../../lib/appIconImages'
import { actions, useApp } from '../../lib/hub'
import { syncNow, syncSignIn, syncSignOut } from '../../lib/sync'
import { checkForUpdates, installUpdate, showUpdateSheet } from '../../lib/updater'
import { Button, useDockSpace, Group, GroupRow, IconButton } from '../../ui/components'
import { WallpaperSettings } from '../../ui/WallpaperSettings'
import { PLATFORM_COLOR, displayFont, errorMessage, useColors } from '../../ui/theme'

const HOW: Record<Platform, string> = {
  twitch: 'Sign in on twitch.tv. The channels you follow are read from your Following page — no developer keys required.',
  youtube:
    OS.OS === 'android'
      ? 'Sign in on youtube.com. Your subscriptions are read from that session, and chat is signed in as you.'
      : 'Sign in with Google (read-only access to your subscriptions), then on youtube.com so you can chat as yourself.',
  kick: 'Sign in on kick.com. Your followed channels are read from that session.',
  rumble: 'Sign in on rumble.com. The channels you follow are read from that session.',
  x: 'Sign in on x.com. Everyone you follow on X is listed, and their live broadcasts show up here with their chat.'
}

type Section = 'sync' | 'accounts' | 'notifications' | 'playback' | 'playlists' | 'appearance' | 'updates' | 'feedback'

/** The open category, kept while the tab is away (the dock switch rebuilds the tabs and comes back here). */
let lastSection: Section | null = null

/**
 * Settings: a list of categories, each opening its own page (Back, or Android's back button, returns
 * to the list).
 */
export default function SettingsScreen(): React.JSX.Element {
  const app = useApp((s) => s.app)!
  const c = useColors()
  const insets = useSafeAreaInsets()
  const dockSpace = useDockSpace()
  const [section, setSectionState] = useState<Section | null>(lastSection)
  const setSection = (next: Section | null): void => {
    lastSection = next
    setSectionState(next)
  }
  useEffect(() => {
    if (!section) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSection(null)
      return true
    })
    return () => sub.remove()
  }, [section])

  const signedIn = app.accounts.filter((a) => a.connected).length
  const sections: { id: Section; label: string; icon: React.ComponentProps<typeof Icon>['name']; detail: string; android?: boolean }[] = [
    { id: 'sync', label: 'Sync with Google', icon: 'cloud-outline', detail: app.sync.signedIn ? `Syncing as ${app.sync.email ?? 'your Google account'}` : 'Keep follows, Watch Later and settings on all your devices' },
    { id: 'accounts', label: 'Accounts', icon: 'people-outline', detail: `${signedIn} of ${app.accounts.length} platforms signed in` },
    { id: 'notifications', label: 'Notifications', icon: 'notifications-outline', detail: app.settings.notifyLive ? 'Go-live alerts on' : 'Go-live alerts off' },
    { id: 'playback', label: OS.OS === 'android' ? 'Playback & casting' : 'Playback', icon: 'play-circle-outline', detail: app.settings.blockTwitchAds ? 'Twitch ads blocked' : 'Twitch ads not blocked' },
    { id: 'playlists', label: 'YouTube playlists', icon: 'list', detail: app.ytPlaylists.length ? `${app.ytPlaylists.length} imported` : 'Import your playlists from YouTube' },
    { id: 'appearance', label: 'Appearance', icon: 'color-palette-outline', detail: OS.OS === 'android' ? 'Theme, dock, app icon and wallpaper' : 'Theme, app icon and wallpaper' },
    { id: 'updates', label: 'Updates', icon: 'arrow-up-circle-outline', detail: app.update?.version && ['available', 'downloading', 'ready'].includes(app.update.state) ? `StreamHub ${app.update.version} is available` : `StreamHub ${Constants.expoConfig?.version ?? ''}` },
    { id: 'feedback', label: 'Feedback', icon: 'chatbubbles-outline', detail: 'Report a bug or request a feature' }
  ]
  const open = sections.find((x) => x.id === section)

  return (
    <ScrollView
      key={section ?? 'list'}
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: insets.bottom + dockSpace + 16 }}
    >
      {open ? (
        <>
          <Pressable onPress={() => setSection(null)} hitSlop={8} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to Settings">
            <Icon name="chevron-back" size={22} color={c.accent} />
            <Text style={{ color: c.accent, fontSize: 16 }}>Settings</Text>
          </Pressable>
          <Text style={[styles.title, { color: c.fg }, displayFont(c)]}>{open.label}</Text>
          <SectionPage section={open.id} />
        </>
      ) : (
        <>
          <Text style={[styles.title, { color: c.fg }, displayFont(c)]}>Settings</Text>
          <Group>
            {sections.map((x, i) => (
              <GroupRow
                key={x.id}
                first={i === 0}
                label={
                  <View style={styles.sectionLabel}>
                    <View style={[styles.sectionIcon, { backgroundColor: c.bg2 }]}>
                      <Icon name={x.icon} size={18} color={c.accent} />
                    </View>
                    <Text style={{ color: c.fg, fontSize: 16 }}>{x.label}</Text>
                  </View>
                }
                detail={x.detail}
                onPress={() => setSection(x.id)}
              >
                <Icon name="chevron-forward" size={18} color={c.fg3} />
              </GroupRow>
            ))}
          </Group>
          <Text style={[styles.version, { color: c.fg3 }]}>StreamHub {Constants.expoConfig?.version ?? ''}</Text>
        </>
      )}
    </ScrollView>
  )
}

/** One category's settings. */
function SectionPage({ section }: { section: Section }): React.JSX.Element {
  const app = useApp((s) => s.app)!
  const c = useColors()
  switch (section) {
    case 'sync':
      return <SyncCard sync={app.sync} />
    case 'accounts':
      return (
        <>
          <Text style={[styles.intro, { color: c.fg3 }]}>
            Sign in to each platform once. StreamHub keeps you signed in and keeps the channels you follow in sync.
          </Text>
          {app.accounts.map((a) => (
            <AccountCard
              key={a.platform}
              account={a}
              syncing={app.syncing.includes(a.platform)}
              count={app.channels.filter((ch) => ch.platform === a.platform).length}
            />
          ))}
        </>
      )
    case 'notifications':
      return (
        <Group footer="While StreamHub is open, live status is checked every 1–2 minutes. In the background your phone decides how often StreamHub may check (usually every 15 minutes or more). Mute a channel’s alerts by pressing and holding it.">
          <GroupRow first label="Go-live alerts" detail="When a channel you follow starts streaming">
            <Switch value={app.settings.notifyLive} onValueChange={(v) => actions.updateSettings({ notifyLive: v })} />
          </GroupRow>
        </Group>
      )
    case 'playback':
      return (
        <>
          <Group footer="Twitch puts ad breaks into the stream itself. During one, StreamHub switches to a copy of the stream that has no ads, or cuts the ads out. On some iPhones Twitch plays through the system’s own video player; StreamHub then asks for a kind of stream that usually comes without ads, but can’t cut ads that still appear in it.">
            <GroupRow first label="Block Twitch ads" detail="Applies to live streams; reopens the player">
              <Switch value={app.settings.blockTwitchAds} onValueChange={(v) => actions.updateSettings({ blockTwitchAds: v })} />
            </GroupRow>
          </Group>
          {OS.OS === 'android' ? (
            <>
              <Text style={[styles.heading, { color: c.fg2 }, displayFont(c)]}>CASTING</Text>
              <Text style={[styles.intro, { color: c.fg3 }]}>
                The cast button on a video finds the TVs on your Wi-Fi: Apple TV and AirPlay TVs, Roku, LG TVs, smart TVs that accept DLNA (many Samsung, Sony, Panasonic and Philips TVs), and Chromecast and Google TV. An Apple TV or LG TV shows a code or asks you to allow StreamHub the first time. Fire TV isn’t supported yet.
              </Text>
            </>
          ) : null}
        </>
      )
    case 'playlists':
      return <PlaylistsCard />
    case 'appearance':
      return (
        <>
          <Text style={[styles.heading, { color: c.fg2 }, displayFont(c)]}>THEME</Text>
          <View style={styles.swatches}>
            <Swatch
              id={DEFAULT_THEME_ID}
              name="System"
              bg={c.dark ? '#1c1c1e' : '#ffffff'}
              fg={c.dark ? '#f5f5f7' : '#1c1c1e'}
              accent={c.dark ? '#0a84ff' : '#007aff'}
            />
            {THEMES.map((t) => (
              <Swatch key={t.id} id={t.id} name={t.name} bg={t.background} fg={t.foreground} accent={t.accent} />
            ))}
          </View>
          {OS.OS === 'android' ? (
            <>
              <Text style={[styles.heading, { color: c.fg2 }, displayFont(c)]}>DOCK</Text>
              <Group footer="The bar along the bottom with Live, Channels and Settings.">
                {(
                  [
                    ['bar', 'Navigation bar', 'Android’s own, across the bottom of the screen'],
                    ['floating', 'Floating', 'A rounded dock floating over the screen, like the iPhone’s']
                  ] as const
                ).map(([id, label, detail], i) => (
                  <GroupRow
                    key={id}
                    first={i === 0}
                    label={label}
                    detail={detail}
                    onPress={() => {
                      if ((app.settings.androidDock ?? 'bar') === id) return
                      // The tabs are rebuilt for the other dock, which starts on Live: come back here.
                      actions.updateSettings({ androidDock: id })
                      setTimeout(() => router.navigate('/settings'), 50)
                    }}
                  >
                    {(app.settings.androidDock ?? 'bar') === id ? <Icon name="checkmark" size={22} color={c.accent} /> : null}
                  </GroupRow>
                ))}
              </Group>
            </>
          ) : null}
          <Text style={[styles.heading, { color: c.fg2 }, displayFont(c)]}>APP ICON</Text>
          <AppIconPicker picked={app.settings.appIcon ?? 'default'} holidays={app.settings.holidayIcons !== false} />
          <Text style={[styles.heading, { color: c.fg2 }, displayFont(c)]}>WALLPAPER</Text>
          <WallpaperSettings />
        </>
      )
    case 'updates':
      return <UpdatesCard update={app.update} checkUpdates={app.settings.checkUpdates} betaUpdates={Boolean(app.settings.betaUpdates)} />
    case 'feedback':
      return (
        <>
          <Group footer="Report a bug or request a feature, with an image if you like. Write it here; it then opens on GitHub with everything filled in. Submitting it needs a free GitHub account.">
            <GroupRow first label="Send feedback" detail="Something isn’t working, or something StreamHub should do">
              <Button title="Feedback" icon="chatbubbles-outline" variant="filled" onPress={() => router.push('/feedback')} />
            </GroupRow>
          </Group>
          <Text style={[styles.version, { color: c.fg3 }]}>StreamHub {Constants.expoConfig?.version ?? ''}</Text>
        </>
      )
  }
}

/** The home-screen icon: the usual one, colours, art styles and the holiday icons. */
function AppIconPicker({ picked, holidays }: { picked: string; holidays: boolean }): React.JSX.Element {
  const c = useColors()
  const showing = appIconFor({ appIcon: picked, holidayIcons: holidays })
  const groups: AppIconGroup[] = ['Colours', 'Art Styles']
  return (
    <>
      {groups.map((g) => (
        <View key={g}>
          <Text style={[styles.iconGroup, { color: c.fg3 }]}>{g === 'Colours' ? 'COLORS' : g.toUpperCase()}</Text>
          <View style={styles.icons}>
            {PICKABLE_ICONS.filter((i) => i.group === g).map((i) => (
              <Pressable
                key={i.id}
                onPress={() => actions.updateSettings({ appIcon: i.id })}
                accessibilityRole="button"
                accessibilityLabel={`${i.name} icon`}
                accessibilityState={{ selected: picked === i.id }}
                style={styles.iconCell}
              >
                <View style={[styles.iconRing, { borderColor: picked === i.id ? c.accent : 'transparent' }]}>
                  <Image source={APP_ICON_IMAGES[i.id]} style={[styles.iconImage, (i.id === 'default' || i.id.startsWith('color-')) && { transform: [{ scale: 1.22 }] } /* the original and its recolours carry the macOS margin */]} />
                </View>
                <Text numberOfLines={1} style={{ color: c.fg, fontSize: 11.5 }}>{i.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <Group
        footer={`${OS.OS === 'android' ? 'The new icon appears when you leave StreamHub. ' : ''}Holiday icons show by themselves from ${holidayDates('holiday-halloween')} (Halloween) and ${holidayDates('holiday-christmas')} (Christmas), then switch back.${showing !== picked ? ` The ${APP_ICONS.find((i) => i.id === showing)?.name} icon is showing now.` : ''}`}
      >
        <GroupRow first label="Holiday icons" detail="Halloween and Christmas">
          <Switch value={holidays} onValueChange={(v) => actions.updateSettings({ holidayIcons: v })} />
        </GroupRow>
      </Group>
    </>
  )
}

function Swatch({ id, name, bg, fg, accent }: { id: string; name: string; bg: string; fg: string; accent: string }): React.JSX.Element {
  const c = useColors()
  const active = useApp((s) => s.app?.settings.theme === id)
  return (
    <Pressable
      onPress={() => actions.updateSettings({ theme: id })}
      style={styles.swatch}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${name} theme`}
    >
      <View
        style={[styles.swatchBox, { backgroundColor: bg, borderColor: active ? c.accent : c.separator, borderWidth: active ? 2.5 : StyleSheet.hairlineWidth }]}
      >
        <Text style={{ color: fg, fontWeight: '700' }}>Aa</Text>
        <View style={[styles.swatchAccent, { backgroundColor: accent }]} />
      </View>
      <Text numberOfLines={1} style={{ color: active ? c.fg : c.fg3, fontSize: 12 }}>
        {name}
      </Text>
    </Pressable>
  )
}

function AccountCard({ account: a, syncing, count }: { account: AccountInfo; syncing: boolean; count: number }): React.JSX.Element {
  const c = useColors()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      const msg = errorMessage(e)
      if (!/window closed|cancelled/i.test(msg)) setError(msg)
    } finally {
      setBusy(false)
    }
  }
  const shownError = error ?? a.error
  const color = PLATFORM_COLOR[a.platform]
  return (
    <Group>
      <GroupRow
        first
        label={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
            <Text style={{ color: c.fg, fontSize: 17, fontWeight: '700' }}>{PLATFORM_LABEL[a.platform]}</Text>
          </View>
        }
        detail={
          a.connected
            ? `${a.username && a.username !== 'Signed in' ? `Connected as ${a.username}` : 'Connected'} · ${count} ${count === 1 ? 'channel' : 'channels'}`
            : HOW[a.platform]
        }
      >
        <Icon name={a.connected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={a.connected ? c.success : c.fg3} />
      </GroupRow>
      <View style={[styles.actions, { borderTopColor: c.separator }]}>
        {a.connected ? (
          <>
            <Button
              title={syncing ? 'Syncing…' : 'Sync'}
              icon="refresh"
              variant="filled"
              busy={syncing}
              disabled={busy}
              onPress={() => run(() => actions.refresh())}
            />
            {a.error ? <Button title="Reconnect" variant="accent" color={color} disabled={busy} onPress={() => run(() => actions.login(a.platform))} /> : null}
            <View style={{ flex: 1 }} />
            <Button title="Disconnect" variant="danger" disabled={busy} onPress={() => run(() => actions.logout(a.platform))} />
          </>
        ) : (
          <Button
            title={busy ? 'Signing in…' : `Sign in with ${PLATFORM_LABEL[a.platform]}`}
            variant="accent"
            color={color}
            busy={busy}
            onPress={() => run(() => actions.login(a.platform))}
          />
        )}
      </View>
      {shownError ? (
        <View style={[styles.error, { borderTopColor: c.separator }]}>
          <Icon name="warning" size={16} color={c.danger} />
          <Text style={{ color: c.danger, flex: 1, fontSize: 13 }}>{shownError}</Text>
        </View>
      ) : null}
    </Group>
  )
}

/** Settings → YouTube playlists: import from the YouTube account, refresh or remove imported ones. */
function PlaylistsCard(): React.JSX.Element {
  const c = useColors()
  const connected = useApp((s) => Boolean(s.app?.accounts.find((a) => a.platform === 'youtube')?.connected))
  const playlists = useApp((s) => s.app?.ytPlaylists ?? [])
  const [busy, setBusy] = useState<string | null>(null)
  const run = (id: string, op: Promise<void> | void): void => {
    setBusy(id)
    Promise.resolve(op)
      .catch(() => {})
      .finally(() => setBusy(null))
  }
  return (
    <Group
      footer={
        connected
          ? 'Imported playlists show on Live under Watch Later and stay up to date with YouTube.'
          : 'Sign in to YouTube under Accounts first, then import your playlists here.'
      }
    >
      {playlists.map((p, i) => (
        <GroupRow key={p.id} first={i === 0} label={p.title} detail={`${p.items.length} ${p.items.length === 1 ? 'video' : 'videos'}`}>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <IconButton
              icon={busy === p.id ? 'hourglass-outline' : 'refresh'}
              label={`Refresh ${p.title}`}
              onPress={() => busy === null && run(p.id, actions.playlists.refresh(p.id))}
            />
            <IconButton icon="trash-outline" label={`Remove ${p.title}`} onPress={() => busy === null && run(p.id, actions.playlists.remove(p.id))} />
          </View>
        </GroupRow>
      ))}
      <View style={[styles.actions, playlists.length ? { borderTopColor: c.separator } : { borderTopWidth: 0 }]}>
        <Button title="Import playlists…" icon="download-outline" variant="accent" disabled={!connected} onPress={() => router.push('/import-playlists')} />
      </View>
    </Group>
  )
}

/** Settings → Updates (src/lib/updater.ts). */
function UpdatesCard({ update: u, checkUpdates, betaUpdates }: { update: UpdateStatus; checkUpdates: boolean; betaUpdates: boolean }): React.JSX.Element {
  const c = useColors()
  const detail =
    u.state === 'checking'
      ? 'Checking…'
      : u.state === 'latest'
        ? 'You’re up to date.'
        : u.state === 'available'
          ? `StreamHub ${u.version} is available.${u.inApp ? '' : ' Install it the way you installed this one.'}`
          : u.state === 'downloading'
            ? `Downloading StreamHub ${u.version}… ${Math.round((u.progress ?? 0) * 100)}%`
            : u.state === 'ready'
              ? OS.OS === 'ios'
                ? `StreamHub ${u.version} is downloaded. Install opens the ways to install it.`
                : `StreamHub ${u.version} is downloaded. Install opens Android’s installer.`
              : u.state === 'error'
                ? (u.error ?? 'Something went wrong.')
                : `You have StreamHub ${u.current}.`
  return (
    <Group footer={u.error && u.state !== 'error' ? u.error : undefined}>
      <GroupRow first label="Check automatically" detail="When StreamHub opens, at most every few hours">
        <Switch value={checkUpdates} onValueChange={(v) => actions.updateSettings({ checkUpdates: v })} />
      </GroupRow>
      <GroupRow label="Beta updates" detail="Early versions with the newest changes; they may still have bugs">
        <Switch
          value={betaUpdates}
          onValueChange={(v) => {
            actions.updateSettings({ betaUpdates: v })
            void checkForUpdates()
          }}
        />
      </GroupRow>
      <GroupRow label="StreamHub updates" detail={detail}>
        {u.state === 'available' ? (
          <Button title={u.inApp ? 'Update' : 'Get it'} variant="accent" onPress={() => showUpdateSheet('offer')} />
        ) : u.state === 'ready' ? (
          <Button title="Install" variant="accent" onPress={() => (OS.OS === 'ios' ? showUpdateSheet('install') : installUpdate())} />
        ) : (
          <Button
            title="Check"
            icon="refresh"
            variant="filled"
            busy={u.state === 'checking' || u.state === 'downloading'}
            onPress={() => void checkForUpdates()}
          />
        )}
      </GroupRow>
      {u.notes && u.version && ['available', 'ready'].includes(u.state) ? (
        <Text style={{ color: c.fg3, fontSize: 13, padding: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }} numberOfLines={12}>
          {u.notes.replace(/^#+\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1')}
        </Text>
      ) : null}
    </Group>
  )
}

/** How long ago, roughly ("just now", "5 min ago", "3 h ago"). */
function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}

/** Sync with Google (the desktop's Accounts → Sync card): sign-ins, settings, follows and Watch Later. */
function SyncCard({ sync }: { sync: SyncStatus }): React.JSX.Element {
  const c = useColors()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      const msg = errorMessage(e)
      if (!/cancelled/i.test(msg)) setError(msg)
    } finally {
      setBusy(false)
    }
  }
  const shownError = error ?? sync.error
  return (
    <Group footer={sync.signedIn ? 'If a platform asks you to sign in again on this phone, signing in once fixes it.' : undefined}>
      <GroupRow
        first
        label="Sync with Google"
        detail={
          sync.signedIn
            ? `${sync.email ? `Syncing as ${sync.email}` : 'On'} · ${sync.syncing ? 'syncing now…' : sync.lastSync ? `last synced ${ago(sync.lastSync)}` : 'not synced yet'}`
            : 'Keep your platform sign-ins, settings, channels, combined channels, muted alerts and Watch Later the same on every phone and computer with StreamHub, saved in a private StreamHub folder in your Google Drive.'
        }
      >
        <Icon name={sync.signedIn ? 'cloud-done' : 'cloud-outline'} size={22} color={sync.signedIn ? c.success : c.fg3} />
      </GroupRow>
      <View style={[styles.actions, { borderTopColor: c.separator }]}>
        {sync.signedIn ? (
          <>
            <Button title="Sync now" icon="refresh" variant="filled" busy={sync.syncing} disabled={busy} onPress={() => run(() => syncNow())} />
            <View style={{ flex: 1 }} />
            <Button title="Turn off" variant="danger" disabled={busy} onPress={() => run(() => syncSignOut())} />
          </>
        ) : (
          <Button title={busy ? 'Signing in…' : 'Sign in with Google'} variant="accent" busy={busy} onPress={() => run(() => syncSignIn())} />
        )}
      </View>
      {shownError ? (
        <View style={[styles.error, { borderTopColor: c.separator }]}>
          <Icon name="warning" size={16} color={c.danger} />
          <Text style={{ color: c.danger, flex: 1, fontSize: 13 }}>{shownError}</Text>
        </View>
      ) : null}
    </Group>
  )
}

const styles = StyleSheet.create({
  title: { fontSize: 32, fontWeight: '800', marginBottom: 8 },
  heading: { fontSize: 13, fontWeight: '600', marginTop: 16, marginBottom: 6, marginLeft: 4 },
  intro: { fontSize: 13, lineHeight: 18, marginBottom: 12, marginLeft: 4 },
  iconGroup: { fontSize: 11, fontWeight: '600', letterSpacing: 0.5, marginTop: 6, marginBottom: 8, marginLeft: 4 },
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 10 },
  iconCell: { width: 72, alignItems: 'center', gap: 5 },
  iconRing: { padding: 2, borderRadius: 17, borderWidth: 2 },
  iconImage: { width: 60, height: 60, borderRadius: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, borderTopWidth: StyleSheet.hairlineWidth },
  error: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: StyleSheet.hairlineWidth },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  swatch: { width: 64, alignItems: 'center', gap: 4 },
  swatchBox: { width: 56, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  swatchAccent: { position: 'absolute', bottom: 6, right: 6, width: 12, height: 12, borderRadius: 6 },
  version: { textAlign: 'center', marginTop: 24, fontSize: 12 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', marginLeft: -6, marginBottom: 4 },
  sectionLabel: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }
})
