#!/bin/bash
# Prints what KDE Plasma's dock has to go by for StreamHub on this computer (read-only, changes
# nothing): the installed copies, every launcher entry and icon that mentions StreamHub, pinned
# dock items, and how KWin sees StreamHub's open windows. Run it while StreamHub is open:
#   curl -sL https://raw.githubusercontent.com/Deli5150/streamhub/main/scripts/flatpak/dock-info.sh | bash
echo "== session: $XDG_SESSION_TYPE $XDG_CURRENT_DESKTOP, plasma $(plasmashell --version 2>/dev/null)"
echo "== installed"
flatpak list --app --columns=installation,application,version 2>/dev/null | grep -i streamhub
ls -d ~/.local/share/StreamHub ~/Applications/*treamHub* ~/*treamHub*.AppImage 2>/dev/null
echo "== launcher entries"
for d in ~/.local/share/applications ~/.local/share/flatpak/exports/share/applications /var/lib/flatpak/exports/share/applications /usr/share/applications /usr/local/share/applications; do
  grep -ril streamhub "$d" 2>/dev/null | while read -r f; do
    echo "-- $f"
    grep -E '^(Name|Exec|Icon|StartupWMClass|NoDisplay|Hidden)=' "$f" | head -8
    i=$(grep -m1 '^Icon=' "$f" | cut -d= -f2-); case "$i" in /*) [ -e "$i" ] || echo "   (icon file missing: $i)";; esac
  done
done
echo "== icons"
ls ~/.local/share/flatpak/exports/share/icons/hicolor/*/apps/ /var/lib/flatpak/exports/share/icons/hicolor/*/apps/ ~/.local/share/icons/hicolor/*/apps/ 2>/dev/null | grep -i streamhub | sort | uniq -c
echo "== pinned in the dock"
grep -h '^launchers=' ~/.config/plasma-org.kde.plasma.desktop-appletsrc 2>/dev/null | tr ',' '\n' | grep -i -e streamhub -e 'launchers='
echo "== StreamHub processes"
ps -eo pid,args | grep -i streamhub | grep -v -e grep -e dock-info | cut -c1-160
echo "== open windows (KWin)"
JS=$(mktemp --suffix=.js)
echo 'const l = workspace.windowList ? workspace.windowList() : workspace.clientList(); for (let i = 0; i < l.length; i++) print("DOCKINFO " + l[i].resourceClass + " | " + l[i].resourceName + " | " + l[i].desktopFileName + " | " + l[i].caption + " | x11=" + !!l[i].x11 + " | skipTaskbar=" + l[i].skipTaskbar);' > "$JS"
N=$(dbus-send --session --print-reply --dest=org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript "string:$JS" string:dockinfo 2>/dev/null | awk '/int32/ {print $2}')
dbus-send --session --print-reply --dest=org.kde.KWin "/Scripting/Script$N" org.kde.kwin.Script.run >/dev/null 2>&1 \
  || dbus-send --session --print-reply --dest=org.kde.KWin "/$N" org.kde.kwin.Script.run >/dev/null 2>&1
sleep 2
journalctl --user -b --since "-30s" 2>/dev/null | grep -o 'DOCKINFO .*' | sort -u | grep -i -e stream -e '| x11=true'
dbus-send --session --print-reply --dest=org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript string:dockinfo >/dev/null 2>&1
rm -f "$JS"
if command -v xprop >/dev/null && command -v xwininfo >/dev/null; then
  for w in $(xwininfo -root -tree 2>/dev/null | awk '/"StreamHub"/ {print $1}'); do
    xprop -id "$w" WM_CLASS _KDE_NET_WM_DESKTOP_FILE _NET_WM_STATE 2>/dev/null | sed "s/^/$w /"
  done
fi
