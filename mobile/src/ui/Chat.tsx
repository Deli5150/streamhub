import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, Platform as OS, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import { WebView } from 'react-native-webview'
import type { Channel, ChatSendResult, LiveInfo, XChatMessage } from '@shared/types'
import { chatUrl } from '@shared/urls'
import { CHATTER_NAMES, matchMentions, mentionAt, mentionHelperScript } from '@shared/mentions'
import { prepareYouTubeChat, sendYouTubeChat } from '../../../src/main/youtubeChat'
import { sendXChat, xChatMessages } from '../../../src/main/providers/x'
import { allowYouTubeChat, googleSignedIn, signInToYouTubeWeb } from '../desktop/googleAuth'
import { DESKTOP_UA, GOOGLE_WEB_UA } from '../lib/reader'
import { IconButton } from './components'
import { useColors } from './theme'

/** Where a chat page sends you to sign in; opened as the in-app sign-in instead of the browser. */
const isGoogleSignIn = (url: string): boolean => /^https:\/\/(accounts\.google\.com\/|(www\.|m\.)?youtube\.com\/signin)/.test(url)

/**
 * iPhone: YouTube's chat page has no sign-in there (YouTube connects through Google's sign-in, which
 * doesn't sign web pages in), so it said "Sign in to chat" (issue #11). Its message box is hidden and
 * StreamHub's own sends as the connected account instead, as on the desktop.
 */
const ownYouTubeBox = (channel: Channel, live?: LiveInfo): live is LiveInfo & { streamId: string } =>
  OS.OS === 'ios' && channel.platform === 'youtube' && Boolean(live?.streamId)

/** A live channel's chat page, signed in as you (each platform signs in on its own site in the app). */
export function Chat({ channel, live }: { channel: Channel; live?: LiveInfo }): React.JSX.Element {
  const c = useColors()
  const url = chatUrl(channel, live)
  // Bumped after signing in from the chat, to reload it signed in.
  const [reloads, setReloads] = useState(0)
  // @mentions (issue #23): the page's own message box gets a list of who's chatting (mentionHelperScript);
  // StreamHub's own YouTube box on iPhone asks the page for the names (readChatters).
  const web = useRef<React.ComponentRef<typeof WebView>>(null)
  const [chatters, setChatters] = useState<string[]>([])
  const readChatters = (): void => web.current?.injectJavaScript(`window.ReactNativeWebView.postMessage(JSON.stringify({ chatters: ${CHATTER_NAMES} })); true;`)
  const helper = useMemo(() => mentionHelperScript({ dark: c.dark, accent: c.accent }), [c.dark, c.accent])
  // X has no chat page: StreamHub draws its chat (XChat).
  if (channel.platform === 'x' && live?.streamId) return <XChat broadcastId={live.streamId} />
  if (!url) {
    return (
      <View style={styles.empty}>
        <Text style={{ color: c.fg3 }}>Chat isn’t available for this stream.</Text>
      </View>
    )
  }
  const host = new URL(url).host
  const ownBox = ownYouTubeBox(channel, live)
  const page = (
    <WebView
      ref={web}
      key={`${url}#${reloads}`}
      source={{ uri: url }}
      // Twitch's chat page lists who to mention by itself; the others get StreamHub's list.
      injectedJavaScript={channel.platform === 'twitch' ? undefined : helper}
      onMessage={(e) => {
        try {
          const m = JSON.parse(e.nativeEvent.data) as { chatters?: unknown }
          if (Array.isArray(m.chatters)) setChatters(m.chatters.filter((n): n is string => typeof n === 'string'))
        } catch {
          // Not ours.
        }
      }}
      // Twitch's popout chat and Rumble's chat popup are desktop pages (Rumble's must also match the
      // page reader for Cloudflare); YouTube's is Google's, which must look like the phone's browser;
      // Kick's works as the WebView is.
      userAgent={channel.platform === 'twitch' || channel.platform === 'rumble' ? DESKTOP_UA : channel.platform === 'youtube' ? GOOGLE_WEB_UA : undefined}
      style={{ flex: 1, backgroundColor: c.bg }}
      containerStyle={{ backgroundColor: c.bg }}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      domStorageEnabled
      forceDarkOn={c.dark}
      // YouTube's chat page has no phone viewport, so it renders desktop-wide and tiny; this gives it
      // one and a larger base font.
      injectedJavaScriptBeforeContentLoaded={channel.platform === 'youtube' ? YOUTUBE_CHAT_READABLE(ownBox) : undefined}
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(req) => {
        if (channel.platform === 'youtube' && isGoogleSignIn(req.url)) {
          signInToYouTubeWeb().then(
            () => setReloads((n) => n + 1),
            () => undefined
          )
          return false
        }
        if (req.isTopFrame === false || !/^https?:/.test(req.url) || new URL(req.url).host === host) return true
        void WebBrowser.openBrowserAsync(req.url)
        return false
      }}
    />
  )
  if (!ownBox) return page
  return (
    <View style={{ flex: 1 }}>
      {page}
      <OwnChatBox
        id={live.streamId}
        chatters={chatters}
        readChatters={readChatters}
        prepare={prepareYouTubeChat}
        send={async (videoId, message) => {
          let res = await sendYouTubeChat(videoId, message)
          // Connected before chat was added (read-only access): Google asks once for chat, then it sends.
          if (!res.ok && res.reconnect && googleSignedIn()) {
            await allowYouTubeChat()
            res = await sendYouTubeChat(videoId, message)
          }
          return res
        }}
      />
    </View>
  )
}

