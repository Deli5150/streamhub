import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpDownIcon, BookmarkCheckIcon, BookmarkIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronUpIcon, ExternalLinkIcon, ListPlusIcon, ListVideoIcon, ListXIcon, Loader2Icon, PictureInPicture2Icon, PlayIcon, RadioIcon, UsersIcon, XIcon } from 'lucide-react'
import { isXBirthdayError, X_TABS, type Channel, type ChannelPageData, type ChannelPlaylist, type LiveInfo, type MediaCategory, type MediaItem, type XTab } from '@shared/types'
import { channelPageUrl, shortEmbedUrl } from '@shared/urls'
import { useChannelBrowse, type ChannelBrowse } from '../lib/channelBrowse'
import { groupOf } from '../lib/combined'
import { progressFraction, progressKey, resumePosition, useVodProgress, withStartTime } from '../lib/vodProgress'
import { ChaptersButton, useChapters } from './Chapters'
import { addToQueue, useQueue } from '../lib/queue'
import { savedVideo, savedVodId } from '../lib/watchLater'
import { SavedBadges } from './SavedBadges'
import { errorMessage, useUi } from '../store'
import { ChannelAvatar } from './ChannelAvatar'
import { useChannelMenu } from './channelMenu'
import { HlsVideo } from './HlsVideo'
import { PLATFORM_META, PlatformOverlayBadge } from './platform'
import { Thumbnail } from './Thumbnail'
import { SaveForLaterButton } from './SaveForLater'
import { CastButton, CastingView } from './Cast'
import { useCastPlayback } from '../lib/cast'
import { FollowButton } from './FollowButton'
import { XBirthdayNotice, XMediaViewer, XTimeline } from './XTimeline'
import { Button, EmptyState, SearchInput, useContextMenu } from './ui'
import { WebView } from './WebView'

type ClipWindow = 'all' | '24h' | '7d' | '30d'
const CLIP_WINDOW_MS: Record<Exclude<ClipWindow, 'all'>, number> = { '24h': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5 }
const CLIP_WINDOW_LABEL: Record<Exclude<ClipWindow, 'all'>, string> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' }
const REFRESH_MS = 5 * 60_000
const isXTab = (t: MediaCategory | XTab): t is XTab => X_TABS.includes(t as XTab)

/** Each platform's tabs, so they show immediately while the page loads. */
const PLATFORM_TABS: Record<Channel['platform'], { hasVideos: boolean; clipsLabel: ChannelPageData['clipsLabel'] }> = {
  twitch: { hasVideos: false, clipsLabel: 'Clips' },
  youtube: { hasVideos: true, clipsLabel: 'Shorts' },
  kick: { hasVideos: false, clipsLabel: 'Clips' },
  rumble: { hasVideos: true, clipsLabel: null },
  x: { hasVideos: false, clipsLabel: null }
}

