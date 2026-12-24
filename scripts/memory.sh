#!/usr/bin/env bash
# Measures how much memory Engram uses in the states Google Play measures (#68), on a
# running emulator. Play's limits for a 4 GB phone: 2 GB in the foreground, 1 GB in the
# background or while audio plays, and 200 MB of bitmaps in the background. Play counts
# anonymous memory plus swap, which is RssAnon + VmSwap in /proc/<pid>/status; reading
# that needs `adb root`, so use a google_apis image, not a Play Store one.
#
#   scripts/memory.sh path/to/engram-x86_64.apk [notes] [photos]
#
# The table goes to ./memory/table.md and to the log.
set -uo pipefail

APK="${1:?path to apk}"
NOTES="${2:-1000}"
PHOTOS="${3:-30}"
PKG=dev.pavitra.engram
OUT=memory
mkdir -p "$OUT"
TABLE="$OUT/table.md"

shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
tap() { adb shell input tap "$1" "$2"; }
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
said() { adb logcat -d -s ReactNativeJS | grep -q "$1"; }
# Taps the middle of the first element whose text or description is $1.
tap_label() {
  local box
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  box=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | head -1 | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p')
  if [ -z "$box" ]; then echo "not found: $1"; return 0; fi
  read -r x1 y1 x2 y2 <<<"$box"; tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}
# Waits up to $2 seconds for the app to log $1.
wait_for() {
  local i
  for i in $(seq 1 "$(( $2 / 5 ))"); do said "$1" && return 0; sleep 5; done
  echo "never logged: $1"; return 1
}
mb() { echo $(( (${1:-0} + 512) / 1024 )); }

# One row of the table: what is on, then Play's number and what it is made of.
measure() {
  local name="$1" pid status info anon swap pss native java gfx bitmaps
  pid=$(adb shell pidof "$PKG" | tr -d '\r' | awk '{print $1}')
  if [ -z "$pid" ]; then echo "| $name | not running | | | | | |" | tee -a "$TABLE"; return; fi
  status=$(adb shell cat "/proc/$pid/status" | tr -d '\r')
  info=$(adb shell dumpsys meminfo "$PKG" | tr -d '\r')
  echo "== $name" >> "$OUT/meminfo.txt"; echo "$info" >> "$OUT/meminfo.txt"
  anon=$(awk '/^RssAnon:/{print $2}' <<<"$status"); swap=$(awk '/^VmSwap:/{print $2}' <<<"$status")
  pss=$(awk '/TOTAL PSS:/{print $3; exit}' <<<"$info")
  native=$(awk '/^ *Native Heap:/{print $3; exit}' <<<"$info")
  java=$(awk '/^ *Java Heap:/{print $3; exit}' <<<"$info")
  gfx=$(awk '/^ *Graphics:/{print $2; exit}' <<<"$info")
  bitmaps=$(grep -iE "^ *Bitmap \(" <<<"$info" | awk '{s+=$NF} END{print s+0}')
  echo "| $name | $(mb $(( ${anon:-0} + ${swap:-0} ))) | $(mb "$pss") | $(mb "$native") | $(mb "$java") | $(mb "$gfx") | $(mb "$bitmaps") |" | tee -a "$TABLE"
}

adb root >/dev/null; sleep 3; adb wait-for-device
adb shell settings put global hide_error_dialogs 1 || true
{
  echo "Android $(adb shell getprop ro.build.version.release | tr -d '\r'), $(adb shell cat /proc/meminfo | awk '/MemTotal/{print int($2/1024)}') MB of memory, $NOTES made-up notes, $PHOTOS photos of 12 megapixels. All numbers in MB."
  echo
  echo "| State | Anonymous + swap (what Play counts) | Total PSS | Native heap | Java heap | Graphics | Bitmaps |"
  echo "|---|---|---|---|---|---|---|"
} | tee "$TABLE"
sleep 15
adb install -r "$APK" || exit 1
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb logcat -G 8M; adb logcat -c

# The tour, answered as the smoke test does: no meaning yet, no checks, no counts.
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 25
for _ in 1 2 3 4 5; do tap 900 2290; sleep 2; done
for _ in 1 2 3; do tap 300 2290; sleep 2; done
open "engram://settings?metrics=off"; sleep 5

open "engram://samples?extra=$NOTES"
wait_for "engram: samples loaded" 600
sleep 10; open "engram://"; sleep 20; shot 01-home
measure "Today, idle, meaning off"

