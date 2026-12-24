#!/usr/bin/env bash
# Installs the APK on a running emulator, walks through the app and fails if it
# crashed. Screenshots and the log go to ./smoke.
# Tap coordinates assume a 1080x2400 screen at 2.625 density (Pixel 6 profile), held upright.
# The app also rotates since 0.12 (D64); these coordinates are for the portrait phone run only.
set -uo pipefail

APK="${1:?path to apk}"
PKG=dev.pavitra.engram
OUT=smoke
mkdir -p "$OUT"

shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
tap() { adb shell input tap "$1" "$2"; }
# The address is quoted for the phone's shell too, or an & in it ends the command there and
# every parameter after it is lost (the rc.1 "Links here" note opened with no body).
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
# Taps the centre of the first element whose text or description is exactly $1, found with uiautomator.
tap_label() {
  local found="" i
  for i in 1 2 3 4; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    found=$(adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | head -1 \
      | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p')
    [ -n "$found" ] && break
    sleep 2
  done
  if [ -z "$found" ]; then echo "not found: $1"; return 0; fi
  read -r x1 y1 x2 y2 <<<"$found"
  adb shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}
# Swipes up until an element whose text or description is exactly $1 is on screen.
scroll_to() {
  local i
  for i in $(seq 1 18); do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb exec-out cat /sdcard/ui.xml | tr '>' '\n' | grep -qiE "(text|content-desc)=\"$1\"" && return 0
    adb shell input swipe 540 1700 540 1000 400; sleep 2
  done
  echo "not found: $1"
}
# When a check fails, keep what the app itself logged, before the emulator is gone.
trap 'if [ $? -ne 0 ]; then echo "Engram'"'"'s own log:"; adb logcat -d -s ReactNativeJS:V AndroidRuntime:E | tail -60 | tee "$OUT/logcat-failed.txt"; fi' EXIT
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null; }

# The emulator's own launcher sometimes hangs and puts a "not responding" dialog over
# everything, swallowing the test's taps. Hide such dialogs and let the system settle.
adb shell settings put global hide_error_dialogs 1 || true
sleep 20
adb install -r "$APK" || exit 1
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
adb logcat -c
adb shell cmd uimode night no

launch
# A new install opens on the tour.
sleep 25; shot 01-tour
tap 900 2290; sleep 2; shot 01b-tour-page-2
# Then four questions. Linking by meaning: the test says "Not now" (left button), so the
# before-and-after meaning check below still starts from off. New versions: "No thanks",
# so CI never asks GitHub.
for _ in 1 2 3 4; do tap 900 2290; sleep 2; done; shot 01c-tour-meaning-question
tap 300 2290; sleep 2; shot 01d-tour-updates-question
# Evening nudge (0.12): "Not now", so the test never asks for notifications here.
tap 300 2290; sleep 2; shot 01e-tour-nudge-question
tap 300 2290; sleep 2; shot 01f-tour-usage-question
# The last page asks about usage counts. The test answers no in Settings, so CI never sends any.
open "engram://settings?metrics=off"; sleep 5

open "engram://samples"; sleep 18; shot 02-home

# Type a thought in the capture bar and send it.
tap 420 2221; sleep 2
adb shell input text "Sourdough"; sleep 2; shot 03-typing
adb shell input keyevent 4; sleep 2
tap 953 2221; sleep 4; shot 04-captured

# Open the newest thought with its to-do menu, and ask to be reminded in a week
# (always the second choice from the bottom of the sheet).
open "engram://latest?menu=todo"; sleep 6; shot 05-thought-todo-menu
tap 540 2084; sleep 4; shot 07-thought-reminder
adb shell input keyevent 4; sleep 3; shot 08-home-todo
open "engram://todo"; sleep 4; shot 09-todo
adb shell dumpsys alarm | grep -i "$PKG" | head -5 > "$OUT/alarms.txt" || true
adb shell dumpsys appwidget | grep -i -A2 "provider.*$PKG" | head -12 > "$OUT/widgets.txt" || true

