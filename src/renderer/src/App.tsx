import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { CircleUserIcon, HomeIcon, LayoutGridIcon, ListVideoIcon } from 'lucide-react'
import { useQueue } from './lib/queue'
import { applyColorway } from './lib/theme'
import { reloadStream } from './lib/shortcuts'
import { applySystemAppearance, useUi } from './store'
import { openPipFor } from './components/channelMenu'
import { CombineDialog } from './components/CombineDialog'
import { MultiViewDialog } from './components/MultiViewDialog'
import { QuickActions } from './components/QuickActions'
import { Accounts } from './components/Accounts'
import { ChannelsDrawer } from './components/ChannelsDrawer'
import { Home } from './components/Home'
import { PlaylistView } from './components/PlaylistView'
import { MultiView } from './components/MultiView'
import { Sidebar } from './components/Sidebar'
import { Toast } from './components/Toast'
import { UpdatePill } from './components/Updates'
import { FeedbackButton, FeedbackDialog } from './components/Feedback'
import { ImportPlaylistsDialog } from './components/YouTubePlaylists'
import { Watch } from './components/Watch'

// Big Picture (and the QR codes it draws) loads when it's first opened, not with the app.
const BigPicture = lazy(() => import('./components/bigpicture/BigPicture').then((m) => ({ default: m.BigPicture })))

let startedBigPicture = false

export function App(): React.JSX.Element {
  const { view, multi, go, setApp, app, combine, set, theater, bigPicture, bigPictureOnly } = useUi()
  const theme = app?.settings.theme ?? 'default'
  const queued = useQueue((s) => s.items.length)

  // Big Picture has its own TV look: no theme (colors, styled fonts, shapes or icons) while it's open.
  useEffect(() => applyColorway(bigPicture ? 'default' : theme), [theme, bigPicture])

  useEffect(() => window.api.onReloadStream(reloadStream), [])

  // Shortcuts arrive from the native Controls menu (so they work even over a focused stream).
  useEffect(
    () =>
      window.api.onShortcut((action) => {
        const s = useUi.getState()
        const watching = s.view.kind === 'watch' && s.app?.live[s.view.key] ? s.view.key : null
        if (action === 'toggleSidebar') s.set({ collapsed: !s.collapsed })
        else if (action === 'toggleChannels') s.set({ channelsOpen: !s.channelsOpen })
        else if (action === 'returnHome') s.go({ kind: 'home' })
        else if (action === 'multiView') s.set({ multiPicker: s.multi.length ? s.multi : watching ? [watching] : [] })
        else if (action === 'pip') {
          const key = watching ?? (s.view.kind === 'multi' ? s.focused : null)
          const channel = key ? s.app?.channels.find((c) => c.key === key) : undefined
          if (channel) openPipFor(channel)
        }
      }),
    []
  )

  useEffect(() => {
    applySystemAppearance()
    void Promise.all([window.api.getState(), window.api.launchBigPicture(), window.api.bigPictureOnly()]).then(([state, launch, only]) => {
      setApp(state)
      if (only) set({ bigPictureOnly: true })
      // Settings → Playback, or launched for it (Steam's Game Mode, --big-picture): start in Big
      // Picture (once, not on every state refresh).
      if ((state.settings.bigPictureOnStartup || launch) && !startedBigPicture) {
        startedBigPicture = true
        set({ bigPicture: true })
      }
    })
    const offState = window.api.onState(setApp)
    const offOpen = window.api.onOpenChannel((key) => go({ kind: 'watch', key }))
    const offPip = window.api.onPipState((pip) => set({ pip }))
    return () => {
      offState()
      offOpen()
      offPip()
    }
  }, [setApp, go, set])

  // Theater mode (Watch.tsx, PlaylistView.tsx) gives a live stream or a playlist's video the whole window.
  const playlistView = view.kind === 'playlist' || view.kind === 'queue' || view.kind === 'ytPlaylist'
  const theaterOn = theater && (playlistView || (view.kind === 'watch' && !view.offline && Boolean(app?.live[view.key])))

  if (bigPicture || bigPictureOnly) {
    return (
      <Suspense fallback={<div className="fixed inset-0 bg-[#0b0b10]" />}>
        <BigPicture />
      </Suspense>
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* Browser-style tab strip doubling as the toolbar; on macOS the left padding clears the traffic lights. */}
      <header
        className={`drag-region flex h-11 shrink-0 items-center gap-1.5 border-b border-separator bg-background/40 pr-3 ${window.api.platform === 'darwin' ? 'pl-20' : 'pl-3'}`}
      >
        <TabButton active={view.kind === 'home'} onClick={() => go({ kind: 'home' })}>
          <HomeIcon className="size-4 shrink-0" strokeWidth={2.5} />
          Home
        </TabButton>
        <TabButton active={view.kind === 'multi'} onClick={() => go({ kind: 'multi' })}>
          <LayoutGridIcon className="size-4 shrink-0" strokeWidth={2.5} />
          Multi-view
          {multi.length > 0 && <span className="text-small text-secondary tabular-nums">{multi.length}</span>}
        </TabButton>
        {(queued > 0 || view.kind === 'queue') && (
          <TabButton active={view.kind === 'queue'} onClick={() => go({ kind: 'queue' })}>
            <ListVideoIcon className="size-4 shrink-0" strokeWidth={2.5} />
            Queue
            <span className="text-small text-secondary tabular-nums">{queued}</span>
          </TabButton>
        )}
        <div className="flex-1" />
        {app && app.syncing.length > 0 && <span className="mr-1 text-small text-tertiary">Syncing…</span>}
        <UpdatePill />
        <QuickActions />
        <FeedbackButton />
        <div className="mx-1 h-4 w-px bg-separator" />
        <TabButton active={view.kind === 'accounts'} onClick={() => go({ kind: 'accounts' })}>
          <CircleUserIcon className="size-4 shrink-0" strokeWidth={2.5} />
          Accounts
        </TabButton>
      </header>
      <div className="flex min-h-0 flex-1">
        {!theaterOn && <Sidebar />}
        {/* Keyed by kind of screen, so each one fades in as it opens (switching channels keeps the player). */}
        <main key={view.kind} className="ui-fade-in min-w-0 flex-1">
          {view.kind === 'home' && <Home />}
          {view.kind === 'accounts' && <Accounts />}
          {view.kind === 'watch' && <Watch channelKey={view.key} offline={view.offline} also={view.with} />}
          {view.kind === 'multi' && <MultiView />}
          {view.kind === 'playlist' && <PlaylistView key={view.startId} startId={view.startId} />}
          {view.kind === 'queue' && <PlaylistView key="queue" source="queue" />}
          {view.kind === 'ytPlaylist' && <PlaylistView key={`yt:${view.id}:${view.startId ?? ''}`} source={`yt:${view.id}`} startId={view.startId} />}
        </main>
      </div>
      <CombineDialog request={combine} onClose={() => set({ combine: null })} />
      <MultiViewDialog />
      <ChannelsDrawer />
      <ImportPlaylistsDialog />
      <FeedbackDialog />
      <Toast />
    </div>
  )
}

function TabButton({
  active,
  onClick,
  disabled,
  children
}: {
  active: boolean
  onClick(): void
  disabled?: boolean
  children: ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`ui-tab no-drag flex h-7 items-center gap-1.5 rounded-md px-3 text-small-strong transition-colors disabled:opacity-40 ${
        active ? 'bg-control text-primary' : 'text-secondary hover:bg-control-subtle hover:text-primary'
      }`}
    >
      {children}
    </button>
  )
}
