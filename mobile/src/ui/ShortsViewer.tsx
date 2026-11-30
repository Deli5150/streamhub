import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { StatusBar } from 'expo-status-bar'
import * as Haptics from 'expo-haptics'
import type { Channel, MediaItem } from '@shared/types'
import { shortEmbedUrl } from '@shared/urls'
import { addToQueue, useQueue } from '../lib/queue'
import { actions, useApp } from '../lib/hub'
import { savedVideo } from '../lib/ui'
import { Avatar } from './components'
import { FloatingButton } from './HomeButton'
import { Icon, type IconName } from './Icon'
import { Player, type PlayerHandle } from './Player'

// YouTube Shorts the way the YouTube app plays them (issue #25): full screen, one at a time, swipe up
// for the next Short and down for the one before. Only the Short on screen has a player; the ones
// either side show their thumbnail while you swipe, so the feed stays smooth however long it gets.
// The player sits under a see-through layer, so swipes always reach the list (a web page would
// otherwise take them) and a tap pauses or resumes, as in the YouTube app.

/**
 * YouTube's own title bar (title, channel picture and name), its previous/play/next buttons, and its
 * share, "Watch on YouTube" and "More videos" rows. They come up whenever the Short pauses, and the
 * title bar sat under the phone's status bar, hidden behind its icons (#26). The viewer has its own
 * caption and tap-to-pause, so they're hidden. YouTube's error screens are left alone.
 */
const YOUTUBE_CHROME_CSS =
  '.player-controls-top, .player-controls-middle, .player-controls-bottom, .fullscreen-action-menu, .fullscreen-controls, .ytmCuedOverlayHost,' +
  ' .ytp-pause-overlay, .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom, .ytp-large-play-button { display: none !important; }'

/** How close to the end of what's loaded the next batch is asked for. */
const LOAD_AHEAD = 3

