import { app, nativeImage, type BrowserWindow } from 'electron'
import path from 'node:path'
import { appIconFor } from '@shared/appIcons'
import { getSettings, onSettingsChange } from './settings'

// The dock icon (macOS) and window/taskbar icon (Windows, Linux) follow Customization → App Icon,
// and a holiday's icon while it lasts. Checked hourly, so holidays start and end by themselves.

const DIR = path.join(__dirname, '../../resources/app-icons')
const DEFAULT = path.join(__dirname, '../../resources/icon.png')
let shown = ''

/**
 * The default icon for a window (Windows, Linux). Linux: at most 256 px, since on X11 the window
 * carries its icon itself and the full 1024 px one doesn't fit, which left it with no icon at all.
 */
const defaultWindowIcon = (): Electron.NativeImage => {
  const icon = nativeImage.createFromPath(DEFAULT)
  return process.platform === 'linux' ? icon.resize({ width: 256, height: 256, quality: 'best' }) : icon
}

/** A colour or holiday icon for a window, or the default one if it can't be read (an empty icon shows nothing). */
function windowIcon(id: string): Electron.NativeImage {
  const icon = id === 'default' ? defaultWindowIcon() : nativeImage.createFromPath(path.join(DIR, 'win', `${id}.png`))
  if (icon.isEmpty()) console.warn(`[app icon] ${id} couldn't be read; using the default`)
  return icon.isEmpty() ? defaultWindowIcon() : icon
}

function apply(getWindow: () => BrowserWindow | null): void {
  const id = appIconFor(getSettings())
  if (id === shown) return
  shown = id
  const isDefault = id === 'default'
  if (process.platform === 'darwin') app.dock?.setIcon(nativeImage.createFromPath(isDefault ? DEFAULT : path.join(DIR, 'mac', `${id}.png`)))
  else getWindow()?.setIcon(windowIcon(id))
}

export function startAppIcon(getWindow: () => BrowserWindow | null): void {
  apply(getWindow)
  onSettingsChange((next, prev) => {
    if (next.appIcon !== prev.appIcon || next.holidayIcons !== prev.holidayIcons) apply(getWindow)
  })
  setInterval(() => apply(getWindow), 60 * 60_000)
}

/** A new window starts with the default icon (Windows, Linux): give it the current one. */
export function iconForNewWindow(win: BrowserWindow): void {
  if (process.platform === 'darwin' || shown === '' || shown === 'default') return
  win.setIcon(windowIcon(shown))
}