/** A channel's page: banner, past streams / uploads / clips in tabs, and an in-place video player. */
export function ChannelPage({ channel, live }: { channel: Channel; live?: LiveInfo }): React.JSX.Element {
  const { app, go, set } = useUi()
  const menu = useChannelMenu()
  const videoMenu = useContextMenu()
  const meta = PLATFORM_META[channel.platform]
  const [page, setPage] = useState<ChannelPageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<MediaCategory | XTab>(channel.platform === 'x' ? 'posts' : 'streams')
  // Set once you pick a tab, so the page never switches tabs on you after that.
  const pickedTab = useRef(false)
  const [playing, setPlaying] = useState<MediaItem | null>(null)
  const [loadingMore, setLoadingMore] = useState<MediaCategory | null>(null)
  const [clipSort, setClipSort] = useState<'newest' | 'oldest'>('newest')
  const [clipWindow, setClipWindow] = useState<ClipWindow>('all')
  // YouTube's Videos tab can search the channel or show its playlists instead of its uploads.
  const browse = useChannelBrowse(channel, window.api, errorMessage)
  const [query, setQuery] = useState('')

  // Load (and refresh every few minutes); switching channels resets everything.
  useEffect(() => {
    let cancelled = false
    setPage(null)
    setError(null)
    setTab(channel.platform === 'x' ? 'posts' : 'streams')
    pickedTab.current = false
    setPlaying(null)
    setQuery('')
    const load = (): void => {
      window.api.getChannelPage(channel.key).then(
        (p) => !cancelled && setPage((prev) => (prev ? { ...p, ...mergeLoaded(prev, p) } : p)),
        (e) => !cancelled && setError(errorMessage(e))
      )
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    // The first load returns the saved copy instantly; the refreshed page arrives here.
    const off = window.api.onChannelPage((key, fresh) => {
      if (key === channel.key && !cancelled) setPage((prev) => (prev ? { ...fresh, ...mergeLoaded(prev, fresh) } : fresh))
    })
    return () => {
      cancelled = true
      clearInterval(timer)
      off()
    }
  }, [channel.key])

  // A channel with no past streams opens on its videos, or else its clips (Twitch, Kick) or Shorts.
  useEffect(() => {
    if (pickedTab.current || !page) return
    // X opens on its posts, or its past broadcasts when it has any.
    if (channel.platform === 'x') return void (page.streams.length > 0 && setTab('streams'))
    if (page.streams.length > 0) return
    if (page.hasVideos && page.videos.length > 0) setTab('videos')
    else if (page.clipsLabel && page.clips.length > 0) setTab('clips')
  }, [page])

  const loadMore = async (category: MediaCategory): Promise<void> => {
    const cursor = page?.cursors[category]
    if (!cursor || loadingMore) return
    setLoadingMore(category)
    try {
      const res = await window.api.loadMore(channel.key, category, cursor)
      setPage((p) => {
        if (!p) return p
        const seen = new Set(p[category].map((m) => m.id))
        return { ...p, [category]: [...p[category], ...res.items.filter((m) => !seen.has(m.id))], cursors: { ...p.cursors, [category]: res.cursor } }
      })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoadingMore(null)
    }
  }

  const group = app ? groupOf(app.settings.combined, channel.key) : undefined
  const members = useMemo(
    () => (group && app ? group.memberKeys.map((k) => app.channels.find((c) => c.key === k)).filter((c): c is Channel => Boolean(c)) : []),
    [group, app]
  )

  const clips = useMemo(() => {
    if (!page) return []
    const ts = (m: MediaItem): number => (m.publishedAt ? Date.parse(m.publishedAt) : NaN)
    const windowed = clipWindow === 'all' ? page.clips : page.clips.filter((m) => Date.now() - ts(m) <= CLIP_WINDOW_MS[clipWindow])
    return [...windowed].sort((a, b) => {
      const ta = ts(a)
      const tb = ts(b)
      if (Number.isNaN(ta) || Number.isNaN(tb)) return Number.isNaN(ta) ? 1 : Number.isNaN(tb) ? -1 : 0
      return clipSort === 'newest' ? tb - ta : ta - tb
    })
  }, [page, clipSort, clipWindow])

  // A Short steps up and down through the Shorts tab as it's listed, like the YouTube app (#25),
  // asking for more before the last one.
  const shortIndex = playing?.kind === 'short' ? clips.findIndex((m) => m.id === playing.id) : -1
  const shortsNav: ShortsNav | undefined =
    shortIndex < 0
      ? undefined
      : {
          prev: shortIndex > 0 ? () => setPlaying(clips[shortIndex - 1]) : undefined,
          next: shortIndex < clips.length - 1 ? () => setPlaying(clips[shortIndex + 1]) : undefined,
          position: `${shortIndex + 1} / ${clips.length}${page?.cursors.clips ? '+' : ''}`
        }
  const nearEnd = shortIndex >= 0 && shortIndex >= clips.length - 3 && Boolean(page?.cursors.clips) && !loadingMore
  // Once per batch, so a failed load isn't retried over and over.
  const askedAt = useRef(-1)
  useEffect(() => {
    if (!nearEnd || askedAt.current === clips.length) return
    askedAt.current = clips.length
    void loadMore('clips')
    // Only when a Short near the end comes up; loadMore is a new function every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearEnd, shortIndex, clips.length])

  const openVideoMenu = (e: React.MouseEvent, m: MediaItem): void => {
          const item = savedVideo(channel, m)
          const saved = app?.watchLater?.some((i) => i.id === item.id)
          const queued = useQueue.getState().items.some((i) => i.id === item.id)
          videoMenu.open(e, [
            { label: 'Play', icon: <PlayIcon className="size-3.5" />, onSelect: () => setPlaying(m) },
            queued
              ? { label: 'Remove from queue', icon: <ListXIcon className="size-3.5" />, onSelect: () => useQueue.getState().remove(item.id) }
              : {
                  label: 'Add to queue',
                  icon: <ListPlusIcon className="size-3.5" />,
                  disabled: !m.playUrl && !m.hlsUrl,
                  onSelect: () => {
                    const count = addToQueue(item)
                    useUi.getState().showToast({
                      text: `Added to queue · ${count} ${count === 1 ? 'video' : 'videos'}`,
                      action: { label: 'Play queue', run: () => go({ kind: 'queue' }) }
                    })
                  }
                },
            {
              label: saved ? 'Remove from Watch Later' : 'Save to Watch Later',
              icon: saved ? <BookmarkCheckIcon className="size-3.5" /> : <BookmarkIcon className="size-3.5" />,
              onSelect: () => void window.api.toggleSaved(savedVideo(channel, m))
            }
          ])
  }

  const { hasVideos, clipsLabel } = page ?? PLATFORM_TABS[channel.platform]
  const tabs: Array<{ id: MediaCategory | XTab; label: string }> =
    channel.platform === 'x'
      ? [
          // Past broadcasts only when the account has any.
          ...(page?.streams.length ? [{ id: 'streams' as const, label: 'Past streams' }] : []),
          { id: 'posts', label: 'Posts' },
          { id: 'replies', label: 'Replies' },
          { id: 'reposts', label: 'Reposts' },
          { id: 'videos', label: 'Videos' },
          { id: 'photos', label: 'Photos' }
        ]
      : [
          { id: 'streams', label: 'Past streams' },
          ...(hasVideos ? [{ id: 'videos' as const, label: 'Videos' }] : []),
          ...(clipsLabel ? [{ id: 'clips' as const, label: clipsLabel }] : [])
        ]
  const xTab = isXTab(tab) ? tab : null
  const mediaTab: MediaCategory = isXTab(tab) ? 'streams' : tab
  const items = mediaTab === 'clips' ? clips : (page?.[mediaTab] ?? [])
  const emptyText =
    tab === 'clips' && clipWindow !== 'all' && page?.clips.length
      ? `No ${clipsLabel?.toLowerCase()} from the ${CLIP_WINDOW_LABEL[clipWindow].toLowerCase()}.`
      : `No ${tab === 'streams' ? 'past streams' : tab === 'videos' ? 'videos' : (clipsLabel?.toLowerCase() ?? 'clips')} found for this channel.`

  return (
    <div className="h-full overflow-y-auto">
      {/* Banner (YouTube's own, else the platform's brand banner) with the avatar overlapping it. */}
      <div className="relative h-40 w-full shrink-0 bg-control-subtle">
        {page?.bannerUrl ? (
          <img src={page.bannerUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
        ) : meta.banner ? (
          <div className="absolute inset-0 flex items-center justify-center" style={{ background: meta.banner }}>
            {meta.logo && <img src={meta.logo} alt="" draggable={false} className="max-h-12 max-w-[55%] object-contain select-none" />}
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-support-red/30 to-control-subtle">
            <meta.Icon className="size-14 text-white/80" strokeWidth={1.5} />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent" />
        <div className="absolute -bottom-8 left-6">
          <div className="relative">
            <ChannelAvatar
              src={channel.avatarUrl}
              name={channel.displayName}
              className="size-20 rounded-full bg-control object-cover ring-4 ring-background"
              fallbackTextClassName="text-heading1 text-secondary"
            />
            <PlatformOverlayBadge platform={channel.platform} />
          </div>
        </div>
      </div>

      <div className="px-6 pt-10">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-heading2 text-primary">{channel.displayName}</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-regular text-tertiary">
              <meta.Icon className={`size-3.5 ${meta.accent}`} strokeWidth={2.5} />
              {meta.label}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {live && (
              <button
                type="button"
                onClick={() => go({ kind: 'watch', key: channel.key })}
                title="Back to the live stream"
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-support-red px-3 transition-colors hover:bg-support-red/90"
              >
                <RadioIcon className="size-4 shrink-0 text-white" />
                <span className="text-small-strong text-white">Back to live</span>
              </button>
            )}
            <FollowButton channel={channel} />
            <Button onClick={() => window.api.openExternal(channelPageUrl(channel))}>
              <ExternalLinkIcon className="size-3.5" strokeWidth={2.25} />
              Open on {meta.label}
            </Button>
          </div>
        </div>

        {/* Combine: left-click opens the combine flow; right-click shows the full channel menu. */}
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => set({ combine: { group: group ?? null, seedKey: channel.key } })}
            onContextMenu={(e) => menu.openFor(e, channel)}
            title={group ? 'Edit combined channels' : 'Combine with another channel'}
            className="flex size-8 items-center justify-center rounded-full bg-control ring-1 ring-separator transition-colors hover:bg-control-active"
          >
            <UsersIcon className="size-4 shrink-0 text-secondary" />
          </button>
          {!live && (
            <span className="flex items-center gap-1.5 text-regular text-tertiary">
              <RadioIcon className="size-4 shrink-0" />
              This channel is currently offline.
            </span>
          )}
        </div>

        {/* Combined channel: jump between each member's page. */}
        {members.length >= 2 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {members.map((m) => {
              const active = m.key === channel.key
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => go({ kind: 'watch', key: m.key, offline: true })}
                  title={`Open ${m.displayName}'s ${PLATFORM_META[m.platform].label} page`}
                  aria-pressed={active}
                  aria-label={`${PLATFORM_META[m.platform].label}: ${m.displayName}`}
                  className={`inline-flex h-8 min-w-12 items-center justify-center rounded-full px-3 transition-colors ${
                    active ? `${PLATFORM_META[m.platform].activeBg} text-white` : 'bg-control-subtle text-primary hover:bg-control'
                  }`}
                >
                  {(() => {
                    const meta = PLATFORM_META[m.platform]
                    return <meta.Icon className={`${meta.iconClass} shrink-0 text-current`} strokeWidth={2.5} />
                  })()}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="px-6 pt-5 pb-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex rounded-lg bg-control-subtle p-0.5 ring-1 ring-separator" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => {
                  pickedTab.current = true
                  setTab(t.id)
                }}
                className={`flex h-7 items-center rounded-md px-3 text-small-strong transition-colors ${
                  tab === t.id ? 'bg-control-active text-primary shadow-sm' : 'text-secondary hover:text-primary'
                }`}
              >
                {t.label}
                {page && !isXTab(t.id) && <span className="ml-1.5 text-tertiary tabular-nums">{(t.id === 'clips' ? page.clips : page[t.id]).length}{page.cursors[t.id] ? '+' : ''}</span>}
              </button>
            ))}
          </div>
          {tab === 'clips' && (
            <ClipFilter sort={clipSort} onSort={setClipSort} window={clipWindow} onWindow={setClipWindow} />
          )}
          {tab === 'videos' && browse.available && (
            <div className="flex items-center gap-2">
              <form
                className="w-56"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (query.trim()) browse.search(query)
                }}
              >
                <SearchInput
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    if (!e.target.value && browse.view?.kind === 'search') browse.close()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.stopPropagation()
                      setQuery('')
                      if (browse.view?.kind === 'search') browse.close()
                    }
                  }}
                  placeholder="Search this channel"
                  aria-label="Search this channel's videos"
                />
              </form>
              <button
                type="button"
                aria-pressed={browse.view?.kind === 'playlists' || browse.view?.kind === 'playlist'}
                onClick={() => {
                  setQuery('')
                  if (browse.view?.kind === 'playlists') browse.close()
                  else browse.openPlaylists()
                }}
                title="This channel's playlists"
                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 ring-1 ring-separator transition-colors ${
                  browse.view?.kind === 'playlists' || browse.view?.kind === 'playlist' ? 'bg-control-active' : 'bg-control hover:bg-control-active'
                }`}
              >
                <ListVideoIcon className="size-4 shrink-0 text-secondary" />
                <span className="text-small-strong text-primary">Playlists</span>
              </button>
            </div>
          )}
        </div>

        {xTab ? (
          <XTimeline key={xTab} channelKey={channel.key} tab={xTab} emptyText={`No ${xTab} on this account.`} />
        ) : error && !page && isXBirthdayError(error) ? (
          <XBirthdayNotice />
        ) : error && !page ? (
          <EmptyState icon={<RadioIcon className="size-8 text-tertiary" />} title="Couldn't load this channel" description={error}>
            <Button onClick={() => window.api.openExternal(channelPageUrl(channel))}>Open on {meta.label}</Button>
          </EmptyState>
        ) : tab === 'videos' && browse.view ? (
          <BrowseView browse={browse} platform={channel.platform} onPlay={setPlaying} onContextMenu={openVideoMenu} onBack={() => { setQuery(''); browse.close() }} />
        ) : (
          <MediaGrid
            items={items}
            loading={!page}
            portrait={tab === 'clips' && clipsLabel === 'Shorts'}
            emptyText={emptyText}
            platform={channel.platform}
            onPlay={setPlaying}
            onContextMenu={openVideoMenu}
            hasMore={Boolean(page?.cursors[mediaTab])}
            loadingMore={loadingMore === mediaTab}
            onLoadMore={() => void loadMore(mediaTab)}
          />
        )}
      </div>

      {playing && channel.platform === 'x' && playing.kind === 'video' && playing.playUrl ? (
        <XMediaViewer
          items={[{ media: { type: 'video', url: playing.thumbnail ?? '', videoUrl: playing.playUrl }, postId: playing.id }]}
          index={0}
          onIndex={() => {}}
          onClose={() => setPlaying(null)}
        />
      ) : playing && (
        <PlayerModal
          key={playing.id}
          channel={channel}
          item={playing}
          onClose={() => setPlaying(null)}
          shorts={playing.kind === 'short' ? shortsNav : undefined}
        />
      )}
      {menu.element}
      {videoMenu.element}
    </div>
  )
}

/** On refresh, keep pages already loaded via "Load more" (new items first, then what was loaded). */
function mergeLoaded(prev: ChannelPageData, next: ChannelPageData): Partial<ChannelPageData> {
  const merge = (a: MediaItem[], b: MediaItem[]): MediaItem[] => {
    const ids = new Set(b.map((m) => m.id))
    return [...b, ...a.filter((m) => !ids.has(m.id))]
  }
  const grew = (c: MediaCategory): boolean => prev[c].length > next[c].length
  return {
    streams: merge(prev.streams, next.streams),
    videos: merge(prev.videos, next.videos),
    clips: merge(prev.clips, next.clips),
    cursors: {
      streams: grew('streams') ? prev.cursors.streams : next.cursors.streams,
      videos: grew('videos') ? prev.cursors.videos : next.cursors.videos,
      clips: grew('clips') ? prev.cursors.clips : next.cursors.clips
    }
  }
}

function ClipFilter({
  sort,
  onSort,
  window: win,
  onWindow
}: {
  sort: 'newest' | 'oldest'
  onSort(v: 'newest' | 'oldest'): void
  window: ClipWindow
  onWindow(v: ClipWindow): void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [open])
  const item = (label: string, checked: boolean, onSelect: () => void): React.JSX.Element => (
    <button key={label} onClick={onSelect} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-regular text-primary hover:bg-accent hover:text-white">
      <span className="flex w-4 justify-center">{checked && <CheckIcon className="size-3.5" strokeWidth={2.5} />}</span>
      {label}
    </button>
  )
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Sort & filter"
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-control px-3 ring-1 ring-separator transition-colors hover:bg-control-active"
      >
        <ArrowUpDownIcon className="size-4 shrink-0 text-secondary" />
        <span className="text-small-strong text-primary">
          {sort === 'newest' ? 'Newest' : 'Oldest'}
          {win !== 'all' ? ` · ${CLIP_WINDOW_LABEL[win]}` : ''}
        </span>
      </button>
      {open && (
        <div className="absolute top-10 right-0 z-40 w-52 rounded-popover bg-popover p-1 shadow-2xl ring-1 ring-separator">
          <p className="px-2 pt-1 pb-0.5 text-small-strong text-tertiary">Sort by date</p>
          {item('Newest first', sort === 'newest', () => onSort('newest'))}
          {item('Oldest first', sort === 'oldest', () => onSort('oldest'))}
          <div className="mx-2 my-1 h-px bg-separator" />
          <p className="px-2 pt-1 pb-0.5 text-small-strong text-tertiary">Created within</p>
          {(['24h', '7d', '30d'] as const).map((w) => item(CLIP_WINDOW_LABEL[w], win === w, () => onWindow(win === w ? 'all' : w)))}
          {item('Any time', win === 'all', () => onWindow('all'))}
        </div>
      )}
    </div>
  )
}

/** The Videos tab while searching or looking at playlists. */
function BrowseView({
  browse,
  platform,
  onPlay,
  onContextMenu,
  onBack
}: {
  browse: ChannelBrowse
  platform: Channel['platform']
  onPlay(m: MediaItem): void
  onContextMenu(e: React.MouseEvent, m: MediaItem): void
  onBack(): void
}): React.JSX.Element | null {
  const { view, videos, playlists } = browse
  if (!view) return null
  const listing = view.kind === 'playlists' ? playlists : videos
  const header =
    view.kind === 'search' ? (
      <>
        Results for <span className="text-primary">“{view.query}”</span>
      </>
    ) : view.kind === 'playlists' ? (
      'Playlists'
    ) : (
      <>
        <span className="text-primary">{view.playlist.title}</span>
        {view.playlist.videoCountText && <span className="ml-1.5 text-tertiary">· {view.playlist.videoCountText}</span>}
      </>
    )
  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => (view.kind === 'playlist' ? browse.openPlaylists() : onBack())}
          title={view.kind === 'playlist' ? 'Back to playlists' : 'Back to videos'}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-control ring-1 ring-separator transition-colors hover:bg-control-active"
        >
          <ChevronLeftIcon className="size-4 text-secondary" strokeWidth={2.25} />
        </button>
        <p className="min-w-0 flex-1 truncate text-strong text-secondary">{header}</p>
        {view.kind === 'playlist' && (
          <Button onClick={() => window.api.openExternal(`https://www.youtube.com/playlist?list=${encodeURIComponent(view.playlist.id)}`)}>
            <ExternalLinkIcon className="size-3.5" strokeWidth={2.25} />
            Open on YouTube
          </Button>
        )}
      </div>
      {listing.error && listing.items.length === 0 ? (
        <p className="py-8 text-center text-regular text-tertiary">{listing.error}</p>
      ) : view.kind === 'playlists' ? (
        <PlaylistGrid
          playlists={playlists.items}
          loading={playlists.loading && playlists.items.length === 0}
          onOpen={browse.openPlaylist}
          hasMore={Boolean(playlists.cursor)}
          loadingMore={playlists.loading && playlists.items.length > 0}
          onLoadMore={browse.more}
        />
      ) : (
        <MediaGrid
          items={videos.items}
          loading={videos.loading && videos.items.length === 0}
          portrait={false}
          emptyText={view.kind === 'search' ? `No videos on this channel match “${view.query}”.` : 'This playlist has no videos you can watch.'}
          platform={platform}
          onPlay={onPlay}
          onContextMenu={onContextMenu}
          hasMore={Boolean(videos.cursor)}
          loadingMore={videos.loading && videos.items.length > 0}
          onLoadMore={browse.more}
        />
      )}
    </div>
  )
}

