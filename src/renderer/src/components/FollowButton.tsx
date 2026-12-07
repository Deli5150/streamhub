import { useState } from 'react'
import { HeartIcon, Loader2Icon } from 'lucide-react'
import type { Channel, Platform } from '@shared/types'
import { useUi } from '../store'
import { PLATFORM_META } from './platform'
import { Button } from './ui'

/** Platforms StreamHub can follow a channel on (main/providers: `follow`). */
const CAN_FOLLOW: Platform[] = ['twitch']

export interface FollowAction {
  busy: boolean
  signedIn: boolean
  /** What the button does, or why it can't. */
  title: string
  follow(): Promise<void>
}

/**
 * Following a channel you don't follow yet that was opened from a link (a streamer @mentioned in a
 * title). Null for followed channels and platforms StreamHub can't follow on.
 */
export function useFollow(channel: Channel): FollowAction | null {
  const followed = useUi((s) => Boolean(s.app?.channels.some((c) => c.key === channel.key)))
  const signedIn = useUi((s) => Boolean(s.app?.accounts.find((a) => a.platform === channel.platform)?.connected))
  const [busy, setBusy] = useState(false)
  if (followed || !CAN_FOLLOW.includes(channel.platform)) return null
  const label = PLATFORM_META[channel.platform].label
  return {
    busy,
    signedIn,
    title: signedIn ? `Follow ${channel.displayName} on ${label}` : `Sign in to ${label} (Accounts) to follow`,
    follow: async () => {
      setBusy(true)
      const r = await window.api.followChannel(channel.key).catch(() => ({ ok: false, error: "Couldn't follow — try again" }))
      setBusy(false)
      useUi.getState().showToast({ text: r.ok ? `Following ${channel.displayName} on ${label}` : (r.error ?? "Couldn't follow — try again") })
    }
  }
}

/** Follow, for a channel you don't follow yet. Nothing shows for followed channels. */
export function FollowButton({ channel }: { channel: Channel }): React.JSX.Element | null {
  const action = useFollow(channel)
  if (!action) return null
  return (
    <Button variant="accent" onClick={() => void action.follow()} disabled={action.busy || !action.signedIn} title={action.title}>
      {action.busy ? <Loader2Icon className="size-3.5 animate-spin" /> : <HeartIcon className="size-3.5" strokeWidth={2.25} />}
      {action.busy ? 'Following…' : 'Follow'}
    </Button>
  )
}
