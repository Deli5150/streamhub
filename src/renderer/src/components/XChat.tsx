import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { XChatMessage } from '@shared/types'
import type { PageHandle } from './WebView'

/** Messages kept on screen. */
const MAX_MESSAGES = 300

/**
 * An X stream's chat. X has no chat page to show (Twitch, Kick, YouTube and Rumble have popout
 * chats), so StreamHub draws it: the messages come from x.com's live chat feed (main/providers/x.ts),
 * read a couple of seconds at a time, and StreamHub's chat box sends. `pageRef` stands in for a chat
 * page, answering the chat box's question of who's in the chat (for @mentions).
 */
export function XChat({ broadcastId, pageRef, className = '' }: { broadcastId: string; pageRef?: React.MutableRefObject<PageHandle | null>; className?: string }): React.JSX.Element {
  const [messages, setMessages] = useState<XChatMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)

  useEffect(() => {
    setMessages([])
    setError(null)
    let stopped = false
    let cursor: string | undefined
    const loop = async (): Promise<void> => {
      while (!stopped) {
        try {
          const got = await window.api.xChat(broadcastId, cursor)
          if (stopped) return
          cursor = got.cursor ?? cursor
          if (got.messages.length) setMessages((m) => [...m, ...got.messages].slice(-MAX_MESSAGES))
          setError(null)
        } catch (e) {
          if (stopped) return
          setError(/sign|401|session/i.test((e as Error).message) ? 'Sign in to X to see this chat' : 'Chat is reconnecting…')
          await new Promise((r) => setTimeout(r, 5000))
        }
        // The feed already waited for new messages; a short pause before asking again.
        await new Promise((r) => setTimeout(r, 300))
      }
    }
    void loop()
    return () => {
      stopped = true
    }
  }, [broadcastId])

  // Who's chatting, for the chat box's @mentions.
  const names = useRef<string[]>([])
  names.current = [...new Set(messages.map((m) => m.handle ?? m.user).reverse())]
  useEffect(() => {
    if (!pageRef) return
    pageRef.current = { run: async () => names.current }
    return () => {
      pageRef.current = null
    }
  }, [pageRef])

  // Follow new messages, unless scrolled up to read.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list && stuck.current) list.scrollTop = list.scrollHeight
  }, [messages])

  return (
    <div
      ref={listRef}
      onScroll={(e) => {
        const el = e.currentTarget
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
      className={`min-h-0 overflow-y-auto px-3 py-2 ${className}`}
    >
      {messages.length === 0 && (
        <p className="py-6 text-center text-small text-tertiary">{error ?? 'Waiting for messages…'}</p>
      )}
      {messages.map((m) => (
        <div key={m.id} className="flex items-start gap-2 py-1 text-small leading-snug">
          {m.avatar ? <img src={m.avatar} alt="" className="mt-0.5 size-5 shrink-0 rounded-full" loading="lazy" /> : <span className="mt-0.5 size-5 shrink-0 rounded-full bg-control-subtle" />}
          <p className="min-w-0 break-words text-primary">
            <span className="mr-1.5 font-semibold text-secondary" title={m.handle ? `@${m.handle}` : undefined}>
              {m.user}
            </span>
            {m.text}
          </p>
        </div>
      ))}
      {messages.length > 0 && error && <p className="py-1 text-center text-small text-tertiary">{error}</p>}
    </div>
  )
}
