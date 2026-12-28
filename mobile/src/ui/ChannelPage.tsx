import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { Stack, router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { isXBirthdayError, PLATFORM_LABEL, X_TABS, type Channel, type ChannelPageData, type ChannelPlaylist, type LiveInfo, type MediaCategory, type MediaItem, type Platform, type XPost, type XTab } from '@shared/types'
import { channelPageUrl } from '@shared/urls'
import { useChannelBrowse } from '../../../src/renderer/src/lib/channelBrowse'
import { groupOf } from '../../../src/renderer/src/lib/combined'
import { onChannelPage } from '../lib/channelPages'
import { addToQueue, useQueue } from '../lib/queue'
import { actions, useApp } from '../lib/hub'
import { progressFraction, progressKey, resumePosition, savedVideo, savedVodId, useVodProgress } from '../lib/ui'
import { openChannel, openChannelMenu } from './channelMenu'
import { Avatar, Button, centered, Chip, EmptyState, IconButton, PlatformChip, Thumbnail } from './components'
import { Icon } from './Icon'
import { showMenu } from './Menu'
import { useAutoPip, useLayoutWindow, usePipActive } from './pip'
import { Player, type PlayerHandle } from './Player'
import { FloatingButton, HomeButton, VideoNav } from './HomeButton'
import { CastButton } from './CastButton'
import { ShortsViewer } from './ShortsViewer'
import { XBirthdayNotice, XPhotoCell, XPhotoOverlay, XPostCard, XPostScreen, XRepliesSheet, photoTiles, postKey, showMediaMenu, useXTimeline, type XMediaItem, type XPhotoTile } from './XPosts'
import { PLATFORM_COLOR, displayFont, errorMessage, useColors } from './theme'

// A channel's page (the desktop's ChannelPage): banner, past streams / uploads / clips in tabs, and
// a player at the top for whatever you pick. Opens instantly from the saved copy. The list is a
// FlashList (rows are recycled, so it stays smooth as more videos load in), the player stays put
// above it while it plays, and the back and home buttons stay in the top-left corner throughout.

const REFRESH_MS = 5 * 60_000
const isXTab = (t: MediaCategory | XTab): t is XTab => X_TABS.includes(t as XTab)
/** An MP4 (X's videos) plays in the native player, not a web page. */
const isMp4 = (url?: string): boolean => Boolean(url && /\.mp4(\?|$)/.test(url))
const PLATFORM_TABS: Record<Platform, Pick<ChannelPageData, 'hasVideos' | 'clipsLabel'>> = {
  twitch: { hasVideos: false, clipsLabel: 'Clips' },
  youtube: { hasVideos: true, clipsLabel: 'Shorts' },
  kick: { hasVideos: false, clipsLabel: 'Clips' },
  rumble: { hasVideos: true, clipsLabel: null },
  x: { hasVideos: false, clipsLabel: null }
}
type ClipWindow = 'all' | 'day' | 'week' | 'month'
const CLIP_WINDOW_MS: Record<Exclude<ClipWindow, 'all'>, number> = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5 }
const CLIP_WINDOW_LABEL: Record<ClipWindow, string> = { all: 'All time', day: 'Past day', week: 'Past week', month: 'Past month' }

