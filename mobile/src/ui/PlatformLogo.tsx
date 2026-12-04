import Svg, { Path } from 'react-native-svg'
import { Ionicons } from '@expo/vector-icons'
import type { Platform } from '@shared/types'

/** Kick's and Rumble's logomarks (Ionicons has Twitch, YouTube and X; the paths match the desktop's). */
const PATHS: Partial<Record<Platform, string>> = {
  kick: 'M1.333 0h8v5.333H12V2.667h2.667V0h8v8h-2.667v2.667h-2.666v2.666h2.666V16H20v2.667h2.667V24h-8v-2.667H12v-2.666H9.333V24h-8z',
  rumble:
    'M14.4528 13.5458c.8064-.6542.9297-1.8381.2756-2.6445a1.8802 1.8802 0 0 0-.2756-.2756 21.2127 21.2127 0 0 0-4.3121-2.776c-1.066-.51-2.256.2-2.4261 1.414a23.5226 23.5226 0 0 0-.14 5.5021c.116 1.23 1.292 1.964 2.372 1.492a19.6285 19.6285 0 0 0 4.5062-2.704v-.008zm6.9322-5.4002c2.0335 2.228 2.0396 5.637.014 7.8723A26.1487 26.1487 0 0 1 8.2946 23.846c-2.6848.6713-5.4168-.914-6.1662-3.5781-1.524-5.2002-1.3-11.0803.17-16.3045.772-2.744 3.3521-4.4661 6.0102-3.832 4.9242 1.174 9.5443 4.196 13.0764 8.0121v.002z'
}

const IONICON = { twitch: 'logo-twitch', youtube: 'logo-youtube', x: 'logo-x' } as const

/** A platform's logo, one color. */
export function PlatformLogo({ platform, size = 18, color }: { platform: Platform; size?: number; color: string }): React.JSX.Element {
  const path = PATHS[platform]
  if (path) {
    // Kick's blocky mark looks bigger than the others at the same size.
    const s = platform === 'kick' ? size * 0.82 : size
    return (
      <Svg width={s} height={s} viewBox="0 0 24 24">
        <Path d={path} fill={color} />
      </Svg>
    )
  }
  return <Ionicons name={IONICON[platform as keyof typeof IONICON]} size={size} color={color} />
}
