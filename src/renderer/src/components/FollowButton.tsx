import { useState } from 'react'
import { HeartIcon, Loader2Icon } from 'lucide-react'
import type { Channel, Platform } from '@shared/types'
import { useUi } from '../store'
import { PLATFORM_META } from './platform'
import { Button } from './ui'

/** Platforms StreamHub can follow a channel on (main/providers: `follow`). */
const CAN_FOLLOW: Platform[] = ['twitch']

/**
 * Follow, for a channel you don't follow yet that was opened from a link (a streamer @mentioned in a
 * title). Nothing shows for followed channels.
 */
export function FollowButton({ channel }: { channel: Channel }): React.JSX.Element | null {
  const followed = useUi((s) => Boolean(s.app?.channels.some((c) => c.key === channel.key)))
  const signedIn = useUi((s) => Boolean(s.app?.accounts.find((a) => a.platform === channel.platform)?.connected))
  const [busy, setBusy] = useState(false)
  if (followed || !CAN_FOLLOW.includes(channel.platform)) return null
  const label = PLATFORM_META[channel.platform].label
  const follow = async (): Promise<void> => {
    setBusy(true)
    const r = await window.api.followChannel(channel.key).catch(() => ({ ok: false, error: "Couldn't follow — try again" }))
    setBusy(false)
    useUi.getState().showToast({ text: r.ok ? `Following ${channel.displayName} on ${label}` : (r.error ?? "Couldn't follow — try again") })
  }
  return (
    <Button
      variant="accent"
      onClick={() => void follow()}
      disabled={busy || !signedIn}
      title={signedIn ? `Follow ${channel.displayName} on ${label}` : `Sign in to ${label} (Accounts) to follow`}
    >
      {busy ? <Loader2Icon className="size-3.5 animate-spin" /> : <HeartIcon className="size-3.5" strokeWidth={2.25} />}
      {busy ? 'Following…' : 'Follow'}
    </Button>
  )
}
