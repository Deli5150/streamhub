package expo.modules.streamhubconnect

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.connectsdk.core.MediaInfo
import com.connectsdk.device.ConnectableDevice
import com.connectsdk.device.ConnectableDeviceListener
import com.connectsdk.discovery.CapabilityFilter
import com.connectsdk.discovery.DiscoveryManager
import com.connectsdk.discovery.DiscoveryManagerListener
import com.connectsdk.service.DeviceService
import com.connectsdk.service.capability.MediaControl
import com.connectsdk.service.capability.MediaPlayer
import com.connectsdk.service.capability.listeners.ResponseListener
import com.connectsdk.service.command.ServiceCommandError
import com.connectsdk.service.sessions.LaunchSession
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** A video for the TV (lib/connect.ts). */
class PlayRequest : Record {
  @Field val url: String = ""
  @Field val contentType: String = "application/x-mpegurl"
  @Field val title: String? = null
  @Field val subtitle: String? = null
  @Field val thumbnail: String? = null
  @Field val live: Boolean = false
  /** Seconds to start at (videos, not live streams). */
  @Field val startAt: Double = 0.0
}

// Casting to the TVs Google Cast can't reach, through Connect SDK (vendored in com.connectsdk, see
// README.md): Apple TV and AirPlay TVs, Roku, LG webOS and Netcast TVs, and DLNA TVs (Samsung,
// Sony, Panasonic, Philips…). The phone finds them on the Wi-Fi, connects to one (pairing with a
// code shown on the TV the first time, for Apple TV and LG), and hands it the stream's link; the TV
// plays the stream itself. Chromecast and Google TV stay with react-native-google-cast.
class StreamhubConnectModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var manager: DiscoveryManager? = null
  private var device: ConnectableDevice? = null
  private var launchSession: LaunchSession? = null
  private var mediaControl: MediaControl? = null
  /** Whether the TV being connected to got as far as ready (Connect SDK reports a failed connection, or a wrong pairing code, as a disconnect). */
  private var ready = false

  override fun definition() = ModuleDefinition {
    Name("StreamhubConnect")

    // onDevices: the TVs found so far. onConnection: the TV being connected to, and how that's going.
    Events("onDevices", "onConnection")

    AsyncFunction("startDiscovery") {
      val m = ensureManager() ?: return@AsyncFunction false
      m.start()
      emitDevices()
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stopDiscovery") {
      manager?.stop()
    }.runOnQueue(Queues.MAIN)

    Function("getDevices") {
      deviceList()
    }

    // Connects to a TV found by discovery; progress arrives as onConnection events.
    AsyncFunction("connect") { id: String ->
      val m = ensureManager() ?: throw Exception("Casting isn't available")
      val target = m.allDevices.values.firstOrNull { it.id == id } ?: throw Exception("That TV is no longer on the network")
      if (device != null && device !== target) disconnectCurrent()
      device = target
      ready = target.isConnected
      target.addListener(deviceListener)
      emitConnection("connecting", target)
      if (target.isConnected) emitConnection("connected", target) else target.connect()
      true
    }.runOnQueue(Queues.MAIN)

    // The code the TV shows (Apple TV, LG) the first time it's connected to.
    Function("sendPairingCode") { code: String ->
      device?.sendPairingKey(code.trim())
    }

    // Stops whatever the TV plays and lets it go.
    AsyncFunction("disconnect") {
      disconnectCurrent()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("play") { req: PlayRequest, promise: Promise ->
      val target = device
      val player = target?.getCapability(MediaPlayer::class.java)
      if (target == null || player == null) {
        promise.reject("ERR_NOT_CONNECTED", "No TV is connected", null)
        return@AsyncFunction
      }
      val info = MediaInfo.Builder(req.url, req.contentType)
        .setTitle(req.title ?: "StreamHub")
        .setDescription(req.subtitle ?: "")
        .apply { req.thumbnail?.let { setIcon(it) } }
        .build()
      player.playMedia(info, false, object : MediaPlayer.LaunchListener {
        override fun onSuccess(result: MediaPlayer.MediaLaunchObject) {
          launchSession = result.launchSession
          mediaControl = result.mediaControl
          if (!req.live && req.startAt > 1) seekWhenLoaded((req.startAt * 1000).toLong(), 0)
          promise.resolve(true)
        }

        override fun onError(error: ServiceCommandError) {
          promise.reject("ERR_PLAY", describe(error, "The TV couldn't play this"), null)
        }
      })
    }.runOnQueue(Queues.MAIN)

    // Stops the video on the TV but stays connected.
    AsyncFunction("stop") {
      stopMedia()
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      disconnectCurrent()
      manager?.removeListener(discoveryListener)
      manager?.stop()
    }
  }

  private fun ensureManager(): DiscoveryManager? {
    manager?.let { return it }
    val context = appContext.reactContext?.applicationContext ?: return null
    DiscoveryManager.init(context)
    val m = DiscoveryManager.getInstance()
    // Apple TV and LG TVs ask for a code or a yes on the TV the first time.
    m.pairingLevel = DiscoveryManager.PairingLevel.ON
    // Only TVs that can play a video link (not, say, a DIAL-only Chromecast or a speaker).
    m.setCapabilityFilters(CapabilityFilter(MediaPlayer.Play_Video))
    m.addListener(discoveryListener)
    manager = m
    return m
  }

  private fun deviceList(): List<Bundle> =
    manager?.compatibleDevices?.values.orEmpty()
      .sortedBy { it.friendlyName?.lowercase() ?: "" }
      .map { describeDevice(it) }

  private fun describeDevice(d: ConnectableDevice): Bundle = Bundle().apply {
    putString("id", d.id)
    putString("name", d.friendlyName ?: d.modelName ?: d.ipAddress ?: "TV")
    putString("model", d.modelName)
    putString("ip", d.ipAddress)
    putStringArrayList("services", ArrayList(d.services.map { it.serviceName }))
  }

  private fun emitDevices() {
    sendEvent("onDevices", Bundle().apply { putParcelableArrayList("devices", ArrayList(deviceList())) })
  }

  private fun emitConnection(state: String, d: ConnectableDevice?, extra: Bundle.() -> Unit = {}) {
    sendEvent("onConnection", Bundle().apply {
      putString("state", state)
      if (d != null) putBundle("device", describeDevice(d))
      extra()
    })
  }

  private fun describe(error: ServiceCommandError?, fallback: String): String {
    val message = error?.message
    return if (message.isNullOrBlank()) fallback else message
  }

  /** Jumps to where the video was on the phone, once the TV has it loaded (it ignores a seek before). */
  private fun seekWhenLoaded(ms: Long, attempt: Int) {
    main.postDelayed({
      val control = mediaControl ?: return@postDelayed
      control.seek(ms, object : ResponseListener<Any> {
        override fun onSuccess(response: Any?) {}
        override fun onError(error: ServiceCommandError?) {
          if (attempt < 3) seekWhenLoaded(ms, attempt + 1)
        }
      })
    }, if (attempt == 0) 2500L else 2000L)
  }

  private fun stopMedia() {
    val player = device?.getCapability(MediaPlayer::class.java)
    val session = launchSession
    val ignore = object : ResponseListener<Any> {
      override fun onSuccess(response: Any?) {}
      override fun onError(error: ServiceCommandError?) {}
    }
    when {
      player != null && session != null -> player.closeMedia(session, ignore)
      mediaControl != null -> mediaControl?.stop(ignore)
    }
    launchSession = null
    mediaControl = null
  }

  private fun disconnectCurrent() {
    val d = device ?: return
    main.removeCallbacksAndMessages(null)
    stopMedia()
    d.removeListener(deviceListener)
    device = null
    try {
      d.disconnect()
    } catch (e: Exception) {
      // Already gone.
    }
    emitConnection("disconnected", d)
  }

  private val discoveryListener = object : DiscoveryManagerListener {
    override fun onDeviceAdded(manager: DiscoveryManager, device: ConnectableDevice) = emitDevices()
    override fun onDeviceUpdated(manager: DiscoveryManager, device: ConnectableDevice) = emitDevices()
    override fun onDeviceRemoved(manager: DiscoveryManager, device: ConnectableDevice) = emitDevices()
    override fun onDiscoveryFailed(manager: DiscoveryManager, error: ServiceCommandError?) = emitDevices()
  }

  private val deviceListener = object : ConnectableDeviceListener {
    override fun onDeviceReady(d: ConnectableDevice) {
      if (d !== device) return
      ready = true
      emitConnection("connected", d)
    }

    override fun onDeviceDisconnected(d: ConnectableDevice) {
      if (d !== device) return
      device = null
      launchSession = null
      mediaControl = null
      d.removeListener(this)
      emitConnection(if (ready) "disconnected" else "failed", d)
    }

    override fun onPairingRequired(d: ConnectableDevice, service: DeviceService, pairingType: DeviceService.PairingType) {
      if (d !== device) return
      emitConnection("pairing", d) {
        // A code shown on the TV to type in (Apple TV, some LG), or a prompt to accept on the TV.
        putString("pairing", if (pairingType == DeviceService.PairingType.FIRST_SCREEN) "confirm" else "code")
      }
    }

    override fun onCapabilityUpdated(d: ConnectableDevice, added: List<String>, removed: List<String>) {}

    override fun onConnectionFailed(d: ConnectableDevice, error: ServiceCommandError?) {
      if (d !== device) return
      device = null
      d.removeListener(this)
      emitConnection("failed", d) { putString("error", describe(error, "Couldn't connect to the TV")) }
    }
  }
}
