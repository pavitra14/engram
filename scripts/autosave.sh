#!/usr/bin/env bash
# One question of 0.17: does an edit to a SAVED note, made just before switching apps, survive Android closing Engram?
set -uo pipefail
PKG=dev.pavitra.engram; mkdir -p smoke
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
shot() { adb exec-out screencap -p > "smoke/$1.png"; }
adb shell settings put global hide_error_dialogs 1; sleep 20; adb install -r "$1" || exit 1
launch; sleep 25; adb shell input tap 950 230; sleep 4
open "engram://compose?title=Saved%20one"; sleep 5
adb shell input text "before"; sleep 1; adb shell input tap 930 212; sleep 5; shot a-saved
for wait in 0 2; do
  open "engram://latest"; sleep 6; adb shell input tap 400 540; sleep 2
  adb shell "input text edit$wait; sleep $wait; input keyevent 3"; sleep 3
  adb shell "su 0 kill -9 $(adb shell pidof $PKG | tr -d '\r')"; sleep 2; launch; sleep 10
  open "engram://latest"; sleep 6; shot "b-after-$wait"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null; echo "waited $wait s, note now: $(adb exec-out cat /sdcard/ui.xml | grep -oE 'text="[^"]*before[^"]*"')" | tee -a smoke/result.txt
  adb shell input keyevent 4; sleep 1
done
