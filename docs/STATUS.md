# Status

_Last updated: 30 Dec 2026. 0.17.0 (`versionCode` 17) is live on Google Play and is the latest release on GitHub; 0.18.0 (`versionCode` 18) is in Play closed testing and on GitHub as the pre-release `v0.18.0-rc.1` (commit bcf2e26), at the owner's word on 30 Dec 2026 (the owner tests it there and promotes it by hand). It holds #91 and #92. #86 to #90 (milestone `v0.18.0`) are not fixed in it and stay open. Update this file whenever you finish work._

> **18 Nov 2026:** the `metrics` flag is switched **on** in Supabase at the owner's request. Phones whose owner said yes to usage counts now send one anonymous daily total through `record_usage`. Turn it off in `public.feature_flags` to stop all sending.

## Where things are

- **For 0.18, words are saved as they are typed (28 Dec 2026, D83).** The owner: "The problem where notes do not save automatically when app is sent to background is really annoying. Set to auto save faster". New notes, saved notes and the capture bar now all write 150 ms after the last letter and every 300 ms in steady typing. Before, a new note waited one to four seconds and a saved note wrote nothing until it was left. On the emulator, ending Engram in the middle of typing 52 letters now loses 1 to 3 of them; before, a new note lost 6 to 10 and a saved note all 52. A title changed just before the end is followed by the notes that name it at the next launch. `scripts/autosave.sh` now also ends Engram less than a second after the last letter, on a new and a saved note, and in the middle of changing a title. **Not verified:** a real phone, and a note longer than 40,000 characters.
- **For 0.18, a new note saves itself (26 Dec 2026, D82).** The owner lost a note on 25 Dec by switching apps, and asked: "Instead of prompt, save automatically", then "Fix and merge the issue with 0.18. But don't release yet". The new-note screen now saves on back, the X, going behind another app and while typing; the "Discard this note?" question is gone, and "Note saved" offers Delete. The capture bar lost its words the same way and now keeps them. Notes that were already saved had a fault of their own: an edit was written only once Engram was back on screen, so 0.17 loses it if Android closes Engram first (seen on the emulator); fixed too. The row of templates on a new note, which vanished as the screen opened, stays until something is typed. The lost note can't be brought back: 0.17 never wrote it anywhere. `scripts/autosave.sh` (run by the smoke test) closes Engram behind another app and on screen, and checks each note is there once. **Not verified:** a real phone, app lock with a real PIN, and Android's own low-memory closing (the test ends the process itself).
- **0.17 (started 24 Dec 2026, owner: "go ahead and just do it"):** fixes first, then memory (#68, Google Play enforces its limits from 15 Feb 2027), then feedback and rating links (#75), the backup warning (#76), a licenses screen and, last, the note or notebook widget (#77). The owner dropped the phone check that #65 was waiting for ("there is no phone check on me, use your system only"), so it rests on the emulator test. Production is the owner's step in Play Console.
  - **Small fixes, done:** #74 (an `-rc` or `-alpha` release is never offered by the update notice, whatever GitHub's pre-release mark says), #69 (Settings remembers for the rest of the launch that another try was asked for), #70 (a GIF inside a note is started after decoding, in the editor patch; the emulator test now places one and checks that it moves), #71 (comments in `repo.ts`). Not tried on a phone. #69's failed-encryption state can't be reached by the emulator test.
  - `supabase/migrations/0006_lock_down_advisor_findings.sql` is the SQL that has been live since 14 Dec 2026, added to the repo as it was applied.
- **0.17, notes that lost their picture (25 Dec 2026):** from 0.14 to 0.16, a picture placed in a note whose words had no formatting (no bold, list, heading or link) was dropped when the note was saved, because `isFormatted` did not count `<img>` and the note was kept as words alone. Opening such a note from a Notion import or a restore did the same. Found by the emulator test for #65; the 0.16.0 run had shown it too, in screenshot 47e. Fixed, and a note that is only a picture can now be saved. The lost pictures' files are still on the phone, but no note points at them; a note that had its picture before an edit still has it in its version history. Bringing the files back into notes is not built.
- **0.17, files used before they were written (25 Dec 2026):** `expo-file-system` finishes `write`, `move` and `copy` later, and sixteen places did not wait (restores, notes brought in, exports, joined voice recordings, the Google backup copy, moving an unreadable database aside). All wait now, and lint fails on a new one (D81). The emulator test restores a backup into an empty Engram and checks each file.
- **0.17, memory (24 Dec 2026, #68):** measured by `scripts/memory.sh` on an Android 16 emulator with 4 GB, 1,000 notes and 30 real 12-megapixel photos shared in. Google Play counts anonymous memory plus swap; its limits for a 4 GB phone are 2 GB in use, 1 GB hidden, and 200 MB of pictures hidden. Ask your notes is off and was not measured, and stays open on #68. **Not verified:** a real phone, and Play's own numbers.

  | MB, pictures in brackets | 0.16 (two runs) | 0.17 |
  | --- | --- | --- |
  | Scrolled past the photos | 2,138 (1,665) and 1,711 (1,342) | 413 (60) |
  | Hidden for a minute after them | 1,844 (1,496) and 1,364 (1,036) | 391 (75) |
  | Hidden for a minute, linking by meaning on | 1,306 (902) and 981 (578) | 459 (89) |
  | Hidden for five minutes, linking by meaning on | 1,298 (902) and 968 (578) | 446 (89) |

  Nearly all of the gain is from reading the words in one photo at a time (D78). Without photos, 0.16 held 323 MB hidden and 0.17 holds 286 to 316. One baseline run logged a crash on a React Native thread as the first photos came in; it did not come back in the next baseline or in any 0.17 run, and its cause is not known.
- **0.17, older pictures inside notes (24 Dec 2026, #65):** the start-up sweep now encrypts them too, D80. Settings counts every file in one line. The emulator test swaps in a plain picture, restarts, and checks that it is encrypted and still shows. The website's privacy page needs the same change at release. **Not verified:** an update from 0.15 or older with real pictures.
- **0.17, note or notebook widget (24 Dec 2026, #77):** a fourth widget, `Note`. Android opens `ConfigureWidget` when it is put down or changed, which hands over to `engram://widget?number=N` (`src/app/widget.tsx`), where a note, a notebook or Inbox is chosen; Settings, Capture has a row that adds it. Choices are in `meta.widget_picks`, by Android's widget number; what each one shows is in the encrypted widget file. Boxes are shown ticked or not, for reading only. A deleted note says so and offers another. The widget library keeps each drawn widget as an unencrypted picture in private storage until it is redrawn or removed; the privacy policy and Settings say so, and the website's privacy page needs the same line at release. With app lock on this widget shows no words (D79); the To do and From your notes widgets still show titles, as before. See `notewidget.logic.ts` for the rules. **Not verified:** real launchers (Samsung, Pixel), resizing, long-press "change", large text on a phone.
- **0.17, backup warning (24 Dec 2026, #76):** Today shows a card when the weekly backup could not be written, or is more than 10 days old after this launch tried it, and when the Google copy has grown past 24 MB. "Choose a folder" writes a backup at once and clears it; "Not now" hides it for a week (a month for Google). Settings, Data says the last try failed and offers the folder again. The rule is `backupWarning` in `backupwarning.logic.ts`. A last backup dated in the future (the clock was wrong) no longer stops new ones. The emulator test picks a folder, deletes it and moves the clock on; not tried on a phone or with a cloud folder (Drive, Dropbox).
- **0.17, feedback and licenses (24 Dec 2026):** Settings, Help has "Report a problem" (an email with the Engram and Android versions filled in) and "Rate Engram" (Google Play, or its page in the browser) (#75). The error screen offers the same email with its details. Settings, About has "Open source licenses", 117 libraries with their license texts, made by `npm run licenses`. **Not verified:** opening a real mail app and the Play Store app; the emulator has neither set up. **Before release:** the website's privacy page needs the "Report a problem" paragraph from `docs/PRIVACY.md`.
- **Production, 20 Dec 2026:** Play approved Engram for production. The owner asked to promote the closed-testing release `v0.16.0-rc.3` (version code 16) to production. The CI service account can only release to testing tracks, so the promotion is done by the owner in Play Console; a first production release cannot be staged, so it goes to everyone once Google's review passes. `main` after 9f4bcdd holds only a docs change, so version code 16 is the build. All 36 native libraries in the rc.3 bundle are aligned for 16 KB pages (checked with readelf); the bundle asks for no location permission. The owner sent version 16 to Google's review for production on 20 Dec 2026. Final GitHub release `v0.16.0` published the same day at the owner's yes (run 50665686510 on `release/v0.16.0`, an ordinary release, marked latest, with `engram-v0.16.0.apk` and `.aab`); its Play job failed as expected because Play refuses version code 16 a second time, and nothing was changed on Play.
- **Milestone `v0.16.0` (16 Dec 2026, owner asked "Fix all 4"):** made on 16 Dec with #48 moved in and #64 to #66 filed from the 14 Dec code scan. Merged to `main` on 19 Dec 2026 (PR #67, which closed #64 and #66; the build and emulator test passed). Released as `v0.16.0-rc.3` on 20 Dec 2026; #65 (moving pictures placed before 0.16 over to encryption) and #48 (the Expo SDK upgrade) moved to milestone `v0.17.0`. See D76.
  - **#64:** `KeyManager.resolve` makes no key when `allowNew` is false, also when Block Store answers with no key yet. An encrypted database with no key here waits five launches for it (`mayMakeKey('encrypted', ...)`, only Block Store's "no key yet" answers count).
  - **#66:** failed tries to encrypt the database are kept per app version with the last error; Settings says when it gave up and has "Try encrypting again".
  - **#65:** pictures placed inside a note from now on are encrypted. A `patch-package` patch lets the editor read `content://` through `MediaProvider`; the note keeps the file's own address and `NoteEditor` swaps it while the note is on screen (D76). Notion imports and restored body pictures are encrypted too; a full backup decrypts them into the zip. Pictures placed before 0.16 stay plain and Settings counts them; moving them over is left for a later release, so #65 stays open for that part. The emulator test now places a picture inside a note from the photo picker, saves it and opens it again (`47c` to `47e`), and fails if the editor logs that it couldn't read one.
  - **#48:** nothing left in Engram's own code. The crop screen went in 0.12. React Native 0.88.1's `Window.enableEdgeToEdge` (and `ReactModalHostView`, for every `Modal`) still sets the bar colours and cut-out mode, and SDK 58 has no newer React Native. **Correction, 24 Dec 2026:** the Expo SDK upgrade does not fix it. React Native 0.88.2 and 0.89.1 (the version SDK 59 uses) still make the same calls, so #48 has no milestone and waits for React Native to drop them. `expo` 58.1.3 exists (58.0.25 installed), not bumped: it keeps React Native 0.88.
  - **Not verified:** none of this ran on a phone; the Kotlin changes and the editor patch were first compiled by CI. Block Store's empty answer, a phone-to-phone transfer and a failing encryption can't be made on the emulator; check by hand. `docs/PRIVACY.md` now says pictures placed from 0.16 are encrypted; the website copy (`engram-web`, `app/privacy/page.tsx`) still needs the same line before 0.16 goes out.

- **0.16.0** (`versionCode` 16) is cut as `v0.16.0-rc.3` on 20 Dec 2026 at the owner's request ("i merged the 0.16 PR, but no release was pushed, push it"). A GitHub pre-release, uploaded to Play's closed testing track like rc.1 and rc.2; not promoted. What it holds: PR #67 (#64, #66, and encryption of pictures placed inside a note from now on, #65). The website's privacy page (`engram-web`, `app/privacy/page.tsx`) still needs the line on pictures inside a note before 0.16 goes to everyone.
- **0.15.0** (`versionCode` 15) is cut as `v0.15.0-rc.2` on 12 Dec 2026 at the owner's request ("Do an indepth static analysis of the code and fix everything and then prepare the next release (solve next release issues as well) and publish to github and play"). A GitHub pre-release, uploaded to Play's closed testing track like rc.1; not promoted. What it holds: the line under "Leave Engram?" (#61, `exitPrompt.logic.ts`), the / menu fix below, and fixes from a static review of the code: backup import could write outside the media folder through an escaped `/` in a file name, and a `%` in a shared file's name made the share fail (`names.logic.ts`); deleting a note could delete a file a sync conflict copy still used, and the trash clean-up left body pictures behind; Delete everything left photos, reminders and the Google snapshot; an open note was not saved when Engram went to the background; Back on a new note dropped its words without asking; plain export zips stayed in the cache; a failed snapshot write was not retried; a new phone with Block Store briefly unreachable made a new key and lost its Google backup (D75); a thread race and a file left open in `MediaProvider`. The rc.1 smoke test's empty "Links here" note was the test's fault: `adb shell am start -d` split the address at `&` (fixed in `smoke.sh`). Typecheck, lint and `npm run check` were clean before the review; the review was by reading the code.
- **0.14.0** (`versionCode` 14) is cut as `v0.14.0-rc.1` on 12 Dec 2026 at the owner's request ("build all issues marked for next release and upload the release to github as well as play"). It is a GitHub pre-release, so the in-app update check and the website do not offer it; CI uploads its bundle to Play's closed testing track (`PLAY_TRACK`, default `alpha`). Promote it to an ordinary release and to production only after the owner has tested it. What it holds: encryption on the phone (#51, D73), the Google backup snapshot (#50, D74), and the note features from `docs/design/mocks/notes/` (#52 to #60, D72).
- **Slash menu fix (12 Dec 2026, after rc.1, not released):** on the owner's phone, typing `/` on an empty line closed the keyboard and the menu never showed. The menu's list (up to 280 dp, plus its footer) squeezed the note's scroll area to almost nothing, the editor went out of sight and Android dropped its focus. The / menu and the [[ picker now size their list from the room left above the keyboard (`menuListHeight` in `slash.logic.ts`), keeping about 160 dp of the note in sight. Not yet tried on a phone. Separately, the emulator screenshots `45-slash-menu` and `47-link-picker` show the format bar and menus behind the keyboard on Android 14, so the smoke test cannot show the menu yet.
- **0.14 has not been tried on a real phone.** The encryption migration (SQLCipher export of an existing database, background sealing of old files), the content provider, Block Store and the Google backup were checked by unit checks, a JVM test of the Tink format, the CI build and the emulator smoke test only. The owner's test list is in `docs/release-notes.md`. If a migration goes wrong on a phone, the log line `engram: database:` says what happened, and the plain database is kept on any failure.
- `docs/PRIVACY.md` now describes encryption and the Google backup; the website copy (`pavitra14/engram-web`, `app/privacy/page.tsx`) still needs the same change before 0.14 goes to everyone.
- 0.12.0 (`versionCode` 12) was released as `v0.12.0-beta.7`, an ordinary release (owner asked to release it on 6 Dec 2026, then upload the AAB to Play themselves). 0.9.0 (`v0.9.0-beta.4`) was the first signed with the owner's key. `v0.8.0-beta.3` stayed a pre-release; 0.9 carried its changes. The website shows the latest ordinary release, so it moves from 0.7 to 0.9 within an hour of publishing. Work is pushed straight to `main`; every release is a `0.x` beta until the owner says otherwise.
- **Engram Cloud is switched off** by the `cloud` feature flag (D37). The code and the server side from 0.4 are still there. Status against issue #2 is in `CLOUD.md`.
- **Ask your notes is switched off** by the `ask` flag. Its model is not yet in `package.json` (see "Before turning Ask on" below).
- The old `v1.0.0`, `v2.0.0-beta.1` releases and the `redesign-diag` branch still need deleting by hand on GitHub. Branch deletion commands are in the owner's hands; the agent cannot delete them from a cloud session.
- **Website** live at https://engrm.app (17 Nov 2026; repo `pavitra14/engram-web`): landing page, Privacy Policy, Terms and contact (contact@engrm.app). README, LICENSE and the docs now link there.
- **Privacy Policy and Terms** are in `docs/PRIVACY.md` and `docs/TERMS.md` (17 Nov 2026) and published at https://engrm.app/privacy and /terms, which a Play Store listing can use. Written from the code, not reviewed by a lawyer. `LICENSE` is the Apache License 2.0 since 24 Dec 2026 (D77), with the credit in `NOTICE`; the name and logo are not covered (`assets/LICENSE.md`). From 13 Dec 2026 they name the laws of India and the courts at Jabalpur (the owner's choice). The app itself does not yet link to them from Settings.
- The owner's next test is on a Samsung S24 Ultra (see "Owner test list for 0.7" below).

### Before turning Ask on

- `react-native-executorch` needs the `llm` feature to fetch the chat model's native libraries. `package.json` lists only `textEmbeddings`. Add `llm` to `react-native-executorch.features` in the same commit as the flag change, then check the generated manifest and run a full CI build, since this changes native packaging. Not done yet on purpose: adding it now would start a build with no visible effect.
- Turn the flag on only after the owner decides: `update public.feature_flags set enabled = true where key = 'ask';`. It applies to every install, not only the owner's phone.

### Owner test list for 0.7 (S24 Ultra, not yet reported)

- A photo with Hindi text: does it read and show under the picture?
- Backup, then restore on a fresh install: do photos and recordings come back?
- Translation in a non-English language. If it fails, the message shown on the phone is the first thing to report.
- Quick Settings tile, icon shortcuts, app lock, focus timer, morning and evening notifications.
- Anything that crashes shows the crash screen; note what it says.

**Play, 27 Nov 2026:** uploading the 0.10 AAB, Play warned it drops 13,628 devices. The owner has not rolled it out, and no new release is to be published until the owner says so. The 0.9 and 0.10 bundles match on every filter (minSdk, ABI, native libraries, bundle config); 0.10 only adds two `required=false` features. So the comparison is likely against a different earlier bundle (probably one with 32-bit ARM). Tracked in #18 (milestone `v0.11.0-beta.6`), waiting on the Console's per-device reason. Owner decided the same day: phones only, oldest Android possible, big screens out of scope (D61).

**Release record (25 Nov 2026):** `v0.10.0-beta.5` published by run 45656212494 (build, emulator, release all green; main run also green) as an ordinary release with `engram-v0.10.0-beta.5.apk` and `.aab` (signed with the release key). `aapt2` shows `uses-feature-not-required` for screen.portrait and wifi; the permission list matches 0.9's APK (Play In-App Updates added none). Camera and microphone are still implied as required features (Play did not flag them); marking them optional is a possible follow-up. Website privacy page updated (engram-web 803aec5). Issues #12, #13, #17 closed; #16 closed as a duplicate; milestone closed.

**Release record (1 Dec 2026):** `v0.11.0-beta.6` published by a manual run (46692919847) on `release/v0.11.0-beta.6`, because a new branch at a commit `main` already has is skipped by `paths-ignore` (docs/CI.md); `gh workflow run android.yml --ref release/vX.Y.Z-beta.N` starts it. Build, emulator test and publish passed; `engram-v0.11.0-beta.6.apk` and `.aab` attached, an ordinary release. The first `main` run failed once on a flaky `react-native-executorch` library download in `npm ci` (HTTP 618) and passed on the next push. Issues #19 to #24 and #26 to #31 are closed, #26 with the phone measurements still to do; the milestone is closed. The Play device warning was fixed by the owner before this release.

**Release record (6 Dec 2026):** `v0.12.0-beta.7` published by a manual run (47643848690) on `release/v0.12.0-beta.7`, an ordinary release with `engram-v0.12.0-beta.7.apk` and `.aab`. Main run 47640875135 (build and emulator) green first. The emulator test now photographs the new themes, the evening nudge and notebooks (make one, move a note, filter Today). Manual runs did not publish screenshots, so the workflow now publishes them for `workflow_dispatch` too. The tag steps (`15b` to `15f`) had been tapping the group card that search shows above the notes; fixed to tap the note row. Owner uploads the AAB to Play. Website (engram-web 0bdf8d5): a "Make it yours" section (themes, notebooks, fonts, nudge), a grid of the 0.11 features, and screenshots from main run 47647120345. Issues #15, #25, #45, #46, #47 and #49 closed with dated comments; #48 left open (React Native's own edge-to-edge call remains). **Smoke test follow-up:** Settings keeps its scroll position between visits, so the `30b` search tap can land on a theme card; reset the scroll or scroll to top before tapping the search box.

## What 0.12 changes (6 Dec 2026, milestone `v0.12.0-beta.7`, released)

Pushed to `main` with `[skip ci]` at the owner's request; the owner publishes the release and closes the milestone. Checked locally: typecheck, lint, `npm run check` (new cases for the share-failure reasons and Today's order), `npx expo export --platform android`, and `npx expo prebuild` in a scratch copy (no `screenOrientation` on `MainActivity`; `configChanges` includes `orientation|screenSize`, so rotating does not restart the activity). **Not yet run on the emulator or a phone**: the first CI run is the release branch. Version bumped to 0.12.0 for the release; smoke.sh now photographs Settings (Look, Capture), Today in Sepia and Midnight, and notebooks (make, move a note, filter Today) via `engram://settings?theme=` and `?open=`.

- **#47 Sharing from Instagram (D66).** `handle-share.tsx` saves each item on its own, so one bad item no longer fails the others; a file is copied from the share library's cache copy first, then from the other app's `content://` address (`copySources`). If nothing could be kept, "Not saved" says why (`shareFailureReason` in `share.logic.ts`), shows a selectable "Details" line, and offers Try again and Dismiss; the share is cleared only after something is kept or on Dismiss. If words were kept but the file was not, the saved sheet says the picture (or video) itself was not saved. **Not verified:** a real Instagram share (needs a phone); what Instagram actually sent is still to be confirmed with the tester.
- **#45 New note hard to find on Today.** `today.logic.ts`: a "Latest" row (or "Last edited") sits right under the header whenever cards (pinned, question, calendar, to-dos, recall, "Worth another look", a link suggestion) are showing, and at the top of the Map layout; the list scrolls back to the top when the latest note changes. Settings, Appearance, "Order of notes": Newest first (default) or Last edited first (meta `today_order`; sorts and groups by `updated_at`, which also moves when a to-do is ticked). **Not verified:** on a populated phone.
- **#46 Note font (D65).** Notes are now set in **Inter** by default. Settings, Appearance, "Note font" lists every font in `src/lib/noteFonts.ts` (Inter, Source Sans 3, IBM Plex Sans, Phone default, Newsreader), each row's name set in its own font, under a live preview of a note; adding a font is one entry there (see the comment at the top). Fonts are bundled (two weights each, imported from their own folders) and loaded with `expo-font` when chosen or when the picker opens; notes stay in Inter until the chosen font is loaded. `useTheme().note` gives the styles; followed by list rows, to-do rows, the note editor, the share sheet card, the trash and the link-suggestion card; headings stay in Newsreader. `_layout.tsx` now imports only the Inter and Newsreader weights it uses, which drops 27 unused font files from the bundle. **Not verified:** the editor's bold, italic, lists and check boxes in each font, and Devanagari beside them.
- **#48 Edge-to-edge.** The camera ("scan paper") no longer opens the crop screen (`allowsEditing: false`), which removes `ExpoCropImageActivity` from Play's list. `expo-image-picker` 58.0.10 and React Native 0.88.1 are the newest patches; `expo` has 58.0.26 (installed 58.0.25), not bumped without a build. No `expo-system-ui` or `expo-navigation-bar` colour calls in `src/`, and `app.json` sets no bar colours; every screen with content uses safe-area insets. The React Native frame (`WindowUtilKt.enableEdgeToEdge`) is the framework's own and stays until RN moves off it. **Not verified:** the next Play pre-launch report; an Android 15+ phone.
- **#49 Portrait lock removed (D64).** `orientation` is gone from `app.json`. Screens are centred at a 640 dp maximum (`src/lib/layout.ts`, applied in `_layout.tsx`'s `contentStyle`; the map, the full-screen picture and the share sheet's backdrop use the whole window); the action sheet and the share sheet are capped too; Today's split map and the tour pager use `useContentWidth()`. `withOptionalFeatures.js` keeps the portrait entry as a harmless guard. **Not done:** a landscape and tablet pass in `scripts/smoke.sh` (its tap coordinates assume 1080x2400 portrait); **not verified** in landscape on any device.

### Also in 0.12 (6 Dec 2026, asked for by the owner; issues #15 and #25 added)

Previews of each were shared with the owner as a web page before pushing. Checked locally the same way as above; **not run on the emulator or a phone**.

- **Themes (D68).** `src/lib/themes.ts` lists the themes: Light, Sepia, High contrast, Dark, Black, Midnight. Appearance is "Follow phone" (Light by day, a chosen dark theme at night, meta `night_theme`, default Black) or any theme (meta `appearance` holds its id; old values `light`/`black`/`system` still read). New themes are built with `makeTheme` from base colours plus group-colour lightness and chroma (oklch, converted to hex). `npm run check` checks every theme's contrast, with every accent. Widgets and the usage count's "dark theme" setting read the same resolution. **Not verified:** each theme on a phone, the status bar in each.
- **Settings revamp.** Groups have a coloured icon and a live summary of how they are set; all start closed. An overview card shows the note count with shortcuts to the theme and backup. "Turn on/Turn off" rows draw as switches (`Row` in `SettingsLayout.tsx` does it from the action word, so search is unchanged). Theme cards are drawn in their own colours (`components/ThemePicker.tsx`); accents are colour dots.
- **#25 Evening nudge (D70).** The evening wrap-up became the "Evening nudge": times 6, 6:30 (suggested), 7, 8, 9 or 10 pm (`briefs.logic.ts`); seven evenings are scheduled ahead as separate alarms, rescheduled whenever Engram is open, so it stops by itself after a week unused. With nothing saved that day it shows one of five idea prompts (turned over by date) and opens a new note; on days with saves it keeps the "You saved N things" words. Speak opens voice. Offered once in the tour ("A nudge in the evening?", Not now / Remind me), which asks for notification permission only on Remind me. No counting was added. **Not verified:** notifications firing on a phone; the tour page on the emulator (smoke.sh now taps through four questions).
- **#15 Notebooks (D71).** Table `notebooks` (local, like `projects`) and column `thoughts.notebook_id` (in `LOCAL_THOUGHT_COLUMNS`, written without `mark()` or `updated_at`). One notebook per note, one level, null is Inbox, a missing notebook reads as Inbox. Screens: `notebooks.tsx` (make with a name and a group colour, rename, recolour, move up/down, archive, delete keeping notes in Inbox with Undo, or delete with notes to the trash), `notebook/[id].tsx` (its notes, capture goes into it). Today shows filter chips (All, Inbox, notebooks, Notebooks) only once a notebook exists; capture while filtered goes into that notebook (`setCaptureNotebook` in `capture.ts`). A note's screen has a notebook pill; the hold menu has Move to notebook; the share sheet says where it landed with "Change notebook"; a group's menu has "Make this a notebook"; Settings, Your data has a Notebooks row. Backups carry `notebooks` (old backups restore into Inbox); duplicates keep their notebook; imports go to Inbox. Node checks cover CRUD, counts, move, delete and Undo, and the backup round trip. **Not built:** search filter by notebook, Markdown export as folders, the map following Today's filter, sync (needs a migration), selection bar action. **Not verified** on a phone.

## What 0.11 changes (1 Dec 2026, milestone `v0.11.0-beta.6`)

Built and tested locally (Node checks, typecheck, lint, the Android emulator) and by CI.

- **#30 Hindi and Hinglish reminders.** `src/lib/when.hindi.ts`, called by `parseWhen` after the English reader finds nothing. "kal" is tomorrow only with a future cue and never with a past cue (D43). Latin and Devanagari, digits and number words, "baje", parts of the day, weekdays, "agle hafte", "N din/ghante/minute mein". `check.ts` has a table. The optional "Make a checklist" toast was not built. **Not verified:** what the `hi-IN` and `en-IN` recognisers actually write on a phone.
- **#24 Tomorrow snooze and repeat end date (D62).** Third notification button "Tomorrow" (9 am); `ACTION_TOMORROW` in `reminders.ts` and the `_layout.tsx` handler. `repeat_until` is a phone-only column (`LOCAL_THOUGHT_COLUMNS`), set from the repeat sheet ("Keep repeating" / "Stop on a date"); `setDone` ends the to-do when the next time would pass it. Travels in backups and conflict copies. **Not verified:** a notification button pressed on a real phone.
- **#20 Share and duplicate.** `src/lib/share.ts` (+ `share.logic.ts`): Share (text, or the file for picture/video/file/voice-without-words), Share as a Markdown file, Duplicate (file copied to a new path, tags kept, to-do/reminder/pin/links not). Both note menus. Share sheet and Markdown hand-off **not verified** (the emulator has no receiving app).
- **#19 Tags and #22 search.** A tag pill opens `/search?tag=`; removal is an `x` with Undo; typing in "Add a tag" suggests existing tags; Search has Tag, Date, To-do and Sort filters, recent searches (meta `recent_searches`), a tag list with counts, and saved searches that keep their filters (old string entries still load). `repo.searchThoughts` takes `SearchOptions` and both its paths (index and `LIKE`) are tested. Typing a tag's name finds notes with it. Seen on the emulator: the filter row and Tag menu. **Not verified:** tapping a tag, the `x` and Undo, the custom date range, saved-search restore.
- **#23 Select several.** `src/lib/selection.ts`, `components/SelectionBar.tsx`; "Select" is first in the hold menu; Today, group and search lists register through `useSelectableList`; the trash has its own Select. Actions: Delete (one Undo), Pin, Add a tag (relinks once), To-do. Seen on the emulator: select, tick, Add a tag. **Not verified:** batch delete with Undo, Select all, Back leaving selection.
- **#21 Voice.** Pause and Resume while recording (transcribe mode ends the recognition session and starts a new one, a new paragraph; audio-only uses the recorder's own pause); auto-pause when the app leaves the foreground; WAV pieces are joined by `voice.logic.ts` (tested). Playback has a draggable and tappable bar, accessibility steps of 10 s, back and forward 10 s, and a 1×/1.25×/1.5×/2× chip. Seen on the emulator (audio-only mode): pause, auto-pause with the notice, resume, save, tap and drag to seek, speed chip. **Not verified:** transcribed pause and resume (needs an on-device speech pack), real microphone, screen reader.

- **#26 Meaning bars (D63).** `meaning.logic.ts` holds every bar keyed by model; `scripts/fixtures/meaning-pairs.json` is 80 made-up pairs; `engram://meaning-report` (debug builds) logs numbers only. Emulator numbers and the chosen bars are in D63. **Open:** the same report on the S24 Ultra and a 4 GB phone; until then the bars are provisional and #26 stays open.
- **The `meaning_search` flag** (switched **on** in Supabase on 1 Dec 2026 at the owner's request for closed testing; migration `0005`; development builds always force it on) gates every use of meaning vectors added in 0.11: #27's meaning hits, #28's meaning-based "Looks like..." notice, "From earlier" ranking and a closer "Worth another look", #29's tag votes and the middle-note group name. Turn it off with `update public.feature_flags set enabled = false where key = 'meaning_search';`. It applies to every install of 0.11 that has "Understand meaning" on; phones with it off see no change except the word-based "From earlier", suggested tags and key points, which were never gated. Testers' feedback on the bars (#26) is still wanted.
- **#27 Search by meaning.** After 300 ms of no typing the query is embedded and notes at or above `SEARCH_BAR` join below the word matches (reciprocal rank fusion, `search.logic.ts`), obeying the tag, date, to-do and kind filters and the trash (`repo.thoughtsByIds`). A meaning-only result says "Similar meaning". `vectors.ts` caches the decoded vectors per data version. Seen on the emulator (flag forced on): "vehicle repair" found the garage note. With the model off and the flag on, an empty result offers Settings. **Not verified:** speed with thousands of notes; the smoke test cannot show a meaning hit while the flag is off.
- **#28 From earlier and the duplicate notice.** A note shows up to three notes at least 30 days older, not linked or dismissed, by words (always) or meaning (flag); "Not related" uses `dismissPair`. `noticeRepeat` uses the meaning bar when the flag is on and the note has a vector, otherwise the word check; skipped under four words, and for `quiet` captures (Duplicate, imports). Today's "Worth another look" prefers an older note close to the last two days when the flag is on. **Not verified:** these on the emulator or a phone.
- **#29 Suggested tags and group names.** `suggest.logic.ts`: neighbours vote, two supporters (or one very close), none under ten tagged notes; a dismissed tag is remembered per note in meta `tag_dismissed` (phone-only, capped). Group names can be two-word phrases (tie or better than the best word, covering as many notes) and fall back to the note nearest the middle when vectors are given. **Not verified:** on a phone with 20 tagged notes.
- **#31 Key points.** `keypoints.logic.ts`: TF-IDF over sentences (meaning when the flag is on and the model is loaded), up to three, original order, none for short notes or when nothing stands out; groups use words only. A collapsed row on long notes and a section on a group. **Not built:** the optional monthly-recap line.

## What 0.10 changes (25 Nov 2026, milestone `v0.10.0-beta.5`, issues #12, #13, #17; #16 closed as a duplicate of #17)

**Full-screen picture (issue #17, D59).** The picture on a note is shown whole (`contain`) and a tap opens `src/app/picture/[id].tsx`: pinch (up to 5×) or double-tap (2.5×, towards the tap) to zoom, drag when zoomed (kept on screen), swipe down 120 pt or Back to close, and "Open in another app" (`openFile`, now with `image/*`). Gestures use Gesture Handler 3's hooks with Reanimated; a second finger stops a pinch from closing it. The smoke test taps the picture (`11c-picture-viewer`). **Not verified:** zoom and swipe feel on a phone.

**New versions (issue #13, D58).** `src/lib/updates.ts` (+ `updates.logic.ts`, tested) and a new native module `modules/engram-updates` (Play In-App Updates 2.1.0, immediate flow; and `installer()`). Asked in the tour (new page before usage counts), once on Today for 0.9 users after the usage question (`UpdateQuestion`), and in Settings, Help and about, **New versions** (switch, Check now, the found version). A found version shows as a card at the top of Today (`UpdateNotice`), with "See what's new" (release notes as plain text, first 900 characters) or Play's "Update", and "Not now". Meta keys: `updates`, `update_checked`, `update_found`, `update_dismissed`. Privacy policy, AGENTS and the website say so. **Not verified:** the Kotlin compiles only in CI; a Play-installed older build updating in-app, and a sideloaded older APK seeing the notice, need real phones. 0.9 users get no notice for 0.10 itself.

**Play device reach (issue #12, D60).** `plugins/withOptionalFeatures.js` marks `android.hardware.screen.portrait` and `android.hardware.wifi` not required. Prebuild shows both; CI now prints `aapt2 dump badging` features and permissions (`out/features-and-permissions.txt`). Owner to confirm the Play Console warning is gone on upload. Not done: blocking blob-util's extra permissions (needs a real-phone model download check).

### Text in pictures (also in 0.10, issue #17)


- **The panel scrolls.** "Text in this picture" on the note screen shows all of the words in a panel (max 280 px tall) that scrolls by itself, replacing the 12-line cut-off. "Read it again" sits under it, since a picture that already has words had no way to be read a second time.
- **Lines are reflowed.** The recogniser keeps the picture's own line breaks, so a wrapped sentence came out as short lines. `src/lib/ocr.logic.ts` joins the lines of one block into a paragraph and puts a blank line between paragraphs. The 8,000-character cap is now 60,000 (`MAX_TEXT`).
- **A tall picture is read whole.** `modules/engram-ocr` has a new `readLines` call that returns each line with its place in the picture. A picture taller than twice its width (a long screenshot, not turned by an EXIF tag) is cut into strips 1.5 widths tall that overlap by 15%, read one after another with `BitmapRegionDecoder`, and each strip keeps only the lines whose middle is in the part it owns. The old `read` call stays as a fallback; `ocr.ts` uses `readLines` when the module has it. If strips cannot be cut, the picture is read whole as before.
- `check.ts` covers the reflow, the join across strips and the cap. **The Kotlin is not compiled or run anywhere yet**: there is no Android SDK in a cloud session, so the first proof is the CI build and a real phone.
- **Old pictures keep their old words** until "Read it again" is pressed on each; a bulk re-read at launch was left out on purpose (battery).
- **Not verified:** a long screenshot read on the S24 Ultra, Devanagari in a tall picture, the nested scroll feel on a phone. 

## What 0.9 changes (20 Nov 2026, milestone `v0.9.0-beta.4`, issues #3 to #11)

All nine open issues were worked in one batch at the owner's request; each issue has dated comments with the details.

- **#3 Backup restore kept no to-do state.** `insertThought` now takes the to-do and phone-only fields when given (`NewThought` grew them); `backup.logic.ts` holds `makeBackup`/`restoreBackup`/`parseBackup`; restore runs `reconcileReminders`; backups include the trash and never the alarm id. `keepCopy` in sync carries the to-do state too. `backupChecks()` in `check.ts` does a full round trip.
- **#5 and #7 Backup import.** Refuses files or unpacked contents over 600 MB, reads the file once, unpacks one media entry at a time and yields between them. Media zip entries are `media/<id>-<name>`; old `media/<name>` still found. A restored file never overwrites one already present.
- **#4 OCR.** The two ML Kit recognisers are made once, reused, and closed in `OnDestroy`.
- **#8 Translation.** `translateArgs` passes every key (`sourceLangCode: 'auto'` and the rest); `runSummary` says "Nothing was translated" when all failed and no longer shows the raw error.
- **#10 Cold-start share.** Expo Router's 150 ms limit on the launch address made slow cold starts open on Today. `_layout.tsx` now opens `/handle-share` when `getSharedPayloads()` has something waiting (at start and on return), with a `saving` guard in the share screen. The smoke test force-stops the app and shares text (`20b`, `20c`).
- **#11 Settings.** Six collapsible groups and a "Find a setting" search (`components/SettingsLayout.tsx`); open groups are remembered in meta `settings_open`; test links open the group they change.
- **#6 Cloud listeners.** Wired whatever the flag; `onFlagsChange` restores a saved session if `cloud` turns on. Flags are still fetched only at launch (privacy promise).
- **#9 Tour.** A "Link notes by meaning?" page before the usage question; "Turn on" calls `enableSmartLinking`. The smoke test taps "Not now".
- **Release job.** Attaches `engram-vX.Y.Z.aab` when the release key signed it. The owner added the four keystore secrets on 18 Nov (the workflow_dispatch run 44240327057 shows them set), so **0.9 is the first release signed with the real key**: it cannot install over the debug-signed 0.7 and 0.8, and testers move by backup, uninstall, install, restore (the release notes say so). The signer printout in CI was broken (a glob over several build-tools versions); it now picks the newest `apksigner` and also prints the bundle's signer with `keytool`.
- **Released:** `v0.9.0-beta.4` by run 44710833334 (build, emulator test, release passed; main run 44710848278 passed). Assets: `engram-v0.9.0-beta.4.apk` and `engram-v0.9.0-beta.4.aab`, both signed `CN=Pavitra Behre` (SHA-256 `cd7711…98f9`). Screenshots on `smoke-shots-release-v0.9.0-beta.4` show the tour questions, grouped Settings and the cold-start share saved. Issues #3 to #11 and the milestone are closed, each with a final comment.
- **Not verified by automation:** a restore on a real phone, translation of a non-English note, a cold-start share on the S24 Ultra (the emulator may start fast enough to beat the 150 ms limit and never show the bug), the Settings search on a real keyboard.

### Owner test list for 0.9
- Back up, restore on a fresh install: to-dos, reminders, stars, pins and the trash come back; a future reminder rings.
- Force-stop Engram, share a link and a photo in: both are saved.
- Translation with a Hindi or other non-English note.
- Settings: groups open and close and are remembered; search "backup", "theme", "reminder".
- Fresh install: the tour's meaning question; "Turn on" starts the download shown in Settings.

## What 0.8 adds: anonymous usage counts (18 Nov 2026)

Opt-in usage counts, designed with the owner in chat (D53, `docs/METRICS.md`). The tour's last page asks; people updating or who skipped the tour get a one-time sheet on Today; Settings, Privacy has the switch and "What's sent". The phone tallies per local date and sends one message per finished day to `public.record_usage`; the server keeps only totals in the unexposed `usage` schema. Kill switch: the `metrics` flag, **off** until the owner has tested. Widget, tile and shortcut links now carry `?from=`. Privacy Policy, README, AGENTS and the website changed in the same push: "no analytics" is gone; the phrases are "no tracking" and "your notes stay on your phone".

- **Verified:** migration `0004_usage_counts` applied to the project and tested in SQL as `anon` (adding up, the 500 cap, unknown ids dropped, one range per bucket set, old and future days and bad versions refused, `anon` cannot read the schema). `npm run check` covers the local table and the message logic.
- **Released:** `v0.8.0-beta.3` published as a pre-release by run 44176097163 (build, emulator test and release all passed); main run 44172213565 passed too. Screenshot `01c-tour-usage-question` on `smoke-shots` shows the question page. Signed with the template debug key (no keystore secrets yet), so it installs over 0.7. The website (engram-web `8a29c2c`) carries the matching Privacy Policy and no longer hard-codes a release number.
- **Not verified:** a real phone sending (debug builds never send and the emulator test answers no). The owner turns the flag on after testing: `update public.feature_flags set enabled = true, updated_at = now() where key = 'metrics';`, then checks `select * from usage.daily order by day desc;` the day after. The dashboard login needs a password set by the owner (METRICS.md).

### Owner test list for 0.8
- Fresh install: the tour ends with the question; both buttons work.
- Over 0.7: the sheet appears once on Today and not again.
- Settings, Privacy: switch on and off; What's sent.
- With the flag on and counts on: the previous day's row appears in `usage.daily`.

## Faster CI (6 Dec 2026)

The arm64 phone APK and Play bundle now build in their own `phone` job beside the emulator build and test, instead of after the x86_64 build in the same job; release and Play read its `engram-phone` artifact. C++ is cached between runs with ccache (`.github/actions/setup`, shared by both build jobs). Expected: a release drops from about 31 to about 21 min; ordinary runs save 1 to 2 min once ccache is warm. Timings and the ideas not taken are in `docs/CI.md`. **Not verified:** pushed with `[skip ci]`; no run has used the new workflow yet. A manual run on `main` exercises both build jobs and the emulator test without publishing anything.

## Uploading to Google Play from CI (6 Dec 2026, after 0.12)

Release runs now upload the signed AAB to Play's closed testing track (`alpha`, or the `PLAY_TRACK` variable) with the notes in `docs/whatsnew.txt` (`<en-US>` blocks, 500 characters each), through `scripts/play.mjs` and the `PLAY_SERVICE_ACCOUNT_JSON` secret. The job is separate from the GitHub release and cannot fail it. **Not verified:** never run against Play; the owner asked not to test it yet. The first release after 0.12 is the test. Check the closed test's track name in Play Console (Testing, Closed testing) and set `PLAY_TRACK` if it is not `alpha`. Details: `docs/PLAY.md`, "Uploading from CI".

## Preparing for Google Play (17 Nov 2026)

F-Droid is dropped (D52). In the repo: release-signing plugin, AAB in the release job, target SDK 36, About links in Settings, `SYSTEM_ALERT_WINDOW` blocked. **Not yet done, owner's:** make the keystore and add the four secrets, create the Play Console account and app, run the 14-day closed test. Governing law was added on 13 Dec 2026. Full list: `docs/PLAY.md`. None of this has been through a CI run yet; the first run will also print the merged permissions and the Firebase count, which need reading.

## What 0.7 changed (released as `v0.7.0-beta.2`, the first ordinary release)

- **Package id is `dev.pavitra.engram`** (D47). Installs beside older builds; people move by backup and restore.
- **Text in pictures** moved to `modules/engram-ocr` with bundled Latin and Devanagari recognisers (D48). `expo-text-extractor` removed.
- **Backups carry media**: `exportFullBackup` writes a zip; `importBackup` reads that or an old JSON.
- **Crash screen** (`CrashScreen`, exported as `ErrorBoundary` from `_layout.tsx`).
- **Ask your notes** (`ask.ts`, `/ask`) behind the `ask` flag, which is off in the cloud table. Never run on any device.
- CI publishes betas as ordinary releases.

### Verified in 0.7 on the emulator (run 43998727605 for `release/v0.7.0-beta.2`, screenshots on `smoke-shots-release-v0.7.0-beta.2`)
- The APK builds under `dev.pavitra.engram` with `modules/engram-ocr`; the tile service is registered under the new id. Published as an ordinary release, 99 MB (86 MB in 0.6).
- **Text in pictures works:** the shared screenshot was read (270 characters) and its words are shown under the picture (`11b-image-text`). Latin only was exercised.
- No crash through the walkthrough, both themes.

### Not verified in 0.7
Devanagari text in a picture; backup zip export and restore with media; the crash screen (nothing crashed); Ask your notes (flag off, never run); everything listed as unverified for 0.6. Known small thing: a new picture is read twice on first save (once by capture, once by the catch-up pass at launch); harmless, worth tidying.

## What 0.6 changed

One commit, built from `docs/ROADMAP.md` (all 19 committed items and most of the proposed list). Verification is filled in below once the release run has finished.

- **Fixed:** translation stopped at the first failing note and always reported a language-pack download failure. `translateAll` now tries each note on its own, `looksEnglish` keeps English notes away from ML Kit (English to English still triggered a pack download), and `runSummary` reports the error the phone gave.
- **Capture:** reminders from plain words (`lib/when.ts`), Quick Settings tile and app shortcuts (`plugins/withQuickCapture.js`), shake to record (in-app only), sticky quick-note notification, "Add to another note" on the share sheet, scan paper, text read from pictures (`lib/ocr.ts`, `image_text` table), voice notes over a minute set out in paragraphs.
- **Linking:** pins, `[[Title]]` links, `@people` as tags, saved searches, link suggestions (`nearMisses`, `dismissed_links`), near-duplicate warning, group rename/merge/goal/date (`projects` table, `lib/projects.ts`).
- **Recall:** Remember this, decisions, on this day, surprise me, month in review (`/recap`), map time-lapse (`/map?play=1`), milestones, a third widget.
- **Doing:** check boxes roll up to To do (`lib/checks.ts`), focus timer (`lib/focus.ts`), Waiting and Someday, habits, morning brief and evening wrap-up (`lib/briefs.ts`).
- **Yours:** trash with undo (30 days), app lock (`LockGate`), accent colour, weekly backup, Markdown export, import from Markdown, text and Keep.

### Verified in 0.6 on the emulator (run 43987356275 for `release/v0.6.0-beta.1`, screenshots on `smoke-shots-release-v0.6.0-beta.1`)
- The APK builds with the Kotlin tile service, shortcuts, `expo-sensors`, `expo-local-authentication` and `expo-text-extractor`. Android lists `QuickTileService` and the three icon shortcuts.
- "Call the bank tomorrow 9am" typed in the capture bar became a to-do for tomorrow 9:00 with the Undo message (`24-plain-reminder`).
- To do shows unticked check boxes from the sample note under "In your notes", and the habits section (`25-todo-boxes`).
- Today shows "Surprise me" and a "These two seem related" card (`02-home`). Month in review, empty trash and the new Settings sections draw correctly.
- No crash through the whole walkthrough, both themes.

### Seen to fail or not exercised on the emulator
- **Text in pictures:** ML Kit's recogniser failed there (`picture not read 'err'`, its own failure listener; the file was found). The emulator probably lacks the Play services module. Unknown on a real phone. The app carried on; the picture was saved without words.
- **Playing the map:** the sample data spans one week, which is a single step, so the play button is hidden and nothing played. Needs two weeks of notes to see.

### Not built
Wear OS tile; on-phone language model features; place reminders; password-protected backups; share a note as an image; media in backups. Back-tap is a system gesture an app cannot claim.

### Not verified in 0.6 (no automation can reach them)
Translation on a real phone, the tile, shortcuts, shake, the sticky notification, scan, OCR on a phone without the ML Kit module, app lock, focus timer firing, briefs firing, weekly backup, Markdown export, note import, the Memory widget drawn.

## What 0.5 changed

1. Feature flags read from the server, default off; the cloud is behind one (D37).
2. The microphone permission is declared again (D38). **Voice notes were broken from 0.2 to 0.4.**
3. Optional translation into English on the phone (D39).
4. A question a day, a weekly review, note templates (D40).

### Verified in 0.5 on the emulator (run for `release/v0.5.0-beta.1`, screenshots on `smoke-shots-release-v0.5.0-beta.1`)

- Today shows the day's question with Answer and Not today, and the "This week" line
- The weekly review: four numbers, a bar per day, "Most on your mind", and the empty state for older notes
- Holding a note in a group opens its menu
- Settings shows Today (a question a day) and Translation, and no Engram Cloud section, as expected with the flag off
- No crash, no `engram:` error lines
- The phone APK is now 90 MB, up from 72 MB: ML Kit's translation library.

### Not verified in 0.5

- The template chips on a new note (the walkthrough types a title first, which hides them).

- **The microphone on a real phone.** The fix was confirmed only by reading the generated manifest. No test has ever recorded audio.
- **Translation.** `expo-translate-text` has never run here: language detection, the pack download, the result. Only the storage and search of an English version are tested (in Node).
- That the flag request succeeds from a phone (the emulator screenshot will show whether the cloud section is hidden, which is also what a failed request looks like).
- The templates' check-list markup in the editor.

## What 0.4 changed

1. **Engram Cloud**, optional sync to the project's Supabase database (D33 to D35, `docs/CLOUD.md`). Server schema and functions are applied and tested in the database. **The app side has never run signed in.**
2. A quickly captured line is the note's title (D36).
3. Holding a note in a list opens its menu.
4. The clipboard prompt is a button beside the plus button.
5. A first-run tour.

### Verified in 0.4 on the emulator (run for `release/v0.4.0-beta.1`, screenshots on `smoke-shots-release-v0.4.0-beta.1`)

- A new install opens on the tour; Next moves to the second page
- A typed line is saved as the note's title, with "Write here" in the empty body
- Holding a note opens its menu (Open, Add to my to-do list, Remind me tomorrow, Add to calendar, Copy text, Delete)
- The "Map and list" and "Map" home layouts (unverified in 0.3, now seen)
- Settings shows Help and the Engram Cloud sign-in form, so the build picked up the cloud address from the repository secrets
- No crash, no `engram:` error lines

### Not verified in 0.4

- The clipboard button: the emulator's clipboard was empty, so it never appeared.

- Everything in Engram Cloud beyond the database tests and the two-simulated-phones test: the HTTP calls, sign-up and its email, sign-in, session refresh, sync from a device, account deletion.
- The `delete-account` Edge Function has been deployed and never called.
- Supabase's security advisors report nothing wrong with the new tables. They note, as expected, that `apply_sync_batch` and `delete_my_data` run with definer rights for signed-in users, and that `sync_receipts` has no policy (nobody should read it). They also flag `public.rls_auto_enable()`, a function that was already in the project and is callable without signing in; the owner should decide whether it is needed.

## What 0.3 changed

1. **Database:** `expo-sqlite` replaced by PowerSync on op-sqlite, local-only (D25). Old installs are carried over once from `engram.db`.
2. **Notes:** every entry has a title and a formatted body, edited with one shared editor (D26). "Long note" is gone.
3. **Home:** three layouts, set in Settings: list, map above list, map (D27).
4. **Map:** thoughts in no group are drawn as small circles of their own.
5. **Motion:** each screen has its own transition; sheets slide up (D28).
6. **To-dos:** due-date sections, quick add, repeats, an important mark, Done and In an hour buttons on the notification, the week's calendar (D29).
7. **Outcomes:** "Make one note of these" and Chat with Claude / ChatGPT on a group; a daily "Worth another look" thought (D30).
8. **Widgets:** Quick thought and To do (D31).
9. **Speech pack:** shows that it is downloading and disappears once installed.
10. **Linking by meaning** uses the processor build of the model and now passes its self-check on the emulator (D23, revised).
11. **CI:** document-only pushes start no run; the phone APK is built only for releases; an optional self-hosted runner (D32, `docs/CI.md`).

## Verified

In Node (`npm run check`), running the app's own `repo.ts`: inserts, search and its index following edits, links stored once and never downgraded from manual, tags, settings, to-dos with repeats and importance, vectors stored as text, deleting a thought removing everything attached, wiping, and the import from both a version 1 and a version 2 old database. Also the linker (words and meaning), grouping, formatted-note helpers, repeat dates and to-do sections.

Locally: typecheck, lint, a full Android JS bundle, and `expo prebuild` generating the widget receivers and the app-visibility queries.

On the Android 14 emulator, from the 0.3.0-beta.1 run's screenshots and log:

- The PowerSync database opens on a fresh install; sample thoughts load, link and group
- Typing a thought; the thought screen with its Title field and body editor
- The to-do menu sliding up; "in a week" putting the thought on the list with its time, and Android holding the alarm
- The to-do screen with its add line, a "Later" section and the important star
- "Worth another look" on Today
- Sharing a picture and text in
- Search finding a thought through the new index
- Linking by meaning: the model passes its self-check (pair 0.277, unrelated 0.194), and the garage note links to the car note with the reason "Similar meaning", with no words in common
- The map with eight groups and two ungrouped thoughts drawn as their own small circles
- A group screen with "Make one note of these"
- A titled note typed in the new editor and saved
- Settings with the Home screen control and the speech pack row
- Android registered both widgets (`dumpsys appwidget` lists `widget.QuickThought` and `widget.Todo`)
- The black theme
- No crash and no `engram:` error line in the log

## Not verified by anyone

- **The old-database import on a phone.** The emulator starts empty, so only the Node tests cover it.
- **Formatting buttons, drawn widgets, notification buttons, how the transitions feel.** The walkthrough types and takes still pictures; it does not press these.
- **Does a PowerSync table behave like the plain tables the tests use?** The tests cannot tell. Watch for errors mentioning views or triggers.
- **Linking by meaning on real notes.** On the emulator the sample paraphrase pair scored 0.28 against 0.19 for an unrelated pair, which is a narrow margin. The thresholds in `linker.ts` were set from that one run.
- **The Claude and ChatGPT links.** They open `https://claude.ai/new?q=…` and `https://chatgpt.com/?q=…`. Whether each app opens with the draft filled in has not been tried; the draft is also put on the clipboard for that reason.
- Never run by anyone: install on a real phone; voice notes; the clipboard prompt; pickers; opening a saved file; the date and time picker; a reminder arriving; calendar features; backup export and import; large text sizes and screen readers; performance with thousands of thoughts.

## Known issues and limits

- Group names are one word taken from the thoughts, and can be odd. Groups cannot be renamed.
- Files are not read: a PDF or picture links only by its name and any note added to it.
- Formatting is not shown in lists, search results or widgets; they show the plain words.
- A repeating to-do has no end date. Reminders are not rescheduled after a backup is restored on another phone.
- Widgets use fixed colours and refresh when the app changes data, or every 30 minutes.
- The share sheet appears over a dimmed Engram screen, not over the app you shared from.
- Backups carry pictures, recordings and files as of 0.7 (the zip). A backup made by 0.6 or earlier has only words, tags and links, so media from the old install does not come across.
- Signed with the debug keystore. Fine for sideloading, not for the Play Store.
- The smoke test's tap coordinates are hard-coded for 1080×2400.
- Do not reintroduce `useIncomingShare` from `expo-sharing`: it fetches any shared web address.

## Backlog

New features are in [`ROADMAP.md`](ROADMAP.md). This list is for fixing and checking what exists. Each item has a done-when line.

0. **Check 0.5 on the owner's phone.** Microphone prompt and recording, translation, the clipboard button, the weekly review, templates.
   _Done when:_ each is confirmed or has an issue filed.
1. **Tune linking by meaning on real notes.** The self-check passes on the emulator with a narrow margin. Collect the similarity spread from the owner's phone (logged as `engram: meaning ready; …`) and adjust `MEANING_*` in `linker.ts`.
   _Done when:_ the car and garage pair in the sample data links on a real phone and unrelated notes do not.
2. **Try Engram Cloud end to end**, then switch its flag on. See `CLOUD.md`, "Things only the owner can do".
   _Done when:_ sign-up, confirmation, sign-in, sync between two devices and account deletion each work once.
3. **Translucent share target.** A native transparent activity (config plugin) so the share sheet appears over the app you shared from.
4. ~~**Backups include files and recordings.**~~ Done in 0.7 (`exportFullBackup`). Still to check on a phone: a restore on a fresh install brings the media back.
5. **A real signing key** before any Play Store submission.

## Open questions for the owner

- Should System dark map to true black (as now) or to a softer grey theme?
- Which languages should voice support beyond English (India, US, UK) and Hindi?
- Personal tool only, or headed for the Play Store and App Store?
- Should images be understood (OCR) or only stored?