function PlaylistGrid({
  playlists,
  loading,
  onOpen,
  hasMore,
  loadingMore,
  onLoadMore
}: {
  playlists: ChannelPlaylist[]
  loading: boolean
  onOpen(p: ChannelPlaylist): void
  hasMore: boolean
  loadingMore: boolean
  onLoadMore(): void
}): React.JSX.Element {
  const cols = '[grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]'
  if (loading) {
    return (
      <div className={`grid ${cols} gap-x-4 gap-y-5`}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <div className="aspect-video w-full animate-pulse rounded-lg bg-control-subtle" />
            <div className="h-3.5 w-4/5 animate-pulse rounded bg-control-subtle" />
          </div>
        ))}
      </div>
    )
  }
  if (playlists.length === 0) return <p className="py-8 text-center text-regular text-tertiary">This channel has no public playlists.</p>
  return (
    <div className={`grid ${cols} gap-x-4 gap-y-5`}>
      {playlists.map((p) => (
        <button key={p.id} type="button" onClick={() => onOpen(p)} className="group flex flex-col gap-2 text-left outline-none">
          <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-control-subtle ring-1 ring-separator transition-shadow group-hover:ring-secondary">
            <Thumbnail src={p.thumbnail} />
            <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/30">
              <span className="flex size-11 items-center justify-center rounded-full bg-black/60 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                <ListVideoIcon className="size-5 text-white" />
              </span>
            </div>
            {p.videoCountText && (
              <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-small font-medium text-white">
                <ListVideoIcon className="size-3" />
                {p.videoCountText}
              </span>
            )}
          </div>
          <span className="line-clamp-2 text-small-strong leading-snug text-primary">{p.title}</span>
        </button>
      ))}
      {hasMore && (
        <div className="col-span-full flex justify-center pt-2">
          <Button onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? (
              <>
                <Loader2Icon className="size-3.5 animate-spin" />
                Loading…
              </>
            ) : (
              'Load more'
            )}
          </Button>
        </div>
      )}
    </div>
  )
}

