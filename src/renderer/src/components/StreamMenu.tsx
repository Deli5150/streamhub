import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BellIcon,
  BellOffIcon,
  BookmarkCheckIcon,
  BookmarkIcon,
  CastIcon,
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  HeartIcon,
  LayoutGridIcon,
  Loader2Icon,
  PictureInPicture2Icon,
  RectangleHorizontalIcon,
  RotateCwIcon
} from 'lucide-react'
import type { Channel, LiveInfo } from '@shared/types'
import { useUi } from '../store'
import { savedLive, useIsSaved } from '../lib/watchLater'
import { useCast } from '../lib/cast'
import { openPipFor } from './channelMenu'
import { useFollow } from './FollowButton'
import { CastPicker } from './Cast'
import { Button } from './ui'

interface Item {
  label: string
  icon: React.ReactNode
  onSelect(): void
  /** A setting that's on: ticked. */
  on?: boolean
  /** Opens another menu. */
  more?: boolean
  disabled?: boolean
  title?: string
}

/**
 * The live stream's actions under the player (Watch.tsx), behind one "⋯" button so the row stays
 * tidy: follow, multi-view, Watch Later, cast, Picture in Picture, go-live alerts, reload, theater.
 */
export function StreamMenu({
  channel,
  live,
  theater,
  toggleTheater,
  onReload
}: {
  channel: Channel
  live: LiveInfo
  theater: boolean
  toggleTheater(): void
  onReload(): void
}): React.JSX.Element {
  const addToMulti = useUi((s) => s.addToMulti)
  const muted = useUi((s) => Boolean(s.app?.muted.includes(channel.key)))
  const saveItem = savedLive(channel, live)
  const saved = useIsSaved(saveItem.id)
  const casting = useCast((s) => s.device)
  const follow = useFollow(channel)
  const [open, setOpen] = useState<'menu' | 'cast' | null>(null)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (open !== 'menu') return
    const r = button.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
  }, [open])

  // Opens upward when there's no room under the button (the row sits low on short windows).
  useLayoutEffect(() => {
    const r = button.current?.getBoundingClientRect()
    const h = menu.current?.offsetHeight
    if (!r || !h || pos?.top === undefined || pos.top + h <= window.innerHeight - 8 || r.top - 6 - h < 8) return
    setPos({ bottom: window.innerHeight - r.top + 6, right: pos.right })
  }, [pos])

  useEffect(() => {
    if (open !== 'menu') return
    const onDown = (e: PointerEvent): void => {
      const t = e.target as Node
      if (!button.current?.contains(t) && !menu.current?.contains(t)) setOpen(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(null)
    }
    const close = (): void => setOpen(null)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const groups: Item[][] = [
    [
      ...(follow
        ? [
            {
              label: follow.busy ? 'Following…' : 'Follow',
              icon: follow.busy ? <Loader2Icon className="size-3.5 animate-spin" /> : <HeartIcon className="size-3.5" />,
              onSelect: () => void follow.follow(),
              disabled: follow.busy || !follow.signedIn,
              title: follow.title
            }
          ]
        : []),
      { label: 'Add to multi-view', icon: <LayoutGridIcon className="size-3.5" />, onSelect: () => addToMulti(channel.key) },
      {
        label: saved ? 'Saved for later' : 'Save for later',
        icon: saved ? <BookmarkCheckIcon className="size-3.5" /> : <BookmarkIcon className="size-3.5" />,
        onSelect: () => void window.api.toggleSaved(saveItem),
        on: saved,
        title: saved ? 'Saved — click to remove from Watch Later' : 'Save to your Watch Later playlist on the home page'
      }
    ],
    [
      {
        label: casting ? `Casting to ${casting.name}` : 'Cast to a TV',
        icon: <CastIcon className="size-3.5" />,
        onSelect: () => setOpen('cast'),
        more: true
      },
      { label: 'Picture in Picture', icon: <PictureInPicture2Icon className="size-3.5" />, onSelect: () => openPipFor(channel, live) },
      {
        label: 'Theater mode',
        icon: <RectangleHorizontalIcon className="size-3.5" />,
        onSelect: toggleTheater,
        on: theater,
        title: theater ? 'Exit theater mode (Esc)' : 'Hide the sidebar and chat'
      }
    ],
    [
      {
        label: muted ? 'Unmute go-live alerts' : 'Mute go-live alerts',
        icon: muted ? <BellIcon className="size-3.5" /> : <BellOffIcon className="size-3.5" />,
        onSelect: () => void window.api.toggleMute(channel.key)
      },
      { label: 'Reload stream', icon: <RotateCwIcon className="size-3.5" />, onSelect: onReload, title: 'Reload the stream (when it stops or freezes)' }
    ]
  ]

  return (
    <>
      <Button
        ref={button}
        variant="plain"
        onClick={() => setOpen((o) => (o ? null : 'menu'))}
        title="More"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open === 'menu'}
        className={open === 'menu' || theater || casting ? 'bg-control-subtle' : undefined}
      >
        <EllipsisIcon className="size-4" />
      </Button>
      {open === 'menu' &&
        pos &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            className="ui-pop-in fixed z-[60] w-60 rounded-popover bg-popover p-1 shadow-2xl ring-1 ring-separator backdrop-blur-xl"
            style={pos}
          >
            {groups.map((group, g) => (
              <div key={g}>
                {g > 0 && <div className="mx-2 my-1 h-px bg-separator" />}
                {group.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    title={item.title}
                    onClick={() => {
                      setOpen(null)
                      item.onSelect()
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-regular text-primary hover:bg-accent hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-primary [&:hover_svg]:text-white"
                  >
                    <span className="flex w-4 shrink-0 justify-center text-secondary">{item.icon}</span>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.on && <CheckIcon className="size-3.5 shrink-0 text-accent" />}
                    {item.more && <ChevronRightIcon className="size-3.5 shrink-0 text-tertiary" />}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body
        )}
      {open === 'cast' && <CastPicker anchor={button.current} onClose={() => setOpen(null)} />}
    </>
  )
}
