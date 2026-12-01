import { NativeModule, requireOptionalNativeModule } from 'expo'

// Android-only (see android/…/StreamhubConnectModule.kt, Connect SDK); null elsewhere.

export interface ConnectDevice {
  id: string
  name: string
  model?: string | null
  ip?: string | null
  /** How the phone reaches it: "AirPlay", "DLNA", "Roku", "webOS TV", "Netcast TV", "DIAL". */
  services: string[]
}

export interface ConnectionEvent {
  state: 'connecting' | 'pairing' | 'connected' | 'disconnected' | 'failed'
  device?: ConnectDevice
  /** While pairing: a code shown on the TV to type in, or a prompt to accept on the TV. */
  pairing?: 'code' | 'confirm'
  error?: string
}

export interface PlayRequest {
  url: string
  contentType: string
  title?: string
  subtitle?: string
  thumbnail?: string
  live: boolean
  startAt: number
}

type Events = {
  onDevices(e: { devices: ConnectDevice[] }): void
  onConnection(e: ConnectionEvent): void
}

declare class StreamhubConnectModule extends NativeModule<Events> {
  startDiscovery(): Promise<boolean>
  stopDiscovery(): Promise<void>
  getDevices(): ConnectDevice[]
  connect(id: string): Promise<boolean>
  sendPairingCode(code: string): void
  disconnect(): Promise<void>
  play(req: PlayRequest): Promise<boolean>
  stop(): Promise<void>
}

export default requireOptionalNativeModule<StreamhubConnectModule>('StreamhubConnect')
