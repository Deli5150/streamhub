import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeftIcon,
  BarChart2Icon,
  CakeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  HeartIcon,
  LinkIcon,
  Loader2Icon,
  MessageCircleIcon,
  MoreHorizontalIcon,
  PlayIcon,
  Repeat2Icon,
  XIcon
} from 'lucide-react'
import { isXBirthdayError, X_BIRTHDAY_URL, type XMedia, type XPost, type XPostDetail, type XTab } from '@shared/types'
import { errorMessage, formatViewers, useUi } from '../store'
import { linkify } from './AboutSection'
import { ChannelAvatar } from './ChannelAvatar'
import { Button, EmptyState, useContextMenu } from './ui'

/**
 * An X profile's Posts, Replies, Reposts or Photos tab (ChannelPage), read a page at a time from
 * x.com's profile timelines (main/providers/x.ts). Clicking a post opens it with its replies, as the
 * X app does; photos and videos open in a viewer (XMediaViewer) with the post's replies beside them.
 */
export function XTimeline({ channelKey, tab, emptyText }: { channelKey: string; tab: XTab; emptyText: string }): React.JSX.Element {
  const [posts, setPosts] = useState<XPost[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [viewing, setViewing] = useState<{ items: ViewerItem[]; index: number } | null>(null)
  // Posts opened from the list, newest last (Back returns to the one before, then the list).
  const [opened, setOpened] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    setPosts(null)
    setCursor(null)
    setError(null)
    setOpened([])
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
        const seen = new Set((prev ?? []).map(postKey))
        return [...(prev ?? []), ...page.posts.filter((p) => !seen.has(postKey(p)))]
      })
      setCursor(page.cursor)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoadingMore(false)
    }
  }

  const openPost = useCallback((id: string) => setOpened((o) => [...o, id]), [])
  const openMedia = useCallback((items: ViewerItem[], index: number) => setViewing({ items, index }), [])
  const viewer = viewing && <XMediaViewer items={viewing.items} index={viewing.index} onIndex={(index) => setViewing({ ...viewing, index })} onClose={() => setViewing(null)} />

  if (error && !posts) return isXBirthdayError(error) ? <XBirthdayNotice /> : <p className="py-8 text-center text-regular text-tertiary">Couldn't load this from X: {error}</p>
  if (!posts) return <Spinner />
  if (!posts.length) return <p className="py-8 text-center text-regular text-tertiary">{emptyText}</p>

  const more = cursor && (
    <div className="flex justify-center pt-4">
      <Button onClick={() => void loadMore()} disabled={loadingMore}>
        {loadingMore ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
        {loadingMore ? 'Loading…' : 'Load more'}
      </Button>
    </div>
  )

  // The list stays mounted under an opened post, so Back returns to the same place in it.
  const detail = opened.length > 0 && (
    <XPostView
      key={opened[opened.length - 1]}
      id={opened[opened.length - 1]}
      onBack={() => setOpened((o) => o.slice(0, -1))}
      onOpenPost={openPost}
      onMedia={openMedia}
    />
  )

  if (tab === 'photos') {
    // One tile per photo, in post order.
    const items = posts.flatMap((p) => p.media.filter((m) => m.type === 'photo').map((media): ViewerItem => ({ media, post: p, postId: p.id })))
    return (
      <>
        {detail}
        <div className={detail ? 'hidden' : ''}>
          <div className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))]">
            {items.map((it, i) => (
              <button
                key={`${it.media.url}${i}`}
                type="button"
                onClick={() => openMedia(items, i)}
                className="aspect-square overflow-hidden rounded-lg bg-control-subtle ring-1 ring-separator transition-shadow hover:ring-secondary"
              >
                <img src={sized(it.media.url, 'small')} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            ))}
          </div>
          {more}
        </div>
        {viewer}
      </>
    )
  }

  return (
    <>
      {detail}
      <div className={detail ? 'hidden' : ''}>
        <div className="mx-auto flex max-w-2xl flex-col">
          {posts.map((p, i) => {
            // Replies: a conversation's posts are joined by a line, oldest first.
            const joinsNext = Boolean(p.thread && posts[i + 1]?.thread === p.thread)
            const joinsPrev = Boolean(p.thread && posts[i - 1]?.thread === p.thread)
            return <PostCard key={postKey(p)} post={p} joinsNext={joinsNext} divider={!joinsNext && i < posts.length - 1} compact={joinsPrev} onOpen={openPost} onMedia={openMedia} />
          })}
        </div>
        {more}
      </div>
      {viewer}
    </>
  )
}