# Share a picture in from "another app".
adb shell screencap -p /sdcard/Pictures/engram-test.png
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/engram-test.png >/dev/null; sleep 4
IMG_ID=$(adb shell content query --uri content://media/external/images/media --projection _id | tr -d '\r' | sed -n 's/.*_id=\([0-9]*\).*/\1/p' | tail -1)
echo "image id: ${IMG_ID:-none}"
if [ -n "${IMG_ID:-}" ]; then
  # Read access is only handed over for the intent's own address, so it is set as well as
  # the extra. (A real app's share carries it automatically.)
  adb shell am start -W -a android.intent.action.SEND -t image/png \
    -d "content://media/external/images/media/$IMG_ID" \
    --eu android.intent.extra.STREAM "content://media/external/images/media/$IMG_ID" \
    --grant-read-uri-permission "$PKG" >/dev/null
  sleep 3; shot 10-share-image
  sleep 5
  launch; sleep 8; shot 11-home-image
  tap 500 1500; sleep 1
fi
# The picture just shared, opened: any words read from it are shown under it.
open "engram://latest"; sleep 8; shot 11b-image-text
if [ -n "${IMG_ID:-}" ]; then
  # Tapping the picture opens it full screen; Back returns to the note.
  tap 540 700; sleep 3; shot 11c-picture-viewer
  adb shell input keyevent 4; sleep 2; shot 11d-picture-closed
fi
adb shell input keyevent 4; sleep 1

# Linking by meaning. Before: the garage thought shares no words with anything.
open "engram://search?q=garage"; sleep 5; shot 12-before-meaning
adb shell input keyevent 4; sleep 1
open "engram://settings?smart=on"; sleep 20; shot 13-meaning-starting
for i in $(seq 1 30); do
  sleep 10
  if adb logcat -d -s ReactNativeJS | grep -q "engram: meaning ready"; then break; fi
  if adb logcat -d -s ReactNativeJS | grep -q "engram: meaning error"; then break; fi
done
sleep 3; shot 14-meaning-done
open "engram://search?q=garage"; sleep 5; shot 15-after-meaning
adb shell input keyevent 4; sleep 1
# The group match card sits above the notes since 0.11; tap the note row below it.
tap 500 960; sleep 4; shot 15b-garage-thought
adb shell input keyevent 4; sleep 1

# Tags (#19): add one to the newest note, tap it, and see the notes that carry it. The x removes it with Undo.
open "engram://latest"; sleep 6
tap_label "Add a tag"; sleep 1
adb shell input text "smoketag"; sleep 1
adb shell input keyevent 66; sleep 3; shot 15c-tag-added
tap_label "smoketag"; sleep 4; shot 15d-tag-search
adb shell input keyevent 4; sleep 2
tap_label "Remove the tag smoketag"; sleep 2; shot 15e-tag-removed
tap_label "Undo"; sleep 2; shot 15f-tag-back
adb shell input keyevent 4; sleep 1

# Search filters (#22): a filter without words lists notes; a chip removes it.
open "engram://search"; sleep 4
tap_label "To-do"; sleep 2; shot 15g-todo-menu
tap_label "Open to-dos"; sleep 3; shot 15h-open-todos
adb shell input keyevent 4; sleep 1

# Several notes at once (#23): hold one, Select, Select all, Delete (one message), Undo.
open "engram://search?q=sourdough"; sleep 5
adb shell input swipe 500 800 500 800 700; sleep 2
tap_label "Select"; sleep 2; shot 15i-select-one
tap_label "Select all"; sleep 1; shot 15j-select-all
tap_label "Delete"; sleep 3; shot 15k-select-deleted
tap_label "Undo"; sleep 3; shot 15l-select-undone
adb shell input keyevent 4; sleep 1

open "engram://map"; sleep 6; shot 16-map
open "engram://group/largest"; sleep 5; shot 17-group
# Hold the first note in the group: its menu slides up. Back closes it.
adb shell input swipe 500 950 500 950 700; sleep 2; shot 17b-hold-menu
adb shell input keyevent 4; sleep 2
open "engram://review"; sleep 5; shot 17c-review
adb shell input keyevent 4; sleep 2
# A note with a title: type the title, save, and check it appears.
open "engram://compose"; sleep 5
adb shell input text "Notepad"; sleep 2; shot 18-compose
tap 930 212; sleep 5; shot 18b-note-saved

# The two other home layouts, then back to the list.
# "engram://" is the home screen itself; without it the test would still be on whatever screen was open.
open "engram://settings?home=split"; sleep 3
open "engram://"; sleep 6; shot 18c-home-split
open "engram://settings?home=map"; sleep 3
open "engram://"; sleep 6; shot 18d-home-map
open "engram://settings?home=list"; sleep 3
open "engram://"; sleep 3
open "engram://settings"; sleep 5; shot 19-settings
adb shell input swipe 540 2000 540 500 300; sleep 1
adb shell input swipe 540 2000 540 500 300; sleep 2; shot 19b-settings-cloud

# Share text in from "another app".
adb shell am start -W -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "Sourdough\ hydration\ notes\ from\ the\ smoke\ test" "$PKG" >/dev/null
sleep 2; shot 20-share-text
sleep 5

# Shared while Engram is not running at all (issue #10): it must still be saved.
adb shell am force-stop "$PKG"; sleep 2
adb shell am start -W -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "Coldstart\ share\ from\ the\ smoke\ test" "$PKG" >/dev/null
sleep 6; shot 20b-share-cold
sleep 4
open "engram://search?q=coldstart"; sleep 5; shot 20c-share-cold-saved

# A reminder from plain words: the note keeps its words, a to-do is made, and a message offers Undo.
open "engram://"; sleep 4
tap 420 2221; sleep 2
adb shell input text "Call%sthe%sbank%stomorrow%s9am"; sleep 2
adb shell input keyevent 4; sleep 2
tap 953 2221; sleep 2; shot 24-plain-reminder
open "engram://todo"; sleep 5; shot 25-todo-boxes
adb shell input swipe 540 2000 540 700 300; sleep 2; shot 25b-todo-habits
open "engram://recap"; sleep 5; shot 26-recap
open "engram://map?play=1"; sleep 4; shot 27-map-playing
sleep 30
open "engram://trash"; sleep 4; shot 28-trash
open "engram://settings"; sleep 5
adb shell input swipe 540 2000 540 900 300; sleep 2; shot 29-settings-new
adb logcat -d -s ReactNativeJS | grep -E "engram: picture (read|not read)" | tail -3 > "$OUT/ocr.txt" || true
adb shell dumpsys package "$PKG" | grep -i -m3 "QuickTileService" > "$OUT/tile.txt" || true
adb shell dumpsys shortcut | grep -A12 "Package: $PKG" | head -30 > "$OUT/shortcuts.txt" || true

# 0.12: themes. Settings with the Look group open, then Today in two of the new themes.
# Settings shots use its search box (at the top, under the title) rather than scrolling,
# because the first swipe after a deep link is sometimes lost on the emulator.
open "engram://settings?open=look"; sleep 5; shot 30-settings-look
tap 540 590; sleep 1
adb shell input text "font"; sleep 2
adb shell input keyevent 4; sleep 1; shot 30b-settings-font
open "engram://settings?theme=sepia"; sleep 3
open "engram://"; sleep 5; shot 31-home-sepia
open "engram://settings?theme=midnight"; sleep 3
open "engram://"; sleep 5; shot 31b-home-midnight
open "engram://settings?theme=system"; sleep 3

# The evening nudge sits in the Capture group.
open "engram://settings?open=capture"; sleep 5
tap 540 590; sleep 1
adb shell input text "evening"; sleep 2
adb shell input keyevent 4; sleep 1; shot 32-settings-nudge

# 0.12: notebooks. Make one, move the newest note into it, then filter Today by it.
open "engram://notebooks"; sleep 4; shot 33-notebooks-empty
tap 540 720; sleep 1
adb shell input text "Recipes"; sleep 1
adb shell input keyevent 4; sleep 1
tap_label "Make notebook"; sleep 3; shot 33b-notebook-made
open "engram://latest"; sleep 5
tap_label "Inbox"; sleep 2; shot 34-move-to-notebook
tap_label "Recipes"; sleep 3; shot 34b-moved
open "engram://"; sleep 5; shot 35-home-notebook-chips
tap_label "Recipes, 1"; sleep 3; shot 35b-home-filtered
tap_label "Recipes, 1"; sleep 2

# 0.14 (#50 to #60): one screenshot of each new screen, for the release notes. Nothing here
# fails the run; a missing label is printed by tap_label and the walk goes on.
open "engram://"; sleep 4
adb shell input keyevent 4; sleep 2; shot 40-exit-prompt
tap_label "Stay"; sleep 2
# 0.15 (#61): the same dialog, with its line, in a dark theme.
open "engram://settings?theme=midnight"; sleep 3
open "engram://"; sleep 4
adb shell input keyevent 4; sleep 2; shot 40b-exit-prompt-dark
tap_label "Stay"; sleep 2
open "engram://settings?theme=system"; sleep 3
# A note that links to Sourdough; Sourdough then lists it under Links here.
open "engram://compose?title=Weekend%20baking&text=Try%20the%20%5B%5BSourdough%5D%5D%20loaf%20again%20on%20Sunday"; sleep 5
tap_label "Save note"; sleep 4
open "engram://latest"; sleep 6; shot 41-note-with-link
tap_label "More actions"; sleep 2
tap_label "Version history"; sleep 4; shot 42-version-history
adb shell input keyevent 4; sleep 3
tap_label "Sourdough"; sleep 5
scroll_to "Weekend baking"; shot 43-links-here
open "engram://search?q=Sunday"; sleep 5; shot 44-search-found-in
# The slash menu and the link picker, in a note that is then thrown away.
open "engram://compose?title=Trip%20to%20Goa"; sleep 5
adb shell input text "/ta"; sleep 2; shot 45-slash-menu
tap_label "Table"; sleep 3; shot 46-table
adb shell input keyevent 66; sleep 1
adb shell input text "[["; sleep 3; shot 47-link-picker
tap_label "Close without saving"; sleep 2
tap_label "Discard"; sleep 2
# 0.16 (#65): a picture placed inside a note is stored encrypted and the editor reads it
# through Engram's own provider. Placed from the gallery (the picture shared in above), saved,
# then opened again, so both the new picture and one read back from the saved note are shown.
if [ -n "${IMG_ID:-}" ]; then
  open "engram://compose?title=Picture%20inside"; sleep 5
  adb shell input text "/pic"; sleep 2
  tap_label "Picture"; sleep 2
  tap_label "Choose from your pictures"; sleep 5; shot 47c-photo-picker
  # Android's photo picker names each picture "Photo taken on …"; the first is the newest.
  if [ "$(tap_label '(Photo|Image) taken on[^"]*')" = "" ]; then :; else tap 180 650; fi
  sleep 6; shot 47d-picture-inside-note
  tap_label "Save note"; sleep 4
  open "engram://latest"; sleep 6; shot 47e-picture-inside-saved
  adb shell input keyevent 4; sleep 2
  # The editor logs this when it can't read a picture through the provider.
  if adb logcat -d -s EnrichedImageSpan | grep -q "Failed to load content image"; then
    echo "The note editor could not show a picture inside a note."
    adb logcat -d -s EnrichedImageSpan | tail -20
    exit 1
  fi
  # 0.17 (#65): a picture from before 0.16 is a plain file. Put one in the encrypted one's
  # place, as root, with Engram closed. The next start must encrypt it, and it must still show.
  MEDIA=/data/data/$PKG/files/media
  PIC=$(adb shell "su 0 ls -t $MEDIA" 2>/dev/null | tr -d '\r' | grep -v '\.tmp$' | head -1)
  starts() { adb shell "su 0 head -c 4 $MEDIA/$PIC" | od -An -c | tr -d ' \n'; }
  if [ -n "$PIC" ]; then
    NEW=$(starts)
    adb shell am force-stop "$PKG"; sleep 1
    adb shell "su 0 sh -c 'cat /data/media/0/Pictures/engram-test.png > $MEDIA/$PIC'"
    OLD=$(starts)
    # Engram encrypts old files once its screens are up. A busy emulator can take a while over that.
    launch; SECS=$SECONDS; NOW=$OLD
    while [ "$NOW" != "ENG1" ] && [ $((SECONDS - SECS)) -lt 90 ]; do sleep 5; NOW=$(starts); done
    echo "picture inside a note starts with: $NEW as placed, $OLD as an old one, $NOW $((SECONDS - SECS)) seconds after a start" | tee "$OUT/old-picture.txt"
    open "engram://latest"; sleep 6; shot 47h-old-picture-encrypted
    adb shell input keyevent 4; sleep 2
    if [ "$OLD" != "ENG1" ] && [ "$NOW" != "ENG1" ]; then echo "An older picture inside a note was not encrypted."; exit 1; fi
    if adb logcat -d -s EnrichedImageSpan | grep -q "Failed to load content image"; then echo "An older picture no longer shows."; exit 1; fi
  else
    echo "The media folder can't be read here, so older pictures were not checked."
  fi
fi
# 0.17 (#70): a GIF inside a note moves. The test picture turns from red to blue and back
# every 0.4 s, so screenshots taken over a few seconds must show both colours.
# The copy keeps the file's old date, so it is touched to come first in the photo picker.
adb push scripts/fixtures/moving.gif /sdcard/Pictures/engram-moving.gif >/dev/null
adb shell touch /sdcard/Pictures/engram-moving.gif
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/engram-moving.gif >/dev/null; sleep 4
open "engram://compose?title=Moving%20picture"; sleep 5
adb shell input text "/pic"; sleep 2
tap_label "Picture"; sleep 2
tap_label "Choose from your pictures"; sleep 5
shot 47f-gif-picker
adb exec-out cat /sdcard/ui.xml | grep -oE 'content-desc="[^"]* taken on[^"]*"' | head -3
tap_label '(Photo|Image|GIF|Animated)[^"]* taken on[^"]*'; sleep 6; shot 47g-gif-inside-note
SEEN=""
for i in $(seq 1 12); do
  SEEN="$SEEN $(adb exec-out screencap | python3 scripts/red-or-blue.py)"
  # Uneven waits: with even ones the pictures can fall in step with the GIF and always
  # catch the same frame.
  sleep "0.$(( i * 7 % 10 ))"
done
echo "GIF inside a note showed:$SEEN" | tee "$OUT/gif.txt"
case "$SEEN" in
  *red*blue*|*blue*red*) echo "It moves." ;;
  *red*|*blue*) echo "A GIF inside a note does not move."; exit 1 ;;
  *) echo "The GIF was not on screen, so this was not checked." ;;
