#!/bin/bash
# Inside KWin: starts StreamHub, then asks Plasma's task manager what it shows for each window.
OUT="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
ID=app.streamhub.StreamHub
exec >"$OUT/session.log" 2>&1
set -x
# KWin's XWayland display and its Xauthority file (as a Plasma session exports them).
if [ -z "${DISPLAY:-}" ]; then
  for i in $(seq 30); do S=$(ls /tmp/.X11-unix/ 2>/dev/null | sort | tail -1); [ -n "$S" ] && break; sleep 1; done
  export DISPLAY=":${S#X}"
fi
[ -z "${XAUTHORITY:-}" ] && XA=$(ls -t "$XDG_RUNTIME_DIR"/xauth_* 2>/dev/null | head -1) && [ -n "$XA" ] && export XAUTHORITY="$XA"
ls -la /tmp/.X11-unix "$XDG_RUNTIME_DIR"; flatpak run --command=sh app.streamhub.StreamHub -c 'echo "sandbox: DISPLAY=$DISPLAY XAUTHORITY=$XAUTHORITY"; ls -la /tmp/.X11-unix; od -c "$XAUTHORITY" | head -8'
W=$(ls "$XDG_RUNTIME_DIR" | grep -E '^wayland-[^.]+$' | head -1); export WAYLAND_DISPLAY="$W"
echo "DISPLAY=$DISPLAY WAYLAND_DISPLAY=$WAYLAND_DISPLAY XAUTHORITY=${XAUTHORITY:-}"
flatpak run "$ID" >"$OUT/streamhub.log" 2>&1 &
sleep 45
set +x
for w in $(xwininfo -root -tree | awk '/"StreamHub"/ {print $1}'); do
  echo "== X window $w"; xwininfo -id "$w" | grep -E 'geometry|Map State'
  xprop -id "$w" WM_CLASS _KDE_NET_WM_DESKTOP_FILE _GTK_APPLICATION_ID _NET_WM_PID | sed 's/^/  /'
  xprop -notype -len 8 -id "$w" _NET_WM_ICON | head -2 | sed 's/^/  /'
done
# KWin's view of each window.
cat >/tmp/kwin-windows.js <<'JS'
const l = workspace.windowList ? workspace.windowList() : workspace.clientList();
for (let i = 0; i < l.length; i++) print("KWIN-WINDOW class=" + l[i].resourceClass + " name=" + l[i].resourceName + " desktopFile=" + l[i].desktopFileName + " caption=" + l[i].caption + " x11=" + !!l[i].x11);
JS
N=$(dbus-send --session --print-reply --dest=org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript string:/tmp/kwin-windows.js string:dump | awk '/int32/ {print $2}')
dbus-send --session --print-reply --dest=org.kde.KWin "/Scripting/Script$N" org.kde.kwin.Script.run >/dev/null 2>&1 || true
sleep 2
grep KWIN-WINDOW "$OUT/kwin.log" || echo "(KWin printed nothing; script $N)"
# What the dock (Plasma's task manager) gets for each task, and the icon it draws.
echo "== Plasma task manager"
timeout 30 /usr/lib64/qt6/bin/qml "$HERE/tasks.qml" -- "$OUT/tasks.png" >"$OUT/tasks.log" 2>&1; grep -E "TASK|SAVED" "$OUT/tasks.log" || tail -20 "$OUT/tasks.log"
# The real panel too, when plasmashell runs here.
(kactivitymanagerd || /usr/libexec/kactivitymanagerd) >/dev/null 2>&1 &
sleep 3
plasmashell --no-respawn >"$OUT/plasmashell.log" 2>&1 &
sleep 40
timeout 20 spectacle -b -n -f -o "$OUT/screen.png" >/dev/null 2>&1 || echo "no screenshot"
echo "== streamhub log"; grep -iE "window|launcher|x11|error" "$OUT/streamhub.log" | head -30