export function ChannelPage({ channel, live }: { channel: Channel; live?: LiveInfo }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { width, height } = useLayoutWindow()
  // Android picture-in-picture: only the player shows, filling the small window.
  const inPip = usePipActive()
  const list = useRef<FlashListRef<MediaItem | ChannelPlaylist | XPost | XPhotoTile>>(null)
  const app = useApp((s) => s.app)!
  const [page, setPage] = useState<ChannelPageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<MediaCategory | XTab>(channel.platform === 'x' ? 'posts' : 'streams')
  // Set once you pick a tab, so the page never switches tabs on you after that.
  const pickedTab = useRef(false)
  const [playing, setPlaying] = useState<MediaItem | null>(null)
  // A YouTube Short opens full screen in a swipeable feed of the channel's Shorts instead (#25).
  const [short, setShort] = useState<MediaItem | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [clipSort, setClipSort] = useState<'newest' | 'oldest'>('newest')
  const [clipWindow, setClipWindow] = useState<ClipWindow>('all')
  // Clip windows count back from when one was picked.
  const [clipNow, setClipNow] = useState(() => Date.now())
  // YouTube's Videos tab can search the channel or show its playlists instead of its uploads.
  const browse = useChannelBrowse(channel, actions, errorMessage)
  const [query, setQuery] = useState('')
  const browsing = tab === 'videos' && browse.view !== null
  // X: its Posts, Replies, Reposts and Photos tabs.
  const xTab = isXTab(tab) ? tab : null
  const mediaTab: MediaCategory = isXTab(tab) ? 'streams' : tab
  const xt = useXTimeline(channel.key, xTab)
  const [photoView, setPhotoView] = useState<{ items: XMediaItem[]; index: number } | null>(null)
  // X: posts opened on their own (newest last), and the post whose replies slide up from the bottom.
  const [postStack, setPostStack] = useState<string[]>([])
  const [repliesFor, setRepliesFor] = useState<string | null>(null)
  const xVideo = channel.platform === 'x' && playing?.kind === 'video'
  const player = useRef<PlayerHandle>(null)
  useAutoPip(Boolean(playing))
  // Turned sideways while a video plays, the video fills the screen (16:9 at the full width would be
  // taller than the screen, cutting it off); the list is back in portrait.
  const fill = Boolean(playing) && width > height && !inPip
  const queue = useQueue((s) => s.items)
  const queuedIds = useMemo(() => new Set(queue.map((i) => i.id)), [queue])
  // Back while a video plays closes it, back to the channel, rather than leaving the channel.
  const back = (): void => (playing ? setPlaying(null) : router.back())
  const closeBrowse = (): void => {
    setQuery('')
    browse.close()
  }
  useEffect(() => {
    if (!playing) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPlaying(null)
      return true
    })
    return () => sub.remove()
  }, [playing])
  // Back from a playlist goes to the playlists, and from search or playlists to the channel's videos.
  const browseView = browse.view
  useEffect(() => {
    if (playing || !browseView) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (browseView.kind === 'playlist') browse.openPlaylists()
      else {
        setQuery('')
        browse.close()
      }
      return true
    })
    return () => sub.remove()
  }, [playing, browseView, browse])
  const columns = width >= 900 ? 4 : width >= 600 ? 3 : 2

  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      actions.getChannelPage(channel.key).then(
        (p) => !cancelled && setPage((prev) => (prev ? { ...p, ...mergeLoaded(prev, p) } : p)),
        (e) => !cancelled && setError(errorMessage(e))
      )
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    const off = onChannelPage((key, fresh) => {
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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (channel.platform === 'x') return void (page.streams.length > 0 && setTab('streams'))
    if (page.streams.length > 0) return
    // Once, when the channel's page arrives (the first tab depends on what it has).
    if (page.hasVideos && page.videos.length > 0) setTab('videos')
    else if (page.clipsLabel && page.clips.length > 0) setTab('clips')
  }, [page, channel.platform])

  // Guards against asking twice while a batch is on its way (state updates land a frame later).
  const loadingRef = useRef(false)
  const loadMore = async (cat: MediaCategory = mediaTab): Promise<void> => {
    const cursor = page?.cursors[cat]
    if (!cursor || loadingRef.current) return
    loadingRef.current = true
    setLoadingMore(true)
    try {
      const res = await actions.loadMore(channel.key, cat, cursor)
      setPage((p) => {
        if (!p) return p
        const seen = new Set(p[cat].map((m) => m.id))
        return { ...p, [cat]: [...p[cat], ...res.items.filter((m) => !seen.has(m.id))], cursors: { ...p.cursors, [cat]: res.cursor } }
      })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      loadingRef.current = false
      setLoadingMore(false)
    }
  }

  // The Shorts viewer asks for more through this, so its callback stays the same across renders.
  const loadMoreRef = useRef(loadMore)
  useEffect(() => {
    loadMoreRef.current = loadMore
  })

  const clips = useMemo(() => {
    if (!page) return []
    const ts = (m: MediaItem): number => (m.publishedAt ? Date.parse(m.publishedAt) : NaN)
    const windowed = clipWindow === 'all' ? page.clips : page.clips.filter((m) => clipNow - ts(m) <= CLIP_WINDOW_MS[clipWindow])
    return [...windowed].sort((a, b) => {
      const ta = ts(a)
      const tb = ts(b)
      if (Number.isNaN(ta) || Number.isNaN(tb)) return Number.isNaN(ta) ? 1 : Number.isNaN(tb) ? -1 : 0
      return clipSort === 'newest' ? tb - ta : ta - tb
    })
  }, [page, clipSort, clipWindow, clipNow])

  const group = groupOf(app.settings.combined, channel.key)
  const members = group ? group.memberKeys.map((k) => app.channels.find((ch) => ch.key === k)).filter((ch): ch is Channel => Boolean(ch)) : []
  const { hasVideos, clipsLabel } = page ?? PLATFORM_TABS[channel.platform]
  const tabs: { id: MediaCategory | XTab; label: string }[] =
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
  const items: (MediaItem | ChannelPlaylist | XPost | XPhotoTile)[] = xTab
    ? xTab === 'photos'
      ? photoTiles(xt.posts ?? [])
      : (xt.posts ?? [])
    : browsing
      ? browse.view?.kind === 'playlists'
        ? browse.playlists.items
        : browse.videos.items
      : mediaTab === 'clips'
        ? clips
        : (page?.[mediaTab] ?? [])
  const listing = browse.view?.kind === 'playlists' ? browse.playlists : browse.videos
  const portrait = !browsing && tab === 'clips' && clipsLabel === 'Shorts'
  const saving = useVodProgress((s) => s.save)

  // Stable across renders, so cards don't redraw when more videos load in.
  const latest = useRef({ app, channel })
  useEffect(() => {
    latest.current = { app, channel }
  })
  // A Short takes over the screen, so the video at the top (if any) stops rather than play under it.
  const openShort = useCallback((m: MediaItem) => {
    setPlaying(null)
    setShort(m)
  }, [])
  const play = useCallback((m: MediaItem) => (m.kind === 'short' ? openShort(m) : setPlaying(m)), [openShort])
  const closeShorts = useCallback(() => setShort(null), [])
  const loadMoreShorts = useCallback(() => void loadMoreRef.current('clips'), [])
  const videoMenu = useCallback((m: MediaItem): void => {
    const { app: a, channel: ch } = latest.current
    const item = savedVideo(ch, m)
    const saved = a.watchLater.some((i) => i.id === item.id)
    const queued = useQueue.getState().items.some((i) => i.id === item.id)
    showMenu(m.title, [
      { label: 'Play', icon: 'play-outline', onSelect: () => (m.kind === 'short' ? openShort(m) : setPlaying(m)) },
      { label: saved ? 'Remove from Watch Later' : 'Watch Later', icon: saved ? 'bookmark' : 'bookmark-outline', onSelect: () => actions.saved.toggle(savedVideo(ch, m)) },
      queued
        ? { label: 'Remove from queue', icon: 'remove-circle-outline', onSelect: () => useQueue.getState().remove(item.id) }
        : { label: 'Add to queue', icon: 'add-circle-outline', onSelect: () => addToQueue(item) }
    ])
  }, [openShort])

  // The player stays at the top while it plays; the list scrolls under it.
  const playerArea = playing ? (
    <View
      style={[
        { paddingTop: inPip ? 0 : insets.top, backgroundColor: '#000' },
        inPip && { flex: 1 },
        fill && { flex: 1, paddingTop: 0, ...centered(insets) }
      ]}
    >
      <Player
        ref={player}
        key={playing.id}
        platform={channel.platform}
        url={playing.playUrl ?? playing.hlsUrl ?? ''}
        hls={(!playing.playUrl && Boolean(playing.hlsUrl)) || isMp4(playing.playUrl)}
        resumeAt={resumePosition(progressKey(channel.platform, playing.id))}
        onProgress={(t, d) => saving(progressKey(channel.platform, playing.id), t, d)}
        castInfo={{ title: playing.title, subtitle: channel.displayName, thumbnail: playing.thumbnail }}
        // 16:9 by width, in picture-in-picture too (see styles.pipSafe on the Watch screen).
        style={fill ? { flex: 1 } : { aspectRatio: 16 / 9, width: '100%' }}
      />
      <View style={[styles.playingBar, { backgroundColor: c.bg, borderBottomColor: c.separator }, (inPip || fill) && styles.hidden]}>
        <Text numberOfLines={2} style={{ color: c.fg, fontWeight: '600', flex: 1 }}>
          {playing.title}
        </Text>
        {xVideo ? (
          <>
            {/* X: the post's replies (a sheet from the bottom) and Download / Copy link / Open on X. */}
            <IconButton icon="chatbubble-outline" label="Replies" onPress={() => setRepliesFor(playing.id)} />
            <IconButton
              icon="ellipsis-horizontal"
              label="More"
              onPress={() => showMediaMenu({ media: { type: 'video', url: playing.thumbnail ?? '', videoUrl: playing.playUrl }, postId: playing.id })}
            />
          </>
        ) : null}
        <CastButton />
        <IconButton icon="albums-outline" label="Picture in picture" onPress={() => player.current?.pip()} />
        <IconButton
          icon={app.watchLater.some((i) => i.id === savedVideo(channel, playing).id) ? 'bookmark' : 'bookmark-outline'}
          label="Watch Later"
          onPress={() => actions.saved.toggle(savedVideo(channel, playing))}
        />
        <IconButton
          icon={queuedIds.has(savedVideo(channel, playing).id) ? 'checkmark-circle' : 'add-circle-outline'}
          label={queuedIds.has(savedVideo(channel, playing).id) ? 'In the queue' : 'Add to queue'}
          onPress={() => {
            const item = savedVideo(channel, playing)
            if (queuedIds.has(item.id)) useQueue.getState().remove(item.id)
            else addToQueue(item)
          }}
        />
        <IconButton icon="close" label="Close player" onPress={() => setPlaying(null)} />
      </View>
    </View>
  ) : null

  const header = (
    <View>
      {playing ? null : (
        <View style={styles.banner}>
          {page?.bannerUrl ? (
            <Image source={page.bannerUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: PLATFORM_COLOR[channel.platform], opacity: 0.85 }]} />
          )}
          <View style={styles.avatar}>
            <Avatar channel={channel} size={72} />
          </View>
        </View>
      )}
      <View style={[{ paddingHorizontal: 16, paddingTop: playing ? 12 : 44, gap: 10 }, inPip && styles.hidden]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {playing ? <Avatar channel={channel} size={36} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[{ color: c.fg, fontSize: 22, fontWeight: '800' }, displayFont(c)]}>
              {channel.displayName}
            </Text>
            <Text style={{ color: c.fg3 }}>{live ? `${PLATFORM_LABEL[channel.platform]} · Live now` : `${PLATFORM_LABEL[channel.platform]} · Offline`}</Text>
          </View>
          {live ? <Button title="Watch live" icon="radio" variant="accent" color="#eb0400" onPress={() => openChannel(channel.key)} /> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Button title={`Open on ${PLATFORM_LABEL[channel.platform]}`} icon="open-outline" onPress={() => void WebBrowser.openBrowserAsync(channelPageUrl(channel))} />
          <Button
            title={group ? 'Combined' : 'Combine'}
            icon="people-outline"
            onPress={() => router.push({ pathname: '/combine', params: group ? { seed: channel.key, group: group.id } : { seed: channel.key } })}
          />
        </View>
        {members.length >= 2 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {members.map((m) => (
              <PlatformChip
                key={m.key}
                platform={m.platform}
                active={m.key === channel.key}
                onPress={() => m.key !== channel.key && router.replace({ pathname: '/watch/[key]', params: { key: m.key, offline: '1' } })}
              />
            ))}
          </ScrollView>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
          {tabs.map((t) => (
            <Chip
              key={t.id}
              label={`${t.label}${page && !isXTab(t.id) ? ` ${(t.id === 'clips' ? page.clips : page[t.id]).length}${page.cursors[t.id] ? '+' : ''}` : ''}`}
              active={tab === t.id}
              onPress={() => {
                pickedTab.current = true
                setTab(t.id)
              }}
            />
          ))}
        </ScrollView>
        {tab === 'clips' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
            <Chip label={clipSort === 'newest' ? 'Newest first' : 'Oldest first'} active={false} onPress={() => setClipSort(clipSort === 'newest' ? 'oldest' : 'newest')} />
            {(['all', 'day', 'week', 'month'] as ClipWindow[]).map((w) => (
              <Chip key={w} label={CLIP_WINDOW_LABEL[w]} active={clipWindow === w} onPress={() => {
                  setClipNow(Date.now())
                  setClipWindow(w)
                }}
              />
            ))}
          </ScrollView>
        ) : null}
        {tab === 'videos' && browse.available ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 }}>
            <View style={[styles.search, { backgroundColor: c.bg2 }]}>
              <Icon name="search" size={16} color={c.fg3} />
              <TextInput
                value={query}
                onChangeText={(v) => {
                  setQuery(v)
                  if (!v && browse.view?.kind === 'search') browse.close()
                }}
                onSubmitEditing={() => query.trim() && browse.search(query)}
                placeholder="Search this channel"
                placeholderTextColor={c.fg3}
                returnKeyType="search"
                autoCorrect={false}
                style={{ flex: 1, color: c.fg, fontSize: 15, paddingVertical: 8 }}
              />
              {query ? <IconButton icon="close-circle" size={18} label="Clear search" color={c.fg3} onPress={closeBrowse} /> : null}
            </View>
            <Chip
              label="Playlists"
              active={browse.view?.kind === 'playlists' || browse.view?.kind === 'playlist'}
              onPress={() => {
                setQuery('')
                if (browse.view?.kind === 'playlists') browse.close()
                else browse.openPlaylists()
              }}
            />
          </View>
        ) : null}
        {browsing && browse.view ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 4 }}>
            <IconButton
              icon="chevron-back"
              label={browse.view.kind === 'playlist' ? 'Back to playlists' : 'Back to videos'}
              onPress={() => (browse.view?.kind === 'playlist' ? browse.openPlaylists() : closeBrowse())}
            />
            <Text numberOfLines={1} style={{ color: c.fg2, fontWeight: '600', flex: 1 }}>
              {browse.view.kind === 'search'
                ? `Results for “${browse.view.query}”`
                : browse.view.kind === 'playlists'
                  ? 'Playlists'
                  : [browse.view.playlist.title, browse.view.playlist.videoCountText].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  )

  const cols = xTab === 'photos' ? columns + 1 : xTab ? 1 : portrait ? columns + 1 : columns
  // An X post's video plays in the player at the top, like the channel's other videos.
  // An X photo opens full screen; a video plays in the player at the top (over any opened post).
  const openXMedia = (items: XMediaItem[], index: number): void => {
    const it = items[index]
    if (!it) return
    if (it.media.type === 'photo') return setPhotoView({ items, index })
    setPostStack([])
    setPlaying({ id: it.postId, kind: 'video', title: it.post?.text || 'Video', thumbnail: it.media.url, playUrl: it.media.videoUrl, publishedAt: it.post?.createdAt })
  }
  const openPost = (id: string): void => setPostStack((st) => [...st, id])
  const xPhotos: XMediaItem[] = xTab === 'photos' ? (items as XPhotoTile[]) : []
  return (
    <View style={{ flex: 1, backgroundColor: inPip ? '#000' : c.bg }}>
      {/* iPhone's swipe-back would leave the channel too; while a video plays, back closes it instead. */}
      <Stack.Screen options={{ gestureEnabled: !playing && !short }} />
      {playerArea}
      <View style={[{ flex: 1 }, (inPip || fill) && styles.hidden]}>
        <FlashList
          ref={list}
          key={`${cols}${portrait}`}
          data={items}
          numColumns={cols}
          ListHeaderComponent={header}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          keyExtractor={(m) => ('photoKey' in m ? m.photoKey : 'author' in m ? `post:${postKey(m)}` : 'kind' in m ? `${m.kind}:${m.id}` : `playlist:${m.id}`)}
          renderItem={({ item, index }) =>
            'photoKey' in item ? (
              <XPhotoCell tile={item} onPress={(i) => setPhotoView({ items: xPhotos, index: i })} />
            ) : 'author' in item ? (
              <XPostCard
                post={item}
                joinsNext={Boolean(item.thread && (items[index + 1] as XPost | undefined)?.thread === item.thread)}
                joinsPrev={Boolean(item.thread && (items[index - 1] as XPost | undefined)?.thread === item.thread)}
                onOpen={openPost}
                onMedia={openXMedia}
              />
            ) : 'kind' in item ? (
              <MediaCard item={item} platform={channel.platform} portrait={portrait} onPlay={play} onMenu={videoMenu} />
            ) : (
              <PlaylistCard playlist={item} onOpen={browse.openPlaylist} />
            )
          }
          // Next batch is asked for well before the end, so it's usually there when you arrive.
          onEndReachedThreshold={1.5}
          onEndReached={() => (xTab ? xt.more() : browsing ? browse.more() : void loadMore())}
          ListFooterComponent={(xTab ? xt.loadingMore : browsing ? listing.loading && listing.items.length > 0 : loadingMore) ? <ActivityIndicator style={{ margin: 16 }} color={c.fg3} /> : null}
          ListEmptyComponent={
            xTab ? (
              !xt.posts && !xt.error ? (
                <ActivityIndicator style={{ margin: 32 }} color={c.fg3} />
              ) : isXBirthdayError(xt.error) ? (
                <XBirthdayNotice />
              ) : (
                <Text style={{ color: c.fg3, textAlign: 'center', margin: 32 }}>{xt.error ?? `No ${xTab} on this account.`}</Text>
              )
            ) : browsing && browse.view ? (
              listing.loading ? (
                <ActivityIndicator style={{ margin: 32 }} color={c.fg3} />
              ) : (
                <Text style={{ color: c.fg3, textAlign: 'center', margin: 32 }}>
                  {listing.error ??
                    (browse.view.kind === 'search'
                      ? `No videos on this channel match “${browse.view.query}”.`
                      : browse.view.kind === 'playlists'
                        ? 'This channel has no public playlists.'
                        : 'This playlist has no videos you can watch.')}
                </Text>
              )
            ) : !page && !error ? (
              <ActivityIndicator style={{ margin: 32 }} color={c.fg3} />
            ) : error && !page && isXBirthdayError(error) ? (
              <XBirthdayNotice />
            ) : error && !page ? (
              <EmptyState icon="cloud-offline-outline" title="Couldn’t load this channel" text={error} />
            ) : (
              <Text style={{ color: c.fg3, textAlign: 'center', margin: 32 }}>
                {tab === 'clips' && clipWindow !== 'all' && page?.clips.length
                  ? `No ${clipsLabel?.toLowerCase()} from the ${CLIP_WINDOW_LABEL[clipWindow].toLowerCase()}.`
                  : `No ${tab === 'streams' ? 'past streams' : tab === 'videos' ? 'videos' : (clipsLabel?.toLowerCase() ?? 'clips')} found for this channel.`}
              </Text>
            )
          }
        />
      </View>
      {/* Back and home stay in the corner however far the list scrolls (the dock is hidden here). */}
      {/* Over a playing video they fold into one button (issue #24). */}
      <View style={[styles.cornerBar, { top: insets.top + 6 }, inPip && styles.hidden]} pointerEvents="box-none">
        {playing ? (
          <VideoNav backIcon="chevron-back" onBack={back} />
        ) : (
          <>
            <FloatingButton icon="chevron-back" label="Back" onPress={back} />
            <HomeButton />
            <View style={{ flex: 1 }} pointerEvents="none" />
            <FloatingButton icon="ellipsis-horizontal" label="Channel menu" onPress={() => openChannelMenu(channel)} />
          </>
        )}
      </View>
      {postStack.length ? (
        <XPostScreen key={postStack[postStack.length - 1]} id={postStack[postStack.length - 1]} onBack={() => setPostStack((st) => st.slice(0, -1))} onOpen={openPost} onMedia={openXMedia} />
      ) : null}
      {photoView ? <XPhotoOverlay items={photoView.items} index={photoView.index} onClose={() => setPhotoView(null)} onReplies={setRepliesFor} /> : null}
      {repliesFor ? <XRepliesSheet key={repliesFor} postId={repliesFor} onClose={() => setRepliesFor(null)} onOpen={openPost} /> : null}
      {short ? (
        <ShortsViewer
          channel={channel}
          // The Shorts as the tab lists them (its sort and time filter); one found elsewhere plays alone.
          items={clips.some((m) => m.id === short.id) ? clips : [short]}
          startId={short.id}
          hasMore={clips.some((m) => m.id === short.id) && Boolean(page?.cursors.clips)}
          loadingMore={loadingMore}
          onLoadMore={loadMoreShorts}
          onClose={closeShorts}
        />
      ) : null}
    </View>
  )
}