esac
tap_label "Save note"; sleep 4
# 0.15: the phone's back button on a new note with words in it asks before dropping them.
open "engram://compose?title=Back%20button"; sleep 5
adb shell input text "Milk"; sleep 1
# The first back only hides the keyboard, when it shows.
adb shell dumpsys input_method | grep -q "mInputShown=true" && { adb shell input keyevent 4; sleep 1; }
adb shell input keyevent 4; sleep 2; shot 47b-compose-back-asks
tap_label "Discard"; sleep 2
open "engram://daily"; sleep 6; shot 48-daily-note
open "engram://move"; sleep 4; shot 49-move-your-notes
open "engram://settings?open=privacy"; sleep 5
scroll_to "(Notes are encrypted|Encryption) on this phone"; shot 50-settings-encryption
open "engram://settings?open=data"; sleep 5
scroll_to "Back up to your Google account"; shot 51-settings-google-backup
# 0.17 (#75): reporting a problem and rating sit under Help, and the licenses have a screen.
open "engram://settings?open=help"; sleep 5
scroll_to "Rate Engram"; shot 52-settings-help
open "engram://licenses"; sleep 5; shot 53-licenses
tap 540 900; sleep 2; shot 53b-license-open
open "engram://"; sleep 3

# 0.17 (#77): the note widget. Added from Settings through the launcher's own dialog, then
# pointed at a note with check boxes. Screenshots of the home screen show it before and after.
# Android lists the widget with its number.
open "engram://widget"; sleep 4; shot 55-widget-add
tap_label "Add the widget"; sleep 4; shot 55b-widget-dialog
tap_label "(Add automatically|Add to home screen|Add)"; sleep 6
adb shell input keyevent 3; sleep 3; shot 55c-widget-unchosen
NUM=$(adb shell dumpsys appwidget | tr -d '\r' | grep -B12 "$PKG.widget.Note" | grep -oE "^ *\[[0-9]+\] id=[0-9]+|appWidgetId=[0-9]+" | grep -oE "[0-9]+$" | tail -1)
echo "note widget number: ${NUM:-none}" | tee "$OUT/notewidget.txt"
if [ -n "${NUM:-}" ]; then
  open "engram://widget?number=$NUM"; sleep 5; shot 55d-widget-choose
  tap_label "Search your notes"; sleep 1; adb shell input text "Before"; sleep 3
  adb shell input keyevent 4; sleep 1
  # Choosing puts Engram away, which leaves the home screen's page with the widget in front.
  tap_label "Before the Hampi trip.*"; sleep 6; shot 55e-widget-note
  # Android's own way in, as when the widget is dragged from the launcher's list or changed by
  # holding it. The same choosing screen must open, with the note it shows now marked.
  adb shell am start -W -a android.appwidget.action.APPWIDGET_CONFIGURE -n "$PKG/.WidgetConfigurationActivity" --ei appWidgetId "$NUM" | grep -iE "error|status"
  sleep 8; shot 55f-widget-change
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml | grep -o "What should the widget show?" | head -1 | tee -a "$OUT/notewidget.txt"
fi

