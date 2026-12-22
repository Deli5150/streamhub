#!/bin/bash
# Installs the bundle ($1) and starts KWin on Wayland (virtual screen, XWayland), then runs
# session.sh inside it. Writes into $2.
set -u
BUNDLE="$1"
OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y --noninteractive flathub org.freedesktop.Platform//25.08 org.electronjs.Electron2.BaseApp//25.08 >/dev/null
flatpak install --user -y --noninteractive "$BUNDLE"
export XDG_DATA_DIRS="$HOME/.local/share/flatpak/exports/share:/var/lib/flatpak/exports/share:/usr/local/share:/usr/share"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=KDE KDE_FULL_SESSION=true KDE_SESSION_VERSION=6
export KWIN_WAYLAND_NO_PERMISSION_CHECKS=1 KWIN_COMPOSE=Q QT_QPA_PLATFORM=wayland QT_FORCE_STDERR_LOGGING=1 LIBGL_ALWAYS_SOFTWARE=1 QT_QUICK_BACKEND=software QT_QPA_PLATFORMTHEME=kde
kbuildsycoca6 >/dev/null 2>&1
timeout 600 kwin_wayland_wrapper --virtual --xwayland --width 1440 --height 900 --socket wayland-test \
  --exit-with-session "$HERE/session.sh $OUT" >"$OUT/kwin.log" 2>&1
echo "kwin exited $?"
cat "$OUT/session.log"
