import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Animated, BackHandler, FlatList, Linking, Platform as OS, Pressable, ScrollView, StyleSheet, Text, ToastAndroid, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import * as Clipboard from 'expo-clipboard'
import { cacheDirectory, deleteAsync, downloadAsync } from 'expo-file-system/legacy'
import { requestPermissionsAsync, saveToLibraryAsync } from 'expo-media-library/legacy'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X_BIRTHDAY_URL, type XMedia, type XPost, type XPostDetail, type XTab } from '@shared/types'
import { actions } from '../lib/hub'
import { Avatar, Button, EmptyState } from './components'
import { Icon } from './Icon'
import { showMenu } from './Menu'
import { errorMessage, formatViewers, useColors } from './theme'

// An X profile's Posts, Replies, Reposts and Photos tabs on the channel page (ChannelPage.tsx), read a
// page at a time from x.com's profile timelines (src/main/providers/x.ts). Tapping a post opens it with
// its replies (XPostScreen), as the X app does; photos open full screen (XPhotoOverlay) and videos in
// the page's player, each with Replies (a sheet from the bottom, XRepliesSheet) and a ⋯ menu.

/** A photo or video and the post it's from (or only the post's id). */
export interface XMediaItem {
  media: XMedia
  postId: string
  post?: XPost
}

/** One photo of the Photos grid. */
export interface XPhotoTile extends XMediaItem {
  photoKey: string
  index: number
}