# Photos shared in from another app, one at a time, as camera pictures would be.
for i in $(seq 1 "$PHOTOS"); do adb push -q scripts/fixtures/photo-12mp.jpg "/sdcard/Pictures/photo-$i.jpg" >/dev/null 2>&1; done
adb shell "for f in /sdcard/Pictures/photo-*.jpg; do am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://\$f; done" >/dev/null 2>&1; sleep 8
IDS=$(adb shell content query --uri content://media/external/images/media --projection _id | tr -d '\r' | sed -n 's/.*_id=\([0-9]*\).*/\1/p')
echo "photos found: $(wc -w <<<"$IDS")"
for id in $IDS; do
  # As the shell user, not root: Android lets the shell hand over a picture, and refuses root.
  adb shell su 2000 am start -W -a android.intent.action.SEND -t image/jpeg \
    -d "content://media/external/images/media/$id" \
    --eu android.intent.extra.STREAM "content://media/external/images/media/$id" \
    --grant-read-uri-permission "$PKG" >/dev/null
  sleep 5
  [ -f "$OUT/00-first-photo.png" ] || shot 00-first-photo
done
echo "files Engram kept: $(adb shell "ls /data/data/$PKG/files/media | wc -l" | tr -d '\r')"
open "engram://"; sleep 10; shot 01b-home-with-photos
for _ in 1 2 3 4 5 6; do adb shell input swipe 540 1900 540 700 300; sleep 2; done
shot 02-home-photos; measure "Scrolled past $PHOTOS photos"
open "engram://latest"; sleep 6; tap 540 700; sleep 5; shot 03-photo-full-screen
measure "One photo full screen"
adb shell input keyevent 3; sleep 60
measure "In the background for 60 s, after photos, meaning off"

# Linking by meaning: the model is downloaded, then every note is indexed.
open "engram://settings?smart=on"
wait_for "engram: model check" 420
sleep 10; measure "Indexing notes by meaning"
wait_for "engram: meaning" 1200; adb logcat -d -s ReactNativeJS | grep "engram: meaning" | tail -2
sleep 10; open "engram://"; sleep 15
measure "Today, idle, meaning on"
open "engram://search?q=garage"; sleep 8; shot 04-search-meaning
measure "Search by meaning"
adb shell input keyevent 3; sleep 60
measure "In the background for 60 s, meaning on"
sleep 240
measure "In the background for 5 min, meaning on"

# Back again: the model must work after having been put away.
open "engram://"; sleep 5
open "engram://search?q=vehicle%20maintenance"; sleep 20; shot 05-search-after-background
measure "Back in Engram, search by meaning"
open "engram://"; sleep 4; tap 420 2221; sleep 2
adb shell input text "Repair%sthe%sautomobile"; sleep 1; adb shell input keyevent 4; sleep 1; tap 953 2221; sleep 8
adb shell input keyevent 3; sleep 60
measure "In the background again, 60 s"

# With a note on the home screen, which Android draws while Engram is hidden. Skipped for
# versions that have no such widget.
if adb shell dumpsys appwidget | grep -q "$PKG.widget.Note"; then
  open "engram://widget"; sleep 4; tap_label "Add the widget"; sleep 4
  tap_label "(Add automatically|Add to home screen|Add)"; sleep 6
  NUM=$(adb shell dumpsys appwidget | tr -d '\r' | grep -B12 "$PKG.widget.Note" | grep -oE "^ *\[[0-9]+\] id=[0-9]+|appWidgetId=[0-9]+" | grep -oE "[0-9]+$" | tail -1)
  open "engram://widget?number=${NUM:-0}"; sleep 5; tap_label "Repair the automobile.*"; sleep 6; shot 06-widget
  adb shell input keyevent 3; sleep 60
  measure "In the background for 60 s, with a note widget"
fi

echo; cat "$TABLE"
echo; echo "Android's own detail for the first background state:"
sed -n '/^== In the background for 60 s, meaning on/,/^== In the background for 5 min/p' "$OUT/meminfo.txt" | head -70
adb logcat -d > "$OUT/logcat.txt"
grep "engram:" "$OUT/logcat.txt" | tail -40
if grep -qE "FATAL EXCEPTION|Fatal signal|lowmemorykiller.*$PKG" "$OUT/logcat.txt"; then
  echo "Something died:"
  grep -E -A 30 "FATAL EXCEPTION|Fatal signal|lowmemorykiller.*$PKG" "$OUT/logcat.txt" | cut -c1-300 | head -80
fi
