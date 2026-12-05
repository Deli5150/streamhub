import type { ExpoConfig } from 'expo/config'
import desktop from '../package.json'

// YouTube sign-in uses Google OAuth clients from your Google Cloud project (see README → YouTube
// sign-in on mobile). The iOS client's reversed ID is the URL scheme Google sends you back on.
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? ''
const iosUrlScheme = iosClientId ? `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}` : ''

// Bundle IDs are unique across every Apple account. If Xcode says this one is taken when you sign
// with your own Apple ID, set STREAMHUB_IOS_BUNDLE_ID (e.g. com.yourname.streamhub) and build again.
const iosBundleId = process.env.STREAMHUB_IOS_BUNDLE_ID || 'app.streamhub'

// Android installs an update over the app only when its versionCode isn't lower. From 2.0.0 the last
// two digits order betas before their release: 2.0.1-beta.3 → 2000103, 2.0.1 → 2000199. (Up to
// 1.0.22 it was 1.2.3 → 10203, all lower than these.)
const [main, pre = ''] = desktop.version.split('-')
const [major, minor, patch] = main.split('.').map(Number)
const betaNumber = Number(pre.match(/(\d+)$/)?.[1] ?? 1)
const versionCode = (major * 10000 + minor * 100 + patch) * 100 + (pre ? Math.min(betaNumber, 98) : 99)

const config: ExpoConfig = {
  name: 'StreamHub',
  slug: 'streamhub',
  version: desktop.version,
  scheme: 'streamhub',
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#000000',
  ios: {
    bundleIdentifier: iosBundleId,
    // Your Apple team for signing (a free Apple ID's Personal Team works); kept in mobile/.env.
    ...(process.env.STREAMHUB_APPLE_TEAM_ID ? { appleTeamId: process.env.STREAMHUB_APPLE_TEAM_ID } : {}),
    supportsTablet: true,
    infoPlist: {
      // Live-status checks while the app is in the background (see src/lib/background.ts).
      UIBackgroundModes: ['audio', 'fetch', 'processing'],
      ITSAppUsesNonExemptEncryption: false,
      // The sideloading apps the update sheet offers to install with (src/ui/UpdateSheet.tsx).
      LSApplicationQueriesSchemes: ['altstore', 'sidestore', 'feather', 'flarestore']
    }
  },
  android: {
    package: 'app.streamhub',
    versionCode,
    adaptiveIcon: {
      backgroundColor: '#131a20',
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png'
    },
    predictiveBackGestureEnabled: false,
    permissions: ['POST_NOTIFICATIONS']
  },
  plugins: [
    // Lets a free Apple ID sign the app (see the plugin). Listed first because Expo applies
    // entitlement changes in reverse order, so this one runs after expo-notifications'.
    './plugins/withoutPushEntitlement',
    './plugins/withReleaseRunScheme',
    './plugins/withReleaseSigning',
    './plugins/withoutCodeShrinking',
    'expo-router',
    // The launch screen is only Big Picture's near-black (a blank image: no icon); the animated intro
    // (src/ui/BootIntro.tsx) starts on that frame.
    ['expo-splash-screen', { image: './assets/splash-blank.png', imageWidth: 1, backgroundColor: '#0b0b10' }],
    ['expo-video', { supportsBackgroundPlayback: true, supportsPictureInPicture: true }],
    'expo-background-task',
    ['expo-notifications', { color: '#2f81f7' }],
    'expo-web-browser',
    'expo-image',
    // Wallpapers come from the photo library; the camera and microphone are never used.
    ['expo-image-picker', { photosPermission: 'StreamHub uses the photos you pick as wallpapers.', cameraPermission: false, microphonePermission: false }],
    // Saving photos and videos from X posts (their ⋯ menu → Download) into the gallery.
    ['expo-media-library', { photosPermission: 'StreamHub saves the photos and videos you download to your library.', savePhotosPermission: 'StreamHub saves the photos and videos you download to your library.', isAccessMediaLocationEnabled: false, granularPermissions: ['photo', 'video'] }],
    'expo-screen-orientation',
    // The Nothing and Pixel themes' title fonts (Google Fonts, OFL).
    ['expo-font', { fonts: ['./assets/fonts/Doto-Bold.ttf', './assets/fonts/GoogleSansFlex-Bold.ttf'] }],
    '@preeternal/react-native-cookie-manager',
    // Chromecast / Google TV on Android (iPhone uses AirPlay).
    './plugins/withAndroidCast',
    // Full-screen video centered whichever way an Android phone is turned.
    './plugins/withCutoutEdges',
    // Settings → App Icon: the alternate icons in assets/app-icons (modules/app-icons).
    './plugins/withAppIcons',
    ...(iosUrlScheme ? [['@react-native-google-signin/google-signin', { iosUrlScheme }] as [string, unknown]] : [])
  ],
  experiments: { typedRoutes: true }
}

export default config
