import { Pressable, StyleSheet } from 'react-native'
import { MaterialIcons } from '@expo/vector-icons'
import { NativeCastButton } from '../../modules/streamhub-cast/src/StreamhubCastModule'
import { GoogleCast } from '../lib/cast'
import { connectAvailable, useConnect, useTvDiscovery } from '../lib/connect'
import { openCastPicker } from './CastPicker'
import { useColors } from './theme'

/**
 * Cast to a TV. On Android it opens StreamHub's cast picker (ui/CastPicker), which lists Apple TVs,
 * Rokus, LG and DLNA TVs (Connect SDK) and Chromecasts and Google TVs (Google Cast); once one is
 * picked the player sends its stream there (lib/cast.ts). It's lit while something is casting.
 * The old iPhone app used Apple's own AirPlay button.
 */
export function CastButton(): React.JSX.Element | null {
  if (connectAvailable || GoogleCast) return <PickerButton />
  if (!NativeCastButton) return null
  return <IosCastButton />
}

function PickerButton(): React.JSX.Element {
  const c = useColors()
  // Look for TVs while the button's on screen, so the list is ready when it's tapped.
  useTvDiscovery()
  const tvCasting = useConnect((s) => s.connection?.state === 'connected')
  const googleCasting = GoogleCast?.useCastDevice() != null
  const casting = tvCasting || googleCasting
  return (
    <Pressable onPress={openCastPicker} hitSlop={6} style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={casting ? 'Casting to a TV' : 'Cast to a TV'}>
      <MaterialIcons name={casting ? 'cast-connected' : 'cast'} size={24} color={casting ? c.accent : c.fg} />
    </Pressable>
  )
}

function IosCastButton(): React.JSX.Element {
  const c = useColors()
  const Native = NativeCastButton!
  return <Native style={styles.button} tint={c.fg} activeTint={c.accent} accessibilityLabel="Cast to a TV (AirPlay)" />
}

const styles = StyleSheet.create({
  button: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }
})
