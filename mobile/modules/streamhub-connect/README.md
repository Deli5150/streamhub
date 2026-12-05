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
- **AirPlay:** videos no longer go through AirPlay 1's `/play`, which Apple TVs on tvOS 26 and
  later accept but then leave on a black loading screen. `service/airplay/ap2` plays them the way
  current tvOS expects, after pyatv's fix ([postlund/pyatv#2846](https://github.com/postlund/pyatv/pull/2846)):
  HomeKit pairing (pair-setup with the code the TV shows, pair-verify on each connection), an
  encrypted control connection, an NTP timing responder, the event channel, a `/feedback` ping
  every 2 seconds, and the video added to the AirPlay 2 play queue (`insertPlayQueueItem`, then
  `setRate`). The pairing is kept in the service config (`hapCredentials`). ChaCha20-Poly1305 is
  written out in Java because Android's own needs Android 9. No seek command is known for the play
  queue, so videos start from the beginning. Tested against an Apple TV 4K on tvOS 27.2.1.
- **SSDP:** discovery threads no longer throw when discovery stops under them.