const postKey = (p: XPost): string => `${p.thread ?? ''}:${p.id}`

/** A photo at one of X's sizes (small, medium, large, orig). */
const sized = (url: string, name: string): string => `${url}${url.includes('?') ? '&' : '?'}name=${name}`

function Spinner(): React.JSX.Element {
  return (
    <div className="flex justify-center py-10">
      <Loader2Icon className="size-5 animate-spin text-tertiary" />
    </div>
  )
}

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

/** Clicks on links, buttons and media inside a post do their own thing, not open the post. */
const isInteractive = (target: EventTarget | null): boolean => target instanceof Element && Boolean(target.closest('a, button, video, [data-no-open]'))

/** What the media viewer shows: a photo or video, and the post it's from (or only its id, to fetch). */
export interface ViewerItem {
  media: XMedia
  postId: string
  post?: XPost
}

function PostCard({
  post: p,
  joinsNext = false,
  divider = false,
  compact = false,
  onOpen,
  onMedia
}: {
  post: XPost
  joinsNext?: boolean
  divider?: boolean
  compact?: boolean
  onOpen(id: string): void
  onMedia(items: ViewerItem[], index: number): void
}): React.JSX.Element {
  return (
    <article
      onClick={(e) => !isInteractive(e.target) && !window.getSelection()?.toString() && onOpen(p.id)}
      className={`-mx-2 flex cursor-pointer gap-3 rounded-lg px-2 transition-colors hover:bg-control-subtle/50 ${compact ? 'pt-1' : 'pt-4'} ${divider ? 'border-b border-separator pb-4' : joinsNext ? 'pb-1' : 'pb-4'}`}
    >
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
          <span className="shrink-0 text-small text-tertiary" title={fullDate(p.createdAt)}>
            {age(p.createdAt)}
          </span>
        </div>
        {p.replyTo && (
          <p className="text-small text-tertiary">
            Replying to <span className="text-accent">@{p.replyTo}</span>
          </p>
        )}
        {p.text && <p className="mt-0.5 whitespace-pre-wrap break-words text-regular text-primary">{linkify(p.text)}</p>}
        {p.media.length > 0 && <MediaBlock post={p} media={p.media} onMedia={onMedia} />}
        {p.quoted && <Quoted post={p} onOpen={onOpen} onMedia={onMedia} />}
        <Counts counts={p.counts} />
      </div>
    </article>
  )
}

function Quoted({ post: p, onOpen, onMedia }: { post: XPost; onOpen(id: string): void; onMedia(items: ViewerItem[], index: number): void }): React.JSX.Element | null {
  const q = p.quoted
  if (!q) return null
  return (
    <div
      data-no-open
      role="button"
      tabIndex={0}
      onClick={(e) => !(e.target instanceof Element && e.target.closest('a, button, video')) && onOpen(q.id)}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(q.id)}
      className="mt-2 rounded-xl p-3 ring-1 ring-separator transition-colors hover:bg-control-subtle"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <ChannelAvatar src={q.author.avatar} name={q.author.name} className="size-5 rounded-full bg-control object-cover" />
        <span className="truncate text-small-strong text-primary">{q.author.name}</span>
        <span className="truncate text-small text-tertiary">
          @{q.author.handle} · {age(q.createdAt)}
        </span>
      </div>
      {q.text && <p className="mt-1 line-clamp-6 whitespace-pre-wrap break-words text-small text-primary">{linkify(q.text)}</p>}
      {q.media.length > 0 && <MediaBlock post={{ ...q, counts: {} }} media={q.media} onMedia={onMedia} />}
    </div>
  )
}