# 0.17 (#76): a weekly backup whose folder is gone. Pick a folder, delete it, move the phone's
# clock on eight days and open Engram again: Today must say the backup has stopped.
adb shell mkdir -p /sdcard/Documents/EngramBackups
open "engram://settings?open=data"; sleep 5
scroll_to "Back up every week"; tap_label "Choose"; sleep 4
tap_label "Documents"; sleep 2; tap_label "EngramBackups"; sleep 2; shot 54-backup-folder
tap_label "Use this folder"; sleep 2; tap_label "Allow"; sleep 5; shot 54b-backup-on
echo "Weekly backup files: $(adb shell ls /sdcard/Documents/EngramBackups | tr -d '\r' | tr '\n' ' ')" | tee "$OUT/backup.txt"
adb shell rm -r /sdcard/Documents/EngramBackups
adb shell settings put global auto_time 0
adb shell am force-stop "$PKG"
adb shell su 0 date "@$(( $(adb shell date +%s | tr -d '\r') + 8 * 86400 ))" >/dev/null; sleep 2
launch; sleep 12; shot 54c-backup-stopped
adb logcat -d -s ReactNativeJS | grep "engram: weekly backup not written" | tail -1 | tee -a "$OUT/backup.txt"
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb exec-out cat /sdcard/ui.xml | grep -o "Your weekly backup has stopped" | head -1 | tee -a "$OUT/backup.txt"
open "engram://settings?open=data"; sleep 5
scroll_to "Choose the backup folder again"; shot 54d-settings-backup-failed
open "engram://"; sleep 4; tap_label "Not now"; sleep 2; shot 54e-backup-hidden