function MediaGrid({
  items,
  loading,
  portrait,
  emptyText,
  platform,
  onPlay,
  onContextMenu,
  hasMore,
  loadingMore,
  onLoadMore
}: {
  items: MediaItem[]
  loading: boolean
  portrait: boolean
  emptyText: string
  platform: Channel['platform']
  onPlay(m: MediaItem): void
  onContextMenu(e: React.MouseEvent, m: MediaItem): void
  hasMore: boolean
  loadingMore: boolean
  onLoadMore(): void
}): React.JSX.Element {
  const progress = useVodProgress((s) => s.entries)
  const cols = portrait ? '[grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]' : '[grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]'
  const aspect = portrait ? 'aspect-[9/16]' : 'aspect-video'

  if (loading) {
    return (
      <div className={`grid ${cols} gap-x-4 gap-y-5`}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <div className={`${aspect} w-full animate-pulse rounded-lg bg-control-subtle`} />
            <div className="h-3.5 w-4/5 animate-pulse rounded bg-control-subtle" />
            <div className="h-3 w-2/5 animate-pulse rounded bg-control-subtle" />
          </div>
        ))}
      </div>
    )
  }
  if (items.length === 0) return <p className="py-8 text-center text-regular text-tertiary">{emptyText}</p>

  return (
    <div className={`grid ${cols} gap-x-4 gap-y-5`}>
      {items.map((m) => {
        const fraction = progressFraction(progress, progressKey(platform, m.id))
        return (
          <button key={m.id} type="button" onClick={() => onPlay(m)} onContextMenu={(e) => onContextMenu(e, m)} className="group flex flex-col gap-2 text-left outline-none">
            <div className={`relative ${aspect} w-full overflow-hidden rounded-lg bg-control-subtle ring-1 ring-separator transition-shadow group-hover:ring-secondary`}>
              <Thumbnail src={m.thumbnail} />
              <SavedBadges id={savedVodId(platform, m.id)} />
              <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/30">
                <span className="flex size-11 items-center justify-center rounded-full bg-black/60 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                  <PlayIcon className="ml-0.5 size-5 fill-white text-white" />
                </span>
              </div>
              {m.durationText && (
                <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 text-small font-medium text-white tabular-nums">{m.durationText}</span>
              )}
              {fraction !== null && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                  <div className="h-full bg-accent" style={{ width: `${Math.round(fraction * 100)}%` }} />
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="line-clamp-2 text-small-strong leading-snug text-primary">{m.title}</span>
              {(m.viewCountText || m.publishedText) && (
                <span className="truncate text-small text-tertiary">{[m.viewCountText, m.publishedText].filter(Boolean).join(' · ')}</span>
              )}
            </div>
          </button>
        )
      })}
      {hasMore && (
        <div className="col-span-full flex justify-center pt-2">
          <Button onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? (
              <>
                <Loader2Icon className="size-3.5 animate-spin" />
                Loading…
              </>
            ) : (
              'Load more'
            )}
          </Button>
        </div>
      )}
    </div>
  )
}

