import { create } from 'zustand'
import { useUi } from '../store'

// One volume for every player, whatever the platform: the level last set anywhere (a stream's own
// player, the Multi-View mixer) is where the next stream starts. Kept here so moving a slider is
// instant, and saved in settings a moment after it stops moving (dragging reports many levels).

/** 0–100 */
export const useVolume = create<{ pct: number }>(() => ({ pct: 100 }))

let saved: number | undefined
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Sets the shared volume (0–100). */
export function setVolume(pct: number): void {
  const p = Math.round(Math.max(0, Math.min(100, pct)))
  if (useVolume.getState().pct === p) return
  useVolume.setState({ pct: p })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saved = p
    void window.api.updateSettings({ volume: p })
  }, 400)
}

// The saved level, at start-up and when another window (e.g. picture in picture) changes it.
const load = (v: number | undefined): void => {
  if (typeof v !== 'number' || v === saved) return
  saved = v
  useVolume.setState({ pct: v })
}
useUi.subscribe((s) => load(s.app?.settings.volume))
load(useUi.getState().app?.settings.volume)
// Windows without the app's state (the picture-in-picture player) read it themselves.
if (!useUi.getState().app)
  void window.api
    .getState()
    .then((s) => load(s.settings.volume))
    .catch(() => {})