/** A tab's posts, a page at a time; `more` asks for the next page. Nothing loads while `tab` is null. */
export function useXTimeline(channelKey: string, tab: XTab | null): {
  posts: XPost[] | null
  error: string | null
  loadingMore: boolean
  more(): void
} {
  const [posts, setPosts] = useState<XPost[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const busy = useRef(false)

  useEffect(() => {
    let cancelled = false
    // Reset when the post or tab changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPosts(null)
    setCursor(null)
    setError(null)
    if (!tab) return
    actions.xTimeline(channelKey, tab).then(
      (page) => {
        if (cancelled) return
        setPosts(page.posts)
        setCursor(page.cursor)
      },
      (e) => !cancelled && setError(errorMessage(e))
    )
    return () => {
      cancelled = true
    }
  }, [channelKey, tab])

  const more = useCallback(() => {
    if (!tab || !cursor || busy.current) return
    busy.current = true
    setLoadingMore(true)
    actions
      .xTimeline(channelKey, tab, cursor)
      .then(
        (page) => {
          // A pinned post comes again on every page.
          setPosts((prev) => {
            const seen = new Set((prev ?? []).map(postKey))
            return [...(prev ?? []), ...page.posts.filter((p) => !seen.has(postKey(p)))]
          })
          setCursor(page.cursor)
        },
        (e) => setError(errorMessage(e))
      )
      .finally(() => {
        busy.current = false
        setLoadingMore(false)
      })
  }, [channelKey, tab, cursor])

  return { posts, error, loadingMore, more }
}

export const postKey = (p: XPost): string => `${p.thread ?? ''}:${p.id}`

/** The Photos tab's tiles: every photo, in post order. */
export const photoTiles = (posts: XPost[]): XPhotoTile[] =>
  posts
    .flatMap((p) => p.media.filter((m) => m.type === 'photo').map((media) => ({ media, post: p, postId: p.id })))
    .map((it, index) => ({ ...it, photoKey: `${it.media.url}#${index}`, index }))

/** A photo at one of X's sizes (small, medium, large, orig). */
export const sized = (url: string, name: string): string => `${url}${url.includes('?') ? '&' : '?'}name=${name}`

const postUrl = (it: { postId: string; post?: XPost }): string => it.post?.url ?? `https://x.com/i/web/status/${it.postId}`

const age = (iso?: string): string => {
  if (!iso) return ''
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

const fullDate = (iso?: string): string =>
  iso ? new Date(iso).toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric', year: 'numeric' }) : ''

function notify(text: string): void {
  if (OS.OS === 'android') ToastAndroid.show(text, ToastAndroid.SHORT)
  else Alert.alert(text)
}

/** Saves a photo or video into the phone's gallery. */
export async function saveToGallery(it: XMediaItem): Promise<void> {
  try {
    const permission = await requestPermissionsAsync(true)
    if (!permission.granted) return notify('StreamHub needs permission to save to your gallery')
    const photo = it.media.type === 'photo'
    const url = photo ? sized(it.media.url, 'orig') : it.media.videoUrl
    if (!url) return notify('Nothing to save')
    const ext = photo ? (it.media.url.match(/\.(\w+)(?:\?|$)/)?.[1] ?? 'jpg') : 'mp4'
    const local = `${cacheDirectory}x-${it.postId}-${Date.now()}.${ext}`
    const res = await downloadAsync(url, local)
    if (res.status !== 200) throw new Error(`download failed (HTTP ${res.status})`)
    await saveToLibraryAsync(res.uri)
    void deleteAsync(res.uri, { idempotent: true })
    notify(photo ? 'Photo saved' : 'Video saved')
  } catch (e) {
    notify(`Couldn’t save: ${errorMessage(e)}`)
  }
}

/** The ⋯ menu of a photo or video: Download, Copy link, Open on X. */
export function showMediaMenu(it: XMediaItem): void {
  showMenu(undefined, [
    { label: it.media.type === 'photo' ? 'Download photo' : 'Download video', icon: 'download-outline', onSelect: () => void saveToGallery(it) },
    {
      label: 'Copy link to post',
      icon: 'link-outline',
      onSelect: () => {
        void Clipboard.setStringAsync(postUrl(it))
        notify('Link copied')
      }
    },
    { label: 'Open on X', icon: 'open-outline', onSelect: () => void Linking.openURL(postUrl(it)) }
  ])
}

const LINK = /https?:\/\/[^\s<>()"']+[^\s<>()"'.,;:!?]/g

/** Text with its links tappable. */
function Linked({ text, style, numberOfLines }: { text: string; style: object; numberOfLines?: number }): React.JSX.Element {
  const c = useColors()
  const parts: React.ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(LINK)) {
    const start = m.index ?? 0
    if (start > last) parts.push(text.slice(last, start))
    parts.push(
      <Text key={start} style={{ color: c.accent }} onPress={() => void Linking.openURL(m[0])}>
        {m[0].replace(/^https?:\/\/(www\.)?/, '')}
      </Text>
    )
    last = start + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts}
    </Text>
  )
}

type OnMedia = (items: XMediaItem[], index: number) => void

/** A post: author, text, photos or video, a quoted post, and its counts. Tapping it opens it with its replies. */
export const XPostCard = memo(function XPostCard({
  post: p,
  joinsNext = false,
  joinsPrev = false,
  onOpen,
  onMedia
}: {
  post: XPost
  joinsNext?: boolean
  joinsPrev?: boolean
  onOpen?(id: string): void
  onMedia: OnMedia
}) {
  const c = useColors()
  return (
    <Pressable
      onPress={onOpen ? () => onOpen(p.id) : undefined}
      style={({ pressed }) => [styles.post, { paddingTop: joinsPrev ? 2 : 14, borderBottomColor: c.bg2, borderBottomWidth: joinsNext ? 0 : StyleSheet.hairlineWidth }, pressed && onOpen && { backgroundColor: c.bg2 }]}
    >
      <View style={{ alignItems: 'center' }}>
        <Avatar channel={authorChannel(p)} size={38} platforms={[]} />
        {joinsNext ? <View style={[styles.threadLine, { backgroundColor: c.bg2 }]} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, paddingBottom: 12 }}>
        {p.repostedBy ? (
          <View style={styles.row}>
            <Icon name="repeat" size={13} color={c.fg3} />
            <Text style={{ color: c.fg3, fontSize: 12, fontWeight: '600' }}>{p.repostedBy} reposted</Text>
          </View>
        ) : null}
        <View style={styles.row}>
          <Text numberOfLines={1} style={{ color: c.fg, fontWeight: '700', fontSize: 15, flexShrink: 1 }}>
            {p.author.name}
          </Text>
          <Text numberOfLines={1} style={{ color: c.fg3, fontSize: 13, flexShrink: 1 }}>
            @{p.author.handle}
          </Text>
          <Text style={{ color: c.fg3, fontSize: 13 }}>· {age(p.createdAt)}</Text>
        </View>
        {p.replyTo ? (
          <Text style={{ color: c.fg3, fontSize: 13 }}>
            Replying to <Text style={{ color: c.accent }}>@{p.replyTo}</Text>
          </Text>
        ) : null}
        {p.text ? <Linked text={p.text} style={{ color: c.fg, fontSize: 15, lineHeight: 20, marginTop: 2 }} /> : null}
        {p.media.length ? <PostMedia post={p} onMedia={onMedia} /> : null}
        {p.quoted ? <Quoted post={p} onOpen={onOpen} onMedia={onMedia} /> : null}
        <Counts counts={p.counts} />
      </View>
    </Pressable>
  )
})

