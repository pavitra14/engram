#!/usr/bin/env bash
# How long typed words wait before they are saved, and how many letters go when Engram is ended in mid-typing.
set -uo pipefail
PKG=dev.pavitra.engram
R=/tmp/speed.txt; : > $R
say() { echo "RESULT $*" | tee -a $R; }
key() { adb shell input keyevent "$1"; }
open() { adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" >/dev/null; }
launch() { adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
dump() { local i; for i in 1 2 3; do adb shell "rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml" >/dev/null 2>&1; adb shell "[ -s /sdcard/ui.xml ]" && { adb exec-out cat /sdcard/ui.xml | tr '>' '\n'; return; }; sleep 1; done; }
tap_label() { local b x1 y1 x2 y2; b=$(dump | grep -iE "(text|content-desc)=\"$1\"" | head -1 | sed -nE 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/p'); [ -n "$b" ] || { echo "not found $1"; return 1; }; read -r x1 y1 x2 y2 <<<"$b"; adb shell input tap $(((x1+x2)/2)) $(((y1+y2)/2)); }
LETTERS="z a b c d e f g h i j k l m n o p q r s t u v w x y a b c d e f g h i j k l m n o p q r s t u v w x y"
# One letter at a time, then the process is ended in the middle of it.
steady_and_end() { adb logcat -c; adb shell dumpsys gfxinfo $PKG reset >/dev/null; adb shell "p=\$(pidof $PKG); s=\$(date +%s%N); input text z; for c in $LETTERS; do input text \$c; done; e=\$(date +%s%N); echo typed 52 letters in \$(( (e - s) / 1000000 )) ms; su 0 kill -9 \$p"; report "$1"; sleep 2; }
steady() { adb logcat -c; adb shell dumpsys gfxinfo $PKG reset >/dev/null; adb shell "input text z; for c in $LETTERS; do input text \$c; done; sleep 5"; report "$1"; }
report() {
  adb logcat -d -s ReactNativeJS | grep engram-t > /tmp/l.txt || true
  echo "--- $1"; cat /tmp/l.txt
  say "$1: $(grep waited /tmp/l.txt | sed -E 's/.*waited=([0-9]+) write=([0-9]+).*/\1 \2/' | sort -n | awk '{w[NR]=$1; s+=$2; if($2>m)m=$2} END{if(NR)printf "saves=%d wait median=%d max=%d, write mean=%d max=%d", NR, w[int((NR+1)/2)], w[NR], s/NR, m; else printf "no save"}')"
  say "$1: js $(grep ' js ' /tmp/l.txt | sed -E 's/.*max=([0-9]+) over66=([0-9]+).*/\1 \2/' | awk '{if($1>m)m=$1; o+=$2} END{printf "longest stall=%d ms, stalls over 66 ms=%d", m, o}')"
  say "$1: $(adb shell dumpsys gfxinfo $PKG 2>/dev/null | grep -E 'Total frames|^Janky frames:|95th' | head -3 | tr '\n' ' ' | tr -d '\r')"
}
# The letters that are there after a restart, of the 52 typed.
left() { launch; sleep 10; open "engram://latest"; sleep 6; local t; t=$(dump | grep -oE 'zza?b?[a-z]*' | awk '{ if (length($0) > length(m)) m=$0 } END { print m }'); say "$1: kept ${#t} of 52 letters"; key 4; sleep 1; }

adb shell settings put global hide_error_dialogs 1 || true
sleep 15
adb install -r "$1" || exit 1
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
launch; sleep 25
tap_label "Skip the tour"; sleep 4
open "engram://settings?metrics=off"; sleep 5; key 4; sleep 1
open "engram://samples"; sleep 12


# A title changed and Engram ended at once: at the next launch, the note that names it follows.
open "engram://compose?title=Pointer&text=see%20%5B%5BPapaya%5D%5D"; sleep 6; adb shell input text "%spapayalink%s"; sleep 2; key 4; sleep 1; key 4; sleep 4
open "engram://compose?title=Papaya"; sleep 6; adb shell input text plainwords; sleep 2; key 4; sleep 1; key 4; sleep 4
open "engram://latest"; sleep 6; tap_label "Papaya"; sleep 2; key 123; sleep 1
adb shell "p=\$(pidof $PKG); input text tree; sleep 0.8; su 0 kill -9 \$p"; sleep 2; launch; sleep 12
open "engram://latest"; sleep 6; echo "latest: $(dump | grep -oE ' text="[^"]+"' | tr '\n' ' ' | cut -c1-300)"
open "engram://search?q=papayalink"; sleep 5; D=$(dump | grep -oE ' text="[^"]+"' | tr '\n' ' '); echo "search: ${D:0:400}"
case "$D" in *'[[Papayatree]]'*) say "renamed title, ended at once: the note that names it followed";; *) say "renamed title, ended at once: NOT followed";; esac
key 4; sleep 1; key 4; sleep 1; launch; sleep 3

texts() { dump | grep -E 'EditText|focused="true"' | sed -E 's/.*text="([^"]{0,40})[^"]*".*class="([^"]*)".*focused="([^"]*)".*bounds="([^"]*)".*/[\1] \2 focused=\3 \4/' | head -6; adb shell dumpsys window | grep -m1 mCurrentFocus; }
# A long note: 20,000 characters of plain words, then 60,000.
for n in 20 40; do
  P=$(python3 -c "w='river%20stone%20cloud%20ember%20maple%20'; print(w*($n*1000//30))")
  open "engram://compose?title=Long$n&text=$P"; sleep 8
  texts; tap_label "Title" || adb shell input tap 400 300; sleep 1; key 123; key 66; sleep 1; adb shell input text q; sleep 3; texts
  steady "new long note, ${n}k"
  adb shell input keyevent 3; sleep 6; launch; sleep 3; key 4; sleep 1; key 4; sleep 3; launch; sleep 3
  open "engram://latest"; sleep 8; texts
  adb shell input tap 400 700; sleep 2; adb shell input text q; sleep 3; texts
  steady "saved long note, ${n}k"
  key 3; sleep 6; launch; sleep 2; key 4; sleep 1; key 4; sleep 3; launch; sleep 3
done
for i in 1 2; do
  open "engram://compose"; sleep 5; adb shell input text Title$i; key 66; sleep 2
  steady_and_end "new note, run $i"; left "new note, run $i"
  # The edit goes on a line of its own, so that its letters are counted apart from the note's.
  open "engram://compose"; sleep 5; adb shell input text Saved$i; key 66; sleep 1; adb shell input text plain; sleep 5; key 4; sleep 1; key 4; sleep 4
  open "engram://latest"; sleep 6; adb shell input tap 400 540; sleep 2; adb shell input text 5; sleep 1
  steady_and_end "saved note, run $i"; left "saved note, run $i"
done
open "engram://"; sleep 5; adb shell input tap 420 2221; sleep 2; adb shell input tap 420 2221; sleep 2; texts
steady "capture bar"; key 4; sleep 1
echo; echo "SUMMARY"; cat $R
