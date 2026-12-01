import { useState } from 'react'
import { KeyboardAvoidingView, Platform as OS, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, ToastAndroid, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import Constants from 'expo-constants'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { router, useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { feedbackUrl, feedbackWhere, type FeedbackKind } from '@shared/feedback'
import { recentLog } from '../lib/log'
import { Button, useModalTop } from '../ui/components'
import { Icon, type IconName } from '../ui/Icon'
import { useColors, type Colors } from '../ui/theme'

/**
 * Send feedback (the desktop's Feedback dialog, laid out like Delta Notes'): one place to report a
 * bug or request a feature, written here and finished on GitHub, where the issue form opens with
 * everything filled in. A link can't carry a picture, so an attached image is copied instead, ready
 * to paste into the form. The form opens in the in-app browser: handed to the system, github.com
 * links open the GitHub app, whose new-issue screen keeps only the title (#22). On Android the in-app
 * browser is named outright (see openInBrowser), so the GitHub app can't take the link over.
 */
export default function FeedbackScreen(): React.JSX.Element {
  const c = useColors()
  const modalTop = useModalTop()
  const params = useLocalSearchParams<{ kind?: string }>()
  const [kind, setKind] = useState<FeedbackKind>(params.kind === 'feature' ? 'feature' : 'bug')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [withLog, setWithLog] = useState(true)
  const [image, setImage] = useState<{ uri: string; base64: string } | null>(null)
  const version = Constants.expoConfig?.version ?? ''
  const where = feedbackWhere(kind, OS.OS)
  const ready = title.trim().length > 0 && text.trim().length > 0

  const pickImage = async (): Promise<void> => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', base64: true, quality: 0.85 }).catch(() => null)
    const a = result && !result.canceled ? result.assets[0] : null
    if (a?.base64) setImage({ uri: a.uri, base64: a.base64 })
  }

  const send = async (): Promise<void> => {
    const url = feedbackUrl({ kind, title, text, where, version, log: kind === 'bug' && withLog ? recentLog() : undefined })
    // The clipboard holds one thing: the image when there is one (the description reaches the form
    // itself), otherwise the description, in case it's missing there.
    if (image) await Clipboard.setImageAsync(image.base64).catch(() => undefined)
    else await Clipboard.setStringAsync(text.trim()).catch(() => undefined)
    router.back()
    if (image && OS.OS === 'android') ToastAndroid.show('Your image is copied: paste it into the description on GitHub', ToastAndroid.LONG)
    void openInBrowser(url)
  }

  const field = [styles.field, { color: c.fg, backgroundColor: c.bg2, borderColor: c.separator }]
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={OS.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.bar, { borderBottomColor: c.separator }, modalTop]}>
        <Button title="Cancel" variant="plain" onPress={() => router.back()} />
        <Text style={{ color: c.fg, fontWeight: '700', fontSize: 17, flex: 1, textAlign: 'center' }}>Feedback</Text>
        <Button title="Continue" variant="plain" disabled={!ready} onPress={() => void send()} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Icon name="chatbubbles-outline" size={34} color={c.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.fg, fontSize: 20, fontWeight: '700' }}>Send Feedback</Text>
            <Text style={{ color: c.fg3, fontSize: 13, lineHeight: 18 }}>
              Report a bug or request a feature. It opens on GitHub with everything filled in; check it over and submit it there (you’ll need a free GitHub account).
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <KindButton c={c} icon="bug-outline" label="Report a Bug" active={kind === 'bug'} onPress={() => setKind('bug')} />
          <KindButton c={c} icon="bulb-outline" label="Request a Feature" active={kind === 'feature'} onPress={() => setKind('feature')} />
        </View>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder={kind === 'bug' ? 'What went wrong, in a few words' : 'Your idea, in a few words'}
          placeholderTextColor={c.fg3}
          maxLength={120}
          returnKeyType="next"
          style={field}
        />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={kind === 'bug' ? 'What did you do, what did you expect, and what happened instead?' : 'What should StreamHub do, and how would it help?'}
          placeholderTextColor={c.fg3}
          multiline
          textAlignVertical="top"
          style={[field, { minHeight: 150 }]}
        />

        {image ? (
          <View style={[styles.attachment, { backgroundColor: c.bg2, borderColor: c.separator }]}>
            <Image source={{ uri: image.uri }} style={styles.thumb} contentFit="cover" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.fg, fontWeight: '600', fontSize: 15 }}>Image attached</Text>
              <Text style={{ color: c.fg3, fontSize: 12, lineHeight: 16 }}>
                It’s copied when GitHub opens: long-press the description there and paste. Or tap “Paste, drop, or click to add files” under it and pick it.
              </Text>
            </View>
            <Pressable onPress={() => setImage(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove the image">
              <Icon name="close" size={20} color={c.fg2} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => void pickImage()}
            style={({ pressed }) => [styles.attachment, { backgroundColor: c.bg2, borderColor: c.separator }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <Icon name="image-outline" size={22} color={c.accent} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.fg, fontWeight: '600', fontSize: 15 }}>Attach an image</Text>
              <Text style={{ color: c.fg3, fontSize: 12 }}>A screenshot of the problem, or a sketch of your idea</Text>
            </View>
          </Pressable>
        )}

        {kind === 'bug' ? (
          <View style={styles.logRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.fg, fontWeight: '600', fontSize: 15 }}>Include the recent app log</Text>
              <Text style={{ color: c.fg3, fontSize: 12, lineHeight: 16 }}>
                Helps track the problem down. Sign-in tokens, emails and the like are taken out, and you can read it on GitHub before sending.
              </Text>
            </View>
            <Switch value={withLog} onValueChange={setWithLog} accessibilityLabel="Include the recent app log" />
          </View>
        ) : null}
        <Text style={{ color: c.fg3, fontSize: 12 }}>
          StreamHub {version} · {where.join(', ')}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function KindButton({ c, icon, label, active, onPress }: { c: Colors; icon: IconName; label: string; active: boolean; onPress(): void }): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.kind, { backgroundColor: active ? c.accent : c.bg2, borderColor: active ? c.accent : c.separator }]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Icon name={icon} size={22} color={active ? '#fff' : c.fg2} />
      <Text style={{ color: active ? '#fff' : c.fg, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  )
}

/**
 * Android: a link opened in a custom tab without naming the browser goes through the system, which
 * hands github.com to the GitHub app when it's installed (it claims GitHub's links), and the app's
 * new-issue screen drops the description and the other fields (#22). Naming the browser that shows
 * the tab keeps the link in it.
 */
async function openInBrowser(url: string): Promise<void> {
  const options: WebBrowser.WebBrowserOpenOptions = { showTitle: true, enableBarCollapsing: true }
  if (OS.OS === 'android') {
    const browsers = await WebBrowser.getCustomTabsSupportingBrowsersAsync().catch(() => null)
    const browser = browsers ? (browsers.preferredBrowserPackage ?? browsers.defaultBrowserPackage ?? browsers.browserPackages[0]) : undefined
    if (browser) options.browserPackage = browser
  }
  await WebBrowser.openBrowserAsync(url, options)
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 },
  kind: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 14, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  field: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }
})
