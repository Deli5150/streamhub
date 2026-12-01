import { useEffect } from 'react'
import { create } from 'zustand'
import Connect, { type ConnectDevice, type ConnectionEvent } from '../../modules/streamhub-connect/src/StreamhubConnectModule'

// Casting through Connect SDK (modules/streamhub-connect), Android's main way to reach a TV: Apple TV
// and AirPlay TVs, Roku, LG, and DLNA TVs (Samsung, Sony and others). The cast picker (ui/CastPicker)
// lists what's found on the Wi-Fi; once one is connected, the player sends its stream there
// (useCastPlayback in lib/cast.ts). Google Cast (Chromecast, Google TV) stays as the second way in.

export { type ConnectDevice }

export const connectAvailable = Connect != null

export interface TvConnection {
  device: ConnectDevice
  state: 'connecting' | 'pairing' | 'connected'
  pairing?: 'code' | 'confirm'
}

interface ConnectState {
  devices: ConnectDevice[]
  connection: TvConnection | null
  /** Why the last connection didn't work, until the next try. */
  error: string | null
}

export const useConnect = create<ConnectState>(() => ({ devices: [], connection: null, error: null }))

/** Set once a pairing code is typed in, so a failure after it is read as a wrong code. */
let codeSent = false

function onConnection(e: ConnectionEvent): void {
  if (e.state === 'connected' || e.state === 'disconnected') codeSent = false
  const device = e.device
  switch (e.state) {
    case 'connecting':
    case 'connected':
      if (device) useConnect.setState({ connection: { device, state: e.state }, error: null })
      break
    case 'pairing':
      if (device) useConnect.setState({ connection: { device, state: 'pairing', pairing: e.pairing ?? 'code' }, error: null })
      break
    case 'failed': {
      const name = device?.name ?? 'the TV'
      // Connect SDK's own messages are Java exceptions; say what to do instead.
      const error = codeSent
        ? `That code didn’t work. Pick ${name} again to get a new code.`
        : e.error && !/exception|error:|java\./i.test(e.error)
          ? e.error
          : `Couldn’t connect to ${name}. Make sure it’s on and on the same Wi-Fi as this phone.`
      codeSent = false
      useConnect.setState({ connection: null, error })
      break
    }
    case 'disconnected':
      useConnect.setState((s) => (s.connection && device && s.connection.device.id !== device.id ? s : { connection: null }))
      break
  }
}

if (Connect) {
  Connect.addListener('onDevices', (e) => useConnect.setState({ devices: e.devices }))
  Connect.addListener('onConnection', onConnection)
}

/** What kind of TV this is, for the picker. */
export function deviceKind(d: ConnectDevice): string {
  const s = d.services
  if (s.includes('AirPlay')) return /apple ?tv/i.test(d.model ?? '') || /apple ?tv/i.test(d.name) ? 'Apple TV' : 'AirPlay'
  if (s.includes('Roku')) return 'Roku'
  if (s.includes('webOS TV') || s.includes('Netcast TV')) return 'LG TV'
  if (s.includes('DLNA')) return 'Smart TV (DLNA)'
  return s[0] ?? 'TV'
}

let watchers = 0
let stopTimer: ReturnType<typeof setTimeout> | undefined

/** Looks for TVs on the Wi-Fi while a cast button is on screen. */
export function useTvDiscovery(): void {
  useEffect(() => {
    if (!Connect) return
    clearTimeout(stopTimer)
    if (watchers++ === 0) void Connect.startDiscovery().catch(() => undefined)
    return () => {
      if (--watchers > 0) return
      // A moment's grace, so moving between screens doesn't restart the search.
      stopTimer = setTimeout(() => {
        if (watchers === 0) void Connect?.stopDiscovery().catch(() => undefined)
      }, 15_000)
    }
  }, [])
}

export const tv = {
  connect(id: string): void {
    if (!Connect) return
    codeSent = false
    useConnect.setState({ error: null })
    Connect.connect(id).catch((e: unknown) => useConnect.setState({ connection: null, error: (e as Error).message }))
  },
  sendCode(code: string): void {
    codeSent = true
    Connect?.sendPairingCode(code)
    useConnect.setState((s) => (s.connection ? { connection: { ...s.connection, state: 'connecting', pairing: undefined } } : s))
  },
  disconnect(): void {
    useConnect.setState({ connection: null })
    void Connect?.disconnect().catch(() => undefined)
  },
  clearError(): void {
    useConnect.setState({ error: null })
  }
}

export const connectNative = Connect
