import { BookmarkCheckIcon, ListVideoIcon } from 'lucide-react'
import { useQueue } from '../lib/queue'
import { useIsSaved } from '../lib/watchLater'

/**
 * Small badges over a video's thumbnail (top-left) showing it's in your queue and/or your Watch
 * Later playlist. `id` is the video's saved-item id (savedVodId). Renders nothing when it's in neither.
 */
export function SavedBadges({
  id,
  large = false,
  hide,
  className = 'absolute top-1.5 left-1.5'
}: {
  id: string
  large?: boolean
  /** Leave out the badge for the list being shown (every item in it would have one). */
  hide?: 'saved' | 'queued'
  className?: string
}): React.JSX.Element | null {
  const saved = useIsSaved(id) && hide !== 'saved'
  const queued = useQueue((s) => s.items.some((i) => i.id === id)) && hide !== 'queued'
  if (!saved && !queued) return null
  const pill = large
    ? 'flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[14px] font-semibold text-white backdrop-blur-md'
    : 'flex items-center gap-1 rounded px-1.5 py-0.5 text-small font-medium text-white backdrop-blur-md'
  const icon = large ? 'size-4' : 'size-3'
  return (
    <span className={`pointer-events-none flex gap-1 ${className}`}>
      {queued && (
        <span className={`${pill} bg-black/75`} title="In your queue">
          <ListVideoIcon className={icon} strokeWidth={2.25} />
          Queued
        </span>
      )}
      {saved && (
        <span className={`${pill} bg-accent/90`} title="In your Watch Later playlist">
          <BookmarkCheckIcon className={icon} strokeWidth={2.25} />
          Saved
        </span>
      )}
    </span>
  )
}