const authorChannel = (p: Pick<XPost, 'author'>) => ({ key: `x:${p.author.handle}`, platform: 'x' as const, id: p.author.handle, displayName: p.author.name, avatarUrl: p.author.avatar })

function Quoted({ post: p, onOpen, onMedia }: { post: XPost; onOpen?(id: string): void; onMedia: OnMedia }): React.JSX.Element | null {
  const c = useColors()
  const q = p.quoted
  if (!q) return null
  return (
    <Pressable onPress={onOpen ? () => onOpen(q.id) : undefined} style={[styles.quote, { borderColor: c.bg2 }]}>
      <Text numberOfLines={1} style={{ color: c.fg2, fontSize: 13 }}>
        <Text style={{ color: c.fg, fontWeight: '700' }}>{q.author.name}</Text> @{q.author.handle} · {age(q.createdAt)}
      </Text>
      {q.text ? <Linked text={q.text} numberOfLines={6} style={{ color: c.fg, fontSize: 14, marginTop: 2 }} /> : null}
      {q.media.length ? <PostMedia post={{ ...q, counts: {} }} onMedia={onMedia} /> : null}
    </Pressable>
  )
}

function Counts({ counts }: { counts: XPost['counts'] }): React.JSX.Element {
  return (
    <View style={styles.counts}>
      <Count icon="chatbubble-outline" n={counts.replies} />
      <Count icon="repeat" n={counts.reposts} />
      <Count icon="heart-outline" n={counts.likes} />
      <Count icon="stats-chart-outline" n={counts.views} />
    </View>
  )
}

function Count({ icon, n }: { icon: 'chatbubble-outline' | 'repeat' | 'heart-outline' | 'stats-chart-outline'; n?: number }): React.JSX.Element {
  const c = useColors()
  return (
    <View style={styles.row}>
      <Icon name={icon} size={14} color={c.fg3} />
      <Text style={{ color: c.fg3, fontSize: 12, fontVariant: ['tabular-nums'] }}>{n ? formatViewers(n) : ''}</Text>
    </View>
  )
}