/**
 * An X stream's chat: X has no chat page, so the messages come from x.com's live chat feed (read a
 * couple of seconds at a time, see providers/x.ts) and StreamHub's box sends as your X account.
 */
function XChat({ broadcastId }: { broadcastId: string }): React.JSX.Element {
  const c = useColors()
  const [messages, setMessages] = useState<XChatMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const stuck = useRef(true)
  useEffect(() => {
    setMessages([])
    let stopped = false
    let cursor: string | undefined
    void (async () => {
      while (!stopped) {
        try {
          const got = await xChatMessages(broadcastId, cursor)
          if (stopped) return
          cursor = got.cursor ?? cursor
          if (got.messages.length) setMessages((m) => [...m, ...got.messages].slice(-200))
          setError(null)
        } catch (e) {
          if (stopped) return
          setError(/sign|401|session/i.test((e as Error).message) ? 'Sign in to X to see this chat' : 'Chat is reconnecting…')
          await new Promise((r) => setTimeout(r, 5000))
        }
        await new Promise((r) => setTimeout(r, 300))
      }
    })()
    return () => {
      stopped = true
    }
  }, [broadcastId])
  const chatters = useMemo(() => [...new Set(messages.map((m) => m.handle ?? m.user).reverse())], [messages])
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={list}
        style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={styles.xList}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
          stuck.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 40
        }}
        scrollEventThrottle={100}
        onContentSizeChange={() => stuck.current && list.current?.scrollToEnd({ animated: false })}
      >
        {messages.length === 0 ? <Text style={[styles.xNote, { color: c.fg3 }]}>{error ?? 'Waiting for messages…'}</Text> : null}
        {messages.map((m) => (
          <View key={m.id} style={styles.xRow}>
            {m.avatar ? <Image source={{ uri: m.avatar }} style={styles.xAvatar} /> : <View style={[styles.xAvatar, { backgroundColor: c.bg2 }]} />}
            <Text style={{ color: c.fg, fontSize: 15, lineHeight: 20, flex: 1 }}>
              <Text style={{ color: c.fg2, fontWeight: '700' }}>{m.user} </Text>
              {m.text}
            </Text>
          </View>
        ))}
        {messages.length > 0 && error ? <Text style={[styles.xNote, { color: c.fg3 }]}>{error}</Text> : null}
      </ScrollView>
      <OwnChatBox id={broadcastId} chatters={chatters} readChatters={() => undefined} send={(id, message) => sendXChat(id, message)} />
    </View>
  )
}

/**
 * StreamHub's message box under a chat that has none of its own here: YouTube's on iPhone (sends
 * through the Data API as the connected account) and X's.
 */