export function ShortsViewer({
  channel,
  items,
  startId,
  hasMore,
  loadingMore,
  onLoadMore,
  onClose
}: {
  channel: Channel
  items: MediaItem[]
  /** The Short that was tapped. */
  startId: string
  hasMore: boolean
  loadingMore: boolean
  onLoadMore(): void
  onClose(): void
}): React.JSX.Element {
  const insets = useSafeAreaInsets()
  const [height, setHeight] = useState(0)
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex((m) => m.id === startId)))
  const list = useRef<FlatList<MediaItem>>(null)
  const current = items[index] as MediaItem | undefined

  // Android's back closes the viewer, back to the channel.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [onClose])

  // Ask for more Shorts before the last one is reached, so the next is there when you swipe (once
  // per batch, so a failed load isn't retried over and over).
  const askedAt = useRef(-1)
  useEffect(() => {
    if (!hasMore || loadingMore || index < items.length - LOAD_AHEAD || askedAt.current === items.length) return
    askedAt.current = items.length
    onLoadMore()
  }, [index, items.length, hasMore, loadingMore, onLoadMore])

  // Turned sideways (or a new window size): stay on the same Short.
  useEffect(() => {
    if (height > 0) list.current?.scrollToOffset({ offset: index * height, animated: false })
    // Only when the page height changes; swipes move the list themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height])

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
    if (!height) return
    const i = Math.min(items.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / height)))
    if (i !== index) {
      setIndex(i)
      void Haptics.selectionAsync().catch(() => undefined)
    }
  }

  const renderItem = useCallback(
    ({ item, index: i }: { item: MediaItem; index: number }) => (
      <ShortPage item={item} channel={channel} active={i === index} height={height} bottomInset={insets.bottom} />
    ),
    [channel, index, height, insets.bottom]
  )

  return (
    <View style={styles.root} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      <StatusBar style="light" />
      {height > 0 ? (
        <FlatList
          ref={list}
          data={items}
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          extraData={index}
          // One Short per screen, one swipe at a time.
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          showsVerticalScrollIndicator={false}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          onMomentumScrollEnd={settle}
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          ListFooterComponent={
            loadingMore ? (
              <View style={[styles.footer, { paddingBottom: insets.bottom }]}>
                <ActivityIndicator color="#fff" />
              </View>
            ) : undefined
          }
        />
      ) : null}
      <View style={[styles.top, { top: insets.top + 6 }]} pointerEvents="box-none">
        <FloatingButton icon="chevron-back" label="Close Shorts" onPress={onClose} />
        <Text style={styles.topTitle}>Shorts</Text>
        {current ? (
          <Text style={styles.counter}>
            {index + 1} / {items.length}
            {hasMore ? '+' : ''}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/** One full-screen Short: its player while it's the one on screen, its thumbnail otherwise. */
function ShortPage({ item, channel, active, height, bottomInset }: { item: MediaItem; channel: Channel; active: boolean; height: number; bottomInset: number }): React.JSX.Element {
  const saved = useApp((s) => s.app?.watchLater.some((i) => i.id === savedVideo(channel, item).id) ?? false)
  const queued = useQueue((s) => s.items.some((i) => i.id === savedVideo(channel, item).id))
  const url = item.playUrl ? shortEmbedUrl(item.playUrl, item.id, { controls: false }) : (item.hlsUrl ?? '')

  return (
    <View style={{ height, backgroundColor: '#000' }}>
      {/* Mounted only while on screen, so swiping away and back starts the Short over, playing. */}
      {active && url ? (
        <ActiveShort item={item} channel={channel} url={url} bottomInset={bottomInset} />
      ) : (
        <Image source={item.thumbnail} style={StyleSheet.absoluteFill} contentFit="cover" />
      )}
      <View style={[styles.side, { bottom: bottomInset + 96 }]} pointerEvents="box-none">
        <SideAction icon={saved ? 'bookmark' : 'bookmark-outline'} label={saved ? 'Saved' : 'Save'} onPress={() => actions.saved.toggle(savedVideo(channel, item))} />
        <SideAction
          icon={queued ? 'checkmark-circle' : 'add-circle-outline'}
          label={queued ? 'Queued' : 'Queue'}
          onPress={() => {
            const v = savedVideo(channel, item)
            if (queued) useQueue.getState().remove(v.id)
            else addToQueue(v)
          }}
        />
      </View>
      <View style={[styles.caption, { paddingBottom: bottomInset + 18 }]} pointerEvents="none">
        <View style={styles.channelRow}>
          <Avatar channel={channel} size={32} />
          <Text style={styles.channel} numberOfLines={1}>
            @{channel.displayName}
          </Text>
        </View>
        <Text style={styles.title} numberOfLines={2}>
          {item.title}
        </Text>
        {item.viewCountText || item.publishedText ? <Text style={styles.meta}>{[item.viewCountText, item.publishedText].filter(Boolean).join(' · ')}</Text> : null}
      </View>
    </View>
  )
}

/** The Short on screen: its player, under a layer that sends swipes to the list and pauses on a tap. */
function ActiveShort({ item, channel, url, bottomInset }: { item: MediaItem; channel: Channel; url: string; bottomInset: number }): React.JSX.Element {
  const player = useRef<PlayerHandle>(null)
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)
  const togglePause = (): void => {
    const next = !paused
    setPaused(next)
    player.current?.setPaused(next)
  }
  return (
    <>
      <Player
        ref={player}
        platform={channel.platform}
        url={url}
        hls={!item.playUrl && Boolean(item.hlsUrl)}
        onProgress={(t, d) => d > 0 && setProgress(t / d)}
        castInfo={{ title: item.title, subtitle: channel.displayName, thumbnail: item.thumbnail }}
        pageCss={channel.platform === 'youtube' ? YOUTUBE_CHROME_CSS : undefined}
        style={StyleSheet.absoluteFill}
      />
      <Pressable style={StyleSheet.absoluteFill} onPress={togglePause} accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'}>
        {paused ? (
          <View style={styles.pausedIcon} pointerEvents="none">
            <Icon name="play" size={44} color="#fff" />
          </View>
        ) : null}
      </Pressable>
      <View style={[styles.track, { bottom: bottomInset }]} pointerEvents="none">
        <View style={[styles.bar, { width: `${Math.min(1, progress) * 100}%` }]} />
      </View>
    </>
  )
}

function SideAction({ icon, label, onPress }: { icon: IconName; label: string; onPress(): void }): React.JSX.Element {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.sideAction, pressed && { opacity: 0.6 }]}>
      <View style={styles.sideCircle}>
        <Icon name={icon} size={26} color="#fff" />
      </View>
      <Text style={styles.sideLabel}>{label}</Text>
    </Pressable>
  )
}

const shadow = { textShadowColor: '#000a', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } }
const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#000', zIndex: 10 },
  top: { position: 'absolute', left: 10, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  topTitle: { color: '#fff', fontSize: 18, fontWeight: '800', flex: 1, ...shadow },
  counter: { color: '#fffc', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'], ...shadow },
  footer: { height: 80, alignItems: 'center', justifyContent: 'center' },
  pausedIcon: { position: 'absolute', alignSelf: 'center', top: '45%', width: 80, height: 80, borderRadius: 40, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center', paddingLeft: 5 },
  side: { position: 'absolute', right: 10, gap: 18, alignItems: 'center' },
  sideAction: { alignItems: 'center', gap: 4 },
  sideCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#0006', alignItems: 'center', justifyContent: 'center' },
  sideLabel: { color: '#fff', fontSize: 12, fontWeight: '600', ...shadow },
  caption: { position: 'absolute', left: 16, right: 84, bottom: 0, gap: 4 },
  channelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  channel: { color: '#fff', fontSize: 15, fontWeight: '700', flexShrink: 1, ...shadow },
  title: { color: '#fff', fontSize: 14, lineHeight: 19, ...shadow },
  meta: { color: '#fffb', fontSize: 12, ...shadow },
  track: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: '#fff3' },
  bar: { height: 2, backgroundColor: '#fff' }
})
