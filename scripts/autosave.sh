#!/usr/bin/env bash
# Checks that a new note is never lost: going back, switching apps, and Android closing
# Engram behind another app or while it is on screen. Run by scripts/smoke.sh on the
# emulator with Engram installed and past its tour; give it an APK to install that first.
#
#   scripts/autosave.sh [path/to/engram-x86_64.apk]
#
# Every check runs, then the script fails if any of them did. Screenshots go to ./smoke.
set -uo pipefail

APK="${1:-}"
PKG=dev.pavitra.engram
OUT=smoke
mkdir -p "$OUT"
REPORT="$OUT/autosave.txt"
: > "$REPORT"
FAILED=0

shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
key() { adb shell input keyevent "$1"; }
words() { adb shell input text "${1// /%s}"; sleep 1; }
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
# The old dump goes first, so that a dump that fails is never answered from the last one.
dump() {
  local i
  for i in 1 2 3; do
    adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml" >/dev/null 2>&1
    adb shell "[ -s /sdcard/ui.xml ]" && { adb exec-out cat /sdcard/ui.xml | tr '>' '\n'; return 0; }
    sleep 1
  done
  echo "the screen could not be read" >&2
}
# How many elements on screen have exactly this text (a pattern).
seen() { dump | grep -cE " text=\"$1\"" || true; }
# The same for the note open on screen, with words anywhere in its own text. A group can be named after them too.
in_note() { dump | grep -cE " text=\"[^\"]*$1[^\"]*\".*EditText" || true; }
tap_label() {
  local box="" i x1 y1 x2 y2
  for i in 1 2 3; do
    box=$(dump | grep -iE "(text|content-desc)=\"$1\"" | head -1 | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p')
    [ -n "$box" ] && break
    sleep 1
  done
  if [ -z "$box" ]; then echo "not found: $1"; return 1; fi
  read -r x1 y1 x2 y2 <<<"$box"; adb shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}
hide_keyboard() { adb shell dumpsys input_method | grep -q "mInputShown=true" && { key 4; sleep 1; }; return 0; }
# The system's own way to end an app: the process goes, with nothing said to it first.
end_engram() {
  local pid
  pid=$(adb shell pidof "$PKG" | tr -d '\r')
  [ -n "$pid" ] && adb shell "su 0 kill -9 $pid"
  sleep 2
  [ -z "$(adb shell pidof "$PKG" | tr -d '\r')" ] || echo "Engram is still running after being closed"
}
# Types a word and ends Engram a moment after its last letter, all on the phone, so that adb's own delays don't count.
type_and_end() { # word, seconds
  adb shell "p=\$(pidof $PKG); input text $1; sleep $2; su 0 kill -9 \$p"; sleep 2
}
start_again() { launch; sleep 10; }
expect() { # what, wanted, got
  if [ "$2" = "$3" ]; then echo "ok    $1" | tee -a "$REPORT"
  else echo "FAIL  $1: wanted $2, got $3" | tee -a "$REPORT"; FAILED=$((FAILED + 1)); fi
}
# Finds a note by a word in its body and counts it by its title, so doubles show up.
# Search is closed again after each look: opened over an earlier search it keeps the old words.
notes() {
  local n
  open "engram://search?q=$1"; sleep 4
  [ "$(seen "$1")" = 0 ] && echo "search did not open on: $1" >&2
  n=$(seen "$2")
  hide_keyboard; key 4; sleep 1
  echo "$n"
}

if [ -n "$APK" ]; then
  adb shell settings put global hide_error_dialogs 1 || true
  sleep 20
  adb install -r "$APK" || exit 1
  adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true
  launch; sleep 25
  tap_label "Skip the tour"; sleep 4
  open "engram://settings?metrics=off"; sleep 5
fi

# 1. Back saves, and asks nothing.
open "engram://compose"; sleep 5
words "Plum back"; key 66; sleep 1; words "written then backplum"
hide_keyboard; key 4; sleep 2; shot 60-back-saves
expect "back asks nothing" 0 "$(seen 'Discard this note.')"
tap_label "Discard" >/dev/null && sleep 1
expect "back keeps the note, once" 1 "$(notes backplum 'Plum back')"

# 2. The X does the same.
open "engram://compose"; sleep 5
words "Fig close"; key 66; sleep 1; words "written then closefig"
tap_label "Close.*"; sleep 2
expect "the X asks nothing" 0 "$(seen 'Discard this note.')"
tap_label "Discard" >/dev/null && sleep 1
expect "the X keeps the note, once" 1 "$(notes closefig 'Fig close')"

# 3. Another app, then Android closes Engram behind it.
open "engram://compose"; sleep 5
words "Kiwi switch"; key 66; sleep 1; words "written then switchkiwi"
key 3; sleep 3; end_engram; start_again
expect "a note is kept when Engram is closed behind another app, once" 1 "$(notes switchkiwi 'Kiwi switch')"
shot 61-kept-after-switching

# The same with no pause after the last word, so only the save made on the way out can have caught it.
open "engram://compose"; sleep 5
words "Mango quick"; key 66; sleep 1
adb shell "input text quickmango; input keyevent 3"; sleep 3; end_engram; start_again
expect "words typed just before switching are kept" 1 "$(notes quickmango 'Mango quick')"

# And for a note that was already saved.
open "engram://latest"; sleep 6
adb shell input tap 400 540; sleep 2
adb shell "input text editedmango; input keyevent 3"; sleep 3; end_engram; start_again
open "engram://latest"; sleep 6; shot 61b-edit-kept
expect "an edit made just before switching is kept" 1 "$(in_note editedmango)"
hide_keyboard; key 4; sleep 1

# 4. Closed while still on screen (a crash, the battery).
open "engram://compose"; sleep 5
words "Pear front"; key 66; sleep 1; words "written then frontpear"; sleep 4
end_engram; start_again
expect "a note is kept when Engram is closed on screen, once" 1 "$(notes frontpear 'Pear front')"

# The same right after the last word: a new note, then one that was already saved.
open "engram://compose"; sleep 5
words "Lychee fast"; key 66; sleep 1
type_and_end fastlychee 0.8; start_again
expect "a new note has the words typed just before Engram was closed on screen" 1 "$(notes fastlychee 'Lychee fast')"
open "engram://latest"; sleep 6
adb shell input tap 400 540; sleep 2
type_and_end editedlychee 0.8; start_again
open "engram://latest"; sleep 6; shot 61c-edit-kept-on-screen
expect "a saved note has the words typed just before Engram was closed on screen" 1 "$(in_note editedlychee)"
hide_keyboard; key 4; sleep 1

# A title changed just before the end: other notes that name it follow at the next launch.
open "engram://compose?title=Pointer&text=see%20%5B%5BPapaya%5D%5D"; sleep 6; words " papayalink "; hide_keyboard; key 4; sleep 4
open "engram://compose?title=Papaya"; sleep 6; words "plainwords"; hide_keyboard; key 4; sleep 4
open "engram://latest"; sleep 6
tap_label "Papaya"; sleep 2; key 123; sleep 1
type_and_end tree 0.8; start_again
open "engram://search?q=papayalink"; sleep 5; shot 61d-renamed
expect "a note that names a renamed one follows it" 1 "$(seen '[^\"]*\[\[Papayatree\]\][^\"]*')"
hide_keyboard; key 4; sleep 1

# 5. Away and back, more words, away again, back: one note, with all of it.
open "engram://compose"; sleep 5
words "Lime again"; key 66; sleep 1; words "first part"
key 3; sleep 3; launch; sleep 4
shot 62-still-writing
words " and secondlime"; key 3; sleep 2; launch; sleep 4
hide_keyboard; key 4; sleep 3
expect "leaving twice makes one note, with the later words" 1 "$(notes secondlime 'Lime again')"

# 6. Save, back and Home all at once.
open "engram://compose"; sleep 5
words "Date race"; key 66; sleep 1; words "written then racedate"
hide_keyboard
adb shell "input tap 930 212; input keyevent 4; input keyevent 3"; sleep 4; launch; sleep 4
expect "Save, back and Home together make one note" 1 "$(notes racedate 'Date race')"

# 7. Nothing written, nothing kept: an empty note, an untouched template, words taken back.
open "engram://compose"; sleep 5
hide_keyboard; key 4; sleep 2
open "engram://compose"; sleep 5; shot 62b-untouched; dump | grep -oE ' text="[^"]+"' | tr '\n' ' '; echo
tap_label "Idea"; sleep 2; key 3; sleep 2; launch; sleep 3; hide_keyboard; key 4; sleep 2
tap_label "Discard" >/dev/null && sleep 1
expect "an untouched template is not kept" 0 "$(notes smallest 'The idea.*')"
open "engram://compose"; sleep 5
words "Quince"; sleep 4
for _ in 1 2 3 4 5 6; do key 67; done; sleep 1
hide_keyboard; key 4; sleep 2
tap_label "Discard" >/dev/null && sleep 1
expect "words taken back leave no note" 0 "$(notes quince 'Quince')"

# 8. A decision still comes back in three months, however the note was left.
open "engram://compose"; sleep 5
# It is further along the row of templates.
adb shell input swipe 950 393 150 393 300; sleep 1; shot 63-templates
tap_label "Decision"; sleep 3
words "move to decisionpapaya"; sleep 1; shot 63-decision
key 3; sleep 3; end_engram; start_again
open "engram://latest"; sleep 6; shot 63b-decision-kept
tap_label "More actions"; sleep 2; shot 63c-decision-menu
expect "a decision still comes back" 1 "$(seen 'Stop bringing this back')"
key 4; sleep 1

# 9. A table goes with its note.
open "engram://compose?title=Melon%20table"; sleep 5
words "tablemelon"
# The table button is at the far end of the format bar, which sits on the keyboard.
adb shell input swipe 950 1443 100 1443 300; sleep 1; shot 63d-format-bar
tap_label "Table"; sleep 3
tap_label "Row 1, column 1"; sleep 1; words "Rindword"; sleep 1; shot 63e-table-filled
key 3; sleep 3; end_engram; start_again
expect "a note is found by a word in its table" 1 "$(notes rindword 'Melon table')"

# 10. An untitled line with a time in it still sets its reminder.
open "engram://compose"; sleep 5
key 66; sleep 1; words "Call the grocer tomorrow 9am"
hide_keyboard; key 4; sleep 3; shot 64-reminder-from-words
open "engram://todo"; sleep 5; shot 64b-todo
expect "a time in the words sets a reminder" 1 "$(seen 'Call the grocer tomorrow 9am')"

# 11. The capture bar: what was typed is there again, then sends as one note.
open "engram://"; sleep 5
# The emulator sometimes loses the tap, and then the words go nowhere: tap again until they show.
for _ in 1 2 3; do
  adb shell input tap 420 2221; sleep 2; words "Guava barline"
  [ "$(seen 'Guava barline')" = 0 ] || break
done
shot 65-capture-bar-typed
expect "the words are in the capture bar" 1 "$(seen 'Guava barline')"
key 3; sleep 3; end_engram; start_again; shot 65b-capture-bar-kept
expect "the capture bar keeps its words" 1 "$(seen 'Guava barline')"
if tap_label "Save thought"; then sleep 3; else open "engram://"; fi
end_engram; start_again
expect "the words from the capture bar made one note" 1 "$(notes guava 'Guava barline')"
open "engram://"; sleep 4
expect "the capture bar is empty once sent" 0 "$(dump | grep -c 'text="Guava barline".*EditText' || true)"

# 12. Expanding a typed capture opens the one saved thought, not a blank draft.
open "engram://"; sleep 4
adb shell input tap 420 2221; sleep 2; words "Apricot expandonly"
expect "draft has words before expansion" 1 "$(seen 'Apricot expandonly')"
tap_label "Open this thought in the full note editor"; sleep 5; shot 66-capture-expanded
expect "full editor contains the captured words" 1 "$(in_note 'Apricot expandonly')"
hide_keyboard; key 4; sleep 3; end_engram; start_again
expect "expanded draft is one saved note" 1 "$(notes expandonly 'Apricot expandonly')"
open "engram://"; sleep 4
expect "expanded capture no longer occupies the bar" 0 "$(dump | grep -c 'text="Apricot expandonly".*EditText' || true)"

echo; echo "Autosave checks:"; cat "$REPORT"
if [ "$FAILED" -gt 0 ]; then echo "$FAILED of the autosave checks failed."; exit 1; fi