function OwnChatBox({
  id: videoId,
  chatters,
  readChatters,
  prepare,
  send: sendMessage
}: {
  /** The stream (YouTube video, X broadcast). */
  id: string
  chatters: string[]
  readChatters(): void
  prepare?(id: string): Promise<unknown>
  send(id: string, message: string): Promise<ChatSendResult>
}): React.JSX.Element {
  const c = useColors()
  const [text, setText] = useState('')
  // @mentions: the @name at the cursor, and the people chatting who match it (read from the page
  // while one is being typed, every few seconds).
  const [caret, setCaret] = useState(0)
  const mention = mentionAt(text, caret)
  const typing = mention !== null
  useEffect(() => {
    if (!typing) return
    readChatters()
    const timer = setInterval(readChatters, 3000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typing])
  const matches = mention ? matchMentions(chatters, mention.query) : []
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined)
  const insertMention = (name: string): void => {
    if (!mention) return
    const before = `${text.slice(0, mention.start)}@${name} `
    setText(before + text.slice(caret).replace(/^\s+/, ''))
    setCaret(before.length)
    setSelection({ start: before.length, end: before.length })
  }
  const [error, setError] = useState<string | null>(null)
  // The chat's id is looked up now, so the first message goes out in one request.
  useEffect(() => void prepare?.(videoId), [videoId, prepare])
  const current = useRef(videoId)
  current.current = videoId
  /** Clears at once while the message goes out; it comes back with the reason if YouTube turns it down. */
  const send = (): void => {
    const message = text.trim()
    if (!message) return
    setText('')
    setError(null)
    sendMessage(videoId, message)
      .catch((e: Error) => ({ ok: false as const, error: e.message }))
      .then((res) => {
        if (res.ok || current.current !== videoId) return
        setError(res.error)
        setText((now) => (now.trim() ? now : message))
      })
  }
  return (
    <View style={[styles.box, { borderTopColor: c.separator, backgroundColor: c.bg }]}>
      {matches.length ? (
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mentions} accessibilityLabel="Mention someone">
          {matches.map((name) => (
            <Pressable key={name} onPress={() => insertMention(name)} accessibilityRole="button" style={({ pressed }) => [styles.mention, { backgroundColor: c.bg2, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ color: c.fg, fontSize: 14 }}>@{name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {error ? <Text style={{ color: c.fg3, fontSize: 12, paddingHorizontal: 4 }}>{error}</Text> : null}
      <View style={styles.boxRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          selection={selection}
          onSelectionChange={(e) => {
            setCaret(e.nativeEvent.selection.end)
            setSelection(undefined)
          }}
          placeholder="Chat…"
          placeholderTextColor={c.fg3}
          maxLength={200}
          multiline
          submitBehavior="submit"
          returnKeyType="send"
          onSubmitEditing={send}
          style={[styles.input, { color: c.fg, backgroundColor: c.bg2 }]}
        />
        <IconButton icon="send" label="Send" size={20} color={text.trim() ? c.accent : c.fg3} onPress={send} />
      </View>
    </View>
  )
}

const YOUTUBE_CHAT_READABLE = (hideInput: boolean): string => `(function () {
  var add = function () {
    if (!document.head) return setTimeout(add, 50);
    var m = document.createElement('meta'); m.name = 'viewport'; m.content = 'width=device-width, initial-scale=1';
    document.head.appendChild(m);
    var st = document.createElement('style'); st.textContent = 'html { font-size: 17px !important; } yt-live-chat-text-message-renderer #message, yt-live-chat-text-message-renderer #author-name { font-size: 15px !important; line-height: 1.35 !important; }${
      hideInput ? ' #input-panel, yt-live-chat-message-input-renderer { display: none !important; }' : ''
    }';
    document.head.appendChild(st);
  };
  add();
})(); true;`

const styles = StyleSheet.create({
  xList: { paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  xRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  xAvatar: { width: 22, height: 22, borderRadius: 11, marginTop: 1 },
  xNote: { textAlign: 'center', paddingVertical: 20, fontSize: 13 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  boxRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  mentions: { gap: 6, paddingHorizontal: 2, paddingBottom: 2 },
  mention: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  input: { flex: 1, minHeight: 36, maxHeight: 96, borderRadius: 18, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8, fontSize: 15 }
})
