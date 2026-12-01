import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { GoogleCast, stopCasting } from '../lib/cast'
import { connectAvailable, deviceKind, tv, useConnect, useTvDiscovery } from '../lib/connect'
import { Icon, type IconName } from './Icon'
import { useColors, type Colors } from './theme'

// StreamHub's cast picker (Android), opened by the cast button and mounted once in the root layout.
// It lists every TV on the Wi-Fi: Apple TV, Roku, LG and DLNA TVs first (Connect SDK, lib/connect),
// then Chromecasts and Google TVs (Google Cast, the second way in). Apple TV and LG ask for a code
// shown on the TV, or a yes on the TV, the first time; that happens here too.

const usePicker = create<{ open: boolean }>(() => ({ open: false }))
export const openCastPicker = (): void => usePicker.setState({ open: true })
const close = (): void => usePicker.setState({ open: false })

export function CastSheet(): React.JSX.Element | null {
  const open = usePicker((s) => s.open)
  const pairing = useConnect((s) => s.connection?.state === 'pairing')
  if (!connectAvailable && !GoogleCast) return null
  // A pairing request opens it even when it was closed while connecting.
  const visible = open || pairing
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      {visible ? <Picker /> : null}
    </Modal>
  )
}

function Picker(): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { devices, connection, error } = useConnect()
  const google = useGoogleCast()
  useTvDiscovery()

  // Close once the TV is connected: the player takes it from there.
  const state = connection?.state
  const was = useRef(state)
  useEffect(() => {
    if (was.current && was.current !== 'connected' && state === 'connected') close()
    was.current = state
  }, [state])

  const connectedName = connection?.state === 'connected' ? connection.device.name : google.connected
  const busyId = connection && connection.state !== 'connected' ? connection.device.id : null

  return (
    <>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: insets.bottom + 8 }]}>
        <Text style={[styles.title, { color: c.fg, borderBottomColor: c.separator }]}>Cast to a TV</Text>
        {connection?.state === 'pairing' ? (
          <PairingPrompt c={c} name={connection.device.name} kind={connection.pairing ?? 'code'} />
        ) : (
          <ScrollView bounces={false}>
            {connectedName ? (
              <View style={[styles.connected, { backgroundColor: c.bg2 }]}>
                <Icon name="tv-outline" size={20} color={c.accent} />
                <Text style={{ color: c.fg, flex: 1, fontSize: 15 }} numberOfLines={1}>
                  Casting to {connectedName}
                </Text>
                <Pressable
                  onPress={() => {
                    stopCasting()
                    close()
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={{ color: c.danger, fontWeight: '600' }}>Stop casting</Text>
                </Pressable>
              </View>
            ) : null}
            {error ? <Text style={[styles.error, { color: c.danger }]}>{error}</Text> : null}

            {connectAvailable ? (
              <>
                <Text style={[styles.section, { color: c.fg3 }]}>APPLE TV, ROKU, LG AND SMART TVS</Text>
                {devices.map((d) => (
                  <Row
                    key={d.id}
                    c={c}
                    icon={d.services.includes('AirPlay') ? 'logo-apple' : 'tv-outline'}
                    label={d.name}
                    sublabel={deviceKind(d)}
                    busy={busyId === d.id}
                    active={connection?.state === 'connected' && connection.device.id === d.id}
                    onPress={() => {
                      google.end()
                      tv.connect(d.id)
                    }}
                  />
                ))}
                {devices.length === 0 ? <Searching c={c} /> : null}
              </>
            ) : null}

            {GoogleCast ? (
              <>
                <Text style={[styles.section, { color: c.fg3 }]}>CHROMECAST AND GOOGLE TV</Text>
                {google.devices.map((d) => (
                  <Row
                    key={d.deviceId}
                    c={c}
                    icon="tv-outline"
                    label={d.friendlyName}
                    sublabel={d.modelName || 'Google Cast'}
                    active={google.connected === d.friendlyName}
                    onPress={() => {
                      if (useConnect.getState().connection) tv.disconnect()
                      void GoogleCast!.default.getSessionManager().startSession(d.deviceId).catch(() => undefined)
                      close()
                    }}
                  />
                ))}
                <Row
                  c={c}
                  icon="search-outline"
                  label={google.devices.length ? 'More Google Cast options' : 'Find a Chromecast or Google TV'}
                  sublabel="Google’s own cast picker"
                  onPress={() => {
                    if (useConnect.getState().connection) tv.disconnect()
                    close()
                    setTimeout(() => void GoogleCast!.CastContext.showCastDialog().catch(() => undefined), 250)
                  }}
                />
              </>
            ) : null}
            <Text style={[styles.footnote, { color: c.fg3 }]}>
              The phone and the TV need to be on the same Wi-Fi. YouTube videos can’t be cast from StreamHub; they open in the YouTube app instead.
            </Text>
          </ScrollView>
        )}
        <Pressable onPress={connection?.state === 'pairing' ? tv.disconnect : close} style={[styles.cancel, { backgroundColor: c.bg2 }]} accessibilityRole="button">
          <Text style={{ color: c.fg, fontWeight: '600', fontSize: 16 }}>{connection?.state === 'pairing' ? 'Cancel' : 'Close'}</Text>
        </Pressable>
      </View>
    </>
  )
}