/** Up to four photos in a grid, or a video's poster with a play button. */
function PostMedia({ post, onMedia }: { post: XPost; onMedia: OnMedia }): React.JSX.Element {
  const c = useColors()
  const items = post.media.filter((m) => m.type === 'photo' || m.videoUrl).map((media): XMediaItem => ({ media, post, postId: post.id }))
  const video = items.find((it) => it.media.type !== 'photo')
  if (video) {
    const m = video.media
    const ratio = m.width && m.height ? Math.max(0.6, m.width / m.height) : 16 / 9
    return (
      <Pressable onPress={() => onMedia([video], 0)} style={[styles.media, { aspectRatio: ratio, backgroundColor: '#000' }]} accessibilityRole="button" accessibilityLabel="Play video">
        <Image source={m.url} style={StyleSheet.absoluteFill} contentFit="contain" />
        <View style={styles.play}>
          <Icon name="play" size={22} color="#fff" />
        </View>
        {m.type === 'gif' ? (
          <View style={styles.gif}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>GIF</Text>
          </View>
        ) : null}
      </Pressable>
    )
  }
  const photos = items.slice(0, 4)
  if (photos.length === 1) {
    const m = photos[0].media
    const ratio = m.width && m.height ? Math.max(0.75, m.width / m.height) : 16 / 9
    return (
      <Pressable onPress={() => onMedia(photos, 0)} style={[styles.media, { aspectRatio: ratio, backgroundColor: c.bg2 }]} accessibilityRole="imagebutton">
        <Image source={sized(m.url, 'medium')} style={StyleSheet.absoluteFill} contentFit="cover" />
      </Pressable>
    )
  }
  // Two side by side; three or four in two columns.
  const columns = [photos.filter((_, i) => i % 2 === 0), photos.filter((_, i) => i % 2 === 1)]
  return (
    <View style={[styles.media, { aspectRatio: 16 / 9, flexDirection: 'row', gap: 2 }]}>
      {columns.map((col, ci) => (
        <View key={ci} style={{ flex: 1, gap: 2 }}>
          {col.map((it) => (
            <Pressable key={it.media.url} onPress={() => onMedia(photos, photos.indexOf(it))} style={{ flex: 1, backgroundColor: c.bg2 }} accessibilityRole="imagebutton">
              <Image source={sized(it.media.url, 'small')} style={StyleSheet.absoluteFill} contentFit="cover" />
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  )
}

/** A square tile of the Photos grid. */
export const XPhotoCell = memo(function XPhotoCell({ tile, onPress }: { tile: XPhotoTile; onPress(index: number): void }) {
  const c = useColors()
  return (
    <Pressable onPress={() => onPress(tile.index)} style={{ aspectRatio: 1, margin: 1, backgroundColor: c.bg2 }} accessibilityRole="imagebutton">
      <Image source={sized(tile.media.url, 'small')} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={tile.photoKey} />
    </Pressable>
  )
})

/** Android's back button closes the topmost of these screens and sheets. */
function useBack(onBack: () => void): void {
  const ref = useRef(onBack)
  useEffect(() => {
    ref.current = onBack
  })
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      ref.current()
      return true
    })
    return () => sub.remove()
  }, [])
}

/** A post with its replies, a page at a time. */
function usePostDetail(id: string): { detail: XPostDetail | null; error: string | null; loadingMore: boolean; more(): void } {
  const [detail, setDetail] = useState<XPostDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    let cancelled = false
    // Reset when the post or tab changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDetail(null)
    setError(null)
    actions.xPostDetail(id).then(
      (d) => !cancelled && setDetail(d),
      (e) => !cancelled && setError(errorMessage(e))
    )
    return () => {
      cancelled = true
    }
  }, [id])
  const more = (): void => {
    if (!detail?.cursor || loadingMore) return
    setLoadingMore(true)
    actions
      .xPostDetail(id, detail.cursor)
      .then(
        (next) =>
          setDetail((d) => {
            if (!d) return d
            const seen = new Set(d.replies.map(postKey))
            return { ...d, replies: [...d.replies, ...next.replies.filter((p) => !seen.has(postKey(p)))], cursor: next.cursor }
          }),
        (e) => setError(errorMessage(e))
      )
      .finally(() => setLoadingMore(false))
  }
  return { detail, error, loadingMore, more }
}

type Row = { kind: 'parent'; post: XPost } | { kind: 'focal'; post: XPost } | { kind: 'reply'; post: XPost; index: number } | { kind: 'none' }

/** A post's replies (and, on the post screen, the post above them), in one scrolling list. */
function PostDetailList({ id, focal, onOpen, onMedia }: { id: string; focal: 'large' | 'compact'; onOpen(id: string): void; onMedia: OnMedia }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { detail, error, loadingMore, more } = usePostDetail(id)
  if (error) return <Text style={{ color: c.fg3, textAlign: 'center', margin: 32 }}>Couldn’t load this post: {error}</Text>
  if (!detail) return <ActivityIndicator style={{ margin: 32 }} color={c.fg3} />
  const replies = detail.replies
  const rows: Row[] = [
    ...(focal === 'large' ? detail.parents.map((post): Row => ({ kind: 'parent', post })) : []),
    ...(detail.post ? [{ kind: 'focal', post: detail.post } as Row] : []),
    ...(replies.length ? replies.map((post, index): Row => ({ kind: 'reply', post, index })) : [{ kind: 'none' } as Row])
  ]
  return (
    <FlatList
      data={rows}
      keyExtractor={(r, i) => (r.kind === 'none' ? 'none' : `${r.kind}:${postKey(r.post)}:${i}`)}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      onEndReached={more}
      onEndReachedThreshold={1}
      ListFooterComponent={loadingMore ? <ActivityIndicator style={{ margin: 16 }} color={c.fg3} /> : undefined}
      renderItem={({ item: r }) => {
        if (r.kind === 'none') return <Text style={{ color: c.fg3, textAlign: 'center', margin: 24 }}>No replies yet.</Text>
        if (r.kind === 'parent') return <XPostCard post={r.post} joinsNext onOpen={onOpen} onMedia={onMedia} />
        if (r.kind === 'focal') return focal === 'large' ? <FocalPost post={r.post} onOpen={onOpen} onMedia={onMedia} /> : <XPostCard post={r.post} onMedia={onMedia} />
        const p = r.post
        return (
          <XPostCard
            post={p}
            joinsNext={Boolean(p.thread && replies[r.index + 1]?.thread === p.thread)}
            joinsPrev={Boolean(p.thread && replies[r.index - 1]?.thread === p.thread)}
            onOpen={onOpen}
            onMedia={onMedia}
          />
        )
      }}
    />
  )
}

