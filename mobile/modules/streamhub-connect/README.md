# streamhub-connect

Android casting to the TVs Google Cast can't reach: Apple TV and AirPlay TVs, Roku, LG (webOS and
Netcast) and DLNA TVs. Used by `src/lib/connect.ts` and the cast picker (`src/ui/CastPicker.tsx`);
Chromecast and Google TV stay with `react-native-google-cast`.

## Connect SDK

`android/src/main/java/com/connectsdk` is a copy of [Connect SDK](https://github.com/ConnectSDK/Connect-SDK-Android)
(Apache 2.0, see `android/CONNECT-SDK-LICENSE`): the core at
[Connect-SDK-Android-Core@2f7ebbc](https://github.com/ConnectSDK/Connect-SDK-Android-Core/tree/2f7ebbc7eb909321ff41b2c6bcdf6b0881427579)
plus `DefaultPlatform.java` from the main repo. Connect SDK isn't published anywhere current (the
last Maven release is from 2015 and JitPack's builds fail), so it's built here as source.

Changes from upstream (each marked `StreamHub:` in the code):

- **Left out:** LG screen mirroring and remote camera (`service/webos/lgcast`, their capabilities,
  and their 16 MB of GStreamer native libraries), the Google Cast service (an old Cast framework
  that would clash with react-native-google-cast's) and Fire TV (Amazon's retired Fling library).
  `DefaultPlatform` registers only webOS, Netcast, DLNA, DIAL, Roku and AirPlay.
- **Apache HTTP:** the unused `HttpGet`/`HttpPost` helpers are gone and `Util`'s IP checks no
  longer use `InetAddressUtils`, so the app doesn't need Android's legacy Apache library.
- **AirPlay:** requests carry `X-Apple-Session-ID` and the `MediaControl/1.0` user agent Apple TVs
  expect; a `/play` answered with 500 is retried (up to 3 times) after the whole reply is read (the
  original misread the next reply); a dropped connection no longer crashes the app; pairing gives
  a minute (not 20 seconds) to type the code shown on the TV.
- **SSDP:** discovery threads no longer throw when discovery stops under them.