/** Previous and next for a Short, through the channel's Shorts. */
interface ShortsNav {
  prev?: () => void
  next?: () => void
  /** "3 / 30+" */
  position: string
}

/** Centered player over a blurred backdrop; resumes where you left off and keeps saving progress. */
function PlayerModal({ channel, item, onClose, shorts }: { channel: Channel; item: MediaItem; onClose(): void; shorts?: ShortsNav }): React.JSX.Element {
  const key = progressKey(channel.platform, item.id)
  const [startAt] = useState(() => resumePosition(key))
  const lastTime = useRef(startAt)
  const save = useVodProgress((s) => s.save)
  const onProgress = useCallback(
    (t: number, d: number) => {
      lastTime.current = t
      save(key, t, d)
    },
    [key, save]
  )
  const [hover, setHover] = useState(false)
  const [seek, setSeek] = useState<{ to: number } | undefined>()
  const chapters = useChapters(channel.platform, item.playUrl ? item.id : undefined)
  const short = item.kind === 'short'
  const canPip = item.kind === 'vod' || item.kind === 'video'

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowUp' && shorts?.prev) {
        e.preventDefault()
        shorts.prev()
      } else if (e.key === 'ArrowDown' && shorts?.next) {
        e.preventDefault()
        shorts.next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, shorts])

  // Scrolling over the backdrop moves between Shorts, one per scroll (a trackpad sends a burst).
  const lastWheel = useRef(0)
  const onWheel = (e: React.WheelEvent): void => {
    if (!shorts || Math.abs(e.deltaY) < 20 || Date.now() - lastWheel.current < 600) return
    lastWheel.current = Date.now()
    if (e.deltaY > 0) shorts.next?.()
    else shorts.prev?.()
  }
  const src = item.playUrl ? (short ? shortEmbedUrl(item.playUrl, item.id) : item.playUrl) : undefined

  // Casting to a TV: the TV plays the video from where it's got to here.
  const castUrl = item.playUrl ?? item.hlsUrl
  const cast = useCastPlayback(castUrl ? { platform: channel.platform, url: castUrl, hls: !item.playUrl, startAt: lastTime.current || startAt, title: item.title, subtitle: channel.displayName, thumbnail: item.thumbnail } : null)

  const pip = async (): Promise<void> => {
    const url = item.playUrl ?? item.hlsUrl
    if (!url) return
    if (await window.api.openPip({ platform: channel.platform, url, hls: !item.playUrl, startAt: lastTime.current })) onClose()
  }

  return (
    <div role="presentation" onClick={onClose} onWheel={onWheel} className="no-drag fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-8 backdrop-blur-xl">
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        className={`relative ${short ? 'aspect-[9/16] h-[min(82vh,760px)]' : 'aspect-video w-[min(90vw,1100px)]'} overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10`}
      >
        <button
          type="button"
          onClick={onClose}
          title="Close"
          className="absolute top-2.5 right-2.5 z-20 flex size-8 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75"
        >
          <XIcon className="size-4 text-white" strokeWidth={2.25} />
        </button>
        {cast ? (
          <CastingView cast={cast} />
        ) : src ? (
          <WebView
            key={src}
            platform={channel.platform}
            src={withStartTime(src, startAt)}
            resumeAt={startAt}
            onProgress={onProgress}
            seek={seek}
            sharedVolume
            controls={{}}
            className="size-full"
          />
        ) : item.hlsUrl ? (
          <HlsVideo src={item.hlsUrl} startAt={startAt} onProgress={onProgress} sharedVolume overlay={{}} className="size-full" />
        ) : (
          <div className="grid size-full place-items-center text-regular text-tertiary">This video can’t be played here.</div>
        )}
        {(canPip || item.playUrl || item.hlsUrl) && (
          <div className={`absolute top-1/2 right-3 z-20 flex -translate-y-1/2 flex-col gap-2 transition-opacity duration-200 ${hover ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            {canPip && <button
              type="button"
              onClick={() => void pip()}
              title="Picture in Picture"
              className="flex size-9 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75"
            >
              <PictureInPicture2Icon className="size-4 text-white" strokeWidth={2.25} />
            </button>}
            <SaveForLaterButton overlay item={savedVideo(channel, item)} />
            <CastButton overlay />
            <ChaptersButton chapters={chapters} currentTime={() => lastTime.current} onSeek={(to) => setSeek({ to })} buttonClass="flex size-9 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75" />
          </div>
        )}
      </div>
      {shorts && (
        <div onClick={(e) => e.stopPropagation()} className="absolute top-1/2 right-8 flex -translate-y-1/2 flex-col items-center gap-3">
          <button
            type="button"
            onClick={shorts.prev}
            disabled={!shorts.prev}
            title="Previous Short (↑)"
            className="flex size-11 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75 disabled:opacity-30"
          >
            <ChevronUpIcon className="size-5 text-white" strokeWidth={2.25} />
          </button>
          <span className="text-small-strong text-white/80 tabular-nums drop-shadow">{shorts.position}</span>
          <button
            type="button"
            onClick={shorts.next}
            disabled={!shorts.next}
            title="Next Short (↓)"
            className="flex size-11 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75 disabled:opacity-30"
          >
            <ChevronDownIcon className="size-5 text-white" strokeWidth={2.25} />
          </button>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-6 left-1/2 max-w-[80vw] -translate-x-1/2 truncate text-strong text-white/90 drop-shadow">{item.title}</p>
    </div>
  )
}