/** The opened post: larger text, the full date and time, and its counts. */
function FocalPost({ post: p, onOpen, onMedia }: { post: XPost; onOpen(id: string): void; onMedia: OnMedia }): React.JSX.Element {
  const c = useColors()
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.bg2 }}>
      <View style={[styles.row, { gap: 10 }]}>
        <Avatar channel={authorChannel(p)} size={44} platforms={[]} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: c.fg, fontWeight: '700', fontSize: 16 }}>
            {p.author.name}
          </Text>
          <Text numberOfLines={1} style={{ color: c.fg3, fontSize: 14 }}>
            @{p.author.handle}
          </Text>
        </View>
      </View>
      {p.replyTo ? (
        <Text style={{ color: c.fg3, fontSize: 14, marginTop: 8 }}>
          Replying to <Text style={{ color: c.accent }}>@{p.replyTo}</Text>
        </Text>
      ) : null}
      {p.text ? <Linked text={p.text} style={{ color: c.fg, fontSize: 18, lineHeight: 24, marginTop: 8 }} /> : null}
      {p.media.length ? <PostMedia post={p} onMedia={onMedia} /> : null}
      {p.quoted ? <Quoted post={p} onOpen={onOpen} onMedia={onMedia} /> : null}
      <Text style={{ color: c.fg3, fontSize: 14, marginTop: 10 }} onPress={() => void Linking.openURL(p.url)}>
        {fullDate(p.createdAt)}
      </Text>
      <Counts counts={p.counts} />
      <View style={{ height: 8 }} />
    </View>
  )
}

/**
 * A post opened on its own, over the channel page, as in the X app: what it answers, the post, its
 * replies. Tapping a reply opens that one on top; back returns.
 */
export function XPostScreen({ id, onBack, onOpen, onMedia }: { id: string; onBack(): void; onOpen(id: string): void; onMedia: OnMedia }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  useBack(onBack)
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: c.bg2 }]}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={c.fg} />
        </Pressable>
        <Text style={{ color: c.fg, fontSize: 17, fontWeight: '700' }}>Post</Text>
      </View>
      <PostDetailList key={id} id={id} focal="large" onOpen={onOpen} onMedia={onMedia} />
    </View>
  )
}

/** A post's replies in a sheet that slides up from the bottom (over a photo or the playing video). */
export function XRepliesSheet({ postId, onClose, onOpen }: { postId: string; onClose(): void; onOpen?(id: string): void }): React.JSX.Element {
  const c = useColors()
  const { height } = useWindowDimensions()
  const [slide] = useState(() => new Animated.Value(height))
  // Replies opened inside the sheet (back steps out).
  const [stack, setStack] = useState<string[]>([])
  const close = useCallback(() => {
    Animated.timing(slide, { toValue: height, duration: 200, useNativeDriver: true }).start(() => onClose())
  }, [slide, height, onClose])
  useEffect(() => {
    Animated.spring(slide, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 18 }).start()
  }, [slide])
  useBack(() => (stack.length ? setStack((s) => s.slice(0, -1)) : close()))
  const id = stack[stack.length - 1] ?? postId
  // Media inside the sheet opens on X rather than stacking another viewer.
  const openOnX: OnMedia = (items) => void Linking.openURL(postUrl(items[0] ?? { postId: id }))
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#0006' }]} onPress={close} accessibilityLabel="Close replies" />
      <Animated.View style={[styles.sheet, { height: height * 0.72, backgroundColor: c.bg, transform: [{ translateY: slide }] }]}>
        <View style={styles.grabber} />
        <View style={[styles.header, { borderBottomColor: c.bg2 }]}>
          {stack.length ? (
            <Pressable onPress={() => setStack((s) => s.slice(0, -1))} hitSlop={10} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Back">
              <Icon name="chevron-back" size={22} color={c.fg} />
            </Pressable>
          ) : null}
          <Text style={{ color: c.fg, fontSize: 16, fontWeight: '700', flex: 1, marginLeft: stack.length ? 0 : 16 }}>{stack.length ? 'Post' : 'Replies'}</Text>
          <Pressable onPress={close} hitSlop={10} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={22} color={c.fg} />
          </Pressable>
        </View>
        <PostDetailList key={id} id={id} focal={stack.length ? 'large' : 'compact'} onOpen={onOpen ? (next) => setStack((s) => [...s, next]) : () => {}} onMedia={openOnX} />
      </Animated.View>
    </View>
  )
}

