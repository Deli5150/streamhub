import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

// Names a window's .desktop entry on X11, as Qt and GTK apps do: _KDE_NET_WM_DESKTOP_FILE (KDE) and
// _GTK_APPLICATION_ID (GNOME). The dock and task switcher go by it to show the app's icon and
// group its windows. Without it, KDE goes by the window's class, which it lowercases
// (app.streamhub.streamhub), so it finds no entry for the Flatpak (app.streamhub.StreamHub) and
// the dock button has no icon. Chromium sets neither, and Electron can't set window properties, so
// this speaks just enough of the X11 protocol to: connect, look up three atoms, set two properties.

const pad4 = (n: number): number => (4 - (n % 4)) % 4

/** The MIT-MAGIC-COOKIE-1 for `display` from the Xauthority file, if there is one. */
function cookie(display: string): Buffer | null {
  const file = process.env.XAUTHORITY || path.join(os.homedir(), '.Xauthority')
  let b: Buffer
  try {
    b = fs.readFileSync(file)
  } catch {
    return null
  }
  let fallback: Buffer | null = null
  let i = 0
  const field = (): Buffer => {
    const len = b.readUInt16BE(i)
    const v = b.subarray(i + 2, i + 2 + len)
    i += 2 + len
    return v
  }
  while (i + 2 <= b.length) {
    i += 2 // family
    field() // address
    const number = field().toString()
    const name = field().toString()
    const data = field()
    if (name !== 'MIT-MAGIC-COOKIE-1') continue
    if (number === display) return data
    fallback ??= data
  }
  return fallback
}

function connect(display: string): Promise<net.Socket> {
  const tryPath = (p: string): Promise<net.Socket> =>
    new Promise((resolve, reject) => {
      const s = net.createConnection(p)
      s.once('connect', () => resolve(s))
      s.once('error', reject)
    })
  const file = `/tmp/.X11-unix/X${display}`
  // The socket file, else the abstract socket of the same name (some X servers only have that one).
  return tryPath(file).catch(() => tryPath(`\0${file}`))
}

/** Reads exactly `n` bytes. */
function reader(s: net.Socket): (n: number) => Promise<Buffer> {
  let buf = Buffer.alloc(0)
  let want: { n: number; resolve: (b: Buffer) => void; reject: (e: Error) => void } | null = null
  const pump = (): void => {
    if (want && buf.length >= want.n) {
      const out = buf.subarray(0, want.n)
      buf = buf.subarray(want.n)
      const w = want
      want = null
      w.resolve(out)
    }
  }
  s.on('data', (d: Buffer) => {
    buf = Buffer.concat([buf, d])
    pump()
  })
  s.on('close', () => want?.reject(new Error('X server closed the connection')))
  return (n) =>
    new Promise((resolve, reject) => {
      want = { n, resolve, reject }
      pump()
    })
}

/** Sets the window's .desktop entry name (without ".desktop") on the X display in $DISPLAY. */
export async function setX11DesktopFile(windowId: number, desktopId: string): Promise<void> {
  const m = /^(?:unix)?:(\d+)(?:\.\d+)?$/.exec(process.env.DISPLAY ?? '')
  if (!m) return // no local X display
  const s = await connect(m[1])
  try {
    const read = reader(s)
    const auth = cookie(m[1])
    const name = Buffer.from(auth ? 'MIT-MAGIC-COOKIE-1' : '')
    const data = auth ?? Buffer.alloc(0)
    const setup = Buffer.alloc(12 + name.length + pad4(name.length) + data.length + pad4(data.length))
    setup.write('l', 0) // little-endian
    setup.writeUInt16LE(11, 2)
    setup.writeUInt16LE(0, 4)
    setup.writeUInt16LE(name.length, 6)
    setup.writeUInt16LE(data.length, 8)
    name.copy(setup, 12)
    data.copy(setup, 12 + name.length + pad4(name.length))
    s.write(setup)
    const head = await read(8)
    await read(head.readUInt16LE(6) * 4)
    if (head[0] !== 1) throw new Error('the X server refused the connection')

    const internAtom = (atom: string): Buffer => {
      const n = Buffer.from(atom)
      const r = Buffer.alloc(8 + n.length + pad4(n.length))
      r[0] = 16 // InternAtom
      r.writeUInt16LE(r.length / 4, 2)
      r.writeUInt16LE(n.length, 4)
      n.copy(r, 8)
      return r
    }
    const names = ['UTF8_STRING', '_KDE_NET_WM_DESKTOP_FILE', '_GTK_APPLICATION_ID']
    s.write(Buffer.concat(names.map(internAtom)))
    const atoms: number[] = []
    for (const _ of names) {
      const r = await read(32)
      if (r[0] !== 1) throw new Error(`X error ${r[1]} looking up an atom`)
      atoms.push(r.readUInt32LE(8))
    }
    const [utf8, ...props] = atoms
    const value = Buffer.from(desktopId)
    const change = (prop: number): Buffer => {
      const r = Buffer.alloc(24 + value.length + pad4(value.length))
      r[0] = 18 // ChangeProperty, mode Replace
      r.writeUInt16LE(r.length / 4, 2)
      r.writeUInt32LE(windowId, 4)
      r.writeUInt32LE(prop, 8)
      r.writeUInt32LE(utf8, 12)
      r[16] = 8 // format: bytes
      r.writeUInt32LE(value.length, 20)
      value.copy(r, 24)
      return r
    }
    // GetInputFocus last: its reply means the properties are set (or an error came first).
    const sync = Buffer.alloc(4)
    sync[0] = 43
    sync.writeUInt16LE(1, 2)
    s.write(Buffer.concat([...props.map(change), sync]))
    const r = await read(32)
    if (r[0] === 0) throw new Error(`X error ${r[1]} setting the window's desktop file`)
  } finally {
    s.destroy()
  }
}