const PlaylistCard = memo(function PlaylistCard({ playlist, onOpen }: { playlist: ChannelPlaylist; onOpen(p: ChannelPlaylist): void }): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable onPress={() => onOpen(playlist)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} accessibilityRole="button">
      <Thumbnail uri={playlist.thumbnail}>
        {playlist.videoCountText ? (
          <View style={[styles.duration, { flexDirection: 'row', alignItems: 'center', gap: 3 }]}>
            <Icon name="list" size={11} color="#fff" />
            <Text style={styles.durationText}>{playlist.videoCountText}</Text>
          </View>
        ) : null}
      </Thumbnail>
      <Text numberOfLines={2} style={{ color: c.fg, fontSize: 13, fontWeight: '600', marginTop: 6 }}>
        {playlist.title}
      </Text>
    </Pressable>
  )
})

const MediaCard = memo(function MediaCard({
  item,
  platform,
  portrait,
  onPlay,
  onMenu
}: {
  item: MediaItem
  platform: Platform
  portrait: boolean
  onPlay(m: MediaItem): void
  onMenu(m: MediaItem): void
}): React.JSX.Element {
  const c = useColors()
  const fraction = useVodProgress((s) => progressFraction(s.entries, progressKey(platform, item.id)))
  // Badges for a video that's in your queue and/or Watch Later playlist.
  const savedId = savedVodId(platform, item.id)
  const saved = useApp((s) => s.app?.watchLater.some((i) => i.id === savedId) ?? false)
  const queued = useQueue((s) => s.items.some((i) => i.id === savedId))
  return (
    <Pressable onPress={() => onPlay(item)} onLongPress={() => onMenu(item)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} accessibilityRole="button">
      <Thumbnail uri={item.thumbnail} style={portrait ? { aspectRatio: 9 / 16 } : undefined}>
        {saved || queued ? (
          <View style={styles.savedBadges} pointerEvents="none">
            {queued ? (
              <View style={[styles.savedBadge, { backgroundColor: '#000c' }]}>
                <Icon name="list" size={11} color="#fff" />
                <Text style={styles.durationText}>Queued</Text>
              </View>
            ) : null}
            {saved ? (
              <View style={[styles.savedBadge, { backgroundColor: c.accent }]}>
                <Icon name="bookmark" size={11} color={c.onAccent} />
                <Text style={[styles.durationText, { color: c.onAccent }]}>Saved</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {item.durationText ? (
          <View style={styles.duration}>
            <Text style={styles.durationText}>{item.durationText}</Text>
          </View>
        ) : null}
        {fraction !== null ? (
          <View style={styles.progressTrack}>
            <View style={[styles.progress, { width: `${fraction * 100}%` }]} />
          </View>
        ) : null}
      </Thumbnail>
      <Text numberOfLines={2} style={{ color: c.fg, fontSize: 13, fontWeight: '600', marginTop: 6 }}>
        {item.title}
      </Text>
      <Text numberOfLines={1} style={{ color: c.fg3, fontSize: 12 }}>
        {[item.viewCountText, item.publishedText].filter(Boolean).join(' · ')}
      </Text>
    </Pressable>
  )
})

/** On refresh, keep pages already loaded via "Load more" (new items first, then what was loaded). */
function mergeLoaded(prev: ChannelPageData, next: ChannelPageData): Partial<ChannelPageData> {
  const merge = (a: MediaItem[], b: MediaItem[]): MediaItem[] => {
    const ids = new Set(b.map((m) => m.id))
    return [...b, ...a.filter((m) => !ids.has(m.id))]
  }
  const grew = (cat: MediaCategory): boolean => prev[cat].length > next[cat].length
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

const styles = StyleSheet.create({
  banner: { height: 170, justifyContent: 'flex-end' },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingLeft: 10, paddingRight: 2, minHeight: 38 },
  cornerBar: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { paddingHorizontal: 6, marginHorizontal: 4, marginBottom: 16 },
  cardPressed: { opacity: 0.8, transform: [{ scale: 0.98 }] },
  avatar: { position: 'absolute', left: 16, bottom: -36, borderRadius: 999, padding: 3, backgroundColor: '#0000' },
  playingBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 16, paddingRight: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  duration: { position: 'absolute', right: 6, bottom: 6, backgroundColor: '#000b', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  savedBadges: { position: 'absolute', left: 6, top: 6, flexDirection: 'row', gap: 4 },
  savedBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  durationText: { color: '#fff', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  progressTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: '#fff4' },
  progress: { height: 3, backgroundColor: '#eb0400' },
  hidden: { display: 'none' }
})
