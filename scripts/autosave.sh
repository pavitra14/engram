#!/usr/bin/env bash
set -uo pipefail
PKG=dev.pavitra.engram; mkdir -p smoke
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
has() { adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml" >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | grep -c "text=\"$1\""; }
adb shell settings put global hide_error_dialogs 1; sleep 20; adb install -r "$1" || exit 1
launch; sleep 25; adb shell input tap 950 230; sleep 4
open "engram://compose?title=Seed"; sleep 5; adb shell input text "seed"; sleep 1; adb shell input tap 930 212; sleep 5
for i in 1 2 3 4 5 6 7 8; do
  [ $((i % 2)) = 0 ] && { open "engram://todo"; sleep 5; }
  open "engram://"; sleep 5; adb shell input tap 420 2221; sleep 2
  adb shell input text "bar$i"; sleep 1; typed=$(has ".*bar$i"); adb exec-out screencap -p > smoke/r$i-typed.png
  adb shell input keyevent 3; sleep 3; adb shell "su 0 kill -9 $(adb shell pidof $PKG | tr -d '\r')"; sleep 2; launch; sleep 10
  echo "round $i typed=$typed kept=$(has ".*bar$i")" | tee -a smoke/result.txt; adb exec-out screencap -p > smoke/r$i-kept.png
done
