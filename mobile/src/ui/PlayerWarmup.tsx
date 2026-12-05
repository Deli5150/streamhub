import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { embedUrl } from '@shared/urls'
import { useApp } from '../lib/hub'
import { DESKTOP_UA } from '../lib/reader'

/**
 * The first stream after StreamHub opened took twice as long to start as the next ones (about 6
 * seconds against 3, on Twitch): the web engine starting up and the player's scripts being fetched
 * and compiled the first time. So a few seconds after launch, the Twitch and Kick player pages load
 * once out of sight, then the web view stays on a blank page, keeping the engine running.
 */
const WARM_DELAY_MS = 2500
const WARM_HOLD_MS = 5000

export function PlayerWarmup(): React.JSX.Element | null {
  const channels = useApp((s) => s.app?.channels)
  const [step, setStep] = useState(-1)
  const [urls, setUrls] = useState<string[]>([])
  const picked = useRef(false)

  // Once, when the follows are known: one followed channel per platform (Twitch before Kick).
  useEffect(() => {
    if (!channels || picked.current) return
    picked.current = true
    const pick = (platform: 'twitch' | 'kick'): string | null => {
      const ch = channels.find((c) => c.platform === platform)
      // Nothing followed yet (a new install): Twitch's own channel stands in.
      const stand = platform === 'twitch' && !channels.length ? { key: 'twitch:twitch', platform, id: 'twitch', displayName: 'Twitch' } : null
      const target = ch ?? stand
      if (!target) return null
      const url = embedUrl(target)
      // Silent and paused: only the player's code is wanted, not the video.
      return url ? url.replace('autoplay=true', 'autoplay=false') + '&muted=true' : null
    }
    const list = [pick('twitch'), pick('kick')].filter((u): u is string => Boolean(u))
    setUrls(list)
    setTimeout(() => setStep(0), WARM_DELAY_MS)
  }, [channels])

  if (step < 0) return null
  const url = urls[step]
  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        key={url ?? 'blank'}
        source={url ? { uri: url } : { html: '<html></html>' }}
        userAgent={url?.includes('twitch.tv') ? DESKTOP_UA : undefined}
        style={styles.page}
        mediaPlaybackRequiresUserAction
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        domStorageEnabled
        onLoadEnd={() => {
          if (url) setTimeout(() => setStep((s) => s + 1), WARM_HOLD_MS)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  host: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', left: -10, top: -10 },
  page: { width: 320, height: 180 }
})
