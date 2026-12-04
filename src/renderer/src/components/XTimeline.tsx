import { useEffect, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, HeartIcon, Loader2Icon, MessageCircleIcon, PlayIcon, Repeat2Icon, BarChart2Icon, XIcon } from 'lucide-react'
import type { XMedia, XPost, XTab } from '@shared/types'
import { errorMessage, formatViewers } from '../store'
import { linkify } from './AboutSection'
import { ChannelAvatar } from './ChannelAvatar'
import { Button } from './ui'

/**
 * An X profile's Posts, Replies, Reposts or Photos tab (ChannelPage), read a page at a time from
 * x.com's profile timelines (main/providers/x.ts). Posts link to x.com; photos open full size here,
 * and videos and GIFs play in place.
 */
export function XTimeline({ channelKey, tab, emptyText }: { channelKey: string; tab: XTab; emptyText: string }): React.JSX.Element {
  const [posts, setPosts] = useState<XPost[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [viewing, setViewing] = useState<{ photos: XMedia[]; index: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    setPosts(null)
    setCursor(null)
    setError(null)
    window.api.xTimeline(channelKey, tab).then(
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

  const loadMore = async (): Promise<void> => {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await window.api.xTimeline(channelKey, tab, cursor)
      // A pinned post comes again on every page.
      setPosts((prev) => {
        const seen = new Set((prev ?? []).map((p) => `${p.thread ?? ''}:${p.id}`))
        return [...(prev ?? []), ...page.posts.filter((p) => !seen.has(`${p.thread ?? ''}:${p.id}`))]
      })
      setCursor(page.cursor)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoadingMore(false)
    }
  }

  if (error && !posts) return <p className="py-8 text-center text-regular text-tertiary">Couldn't load this from X: {error}</p>
  if (!posts) {
    return (
      <div className="flex justify-center py-10">
        <Loader2Icon className="size-5 animate-spin text-tertiary" />
      </div>
    )
  }
  if (!posts.length) return <p className="py-8 text-center text-regular text-tertiary">{emptyText}</p>

  const more = cursor && (
    <div className="flex justify-center pt-4">
      <Button onClick={() => void loadMore()} disabled={loadingMore}>
        {loadingMore ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
        {loadingMore ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  )

  if (tab === 'photos') {
    // One tile per photo, in post order.
    const photos = posts.flatMap((p) => p.media.filter((m) => m.type === 'photo'))
    return (
      <>
        <div className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))]">
          {photos.map((m, i) => (
            <button key={`${m.url}${i}`} type="button" onClick={() => setViewing({ photos, index: i })} className="aspect-square overflow-hidden rounded-lg bg-control-subtle ring-1 ring-separator transition-shadow hover:ring-secondary">
              <img src={sized(m.url, 'small')} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
        {more}
        {viewing && <PhotoViewer photos={viewing.photos} index={viewing.index} onIndex={(index) => setViewing({ ...viewing, index })} onClose={() => setViewing(null)} />}
      </>
    )
  }

  return (
    <>
      <div className="mx-auto flex max-w-2xl flex-col">
        {posts.map((p, i) => {
          // Replies: a conversation's posts are joined by a line, oldest first.
          const joinsNext = Boolean(p.thread && posts[i + 1]?.thread === p.thread)
          const joinsPrev = Boolean(p.thread && posts[i - 1]?.thread === p.thread)
          return (
            <PostCard
              key={`${p.thread ?? ''}:${p.id}`}
              post={p}
              joinsNext={joinsNext}
              divider={!joinsNext && i < posts.length - 1}
              compact={joinsPrev}
              onPhoto={(photos, index) => setViewing({ photos, index })}
            />
          )
        })}
      </div>
      {more}
      {viewing && <PhotoViewer photos={viewing.photos} index={viewing.index} onIndex={(index) => setViewing({ ...viewing, index })} onClose={() => setViewing(null)} />}
    </>
  )
}

/** A photo at one of X's sizes (small, medium, large, orig). */
const sized = (url: string, name: string): string => `${url}${url.includes('?') ? '&' : '?'}name=${name}`

const age = (iso?: string): string => {
  if (!iso) return ''
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

function PostCard({
  post: p,
  joinsNext,
  divider,
  compact,
  onPhoto
}: {
  post: XPost
  joinsNext: boolean
  divider: boolean
  compact: boolean
  onPhoto(photos: XMedia[], index: number): void
}): React.JSX.Element {
  return (
    <article className={`flex gap-3 ${compact ? 'pt-1' : 'pt-4'} ${divider ? 'border-b border-separator pb-4' : joinsNext ? 'pb-1' : 'pb-4'}`}>
      <div className="flex shrink-0 flex-col items-center">
        <ChannelAvatar src={p.author.avatar} name={p.author.name} className="size-10 rounded-full bg-control object-cover" />
        {joinsNext && <div className="mt-1 w-0.5 flex-1 rounded bg-separator" />}
      </div>
      <div className="min-w-0 flex-1">
        {p.repostedBy && (
          <p className="mb-0.5 flex items-center gap-1 text-small-strong text-tertiary">
            <Repeat2Icon className="size-3.5" />
            {p.repostedBy} reposted
          </p>
        )}
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-strong text-primary">{p.author.name}</span>
          <span className="truncate text-small text-tertiary">@{p.author.handle}</span>
          <span className="text-small text-tertiary">·</span>
          <a
            href={p.url}
            onClick={(e) => {
              e.preventDefault()
              window.api.openExternal(p.url)
            }}
            title="Open on X"
            className="shrink-0 text-small text-tertiary hover:underline"
          >
            {age(p.createdAt)}
          </a>
        </div>
        {p.replyTo && <p className="text-small text-tertiary">Replying to <span className="text-accent">@{p.replyTo}</span></p>}
        {p.text && <p className="mt-0.5 whitespace-pre-wrap break-words text-regular text-primary">{linkify(p.text)}</p>}
        {p.media.length > 0 && <MediaBlock media={p.media} onPhoto={onPhoto} />}
        {p.quoted && (
          <div className="mt-2 rounded-xl p-3 ring-1 ring-separator">
            <div className="flex min-w-0 items-center gap-1.5">
              <ChannelAvatar src={p.quoted.author.avatar} name={p.quoted.author.name} className="size-5 rounded-full bg-control object-cover" />
              <span className="truncate text-small-strong text-primary">{p.quoted.author.name}</span>
              <span className="truncate text-small text-tertiary">@{p.quoted.author.handle} · {age(p.quoted.createdAt)}</span>
            </div>
            {p.quoted.text && <p className="mt-1 line-clamp-6 whitespace-pre-wrap break-words text-small text-primary">{linkify(p.quoted.text)}</p>}
            {p.quoted.media.length > 0 && <MediaBlock media={p.quoted.media} onPhoto={onPhoto} />}
          </div>
        )}
        <div className="mt-2 flex max-w-md justify-between text-small text-tertiary">
          <Count icon={<MessageCircleIcon className="size-3.5" />} n={p.counts.replies} label="replies" />
          <Count icon={<Repeat2Icon className="size-3.5" />} n={p.counts.reposts} label="reposts" />
          <Count icon={<HeartIcon className="size-3.5" />} n={p.counts.likes} label="likes" />
          <Count icon={<BarChart2Icon className="size-3.5" />} n={p.counts.views} label="views" />
        </div>
      </div>
    </article>
  )
}

function Count({ icon, n, label }: { icon: React.ReactNode; n?: number; label: string }): React.JSX.Element {
  return (
    <span className="flex items-center gap-1 tabular-nums" title={n !== undefined ? `${n.toLocaleString()} ${label}` : undefined}>
      {icon}
      {n ? formatViewers(n) : ''}
    </span>
  )
}

/** A post's photos (a grid of up to four), or its video or GIF, which plays here. */
function MediaBlock({ media, onPhoto }: { media: XMedia[]; onPhoto(photos: XMedia[], index: number): void }): React.JSX.Element {
  const video = media.find((m) => m.type !== 'photo' && m.videoUrl)
  if (video) return <PostVideo media={video} />
  const photos = media.filter((m) => m.type === 'photo').slice(0, 4)
  const single = photos.length === 1
  return (
    <div className={`mt-2 grid gap-0.5 overflow-hidden rounded-xl ring-1 ring-separator ${single ? '' : 'aspect-video grid-cols-2'} ${photos.length > 2 ? 'grid-rows-2' : ''}`}>
      {photos.map((m, i) => (
        <button
          key={m.url}
          type="button"
          onClick={() => onPhoto(photos, i)}
          className={`overflow-hidden bg-control-subtle ${photos.length === 3 && i === 0 ? 'row-span-2' : ''}`}
        >
          <img
            src={sized(m.url, single ? 'medium' : 'small')}
            alt=""
            loading="lazy"
            className={single ? 'max-h-[480px] w-full object-cover' : 'size-full object-cover'}
            style={single && m.width && m.height ? { aspectRatio: `${m.width} / ${m.height}` } : undefined}
          />
        </button>
      ))}
    </div>
  )
}

/** A video: its poster until clicked, then the MP4 with controls. GIFs loop silently from the start. */
function PostVideo({ media: m }: { media: XMedia }): React.JSX.Element {
  const [playing, setPlaying] = useState(false)
  const ratio = m.width && m.height ? `${m.width} / ${m.height}` : '16 / 9'
  const box = 'mt-2 block max-h-[480px] w-full overflow-hidden rounded-xl bg-black ring-1 ring-separator'
  if (m.type === 'gif') return <video src={m.videoUrl} poster={m.url} autoPlay loop muted playsInline className={`${box} object-contain`} style={{ aspectRatio: ratio }} />
  if (playing) return <video src={m.videoUrl} poster={m.url} autoPlay controls playsInline className={`${box} object-contain`} style={{ aspectRatio: ratio }} />
  return (
    <button type="button" onClick={() => setPlaying(true)} className={`group relative ${box}`} style={{ aspectRatio: ratio }} title="Play">
      <img src={m.url} alt="" loading="lazy" className="size-full object-contain" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-black/60 backdrop-blur-md transition-transform group-hover:scale-110">
          <PlayIcon className="ml-0.5 size-5 fill-white text-white" />
        </span>
      </span>
    </button>
  )
}

/** Photos full size over the page; arrows (or ← →) step through, Esc or a click outside closes. */
function PhotoViewer({ photos, index, onIndex, onClose }: { photos: XMedia[]; index: number; onIndex(i: number): void; onClose(): void }): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      else if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, photos.length, onIndex, onClose])
  const nav = 'absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md hover:bg-black/75'
  return (
    <div role="presentation" onClick={onClose} className="no-drag fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-10 backdrop-blur-xl">
      <img src={sized(photos[index].url, 'large')} alt="" onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      <button type="button" onClick={onClose} title="Close" className="absolute top-4 right-4 flex size-9 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 hover:bg-black/75">
        <XIcon className="size-4 text-white" />
      </button>
      {index > 0 && (
        <button type="button" title="Previous" onClick={(e) => (e.stopPropagation(), onIndex(index - 1))} className={`${nav} left-4`}>
          <ChevronLeftIcon className="size-5 text-white" />
        </button>
      )}
      {index < photos.length - 1 && (
        <button type="button" title="Next" onClick={(e) => (e.stopPropagation(), onIndex(index + 1))} className={`${nav} right-4`}>
          <ChevronRightIcon className="size-5 text-white" />
        </button>
      )}
    </div>
  )
}