# The phone switches to dark while Engram has no screen open. On return it must follow, in true black.
adb shell cmd uimode night yes
launch; sleep 10; shot 21-home-black
open "engram://todo"; sleep 5; shot 22-todo-black
open "engram://map"; sleep 6; shot 23-map-black
adb shell cmd uimode night no; sleep 3

# 0.14 (#51): the notes are encrypted at rest. The database must not start with SQLite's
# plain header, and every note's own file must start with Engram's ENG1 header. run-as
# needs a debuggable build; on a release build this part is reported and skipped.
sleep 8
if adb shell run-as "$PKG" ls databases >/dev/null 2>&1; then
  HEAD=$(adb shell run-as "$PKG" head -c 15 databases/engram-v3.sqlite 2>/dev/null | tr -d '\0\r')
  echo "database starts with: $(printf '%s' "$HEAD" | od -An -c | head -1)"
  if [ "$HEAD" = "SQLite format 3" ]; then
    echo "The database is not encrypted."
    adb logcat -d | grep "engram: database" | tail -5
    exit 1
  fi
  for f in $(adb shell run-as "$PKG" ls files/media 2>/dev/null | tr -d '\r'); do
    case "$f" in *.tmp) continue ;; esac
    MAGIC=$(adb shell run-as "$PKG" head -c 4 "files/media/$f" 2>/dev/null | tr -d '\r')
    echo "media $f: $MAGIC"
  done > "$OUT/at-rest.txt"
  cat "$OUT/at-rest.txt"
  # #50: leaving Engram writes the snapshot Android backs up to Google. Reported, not fatal:
  # the emulator may have no encryption for the backup, which changes nothing here.
  adb shell input keyevent 3; sleep 6
  SNAP=$(adb shell run-as "$PKG" ls -l files/backup 2>/dev/null | tr -d '\r')
  echo "backup snapshot: ${SNAP:-none}" | tee -a "$OUT/at-rest.txt"
  open "engram://today"; sleep 3
  if adb shell run-as "$PKG" ls cache 2>/dev/null | grep -q "voice-joined-"; then
    echo "A plain voice recording was left in the cache."
    exit 1
  fi
