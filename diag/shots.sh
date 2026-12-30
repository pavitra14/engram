#!/usr/bin/env bash
# The same walk through Engram for two builds, so their screens can be compared.
#   shots.sh path/to.apk before|after
set -uo pipefail
APK="$1"; WHICH="$2"; PKG=dev.pavitra.engram; OUT=smoke
mkdir -p "$OUT"
shot() { adb exec-out screencap -p > "$OUT/$1-$WHICH.png"; }
tap() { adb shell input tap "$1" "$2"; }
key() { adb shell input keyevent "$1"; }
words() { adb shell input text "${1// /%s}"; sleep 1; }
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
tap_label() {
  local box="" i x1 y1 x2 y2
  for i in 1 2 3; do
    adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml" >/dev/null 2>&1
    box=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | head -1 | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p')
    [ -n "$box" ] && break; sleep 2
  done
  [ -z "$box" ] && { echo "not found: $1"; return 1; }
  read -r x1 y1 x2 y2 <<<"$box"; tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}
# Pictures taken one after another on the phone itself while something short happens.
burst() { # name, command
  adb shell "( i=0; while [ \$i -lt 6 ]; do screencap -p /sdcard/b\$i.png; i=\$((i+1)); done ) & $2; wait"
  for i in 0 1 2 3 4 5; do adb exec-out cat /sdcard/b$i.png > "$OUT/$1-$i-$WHICH.png"; done
}

adb shell settings put global hide_error_dialogs 1; sleep 20
adb install -r "$APK" || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb shell cmd uimode night no
launch; sleep 25
for _ in 1 2 3 4 5; do tap 900 2290; sleep 2; done
for _ in 1 2 3 4; do tap 300 2290; sleep 2; done
open "engram://settings?metrics=off"; sleep 5
open "engram://samples"; sleep 18; shot 01-today

# A pinned note, two to-dos and a notebook, the same in both builds.
open "engram://latest"; sleep 6; tap_label "More actions"; sleep 2; tap_label "Pin to the top of Today"; sleep 3
open "engram://todo"; sleep 5; tap_label "(New to-do|Add a to-do|What needs doing\?)" ; sleep 1; words "Renew the passport"; key 66; sleep 3
open "engram://"; sleep 4; tap 420 2221; sleep 2; words "Call the bank tomorrow 9am"; tap_label "Save thought"; sleep 5
open "engram://"; sleep 5; shot 02-today-pinned-todos
if [ "$WHICH" = after ]; then tap_label "More for today"; sleep 2; shot 03-today-more-open; adb shell input swipe 540 1700 540 700 500; sleep 2; shot 03b-today-more-open-lower; adb shell input swipe 540 700 540 1900 300; sleep 2; tap_label "More for today"; sleep 2
else adb shell input swipe 540 1700 540 700 500; sleep 2; shot 03b-today-lower; fi

# Quick capture: typing, the moment of saving, and what is left after.
open "engram://"; sleep 4; tap 420 2221; sleep 2; words "Paint for the balcony door"; shot 04-capture-typing
adb shell "uiautomator dump /sdcard/ui.xml" >/dev/null 2>&1
SAVE=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep 'content-desc="Save thought"' | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p')
read -r x1 y1 x2 y2 <<<"$SAVE"; burst 05-capture-saving "input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))"
if [ "$WHICH" = after ]; then
  open "engram://"; sleep 4; tap 420 2221; sleep 2; words "Balcony plants to buy"; tap_label "Open this thought in the full note editor"; sleep 4; shot 06-capture-opened-in-editor; key 4; sleep 1; key 4; sleep 2
fi

# Search: before typing, while a letter is added, and with results.
open "engram://search?q=sourdoug"; sleep 5; tap 420 210; sleep 1; burst 07-search-one-more-letter "input text h"; sleep 2; key 4; sleep 1; shot 08-search-results
open "engram://map"; sleep 6; shot 09-map
if [ "$WHICH" = after ]; then tap_label "Show as list"; sleep 2; shot 10-map-list; fi
for v in split map; do open "engram://settings?home=$v"; sleep 3; open "engram://"; sleep 6; shot 11-home-$v; done
open "engram://settings?home=list"; sleep 3

open "engram://notebooks"; sleep 4; tap 540 720; sleep 1; words "Recipes"; key 4; sleep 1; tap_label "Make notebook"; sleep 3
open "engram://latest"; sleep 5; tap_label "Inbox"; sleep 2; tap_label "Recipes"; sleep 3
open "engram://"; sleep 5; shot 12-notebook-chips; tap_label "Recipes, 1"; sleep 3; shot 13-notebook-chosen; tap_label "Recipes, 1"; sleep 2

# The dark look.
key 3; sleep 2; adb shell cmd uimode night yes; sleep 2; launch; sleep 10
open "engram://"; sleep 5; shot 20-dark-today
if [ "$WHICH" = after ]; then tap_label "More for today"; sleep 2; shot 21-dark-today-more-open; tap_label "More for today"; sleep 1; fi
open "engram://map"; sleep 6; shot 22-dark-map
if [ "$WHICH" = after ]; then tap_label "Show as list"; sleep 2; shot 23-dark-map-list; fi
open "engram://search?q=sourdough"; sleep 5; key 4; sleep 1; shot 24-dark-search
key 3; sleep 1; adb shell cmd uimode night no; sleep 2; launch; sleep 8

# A phone with no room left: what the capture bar says when a note can't be saved.
open "engram://"; sleep 4; tap 420 2221; sleep 2; words "Written with no room left"
adb shell "su 0 sh -c 'dd if=/dev/zero of=/data/fill bs=1048576 2>/dev/null; dd if=/dev/zero of=/data/fill2 bs=4096 2>/dev/null; df /data | tail -1'"
tap_label "Save thought" || tap 953 2221
sleep 1; shot 30-error; sleep 5; shot 30b-error-later
adb shell "su 0 rm -f /data/fill /data/fill2"; sleep 2; shot 31-error-over
adb logcat -d -s ReactNativeJS:V AndroidRuntime:E | tail -80
adb logcat -d | grep -c "FATAL EXCEPTION" || true
