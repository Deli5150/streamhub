import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, Linking, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { XMedia, XPost, XTab } from '@shared/types'
import { actions } from '../lib/hub'
import { Avatar } from './components'
import { Icon } from './Icon'
import { errorMessage, formatViewers, useColors } from './theme'

// An X profile's Posts, Replies, Reposts and Photos tabs on the channel page (ChannelPage.tsx), read a
// page at a time from x.com's profile timelines (src/main/providers/x.ts).

/** One photo of the Photos grid. */
export interface XPhotoTile {
  photoKey: string
  media: XMedia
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
  posts.flatMap((p) => p.media.filter((m) => m.type === 'photo')).map((media, index) => ({ photoKey: `${media.url}#${index}`, media, index }))

/** A photo at one of X's sizes (small, medium, large). */
export const sized = (url: string, name: string): string => `${url}${url.includes('?') ? '&' : '?'}name=${name}`

const age = (iso?: string): string => {
  if (!iso) return ''
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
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

/** A post: author, text, photos or video, a quoted post, and its counts. Tapping the time opens it on X. */
export const XPostCard = memo(function XPostCard({
  post: p,
  joinsNext,
  joinsPrev,
  onPhoto,
  onVideo
}: {
  post: XPost
  joinsNext: boolean
  joinsPrev: boolean
  onPhoto(photos: XMedia[], index: number): void
  onVideo(post: XPost, media: XMedia): void
}) {
  const c = useColors()
  const author = { key: `x:${p.author.handle}`, platform: 'x' as const, id: p.author.handle, displayName: p.author.name, avatarUrl: p.author.avatar }
  return (
    <View style={[styles.post, { paddingTop: joinsPrev ? 2 : 14, borderBottomColor: c.bg2, borderBottomWidth: joinsNext ? 0 : StyleSheet.hairlineWidth }]}>
      <View style={{ alignItems: 'center' }}>
        <Avatar channel={author} size={38} platforms={[]} />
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
          <Text style={{ color: c.fg3, fontSize: 13 }} onPress={() => void Linking.openURL(p.url)} accessibilityRole="link" accessibilityLabel="Open on X">
            · {age(p.createdAt)}
          </Text>
        </View>
        {p.replyTo ? <Text style={{ color: c.fg3, fontSize: 13 }}>Replying to <Text style={{ color: c.accent }}>@{p.replyTo}</Text></Text> : null}
        {p.text ? <Linked text={p.text} style={{ color: c.fg, fontSize: 15, lineHeight: 20, marginTop: 2 }} /> : null}
        {p.media.length ? <PostMedia media={p.media} onPhoto={onPhoto} onVideo={(m) => onVideo(p, m)} /> : null}
        {p.quoted ? (
          <View style={[styles.quote, { borderColor: c.bg2 }]}>
            <Text numberOfLines={1} style={{ color: c.fg2, fontSize: 13 }}>
              <Text style={{ color: c.fg, fontWeight: '700' }}>{p.quoted.author.name}</Text> @{p.quoted.author.handle} · {age(p.quoted.createdAt)}
            </Text>
            {p.quoted.text ? <Linked text={p.quoted.text} numberOfLines={6} style={{ color: c.fg, fontSize: 14, marginTop: 2 }} /> : null}
            {p.quoted.media.length ? <PostMedia media={p.quoted.media} onPhoto={onPhoto} onVideo={(m) => onVideo({ ...p.quoted!, counts: {}, media: p.quoted!.media }, m)} /> : null}
          </View>
        ) : null}
        <View style={styles.counts}>
          <Count icon="chatbubble-outline" n={p.counts.replies} />
          <Count icon="repeat" n={p.counts.reposts} />
          <Count icon="heart-outline" n={p.counts.likes} />
          <Count icon="stats-chart-outline" n={p.counts.views} />
        </View>
      </View>
    </View>
  )
})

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
function PostMedia({ media, onPhoto, onVideo }: { media: XMedia[]; onPhoto(photos: XMedia[], index: number): void; onVideo(m: XMedia): void }): React.JSX.Element {
  const c = useColors()
  const video = media.find((m) => m.type !== 'photo' && m.videoUrl)
  if (video) {
    const ratio = video.width && video.height ? Math.max(0.6, video.width / video.height) : 16 / 9
    return (
      <Pressable onPress={() => onVideo(video)} style={[styles.media, { aspectRatio: ratio, backgroundColor: '#000' }]} accessibilityRole="button" accessibilityLabel="Play video">
        <Image source={video.url} style={StyleSheet.absoluteFill} contentFit="contain" />
        <View style={styles.play}>
          <Icon name="play" size={22} color="#fff" />
        </View>
        {video.type === 'gif' ? (
          <View style={styles.gif}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>GIF</Text>
          </View>
        ) : null}
      </Pressable>
    )
  }
  const photos = media.filter((m) => m.type === 'photo').slice(0, 4)
  if (photos.length === 1) {
    const m = photos[0]
    const ratio = m.width && m.height ? Math.max(0.75, m.width / m.height) : 16 / 9
    return (
      <Pressable onPress={() => onPhoto(photos, 0)} style={[styles.media, { aspectRatio: ratio, backgroundColor: c.bg2 }]} accessibilityRole="imagebutton">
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
          {col.map((m) => (
            <Pressable key={m.url} onPress={() => onPhoto(photos, photos.indexOf(m))} style={{ flex: 1, backgroundColor: c.bg2 }} accessibilityRole="imagebutton">
              <Image source={sized(m.url, 'small')} style={StyleSheet.absoluteFill} contentFit="cover" />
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

/** Photos full screen, swiped through sideways; the close button or back closes. */
export function PhotoViewer({ photos, index, onClose }: { photos: XMedia[]; index: number; onClose(): void }): React.JSX.Element {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <FlatList
          data={photos}
          horizontal
          pagingEnabled
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(m, i) => `${m.url}${i}`}
          renderItem={({ item }) => <Image source={sized(item.url, 'large')} style={{ width, height }} contentFit="contain" />}
        />
        <Pressable onPress={onClose} style={[styles.close, { top: insets.top + 10 }]} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={22} color="#fff" />
        </Pressable>
      </View>
    </Modal>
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
  close: { position: 'absolute', right: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' }
})