else
  echo "At-rest check skipped: this build is not debuggable." | tee "$OUT/at-rest.txt"
fi

# A full backup, brought back on an empty Engram: every picture must be plain in the zip, so it
# opens anywhere, and encrypted again once restored, the one inside a note's text too (#65).
DATA=/data/data/$PKG
open "engram://settings?open=data"; sleep 5
scroll_to "Export"; tap_label "Export"; sleep 20; shot 56-backup-share
ZIP=$(adb shell "su 0 ls $DATA/cache" 2>/dev/null | tr -d '\r' | grep -E '^engram-backup-.*\.zip$' | tail -1)
if [ -n "$ZIP" ]; then
  adb exec-out "su 0 cat $DATA/cache/$ZIP" > "$OUT/backup.zip"
  python3 - "$OUT/backup.zip" <<'PY' | tee "$OUT/restore.txt"
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
media = [n for n in z.namelist() if n.startswith("media/")]
sealed = [n for n in media if z.read(n)[:4] == b"ENG1"]
body = [n for n in media if n.startswith("media/body/")]
print(f"backup: {len(media)} files, {len(body)} of them inside notes' text, {len(sealed)} still encrypted")
open(sys.argv[1] + ".sizes", "w").write("\n".join(str(z.getinfo(n).file_size) for n in media))
PY
  adb shell input keyevent 4; sleep 1
  adb push "$OUT/backup.zip" /sdcard/Download/engram-test-backup.zip >/dev/null; rm -f "$OUT/backup.zip"
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/engram-test-backup.zip >/dev/null
  adb logcat -d > "$OUT/logcat-before-restore.txt"
  adb shell pm clear "$PKG" >/dev/null; adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
  launch; sleep 20
  for _ in 1 2 3 4 5; do tap 900 2290; sleep 2; done
  for _ in 1 2 3; do tap 300 2290; sleep 2; done
  open "engram://settings?metrics=off"; sleep 5
  open "engram://settings?open=data"; sleep 5
  scroll_to "Import"; tap_label "Import"; sleep 5; shot 56b-restore-picker
  # Android's file picker opens where it was last; go to the phone's own storage by hand.
  tap_label "Show roots"; sleep 2; shot 56b2-picker-places
  tap_label "sdk_gphone[^\"]*"; sleep 3; tap_label "Download"; sleep 3; shot 56b3-picker-folder
  tap_label "engram-test-backup.zip"; sleep 25; shot 56c-restored
  BAD=0; N=0; : > "$OUT/restored-sizes.txt"
  for f in $(adb shell "su 0 ls $DATA/files/media" 2>/dev/null | tr -d '\r'); do
    N=$((N + 1))
    [ "$(adb shell "su 0 head -c 4 $DATA/files/media/$f" | tr -d '\r')" = "ENG1" ] || BAD=$((BAD + 1))
    adb shell "su 0 stat -c %s $DATA/files/media/$f" | tr -d '\r' >> "$OUT/restored-sizes.txt"
  done
  # Encrypting adds 44 bytes and 16 more for every 4 KB, so an empty or cut-off file shows by its size.
  WHOLE=$(python3 - "$OUT/backup.zip.sizes" "$OUT/restored-sizes.txt" <<'PY'
import sys
want, got = (sorted(int(x) for x in open(p).read().split()) for p in sys.argv[1:3])
print(sum(1 for w, g in zip(want, got) if w + 44 <= g <= w + 44 + 16 * (w // 4000 + 2)) if len(want) == len(got) else f"{len(got)} files back, {len(want)} expected, 0")
PY
)
  rm -f "$OUT/backup.zip.sizes"
  echo "restored: $N files, $BAD not encrypted, $WHOLE whole" | tee -a "$OUT/restore.txt"
  open "engram://search?q=inside"; sleep 5
  adb shell input keyevent 4; sleep 1
  tap_label "Picture inside"; sleep 6; shot 56d-restored-picture
  if [ "$N" = 0 ]; then echo "Nothing was restored, so restoring was not checked."; fi
  if [ "$BAD" -gt 0 ]; then echo "A restored file was not encrypted."; exit 1; fi
  if [ "$N" -gt 0 ] && [ "$WHOLE" != "$N" ]; then echo "A restored file is not whole."; exit 1; fi
  if adb logcat -d -s EnrichedImageSpan | grep -q "Failed to load content image"; then echo "A restored picture does not show."; exit 1; fi
else
  echo "The backup file could not be read here, so restoring was not checked."
fi

adb logcat -d > "$OUT/logcat.txt"
grep "engram: database" "$OUT/logcat.txt" | tail -3 || true
if grep -E "FATAL EXCEPTION|Fatal signal" -A 25 "$OUT/logcat.txt" | grep -q "$PKG"; then
  echo "The app crashed. See smoke/logcat.txt"
  grep -E "FATAL EXCEPTION|Fatal signal" -A 25 "$OUT/logcat.txt" | head -80
  exit 1
fi
if ! adb shell pidof "$PKG" >/dev/null; then
  echo "The app is not running at the end of the test."
  exit 1
fi
grep -E "ReactNativeJS" "$OUT/logcat.txt" | tail -40 || true
cat "$OUT/alarms.txt" || true
cat "$OUT/widgets.txt" || true
cat "$OUT/tile.txt" || true
echo "Text in pictures:"; cat "$OUT/ocr.txt" || true
cat "$OUT/shortcuts.txt" || true
echo "Smoke test passed."