/** The Replies and ⋯ buttons, in the bottom-right corner of a photo or under the playing video. */
export function MediaActions({ item, onReplies, dark = false }: { item: XMediaItem; onReplies(): void; dark?: boolean }): React.JSX.Element {
  const c = useColors()
  const fg = dark ? '#fff' : c.fg
  const bg = dark ? '#0009' : c.bg2
  return (
    <View style={styles.actions}>
      <Pressable onPress={onReplies} style={[styles.actionButton, { backgroundColor: bg }]} accessibilityRole="button" accessibilityLabel="Replies">
        <Icon name="chatbubble-outline" size={18} color={fg} />
        <Text style={{ color: fg, fontWeight: '600', fontSize: 13 }}>{item.post?.counts.replies ? formatViewers(item.post.counts.replies) : 'Replies'}</Text>
      </Pressable>
      <Pressable onPress={() => showMediaMenu(item)} style={[styles.actionButton, { backgroundColor: bg }]} accessibilityRole="button" accessibilityLabel="More">
        <Icon name="ellipsis-horizontal" size={18} color={fg} />
      </Pressable>
    </View>
  )
}

/** Photos full screen over the channel page, swiped through sideways, with Replies and ⋯ in the corner. */
export function XPhotoOverlay({ items, index, onClose, onReplies }: { items: XMediaItem[]; index: number; onClose(): void; onReplies(postId: string): void }): React.JSX.Element {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [at, setAt] = useState(index)
  useBack(onClose)
  const current = items[at] ?? items[0]
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
      <FlatList
        data={items}
        horizontal
        pagingEnabled
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
        showsHorizontalScrollIndicator={false}
        keyExtractor={(m, i) => `${m.media.url}${i}`}
        renderItem={({ item }) => (
          <ScrollView style={{ width, height }} maximumZoomScale={3} minimumZoomScale={1} centerContent contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <Image source={sized(item.media.url, 'large')} style={{ width, height }} contentFit="contain" />
          </ScrollView>
        )}
      />
      <Pressable onPress={onClose} style={[styles.close, { top: insets.top + 10 }]} accessibilityRole="button" accessibilityLabel="Close">
        <Icon name="close" size={22} color="#fff" />
      </Pressable>
      <View style={[styles.cornerActions, { bottom: insets.bottom + 16 }]}>
        <MediaActions item={current} onReplies={() => onReplies(current.postId)} dark />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  post: { flexDirection: 'row', gap: 10, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  threadLine: { width: 2, flex: 1, marginTop: 4, borderRadius: 1 },
  media: { marginTop: 8, borderRadius: 14, overflow: 'hidden', width: '100%' },
  play: { position: 'absolute', alignSelf: 'center', top: '50%', marginTop: -24, width: 48, height: 48, borderRadius: 24, backgroundColor: '#0009', alignItems: 'center', justifyContent: 'center' },
  gif: { position: 'absolute', left: 8, bottom: 8, backgroundColor: '#000a', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  quote: { marginTop: 8, borderWidth: 1, borderRadius: 14, padding: 10 },
  counts: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, maxWidth: 360 },
  close: { position: 'absolute', right: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', height: 48, borderBottomWidth: StyleSheet.hairlineWidth, paddingRight: 8 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#8886', marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, minWidth: 38, paddingHorizontal: 12, borderRadius: 19, justifyContent: 'center' },
  cornerActions: { position: 'absolute', right: 16 }
})

/** Why an X profile is empty when X holds it back: the signed-in X account has no birthday. */
export function XBirthdayNotice(): React.JSX.Element {
  return (
    <EmptyState
      icon="calendar-outline"
      title="Add your birthday on X to see this"
      text="X doesn’t show profiles’ posts to accounts without a birthday. Add yours in your X profile (Edit profile → Birth date), then come back and reload this page."
      action={<Button title="Add birthday on X" variant="accent" onPress={() => void Linking.openURL(X_BIRTHDAY_URL)} />}
    />
  )
}
