#!/usr/bin/env bash
# Installs the built .flatpak the way a user would and checks it on this machine (CI: Ubuntu, under
# xvfb-run and dbus-run-session): StreamHub starts and stays up, and the in-app updater's two steps
# work from inside the sandbox — Flatpak on the host reinstalling the bundle while StreamHub runs,
# and a command on the host that waits for StreamHub to quit and then starts it again.
#   scripts/flatpak/smoke-test.sh dist/StreamHub-x.y.z-x86_64.flatpak [screenshot-dir]
set -euo pipefail
BUNDLE=$(realpath "$1")
SHOTS=${2:-flatpak-smoke}
ID=app.streamhub.StreamHub
mkdir -p "$SHOTS"
step() { printf '\n== %s\n' "$*"; }
running() { flatpak ps --columns=application | grep -qx "$ID"; }
shot() { import -window root "$SHOTS/$1.png" || true; }

step "install (the runtime comes from Flathub)"
flatpak install --user -y --noninteractive --bundle "$BUNDLE"
flatpak info --user "$ID"
# The launcher icon: Flatpak exports only icons up to 512 px (build/icons has the sizes).
ls "$HOME"/.local/share/flatpak/exports/share/icons/hicolor/*/apps/"$ID".png
grep -x "Icon=$ID" "$HOME/.local/share/flatpak/exports/share/applications/$ID.desktop"

step "start"
# KDE's window manager, when it's installed: it's what tells the dock which app a window is.
if command -v kwin_x11 >/dev/null; then KWIN_COMPOSE=N kwin_x11 --replace >"$SHOTS/kwin.log" 2>&1 & sleep 5; fi
flatpak run "$ID" >"$SHOTS/run-1.log" 2>&1 &
sleep 30
running || { cat "$SHOTS/run-1.log"; echo "StreamHub isn't running"; exit 1; }
shot started

step "dock: the window's class and icon match the launcher entry"
# The main window: the largest top-level window titled StreamHub.
WIN=$(xwininfo -root -tree | grep '"StreamHub"' | awk '{split($0,a,/ [0-9]+x[0-9]+\+/); print}' | sed -E 's/^ *(0x[0-9a-f]+) .* ([0-9]+)x([0-9]+)\+.*/\2 \3 \1/' | sort -n -k1 | tail -1 | awk '{print $3}')
echo "main window: $WIN"
xprop -id "$WIN" WM_CLASS
xprop -id "$WIN" WM_CLASS | grep -q "\"$ID\"" || { echo "the window's class isn't $ID"; exit 1; }
# Its own icon (the dock's fallback): "Icon (256 x 256)".
# (Only its first two numbers, the icon's width and height: the whole icon is too much for xprop.)
xprop -notype -len 8 -id "$WIN" _NET_WM_ICON | tee /dev/stderr | grep -qE '= [1-9][0-9]*, [1-9][0-9]*|Icon \([1-9][0-9]* x [1-9][0-9]*\)' || { echo "the window has no icon"; exit 1; }
grep -x "StartupWMClass=$ID" "$HOME/.local/share/flatpak/exports/share/applications/$ID.desktop"
# The launcher entry, named on the window (KDE lowercases the class, so it goes by this).
xprop -id "$WIN" _KDE_NET_WM_DESKTOP_FILE _GTK_APPLICATION_ID
xprop -id "$WIN" _KDE_NET_WM_DESKTOP_FILE | grep -q "= \"$ID\"" || { echo "the window doesn't name its launcher entry"; exit 1; }
if pgrep -x kwin_x11 >/dev/null; then
  # Which entry KWin itself gives the window (what the dock is told).
  echo 'const l = workspace.clientList(); for (let i = 0; i < l.length; i++) print("KWIN-WINDOW " + l[i].resourceClass + " | " + l[i].desktopFileName + " | " + l[i].caption);' > /tmp/kwin-windows.js
  N=$(dbus-send --session --print-reply --dest=org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript string:/tmp/kwin-windows.js string:streamhub-test | awk '/int32/ {print $2}')
  dbus-send --session --print-reply --dest=org.kde.KWin "/Scripting/Script$N" org.kde.kwin.Script.run >/dev/null 2>&1 || dbus-send --session --print-reply --dest=org.kde.KWin "/$N" org.kde.kwin.Script.run >/dev/null 2>&1 || true
  sleep 2
  grep "KWIN-WINDOW" "$SHOTS/kwin.log" || true
  grep -q "KWIN-WINDOW .* | $ID | StreamHub" "$SHOTS/kwin.log" || { echo "KWin doesn't take the window for $ID"; exit 1; }
fi

step "menu-bar popup: the shortcut opens it in the bottom right corner (1440x900 screen)"
popup() { xwininfo -root -tree | grep -E '"StreamHub".* 360x520[+-]' | head -1; }
xdotool key ctrl+alt+b; sleep 3
P=$(popup); echo "$P"
shot popup
echo "$P" | grep -qE '360x520[+-][0-9-]+[+-][0-9-]+ +\+1074\+374' || { echo "the popup isn't open in the bottom right"; exit 1; }
xdotool key ctrl+alt+b; sleep 2
xwininfo -id "$(echo "$P" | awk '{print $1}')" | grep -q 'IsUnMapped' || { echo "the shortcut didn't close the popup"; exit 1; }
flatpak run --command=sh "$ID" -c 'cat /.flatpak-info; echo; echo FLATPAK_ID=$FLATPAK_ID' | tee "$SHOTS/sandbox.txt"

step "update: Flatpak on the host swaps in the bundle while StreamHub runs (as src/main/updater.ts does)"
# Where the updater downloads to (app.getPath('userData')/update), seen at the same path on the host.
UPD="$HOME/.var/app/$ID/config/StreamHub/update"
mkdir -p "$UPD"
cp "$BUNDLE" "$UPD/update.flatpak"
# Both from one sandbox that's already running, as the app does (once uninstalled, no new one starts).
flatpak run --command=sh "$ID" -c 'flatpak-spawn --host flatpak uninstall --user --noninteractive -y "$1" && flatpak-spawn --host flatpak install --user --noninteractive -y --bundle "$2"' sh "$ID" "$UPD/update.flatpak"
flatpak info --user "$ID" >/dev/null
running || { echo "StreamHub stopped during the update"; exit 1; }

step "update: a host command started from the sandbox restarts StreamHub once it has quit"
rm -f "$HOME/relaunched"
flatpak run --command=sh "$ID" -c "flatpak-spawn --host sh -c 'sleep 1; while flatpak ps --columns=application | grep -qx $ID; do sleep 0.3; done; touch \$HOME/relaunched; exec flatpak run $ID >$PWD/$SHOTS/run-2.log 2>&1' & sleep 2" &
sleep 5
[ ! -e "$HOME/relaunched" ] || { echo "restarted before the old copy quit"; exit 1; }
flatpak ps
ps -eo pid,args | grep -i streamhub | grep -v grep | cut -c1-160 || true
# Quits StreamHub (every sandbox of it), as quitting after an update does.
flatpak kill "$ID" || true
for _ in $(seq 60); do [ -e "$HOME/relaunched" ] && break; sleep 1; done
[ -e "$HOME/relaunched" ] || { flatpak ps; echo "not restarted after quitting"; exit 1; }
sleep 30
running || { cat "$SHOTS/run-2.log"; echo "the restarted StreamHub isn't running"; exit 1; }
shot restarted
flatpak kill "$ID" || true
echo; echo "smoke test passed"