function Counts({ counts, large = false }: { counts: XPost['counts']; large?: boolean }): React.JSX.Element {
  const icon = large ? 'size-4' : 'size-3.5'
  return (
    <div className={`mt-2 flex max-w-md justify-between text-tertiary ${large ? 'text-regular' : 'text-small'}`}>
      <Count icon={<MessageCircleIcon className={icon} />} n={counts.replies} label="replies" />
      <Count icon={<Repeat2Icon className={icon} />} n={counts.reposts} label="reposts" />
      <Count icon={<HeartIcon className={icon} />} n={counts.likes} label="likes" />
      <Count icon={<BarChart2Icon className={icon} />} n={counts.views} label="views" />
    </div>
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

/** A post's photos (a grid of up to four), or its video or GIF; each opens in the media viewer. */
function MediaBlock({ post, media, onMedia }: { post: XPost; media: XMedia[]; onMedia(items: ViewerItem[], index: number): void }): React.JSX.Element {
  const items = media.filter((m) => m.type === 'photo' || m.videoUrl).slice(0, 4).map((m): ViewerItem => ({ media: m, post, postId: post.id }))
  const video = items.find((it) => it.media.type !== 'photo')
  if (video) {
    const m = video.media
    const ratio = m.width && m.height ? `${m.width} / ${m.height}` : '16 / 9'
    const box = 'group relative mt-2 block max-h-[480px] w-full overflow-hidden rounded-xl bg-black ring-1 ring-separator'
    return (
      <button type="button" onClick={() => onMedia([video], 0)} className={box} style={{ aspectRatio: ratio }} title="Play">
        {m.type === 'gif' ? (
          <video src={m.videoUrl} poster={m.url} autoPlay loop muted playsInline className="size-full object-contain" />
        ) : (
          <>
            <img src={m.url} alt="" loading="lazy" className="size-full object-contain" />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-black/60 backdrop-blur-md transition-transform group-hover:scale-110">
                <PlayIcon className="ml-0.5 size-5 fill-white text-white" />
              </span>
            </span>
          </>
        )}
      </button>
    )
  }
  const single = items.length === 1
  return (
    <div className={`mt-2 grid gap-0.5 overflow-hidden rounded-xl ring-1 ring-separator ${single ? '' : 'aspect-video grid-cols-2'} ${items.length > 2 ? 'grid-rows-2' : ''}`}>
      {items.map((it, i) => (
        <button key={it.media.url} type="button" onClick={() => onMedia(items, i)} className={`overflow-hidden bg-control-subtle ${items.length === 3 && i === 0 ? 'row-span-2' : ''}`}>
          <img
            src={sized(it.media.url, single ? 'medium' : 'small')}
            alt=""
            loading="lazy"
            className={single ? 'max-h-[480px] w-full object-cover' : 'size-full object-cover'}
            style={single && it.media.width && it.media.height ? { aspectRatio: `${it.media.width} / ${it.media.height}` } : undefined}
          />
        </button>
      ))}
    </div>
  )
}

/** A post with its replies, a page at a time. */
function usePostDetail(id: string): { detail: XPostDetail | null; error: string | null; loadingMore: boolean; more(): void } {
  const [detail, setDetail] = useState<XPostDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    let cancelled = false
    setDetail(null)
    setError(null)
    window.api.xPostDetail(id).then(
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
    window.api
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

/** Replies, conversations joined by a line, with "More replies". */
function Replies({
  replies,
  cursor,
  loadingMore,
  more,
  onOpen,
  onMedia
}: {
  replies: XPost[]
  cursor: string | null
  loadingMore: boolean
  more(): void
  onOpen(id: string): void
  onMedia(items: ViewerItem[], index: number): void
}): React.JSX.Element {
  if (!replies.length) return <p className="py-6 text-center text-regular text-tertiary">No replies yet.</p>
  return (
    <div className="flex flex-col">
      {replies.map((p, i) => {
        const joinsNext = Boolean(p.thread && replies[i + 1]?.thread === p.thread)
        const joinsPrev = Boolean(p.thread && replies[i - 1]?.thread === p.thread)
        return <PostCard key={postKey(p)} post={p} joinsNext={joinsNext} divider={!joinsNext && i < replies.length - 1} compact={joinsPrev} onOpen={onOpen} onMedia={onMedia} />
      })}
      {cursor && (
        <div className="flex justify-center pt-3">
          <Button onClick={more} disabled={loadingMore}>
            {loadingMore ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
            {loadingMore ? 'Loading…' : 'More replies'}
          </Button>
        </div>
      )}
    </div>
  )
}

/** One post opened on its own, as on x.com: what it answers above, the post large, its replies below. */
function XPostView({ id, onBack, onOpenPost, onMedia }: { id: string; onBack(): void; onOpenPost(id: string): void; onMedia(items: ViewerItem[], index: number): void }): React.JSX.Element {
  const { detail, error, loadingMore, more } = usePostDetail(id)
  const p = detail?.post
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-2 flex items-center gap-2">
        <Button variant="plain" onClick={onBack} title="Back">
          <ArrowLeftIcon className="size-4" />
          Back
        </Button>
        <span className="text-strong text-primary">Post</span>
      </div>
      {!detail && !error && <Spinner />}
      {error && <p className="py-8 text-center text-regular text-tertiary">Couldn't load this post: {error}</p>}
      {detail && (
        <>
          {detail.parents.map((parent) => (
            <PostCard key={parent.id} post={parent} joinsNext onOpen={onOpenPost} onMedia={onMedia} />
          ))}
          {p ? <FocalPost post={p} onOpen={onOpenPost} onMedia={onMedia} /> : <p className="py-6 text-center text-regular text-tertiary">This post isn't available.</p>}
          <div className="mt-2 border-t border-separator pt-1">
            <Replies replies={detail.replies} cursor={detail.cursor} loadingMore={loadingMore} more={more} onOpen={onOpenPost} onMedia={onMedia} />
          </div>
        </>
      )}
    </div>
  )
}

/** The opened post: larger text, the full date and time, and its counts. */
function FocalPost({ post: p, onOpen, onMedia }: { post: XPost; onOpen(id: string): void; onMedia(items: ViewerItem[], index: number): void }): React.JSX.Element {
  return (
    <article className="pt-3 pb-3">
      <div className="flex items-center gap-3">
        <ChannelAvatar src={p.author.avatar} name={p.author.name} className="size-11 rounded-full bg-control object-cover" />
        <div className="min-w-0">
          <p className="truncate text-strong text-primary">{p.author.name}</p>
          <p className="truncate text-small text-tertiary">@{p.author.handle}</p>
        </div>
      </div>
      {p.replyTo && (
        <p className="mt-2 text-small text-tertiary">
          Replying to <span className="text-accent">@{p.replyTo}</span>
        </p>
      )}
      {p.text && <p className="mt-2 whitespace-pre-wrap break-words text-[17px] leading-snug text-primary">{linkify(p.text)}</p>}
      {p.media.length > 0 && <MediaBlock post={p} media={p.media} onMedia={onMedia} />}
      {p.quoted && <Quoted post={p} onOpen={onOpen} onMedia={onMedia} />}
      <p className="mt-3 text-small text-tertiary">
        <a
          href={p.url}
          onClick={(e) => {
            e.preventDefault()
            window.api.openExternal(p.url)
          }}
          className="hover:underline"
          title="Open on X"
        >
          {fullDate(p.createdAt)}
        </a>
      </p>
      <div className="mt-2 border-t border-separator pt-1">
        <Counts counts={p.counts} large />
      </div>
    </article>
  )
}

/** The file name a saved photo or video gets. */
function mediaFile(it: ViewerItem, index: number): { url: string; name: string } {
  const who = it.post?.author.handle ?? 'x'
  if (it.media.type === 'photo') {
    const ext = it.media.url.match(/\.(\w+)(?:\?|$)/)?.[1] ?? 'jpg'
    return { url: sized(it.media.url, 'orig'), name: `${who}-${it.postId}${index ? `-${index + 1}` : ''}.${ext}` }
  }
  return { url: it.media.videoUrl ?? '', name: `${who}-${it.postId}.mp4` }
}

/**
 * Photos and videos full size over the page. Replies opens the post's replies in a panel that slides
 * in on the right; ⋯ has Download, Copy link and Open on X. Arrows (or ← →) step through photos.
 */
export function XMediaViewer({ items, index, onIndex, onClose }: { items: ViewerItem[]; index: number; onIndex(i: number): void; onClose(): void }): React.JSX.Element {
  const it = items[index]
  const [replies, setReplies] = useState(false)
  // Posts opened from the replies panel (Back steps out).
  const [stack, setStack] = useState<string[]>([])
  const menu = useContextMenu()
  const postUrl = it.post?.url ?? `https://x.com/i/web/status/${it.postId}`
  useEffect(() => setStack([]), [it.postId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      else if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items.length, onIndex, onClose])

  const download = async (): Promise<void> => {
    const file = mediaFile(it, index)
    try {
      if (await window.api.downloadMedia(file.url, file.name)) useUi.getState().showToast({ text: `Saved ${file.name}` })
    } catch (e) {
      useUi.getState().showToast({ text: errorMessage(e) })
    }
  }
  const openMenu = (e: React.MouseEvent): void =>
    menu.open(e, [
      { label: it.media.type === 'photo' ? 'Download photo' : 'Download video', icon: <DownloadIcon className="size-3.5" />, onSelect: () => void download() },
      {
        label: 'Copy link to post',
        icon: <LinkIcon className="size-3.5" />,
        onSelect: () => {
          void navigator.clipboard.writeText(postUrl)
          useUi.getState().showToast({ text: 'Link copied' })
        }
      },
      { label: 'Open on X', icon: <ExternalLinkIcon className="size-3.5" />, onSelect: () => window.api.openExternal(postUrl) }
    ])

  const round = 'flex size-9 items-center justify-center rounded-full bg-black/55 ring-1 ring-white/10 backdrop-blur-md transition-colors hover:bg-black/75'
  const panelId = stack[stack.length - 1] ?? it.postId
  return (
    <div role="presentation" onClick={onClose} className="no-drag fixed inset-0 z-50 flex bg-black/85 backdrop-blur-xl">
      <div className="relative flex min-w-0 flex-1 items-center justify-center px-16 py-10">
        <div onClick={(e) => e.stopPropagation()} className="group relative flex max-h-full max-w-full items-center justify-center">
          {it.media.type === 'photo' ? (
            <img src={sized(it.media.url, 'large')} alt="" className="max-h-[calc(100vh-80px)] max-w-full rounded-lg object-contain shadow-2xl" />
          ) : (
            <video
              key={it.media.videoUrl}
              src={it.media.videoUrl}
              poster={it.media.url}
              autoPlay
              controls={it.media.type !== 'gif'}
              loop={it.media.type === 'gif'}
              muted={it.media.type === 'gif'}
              playsInline
              className="max-h-[calc(100vh-80px)] max-w-full rounded-lg bg-black shadow-2xl"
            />
          )}
          {/* Replies and ⋯ down the right side of the photo or video, as the other platforms' player has
              its buttons (shown while the pointer is over it, or while the replies are open). */}
          <div
            className={`absolute top-1/2 right-3 z-10 flex -translate-y-1/2 flex-col gap-2 transition-opacity duration-200 ${
              replies ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <button type="button" onClick={() => setReplies((r) => !r)} title={replies ? 'Hide replies' : 'Show replies'} aria-pressed={replies} className={`${round} ${replies ? 'bg-white/25' : ''}`}>
              <MessageCircleIcon className="size-4 text-white" />
            </button>
            <button type="button" onClick={openMenu} title="More" className={round}>
              <MoreHorizontalIcon className="size-4 text-white" />
            </button>
          </div>
        </div>
        <div className="absolute top-4 right-4" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={onClose} title="Close (Esc)" className={round}>
            <XIcon className="size-4 text-white" />
          </button>
        </div>
        {index > 0 && (
          <button type="button" title="Previous" onClick={(e) => (e.stopPropagation(), onIndex(index - 1))} className={`${round} absolute top-1/2 left-4 size-10 -translate-y-1/2`}>
            <ChevronLeftIcon className="size-5 text-white" />
          </button>
        )}
        {index < items.length - 1 && (
          <button type="button" title="Next" onClick={(e) => (e.stopPropagation(), onIndex(index + 1))} className={`${round} absolute top-1/2 right-4 size-10 -translate-y-1/2`}>
            <ChevronRightIcon className="size-5 text-white" />
          </button>
        )}
      </div>
      {/* The replies panel slides in from the right, beside the photo or video. */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`h-full shrink-0 overflow-hidden bg-background shadow-2xl ring-1 ring-separator transition-[width] duration-300 ease-out ${replies ? 'w-[420px]' : 'w-0'}`}
      >
        {replies && (
          <div className="flex h-full w-[420px] flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-separator px-3">
              {stack.length > 0 && (
                <Button variant="plain" onClick={() => setStack((s) => s.slice(0, -1))} title="Back">
                  <ArrowLeftIcon className="size-4" />
                </Button>
              )}
              <span className="flex-1 text-strong text-primary">{stack.length ? 'Post' : 'Replies'}</span>
              <Button variant="plain" onClick={() => setReplies(false)} title="Hide replies">
                <XIcon className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <RepliesPanel key={panelId} id={panelId} onOpen={(id) => setStack((s) => [...s, id])} />
            </div>
          </div>
        )}
      </div>
      {menu.element}
    </div>
  )
}

/** The post (compact) and its replies, for the media viewer's side panel. */
function RepliesPanel({ id, onOpen }: { id: string; onOpen(id: string): void }): React.JSX.Element {
  const { detail, error, loadingMore, more } = usePostDetail(id)
  // Media in the panel opens on X's page rather than stacking another viewer.
  const openOnX = (items: ViewerItem[]): void => void window.api.openExternal(items[0]?.post?.url ?? `https://x.com/i/web/status/${id}`)
  if (error) return <p className="py-8 text-center text-regular text-tertiary">Couldn't load the replies: {error}</p>
  if (!detail) return <Spinner />
  return (
    <>
      {detail.post && <PostCard post={detail.post} divider onOpen={() => {}} onMedia={openOnX} />}
      <Replies replies={detail.replies} cursor={detail.cursor} loadingMore={loadingMore} more={more} onOpen={onOpen} onMedia={openOnX} />
    </>
  )
}

/** Why an X profile is empty when X holds it back: the signed-in X account has no birthday. */
export function XBirthdayNotice(): React.JSX.Element {
  return (
    <EmptyState
      icon={<CakeIcon className="size-8 text-tertiary" />}
      title="Add your birthday on X to see this"
      description="X doesn't show profiles' posts to accounts without a birthday. Add yours in your X profile (Edit profile → Birth date), then come back and reload this page."
    >
      <Button variant="accent" onClick={() => void window.api.openExternal(X_BIRTHDAY_URL)}>
        <ExternalLinkIcon className="size-3.5" />
        Add birthday on X
      </Button>
    </EmptyState>
  )
}