/** Chromecasts and Google TVs found by Google's Cast framework, and the one cast to, if any. */
function useGoogleCast(): { devices: { deviceId: string; friendlyName: string; modelName: string }[]; connected: string | null; end(): void } {
  const devices = GoogleCast?.useDevices() ?? []
  const device = GoogleCast?.useCastDevice() ?? null
  useEffect(() => {
    if (!GoogleCast) return
    const discovery = GoogleCast.default.getDiscoveryManager()
    void discovery.startDiscovery().catch(() => undefined)
    return () => void discovery.stopDiscovery().catch(() => undefined)
  }, [])
  return {
    devices: devices.filter((d) => d.capabilities?.includes('VideoOut') ?? true),
    connected: device?.friendlyName ?? null,
    end: () => {
      if (device) void GoogleCast?.default.getSessionManager().endCurrentSession(true)
    }
  }
}

function PairingPrompt({ c, name, kind }: { c: Colors; name: string; kind: 'code' | 'confirm' }): React.JSX.Element {
  const [code, setCode] = useState('')
  if (kind === 'confirm') {
    return (
      <View style={styles.pairing}>
        <Icon name="tv-outline" size={34} color={c.accent} />
        <Text style={[styles.pairingTitle, { color: c.fg }]}>Allow StreamHub on {name}</Text>
        <Text style={{ color: c.fg2, textAlign: 'center' }}>Your TV is asking whether to let this phone connect. Choose Allow (or Accept) on the TV with its remote.</Text>
        <ActivityIndicator color={c.fg2} />
      </View>
    )
  }
  const send = (): void => {
    if (code.trim()) tv.sendCode(code)
  }
  return (
    <View style={styles.pairing}>
      <Icon name="keypad-outline" size={34} color={c.accent} />
      <Text style={[styles.pairingTitle, { color: c.fg }]}>Enter the code on {name}</Text>
      <Text style={{ color: c.fg2, textAlign: 'center' }}>Your TV is showing a code. Type it here to pair; you only need to do this once.</Text>
      <TextInput
        value={code}
        onChangeText={setCode}
        onSubmitEditing={send}
        autoFocus
        keyboardType="number-pad"
        maxLength={8}
        placeholder="Code"
        placeholderTextColor={c.fg3}
        style={[styles.code, { color: c.fg, backgroundColor: c.bg2 }]}
        accessibilityLabel="Code shown on the TV"
      />
      <Pressable onPress={send} disabled={!code.trim()} style={[styles.pair, { backgroundColor: c.accent }, !code.trim() && { opacity: 0.4 }]} accessibilityRole="button">
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Pair</Text>
      </Pressable>
    </View>
  )
}

function Searching({ c }: { c: Colors }): React.JSX.Element {
  return (
    <View style={styles.searching}>
      <ActivityIndicator color={c.fg3} />
      <Text style={{ color: c.fg3, flex: 1 }}>Looking for TVs on your Wi-Fi…</Text>
    </View>
  )
}

function Row({
  c,
  icon,
  label,
  sublabel,
  busy,
  active,
  onPress
}: {
  c: Colors
  icon: IconName
  label: string
  sublabel?: string
  busy?: boolean
  active?: boolean
  onPress(): void
}): React.JSX.Element {
  return (
    <Pressable onPress={onPress} disabled={busy || active} style={({ pressed }) => [styles.item, pressed && { backgroundColor: c.bg2 }]} accessibilityRole="button">
      <Icon name={icon} size={22} color={active ? c.accent : c.fg2} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: active ? c.accent : c.fg, fontSize: 16 }} numberOfLines={1}>
          {label}
        </Text>
        {sublabel ? <Text style={{ color: c.fg3, fontSize: 12 }}>{busy ? 'Connecting…' : sublabel}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={c.fg2} /> : active ? <Icon name="checkmark" size={20} color={c.accent} /> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0008' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '80%', paddingTop: 6 },
  title: { fontSize: 16, fontWeight: '700', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, textAlign: 'center' },
  section: { fontSize: 12, fontWeight: '700', paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4, letterSpacing: 0.5 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 12 },
  connected: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12 },
  error: { paddingHorizontal: 20, paddingTop: 10, fontSize: 13 },
  searching: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  footnote: { fontSize: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 },
  pairing: { alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingVertical: 20 },
  pairingTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  code: { width: 180, height: 52, borderRadius: 12, fontSize: 24, fontWeight: '700', textAlign: 'center', letterSpacing: 6 },
  pair: { width: 180, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cancel: { marginHorizontal: 12, marginTop: 8, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }
})
