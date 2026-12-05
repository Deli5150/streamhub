import { app, dialog, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Where saved photos and videos may come from (X's media hosts). */
const ALLOWED = /^https:\/\/(pbs|video)\.twimg\.com\//

/**
 * Saves a photo or video: asks where (the Downloads folder first), then writes it there. False when
 * the save was cancelled.
 */
export async function downloadMedia(win: BrowserWindow | null, url: string, filename: string): Promise<boolean> {
  if (!ALLOWED.test(url)) throw new Error('Only photos and videos from X can be saved')
  const safeName = filename.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120) || 'download'
  const options = { defaultPath: path.join(app.getPath('downloads'), safeName) }
  const choice = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return false
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`)
  await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), fs.createWriteStream(choice.filePath))
  return true
}
