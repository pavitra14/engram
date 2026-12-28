# Decisions

Short records of choices someone might later want to revisit. Newest at the bottom. Add an entry when you make a choice that is not obvious from the code.

Format: **context**, **decision**, **consequences**, and what would make us revisit it.

---

## D1. Separate app from SoulMate, built on React Native

_15 Nov 2026_

**Context.** The owner already has SoulMate, a larger planned second-brain project with a server and gesture-triggered conversation capture.
**Decision.** Engram is a separate, simpler app: phone-only, no server, React Native with Expo.
**Consequences.** No shared code or data with SoulMate. Everything must work offline on the device.

## D2. Name: Engram

_15 Nov 2026_

**Context.** Working title was SecondBrain.
**Decision.** "Engram", the neuroscience term for the physical trace a memory leaves in the brain. Alternatives considered: Axon, Dendrite, Synapse (crowded).
**Consequences.** Package `com.pavitra14.engram`, scheme `engram://`. Play Store name collisions were not checked.

## D3. Android first

_15 Nov 2026_

**Context.** iOS share extensions are the hardest part of a share-target app; the owner asked for Android first.
**Decision.** Ship Android only. Keep code portable where it costs nothing.
**Revisit when** v1 is stable on Android.

## D4. Expo SDK 58 with development builds

**Decision.** Expo (CNG, `expo prebuild`) rather than bare React Native, on the current SDK 58 / RN 0.88. Native modules (Skia, SQLite extensions, speech, sharing) rule out Expo Go.
**Consequences.** `android/` is generated and gitignored; native changes go through config plugins.

## D5. The graph is the home screen (superseded by D14)

**Context.** The owner wanted thoughts shown "as an interactive neural network" that looks modern and futuristic.
**Decision.** A force-directed graph drawn with React Native Skia, laid out by `d3-force`, is the first screen. Capture lives in a dock on top of it.
**Consequences.** No maintained React Native graph library fit, so `src/graph/BrainCanvas.tsx` is custom. Nodes are batched into one Skia path per kind to keep draw calls flat.

## D6. Word-overlap linking for v1, embeddings later

**Context.** The plan called for on-device embeddings (ExecuTorch, all-MiniLM-L6-v2) with `sqlite-vec`.
**Decision.** Ship TF-IDF cosine plus a lift for shared distinctive words and boosts for shared website or tag (`src/lib/linker.ts`). Threshold 0.12, top 4 neighbours, tuned against the sample data.
**Why.** No model download, instant, deterministic, and testable in Node. The embedding path could not be verified without a device in the build environment.
**Consequences.** Paraphrases do not link. The linker's interface (`related`, `relateAll`) is stable so an embedding scorer can replace it.
**Revisit:** backlog item 2 in `STATUS.md`.

## D7. Android's on-device speech recogniser instead of Whisper

**Context.** The plan called for Whisper via ExecuTorch or `whisper.rn`.
**Decision.** `expo-speech-recognition` with `requiresOnDeviceRecognition: true`, live interim results, and the recording persisted as WAV. Fall back to `expo-audio` (M4A, no transcript) when on-device recognition is unavailable or fails before any words arrive.
**Why.** Small dependency, live transcript while speaking, system-provided language packs including Hindi and Indian English, no 75 MB+ model to ship.
**Consequences.** Transcription needs Android 13+ and an installed offline speech pack. Older phones get audio-only notes. Audio never leaves the device either way.
**Revisit if** transcription quality or coverage is poor on the owner's phone.

## D8. No job queue yet

**Context.** The plan had a resumable `jobs` table for transcribe / embed / link.
**Decision.** Capture inserts, then links inline. Transcription happens during recording.
**Why.** Linking takes milliseconds. A queue added complexity with nothing to queue.
**Revisit** when embeddings arrive (model inference can be slow and should not block capture).

## D9. Undirected links with two kinds

**Decision.** `links(a_id, b_id)` with `a_id < b_id`, `kind` is `auto` or `manual`, and `weight`. Tags feed the link score rather than being their own link kind. Manual links are never downgraded by automatic relinking.

## D10. No state library

**Decision.** SQLite is the source of truth. Writes call `dataChanged()`; screens subscribe with `useDataVersion()` and re-query.
**Why.** The data set is small and local; a store would duplicate it.

## D11. Design direction: "night water" (superseded by D14)

**Decision.** Deep indigo instead of black, one typeface (Sora), four signal colours mapped to the kinds of thought, and only the graph allowed to glow or move. See `DESIGN.md` for tokens and `research.md` for the award-winning apps used as reference.

## D12. CI on GitHub Actions builds, tests and releases

**Decision.** One workflow (`.github/workflows/android.yml`): checks, an x86_64 APK for the emulator test and an arm64 APK for phones, a smoke test on an Android 14 emulator, screenshots force-pushed to `smoke-shots`, and a GitHub release for `vX.Y.Z` tags or `release/vX.Y.Z` branches.
**Why two APKs.** The universal APK was 113 MB. Phones only need arm64; the emulator needs x86_64.
**Why release branches.** Claude Code cloud sessions cannot push tags.

## D13. Debug signing for sideloading

**Decision.** v1 is signed with the template debug keystore, which is stable across builds so upgrades install cleanly.
**Revisit** before any Play Store submission (backlog item 7).

## D14. Redesign: a typographic stream with a map of groups

_16 Nov 2026_

**Context.** The owner found the v1 design poor. Reviewing it against Apple's and Google's guidance and recent award winners showed three problems: the home screen had no readable words, capture was a thin bar, and kind was shown by colour alone.
**Decision.** Three directions were mocked (Atlas, Stream, Orbit). The owner chose Stream's look with Atlas as the map. Home is now a readable stream of today's thoughts; the network appears as a map of named groups; thoughts are always shown as words.
**Consequences.** The Skia thought-level graph and its gestures were removed, along with the Skia dependency. `docs/DESIGN.md` was rewritten. Mocks live in `docs/design/`.

## D15. Light and true-black themes

**Decision.** Two palettes with the same token names: light, and true black (`#000000`) for AMOLED screens. Settings offers System, Light and Black; System follows the phone.
**Why not Material's grey dark theme.** The owner asked for AMOLED black. Material's default dark surface is dark grey, which is fine alongside an explicit black option.
**Revisit if** a softer grey dark theme is wanted as what System maps to.

## D16. Groups are computed, not stored

**Context.** The map needs groups with names; v1 only had pairwise links.
**Decision.** `src/lib/groups.ts` runs deterministic label propagation over the link graph and names each group after the distinctive word most members share. Groups are recomputed whenever data changes and are never written to the database.
**Consequences.** No migration. Groups cannot be renamed, merged or pinned by hand yet, and a group's id can change when links change. Names are single words and sometimes odd (a running group may be called "Pace").
**Revisit** when semantic linking lands, or if hand-edited groups are wanted (that needs a table).

## D17. Clipboard prompt reads only on tap

**Context.** The owner wants home to offer "create from clipboard" when something has been copied.
**Decision.** The app checks whether the clipboard has text (`hasStringAsync`, which does not read it) and shows a "Save what you copied" prompt. The content is read only when the prompt is tapped.
**Why.** Reading the clipboard makes Android show a "pasted from your clipboard" notice and iOS show a permission prompt. Doing that on every launch would be intrusive. There is no clipboard permission to declare on Android; a foreground app may read it.
**Consequences.** The prompt cannot preview what will be saved, and it reappears each time the app returns to the foreground while the clipboard has text.

## D18. Notepad as a full-page editor

**Decision.** The capture field has an expand button that opens `compose.tsx`, a full-page editor for longer notes. A note is an ordinary text thought; its first line is its title in lists. Existing thoughts are edited in place on their own screen.
**Why.** No new data model, and long notes link and group like everything else.

## D19. New brand: a serif "e" and a full stop

**Decision.** The mark is a Newsreader "e" followed by a dot, paper on cobalt. The wordmark is "engram." It replaces the v1 mark (an "e" drawn as a graph), which belonged to the dark graph design.

## D20. Any file can be a thought

_16 Nov 2026_

**Decision.** Two new kinds, `video` and `file`, join text, voice, link and image. A file is copied into Engram's own storage on capture, from the attach menu (photo or video picker, document picker) or the share sheet (`text/*`, `image/*`, `video/*`, `audio/*`, `application/*`). Videos and documents open in whichever app on the phone handles them; images show inline.
**Why not an in-app video player or document viewer.** Each is another native dependency to carry for something the phone already does well.
**Consequences.** The `kind` CHECK constraint had to change, which in SQLite means rebuilding the table (migration 2). Files are not understood: a PDF links only by its file name and any note you add.

## D21. To-dos are thoughts with a flag

**Decision.** A thought has `todo`, `remind_at` and `done_at`. Putting it on the to-do list is one tap on its screen, with an optional reminder from presets or a date and time. Reminders are local notifications scheduled on the phone (`expo-notifications`); nothing is sent to a server.
**Why.** The owner wants thoughts not to be forgotten once entered. Keeping to-dos as ordinary thoughts means they still link and group.
**Consequences.** No recurring reminders, no sub-tasks, no due-date-without-time. If notifications are denied, the to-do and its time are kept and the person is told the phone will not alert them.

## D22. Calendar: write through the system screen, read only if asked

**Decision.** "Add to calendar" opens the phone's own new-event screen pre-filled from the thought, which needs no permission. Separately, a setting (off by default) shows today's events on Today; tapping one starts a note titled with the event. Only that setting asks for calendar access.
**Why.** It keeps the default install free of a calendar permission, and makes the common wish (notes for a meeting) one tap.
**Not done.** Thoughts are not stored against calendar event ids, and reminders are not mirrored into the calendar automatically.

## D23. Linking by meaning with an on-device model, opt-in

**Context.** Word overlap cannot link paraphrases. The owner asked for links and groups that follow meaning.
**Decision.** `react-native-executorch` runs `distiluse-base-multilingual-cased-v2` (512-dimension sentence vectors, 50+ languages including Hindi) on the phone. Each thought gets a unit vector stored as a BLOB in `embeddings`. The linker scores a pair as the greater of its word score and its vector cosine when the cosine is at least 0.5. Groups are unchanged in method but follow the better links.
**Why this model.** Multilingual matters for this owner; MiniLM is English-only.
**Revised 16 Nov 2026.** The library's `DEFAULT` variant on Android is a Vulkan build; on the emulator it gave every sentence the same vector. `semantic.ts` now names the XNNPACK (processor) build, and tests any loaded model on a fixed paraphrase pair, refusing it if it cannot tell the pair from an unrelated sentence. Measured with the processor build: unrelated notes about 0.08, 90th percentile 0.28, the sample paraphrase 0.28. The thresholds were lowered to match (floor 0.25, 1.25 standard deviations above a thought's own average, mutual nearest three).
**Why opt-in.** The model is a download of about 130 MB from Hugging Face. The app otherwise never touches the network, so the person chooses when that happens. The library's download telemetry is switched off.
**Why brute force, not `sqlite-vec`.** A few thousand 512-float vectors compare in milliseconds in JavaScript. An index is not needed yet.
**Consequences.** Group names still come from shared words, so a group joined only by meaning may get a generic name. Images, audio without a transcript, and file contents are not understood. The 0.5 threshold is a starting value and has not been tuned on real notes.
**Revisit:** tune the threshold on the owner's notes; name groups with a small on-device language model; understand images and documents (OCR, image embeddings).

## D24. Push to main; every release is a beta

**Decision (owner's instruction, 16 Nov 2026).** The owner is the sole maintainer: push directly to `main`. Releases are tagged `vX.Y.Z-beta.N` and published as pre-releases until the owner says the app is ready.

## D25. PowerSync, local-only, in place of expo-sqlite

_16 Nov 2026, owner's request._

**Context.** The owner expects to add a backend such as Supabase later and wants the storage to be ready for it.
**Decision.** The database is PowerSync (`@powersync/react-native` on op-sqlite) with every table marked local-only and no backend connected. Tables and columns are declared in `schema.ts`.
**What it costs.** PowerSync tables are views over JSON rows. They cannot have constraints, foreign keys, cascades, BLOBs or upserts, and there are no migrations. So: every row has a text `id` (links use `a:b`, tag assignments `thought:tag`, settings their key); `repo.ts` does by hand what constraints did; meaning vectors are hex text; the search index and the vectors are ordinary SQLite tables beside the PowerSync ones because they are derived and should never sync.
**Why not keep expo-sqlite and "be ready" on paper.** The owner asked for the engine, and moving later means a second data migration.
**Carried over.** On first launch the old `engram.db` is read with op-sqlite and copied in (`legacy.ts`). The old file is left in place.
**Testing.** `repo.ts` imports nothing from React Native, so the Node tests run it against node:sqlite with plain tables of the same columns. That proves the SQL and the rules, not PowerSync's own behaviour.
**When sync is added.** Remove `localOnly`, add a connector and sync rules, and move rows as PowerSync's "local-only then sync" guide describes. Timestamps are milliseconds (bigint in Postgres).

## D26. Every entry is a note: a title and a formatted body

**Decision (owner's request).** One editor (`NoteEditor`) everywhere: a title field and a body that takes bold, italic, underline, strike, a heading, bulleted, numbered and check lists, and quotes. The separate "Long note" choice is gone. The quick bar still saves a line with no title.
**Library.** `react-native-enriched-html`: a native editor (no web view) that outputs HTML and supports React Native 0.88.
**Storage.** `body` holds the plain words and `body_html` the HTML, or null when nothing is formatted. Search, linking, lists and widgets read `body`, so they never need to parse HTML.
**Not done.** Images inside a note, tables, links with custom text, and showing formatting in list previews.

## D27. Three home layouts

**Decision (owner's request).** Settings, Home screen: List (default), Map and list (the map in the top third, scrolling on its own), or Map. Stored in `meta.home_view`.

## D28. Each screen moves the way that fits it

**Context.** Every screen slid in from the right and the owner found it slow and uniform.
**Decision.** Going deeper (a thought, a group) pushes from the side and swipes back. Places you glance at (map, search, to-dos, settings, home) fade. Things you start and finish (a note, a recording, a share) rise from the bottom. Menus slide up while the screen dims. Nothing runs longer than 240 ms.
**Unverified.** The durations are requests to the native stack; Android may not honour all of them.

## D29. To-dos: repeats, importance, notification buttons, the week ahead

**Decision.** A reminder can repeat daily, weekly or monthly: finishing it moves it to its next time instead of marking it done. A to-do can be marked important and leads its section. The list is split into Overdue, Today, Tomorrow, This week, Later and No date, with a line to add one. Reminders carry Done and In an hour buttons. With calendar access on, the list also shows the next seven days of events, and a note started from an event remembers which event it was for.
**Not done.** End dates for repeats, custom intervals, sub-tasks, two-way calendar sync.

## D30. From ideas to outcomes

**Decision.** Three small things, none of which needs a server. A group can be gathered into one note that ends with "Next step:". If Claude or ChatGPT is installed, a group (or a thought and what it links to) can be opened there as a drafted message asking for the three next actions. Each day Today shows one thought at least a week old under "Worth another look".
**How the hand-off works.** Engram checks whether the app is installed (a manifest `<queries>` entry added by `plugins/withAppQueries.js`), then opens the app's own web link with the message in it, and also copies the message. Nothing is sent by Engram; the person sends it in the other app.
**Why not a share intent aimed at the app.** `expo-intent-launcher` cannot target a package without knowing the activity's class name.
**Unverified.** That each app fills in the draft from its link.

## D31. Home-screen widgets

**Decision.** Two widgets with `react-native-android-widget`: Quick thought (write, to-do list, speak) and To do (the next four, and a button to write). Taps open `engram://` links. The To do widget reads a small JSON file the app rewrites on every change, because Android may redraw a widget while the app is closed.
**Why not `expo-widgets`.** Its Android support could not be confirmed for SDK 58.

## D32. Version numbers are 0.x; one push per batch

**Decision (owner's instruction).** The app is not ready to be called 1.0. Versions are `0.x`, releases `v0.x.y-beta.n`. Work is finished and checked locally and pushed once, because a CI run takes about twenty minutes. CI itself was trimmed and can use a self-hosted runner (`docs/CI.md`).

## D33. Engram Cloud: optional sync, straight to Supabase

_16 Nov 2026, issue #2._

**Decision.** An optional account syncs notes, to-dos, tags and hand-made links through two Postgres functions (`apply_sync_batch` to write, `pull_changes` to read). Signed out, nothing is recorded or sent. Full account in `docs/CLOUD.md`.
**Why not PowerSync's replication service, as the issue proposes.** It is a separate service that must be created and connected; none exists for this project and an agent cannot create one. The local database stays PowerSync, and the sync round talks to a `Remote` interface so the transport can be swapped.
**Why fetch, not `supabase-js`.** The app needs six calls. Writing them out avoids a dependency and its polyfills.
**Conflict rule.** Never overwrite a note's words silently. A stale edit with different words is kept as a second note; a deletion beats an edit and the edit is kept as a new note. Everything else is last change wins. There is no merge screen.
**Ids are text on the server**, not uuid as the issue sketches, because link and tag-assignment ids are built from two ids.
**Consequences.** Files are not uploaded. Two devices that each create a tag with the same name get two tags. One local database per phone: signing in to a second account on the same phone copies the phone's notes into it, after asking.
**Revisit:** media in Storage; Google and Apple sign-in; a PowerSync service; a real merge screen; per-account local databases.

## D34. The privacy promise is now "unless you sign in"

**Decision.** The README, the tour, Settings and `AGENTS.md` say that everything stays on the phone unless the person signs in to Engram Cloud, and that the cloud copy is not end-to-end encrypted. Cloud AI (later phases of issue #2) will be a separate switch.

## D35. Only phase 1 and part of phase 2 of issue #2

**Decision.** Cloud search, Ask Engram, insights, other clients, sharing and billing are not started. Each needs an AI provider or payment account, a cost ceiling and consent wording that are the owner's to choose.

## D36. A quick line is a title; hold a note for its menu; clipboard as a button; a tour

**Decisions (owner's requests, 16 Nov 2026).**
- A line typed in the bar, shared, or pasted becomes the note's title with an empty body. With several lines, the first is the title. One line over 140 characters is body text with no title.
- Holding a note in any list opens the same actions as its three-dot menu (`ThoughtMenu`).
- The "Save what you copied" strip above the bar is gone. A clipboard button appears beside the plus button only while the clipboard holds text. It still reads the clipboard only when tapped.
- A new install opens on a five-page tour. A phone that already holds thoughts skips it. Settings, Help shows it again.

## D37. Feature flags on the server; Engram Cloud is behind one, off

_16 Nov 2026, owner's request._

**Decision.** A public `feature_flags` table in the project's Supabase database holds one row per flag. The app reads it at launch. Missing, false, or never fetched means off. `cloud` gates everything in Engram Cloud and ships off.
**The fallback, precisely.** The owner asked for "off" as the fallback. A phone that has never reached the server treats every flag as off. A phone that has reached it remembers the last answer and uses that while offline, because switching the cloud off every time a signed-in phone loses signal would stop it recording changes to send later.
**Cost.** The app now makes one request at launch even with no account. It carries the project's public key and nothing about the person. The privacy wording in the README and `AGENTS.md` says so.
**To switch the cloud on:** `update public.feature_flags set enabled = true where key = 'cloud';` Phones pick it up the next time they start.
**Not done.** Per-person or per-version targeting, percentages.

## D38. Voice notes had no microphone permission

**What happened.** `expo-image-picker` was configured with `microphonePermission: false` when attachments were added (0.2). That option does not mean "the picker does not need it"; it removes `RECORD_AUDIO` from the app. Voice notes could not ask for the microphone from then on. The emulator test cannot use a microphone, so nothing caught it.
**Fix.** The option now carries the same permission text as the voice features. The generated manifest was read to confirm `RECORD_AUDIO` is declared.

## D39. English versions of notes, on the phone, opt-in

**Decision (owner's request).** Settings, Translation. When on, a note not in English gets an English version stored beside it: shown under the note and under its title in lists, searchable, and used when linking. The original is never changed.
**How.** `expo-translate-text`, which on Android is Google's ML Kit: it identifies the language and translates on the device. The first note in each language downloads that language's pack (about 30 MB) from Google.
**"Existing system libraries".** Android has no system translation API an app can call for its own text; ML Kit is the on-device library Google provides for it, and the one the system's own offline translation uses. It adds its native library to the APK.
**Limits.** ML Kit's quality is "casual"; mixed-language notes are translated by whichever language it detects; formatting is not carried into the English version; nothing is translated out of English.

## D40. A question a day, a weekly review, templates

**Decision.** Three small additions aimed at coming back and at finishing things. Today shows one question a day that becomes a note's title when answered (hide it for the day, or switch it off in Settings). A weekly review shows the week in four numbers and a bar per day, the group most on your mind, and up to five notes untouched for two weeks to keep, turn into a to-do, or delete. A new note can start from one of five outlines.
**Why these.** Each uses what is already stored and needs no new library or permission.

## D41. Delete means trash; the trash and other marks are local (0.6)

Deleting sets `trashed_at` and offers Undo; the row is removed for good after 30 days. Confirmation dialogs for delete were dropped in favour of undo. `pinned`, `trashed_at`, `recall_*`, `list` and `focus_min` are in `LOCAL_THOUGHT_COLUMNS` and are never sent to Engram Cloud, so the server schema did not change. Consequence: a note trashed on one phone stays on another until the 30 days pass and the real delete syncs. Revisit when the cloud flag is turned on.

## D42. A group's name is stored against its members (0.6)

Group ids are derived and change. A `projects` row keeps the member ids it was given for and is carried by whichever group now holds more than half of them (`matchProjects`). Merging groups is done with manual links, because groups only ever follow links.

## D43. Reminders from words are cautious, and only for the person's own words (0.6)

`parseWhen` reads the first line only, needs a day, a relative time or an unambiguous clock time, and treats "Sat", "Sun", "Wed" and "may" as words. Shared, pasted and imported text never sets a reminder. Every one set shows a toast with Undo.

## D44. English notes never reach the translator (0.6)

ML Kit downloads a model even for English to English, and one failure rejected the whole call. `looksEnglish` (script check plus common words) marks such notes as English without calling it. Short Latin text with no common English word still goes to the translator.

## D45. OCR uses ML Kit through expo-text-extractor (0.6)

On the phone, Latin script only, delivered by Google Play services (which may download the recogniser once; nothing of the person's is sent). Loaded with a lazy `require` like executorch. Words are derived data in `image_text`.

## D46. Left out of 0.6 on purpose

Wear OS (a second app target), an on-phone LLM (about 1 GB, heavy native code, untestable in CI), place reminders (background location against the privacy rule's spirit), encrypted backups (no vetted cipher in the dependency set), image cards (needs a view-capture library). Shake works only while the app is open: background listening would need a permanent foreground service.

## D47. The package id becomes `dev.pavitra.engram` in 0.7

The owner asked for it, to match the domain. Android treats a new id as a different app: 0.7 installs beside 0.6 and earlier instead of over them, and their notes are not carried across. People move with Settings, Export a backup in the old app, Import in the new one, then uninstall the old one. Files and recordings only move once backups include them, so that ships in the same release. The old id was `com.pavitra14.engram` (see D1).

## D48. Text recognition is our own module with bundled models (0.7)

`expo-text-extractor` uses the Play services recogniser, which is fetched on first use and failed on the CI emulator. `modules/engram-ocr` uses `com.google.mlkit:text-recognition` and `text-recognition-devanagari` 16.0.1, whose models ship in the APK: no download, works offline, testable in CI, and Hindi is read. Both recognisers run on each picture and the longer result is kept. Cost: a larger APK and native code we maintain.

## D49. Ask your notes uses one downloaded model on every phone (0.7)

The owner did not want behaviour that depends on the device, so Android's built-in Gemini Nano (available on a short list of flagships) is not used. `react-native-executorch` runs LFM 2.5 1.2B (XNNPACK build), downloaded on request. Retrieval happens first with search and meaning vectors; the model sees at most five notes and must cite them. Hindi notes are passed in their English translation when one exists. Behind the `ask` flag until tried on real phones; the choice of model is the first thing to revisit.

## D50. Betas are ordinary releases from 0.7 (0.7)

The owner wants 0.7 usable by several people. CI marks only `-alpha` and `-rc` names as pre-releases. The APK is still signed with the template debug key; the release notes say to install only from the releases page, and a real key will force one more reinstall.

## D51. All rights reserved, not open source (17 Nov 2026; superseded by D77)

The owner wants people to read the code and use the app, but not copy, modify or reuse the code. `LICENSE` says so explicitly rather than leaving the repository without a licence, which means the same in law but is easy to misread. It allows installing from the official releases for personal use, issues, and the viewing and forking that GitHub's terms already allow on GitHub; it takes rights to any contribution sent in. `docs/TERMS.md` section 6 and the README match it. Do not add an open-source licence, or code under a licence that would force one, without the owner's say-so.

## D52. Google Play only; no F-Droid (17 Nov 2026)

The owner chose to skip F-Droid. The code was all rights reserved then (D51, since changed by D77), which F-Droid's main repository does not accept, and ML Kit (text in pictures, translation) is proprietary. Distribution is the GitHub releases page and Google Play. Release builds are signed with an owner-held key supplied by CI secrets, and also produce an AAB for Play. Steps and open checks are in `docs/PLAY.md`.


## D53. Anonymous usage counts, opt-in, counts not events (0.8)

The owner wants to know that people use Engram and which features matter, without tracking. Choices:

- **Opt-in.** The tour's last page asks; people updating, or who skipped the tour, get the same question once on Today. Closing it is a no. Nothing is counted before a yes. Settings can change it; no deletes what is waiting.
- **Counts, not events.** The phone keeps a tally per local date and sends one message per finished day: action counts, settings that are on, and three rough ranges (days active in the last 7, time installed, notes kept). No id of any kind, no time of day, no order, no device model, no content. Sending each action as it happened would reveal timing and order in request logs, and with no id could not tell reach from repetition.
- **Lost, not doubled.** A day is deleted on the phone before it is sent; a failed send loses it. At most 7 finished days wait.
- **Our own Supabase**, not an analytics vendor: a `usage` schema the API does not expose, one `security definer` function that validates, caps (500 per metric) and adds to totals. Views hide anything from fewer than 3 installs. Aptabase was considered and rejected: its SDK sends per-event timestamps and a session id, and its server derives a daily hash of IP and user agent.
- **Kill switch:** the `metrics` flag. Debug builds never send; the emulator test answers no.

Do not add ids, per-event logging or new metrics without updating `docs/PRIVACY.md` (and the website) first.

## D54. Backups carry everything, the trash included (0.9)

A full backup now holds trashed notes and every to-do and phone-only field, and a restore puts them all back (issue #3). The alternative, leaving phone-only columns (pins, recall, list, focus minutes) out because they are "local", was rejected: a backup is how people move phones, and losing those on a move is the bug the owner hit. The alarm id is the one exception, since it means nothing on another phone; reminders get new alarms after the restore. Files in the zip are keyed by note id so names cannot collide; restores still read the old name-only key.

## D55. Settings in groups with search, found from the rows' own words (0.9)

Settings became six collapsible groups with a search box (issue #11). Search reads each `Row`'s title and subtitle from the element tree instead of from a separate index, so the words people search for are the words on screen and there is nothing to keep in step. Help and About were merged into one group rather than leaving About alone at the bottom. Which groups are open is remembered; a new install opens only "Look and feel".

## D56. A share waiting at launch is opened by the app, not left to the router (0.9)

On Android, Expo Router gives the launch address 150 ms; a slow cold start misses it and opens Today, losing a share (issue #10). Rather than patch the router, the root layout looks for a waiting share with `expo-sharing`'s `getSharedPayloads()` (local, no network) at start and on return to the app, and opens the share screen. A guard in the share screen stops one share being saved twice.

## D57. The tour asks about linking by meaning (0.9)

New installs are asked whether to turn on linking by meaning, with the model's download size stated, before the usage-counts question (issue #9). It follows the usage-counts pattern: nothing is turned on unless the person says yes, and skipping leaves it off.

## D58. New versions: opt-in, Play asks Play, everyone else reads GitHub (0.10)

Issue #13. Checking for a newer version is a new request while signed out, so it is asked for like usage counts: in the tour, once on Today for people updating from 0.9 (after the usage question, never both sheets together), and in Settings. "Check now" works with the switch off. At most one automatic check a day, on app open. Places this differs from the issue's proposal, and why:

- **The install source is read on the phone, not set at build time.** The APK and the AAB come from the same JavaScript bundle in one CI job, so a build-time channel would need per-task native config. Android records who installed the app; `com.android.vending` means Play, anything else (a sideloaded APK, adb) means GitHub. The Play update API also says nothing for a non-Play install, so a mistake costs at most a missed notice.
- **Pre-releases are skipped.** The issue read `/releases` to include them, but a pre-release is the owner's to test and promote by hand (AGENTS.md, Releasing). Testers should not be pointed at one. Drafts are skipped too.
- **Play's immediate update, not the flexible one.** The person has already tapped "Update", so Play's full-screen flow (download, install, restart) is the plainest result and needs no download-state listener in the app.
- **One switch covers both channels.** Play's check goes through the Play Store app, not Engram, but asking once for "hear about new versions" is simpler than a Play-only exception and keeps the rule "nothing is checked until yes".
- Versions compare by their three numbers only: the app knows itself as `0.10.0`, without the `-beta.5` its tag carries, and every release raises the numbers.

## D59. A note's picture opens full screen in the app (0.10)

Issue #17 (and its duplicate #16). The picture on a note is shown whole (`contain`, no longer cropped) and a tap opens `picture/[id]`: pinch or double-tap to zoom, drag when zoomed, swipe down or Back to close, and "Open in another app" for the gallery. An in-app viewer keeps the person beside their note, which matters when comparing the picture with the text read from it; leaving for the gallery stays one tap away. The background is the theme's own, like every screen.

## D60. Hardware features marked optional for Play (0.10)

Issue #12. Play treated a portrait screen and Wi-Fi as required: the first is implied by the portrait lock, the second by `ACCESS_WIFI_STATE` from `react-native-blob-util`. `plugins/withOptionalFeatures.js` declares both with `required="false"`; the portrait lock stays. Removing the blob-util permissions (`ACCESS_WIFI_STATE`, storage, `DOWNLOAD_WITHOUT_NOTIFICATION`) was left for later: it needs the model downloads checked on a real phone first.

## D61. Phones only; support the oldest Android possible (27 Nov 2026)

The owner decided Engram is for phones only and should support the oldest Android version possible. Big screens (tablets, Chromebooks, desktop windowing) are out of scope: no tablet layouts, width caps or keyboard work, and non-phone form factors are to be opted out of in the Play Console. `minSdkVersion` stays at 24 (Android 7.0), which is React Native 0.88's own floor; do not raise it. The remaining way to reach older phones is 32-bit ARM, which `react-native-executorch` blocks (64-bit only); the plan is in #18.

## D62. A repeat's end date is the phone's own (0.11)

Issue #24 asked for `repeat_until` to be carried "everywhere the other to-do fields go", including the sync copy and a migration. It is a phone-only column (`LOCAL_THOUGHT_COLUMNS`), like pins and the parked list: it is written without `mark()`, travels in backups and conflict copies, and is not sent to Engram Cloud. Reasons: the cloud is switched off, `apply_sync_batch` would need a new migration applied to the live project for a field no one can use yet, and the cost is small (another device keeps repeating until it has its own end date). Revisit when the `cloud` flag is turned on.

## D63. Meaning bars live in one file, keyed by model, set from a pair set (0.11)

Issue #26. `src/lib/meaning.logic.ts` holds every similarity bar (linking, search, related, duplicate, tag vote, key points) in a map by `MODEL_ID`; `barsFor()` throws for a model with no entry, and `check.ts` fails if the current model has none. `scripts/fixtures/meaning-pairs.json` is 80 made-up pairs (duplicate, paraphrase, related, unrelated; English, Hindi, Hinglish, mixed, short). `engram://meaning-report` (debug builds only) embeds them and logs numbers only.

First run, test emulator (1 Dec 2026; model load 308 ms, one short note 3 ms median, JS heap 12 MB): cosine p10 / p50 / p90 per kind: duplicate 0.95 / 0.99 / 1.00 (min 0.88, Hinglish lowest); paraphrase 0.28 / 0.63 / 0.86 (min 0.10, mixed Hindi-English lowest); related 0.19 / 0.34 / 0.46; unrelated 0.01 / 0.12 / 0.27 (max 0.34, Hinglish and mixed highest: Hindi in Latin letters scores unrelated pairs closer). So one bar cannot suit every language; the bars lean towards a miss for search and tags. Set: search 0.43, related 0.40, duplicate 0.88, tag vote 0.45, key points 0.20. These are **provisional**: #26 needs the same report on two real phones (S24 Ultra and a 4 GB phone), and stays open until then.

The features that read meaning (search, "From earlier", the duplicate notice, suggested tags) are behind the `meaning_search` flag, off by default in code; development builds force it on. The owner switched it on in Supabase on 1 Dec 2026 for closed testing (migration `0005`), so the bars above are being tested on real phones by testers. Word-based fallbacks and key points are not gated.


## D64. Rotation unlocked, layouts stay phone-first (0.12)

Issue #49. Play warned that Android 16 ignores orientation and resizability limits on large screens, so a portrait lock no longer guarantees a portrait window. The owner chose (6 Dec 2026) to remove the lock and keep the app designed for phones: screens work in landscape and in wide windows by centring at a 640 dp maximum (`src/lib/layout.ts`), not with tablet layouts or two panes. This relaxes D61's "no width caps"; D61's phones-only scope and Play Console form-factor opt-out still stand. The map and the full-screen picture use the whole window.

## D65. Notes in Inter by default, with a font picker (0.12)

Issue #46. A tester compared Engram to Notion and Google Keep, which set notes in a plain sans. After a side-by-side comparison (6 Dec 2026) the owner chose Inter for notes, with a picker in Settings offering Inter, Source Sans 3, IBM Plex Sans, the phone's own font and Newsreader, built so more fonts can be added easily. The fonts live in one list (`src/lib/noteFonts.ts`); each is bundled, never downloaded, and only two weights of each ship. Headings (screen titles, Today's question, the tour, the wordmark) stay in Newsreader, which keeps Engram's character.

## D66. A failed share is kept for a retry, and one bad item does not sink the rest (0.12)

Issue #47. "Not saved" used to clear the share and give no reason, so a tester had to go back to Instagram and could not tell what went wrong. Now each item is saved on its own, a file is tried from two addresses, and the share is cleared only after something is kept or the person dismisses it. Engram still never goes online with a share: a shared link is not fetched for a thumbnail, and the share library's resolve step (which fetches web addresses) is still skipped whenever the share holds words.

## D67. The camera no longer crops (0.12)

Issue #48. Cropping a quick capture is rarely wanted, and the crop screen (`ExpoCropImageActivity`) uses Android 15's deprecated window-colour calls that Play flags. Text reading works on the whole picture. Bring cropping back only if testers ask.

## D68. Themes are one list, checked for contrast (0.12)

The owner asked (6 Dec 2026) for more of the commonly used themes beside Light and Black, in a system that takes new ones easily. `src/lib/themes.ts` holds them all: Light, Sepia, High contrast, Dark (graphite), Black (AMOLED) and Midnight. A theme is base colours plus the lightness and chroma of its group colours, which keep DESIGN.md's eight hues; Node checks fail any theme whose text, soft text, danger, group text or any accent falls below WCAG AA (7:1 for ink). "Follow phone" picks Light by day and a chosen dark theme at night, so a person who likes Midnight still gets day and night switching. Accents keep their light and dark pairs; widgets stay as they were (light or dark only).

## D69. Settings: summaries and switches, same search (0.12)

The owner asked for Settings to be more engaging and easier to understand. Rather than new pages, the groups stay (search depends on them) but each shows an icon and how it is set right now, they all start closed so the screen reads as an overview, and on/off rows became switches. Theme choice is visual.

## D70. One evening notification, a week ahead (0.12)

Issue #25. Two evening notifications would be noise, so the wrap-up became the evening nudge (issue's recommendation 1): idea prompt on empty days, the saved count on days with notes. It is scheduled seven evenings ahead so it still comes when Engram is not opened, and stops after a week so lapsed people are not nagged. Off until chosen; offered once in the tour; permission is asked only on yes. Not counted in usage metrics.

## D71. Notebooks: one per note, local, chips only once used (0.12)

Issue #15, built with the issue's recommended answers: one notebook per note (tags already cover many-to-many), no nesting, local only like pins and projects (sync needs its own migration later), chips on Today only after the first notebook so Today is unchanged for people who never make one, new notes go into the notebook being looked at and otherwise Inbox, named "Notebooks", and to-dos belong to notebooks like any note. Notebook colours are the theme's group colours, so every theme keeps them readable.

## D72. Note-app features in the editor Engram has (0.14)

Issues #53 to #60, from the mocks in `docs/design/mocks/notes/`. The editor (react-native-enriched-html) has no table element, cannot replace a range in one call and does not make links tappable on Android, so: tables are kept in a phone-only column `thoughts.tables` and drawn under the body, with their words in the search index and the linker's text but not in the body; picking a note after [[ uses setLink and removeLink; the slash command is removed through getHTML and setValue; links in a note show as "Links in this note" chips; a divider is a paragraph of "———". "Mentioned, not linked" links the first mention only. A daily note opens from a button on Today, never by itself (#58). Versions travel only in the full (.zip) backup, not the weekly JSON file or the Google snapshot (#59). Pictures from a Notion export go into the note's body and stay plain, like every body picture (#60). (From 0.16 they are encrypted, D76.)

## D73. Encryption on the phone: SQLCipher and Tink, no passphrase (0.14)

Issue #51. The database is SQLCipher (op-sqlite's `sqlcipher` build) with a raw 256-bit key; photos, recordings, files and the widgets' data are sealed with Tink (AES-GCM-HKDF streaming, 4 KB segments, Engram's own `ENG1` header) in `modules/engram-crypto`. One 32-byte master key is wrapped by an Android Keystore key (StrongBox where the phone has it) and a copy is kept in Google Block Store, end-to-end encrypted when the phone supports it, so a new phone can open a backup; the database key and the files key are derived from it with HKDF. Choices:

- **No passphrase, and the key is not bound to unlocking the phone or to the app lock.** A forgotten passphrase would lose every note, and an auth-bound key breaks widgets, reminders and background work. The threat covered is someone reading the phone's storage (a lost phone read through a cable, a backup tool, a bug in another app), not someone holding the unlocked phone.
- **Never a new key while old data may exist.** If Block Store can't be read and the phone has notes, Engram throws rather than make a key, and it never overwrites a different key already in Block Store. A Keystore error that may pass is retried, not treated as a lost key.
- **The plain database stays until the encrypted copy is proven.** `sqlcipher_export` writes a copy; table counts and `quick_check` must match before it replaces the original, and after three failed tries the database stays plain rather than costing a full copy on every launch. A database the key can't open is moved to `unreadable/`, never deleted.
- **Decrypt on read.** Files are never decrypted to disk for viewing: the app reads them through a content provider (`MediaProvider`) that decrypts as it streams, and seeks. Exports write a plain copy to the cache only, deleted as soon as it is read.
- **Pictures inside a note's body stay plain**, because the editor loads them by file path. A note's own file is encrypted.

## D74. The Google backup is a small encrypted snapshot, not the database (0.14)

Issue #50. Android's backup could carry the database, but an encrypted database whose key lives in the Keystore can't be opened on another phone, and a plain one would break D73. So Engram writes one file for Android to back up, `files/backup/engram-notes.json.gz.enc`: the words, tags, links, notebooks and portable settings, gzipped and sealed with the files key, which comes back on a new phone through Block Store. Cloud backup is allowed only when Android's backup is itself end-to-end encrypted (`disableIfNoEncryptionCapabilities`); a cable or Wi-Fi transfer to a new phone also copies the database and media. It is on by default, because a lost phone is the commonest way to lose notes, and one switch turns it off and deletes the file. Photos and recordings stay out (Google keeps 25 MB per app); notes keep their files' paths, show a tile when a file is missing, and a full backup imported later puts the file back. The snapshot is read only into a database made on that launch with no notes, so a phone whose notes were deleted never gets them back by surprise. The app lock, folder permissions, alarms and anything else tied to one phone stay out of the snapshot.

## D75. A new phone waits for its old key; names from outside are never paths (0.15)

From the static review before 0.15. Two rules:

- **No new key while an old phone's snapshot waits for the old one.** On a new phone Android puts back `files/backup/engram-notes.json.gz.enc` (D74), which only the old phone's key opens. If Block Store can't be read on that first launch, making a key would leave the snapshot unreadable for good (and the next snapshot would replace the copy in Google). So while a sealed snapshot is there and nothing is encrypted yet, Engram asks for the key without allowing a new one (`mayMakeKey`), opens plain on that launch, keeps the snapshot (`restore_waiting`, never written over) and tries again on the next launch, merging the snapshot by id into anything written meanwhile. After five launches without Block Store (`KEY_WAIT_LAUNCHES`, counted in `files/key-wait-tries`) it makes a key as before, and the snapshot is moved to `unreadable/` with the usual message. A snapshot is moved aside only when the key is there and still can't open it.
- **Names that come from a share, a backup or an import are only ever file names** (`names.logic.ts`): decoded without throwing on a stray `%`, with `/`, `\`, control characters and leading dots taken out, inside Engram's media folder. Deleting a note deletes only files in that folder that no other note uses, since a sync conflict copy shares its file.

## D76. No new key while Block Store is empty, and Settings says when encryption gave up (0.16)

Issues #64, #65 and #66, from the daily code scan of 14 Dec 2026.

- **A key is made only when `allowNew` says so (#64).** D75 stopped a new key only when Block Store couldn't be read. On a new phone Block Store can also answer with no key for a while after setup, before Google puts the old one back; `KeyManager.resolve` then made and stored a new key, which left the old phone's snapshot unreadable. Now `resolve` throws "Block Store has no key for this phone yet" whenever `allowNew` is false, and `keyReachable()` no longer makes a key as a side effect. An encrypted database with no key on this phone (a phone-to-phone transfer) also waits, for the same `KEY_WAIT_LAUNCHES`: each launch shows "could not open" until Block Store answers. Only Block Store's "no key yet" counts toward the five, since while it can't be reached at all the old key may still be there. After five it makes a key and moves the database aside, as before.
- **Settings tells the truth about encryption (#65, #66).** The database's state on each launch (`databaseState`: encrypted, will encrypt next start, waiting for the key, gave up) drives the text, not just "encrypted or not". Failed tries to encrypt the database are kept with the app version and the last error (`files/db-encrypt-tries`, JSON); an update starts the count afresh, and after three failures Settings says so and offers "Try encrypting again" for the next start. Settings no longer says every photo is encrypted while pictures placed inside a note before 0.16 are still plain, and counts them.
- **New pictures inside a note are encrypted (#65, owner: "Add it and open").** The editor (`react-native-enriched-html` 1.2.0) loaded a picture by file path and could not open a `content://` address. A patch in `patches/react-native-enriched-html+1.2.0.patch`, applied by `patch-package` from `postinstall`, makes `EnrichedImageSpan.prepareDrawableForImage` read `content://` through the app's content resolver, so through `MediaProvider`, which decrypts as it reads; nothing plain is written. The note still stores each picture's own `file://` address: `NoteEditor` hands the editor the `mediaUri()` address (`showPictures`) and moves every address back (`movePictures`) in `onChangeHtml`, `value()` and on insert, so backups, deletes and sync see the same HTML as before. From the gallery or camera, a Notion import and a backup restore, a picture is now encrypted; a full backup decrypts it into the zip with `plainCopy`. Patching was chosen over forking the library or waiting for an upstream change: it is 40 lines, and a version bump that drops it fails visibly (the emulator test checks for the editor's error line).
- **Pictures placed before 0.16 stay plain for now.** Moving them over is a later step (the sweep that seals old files can take them once the patch has been on phones for a release); Settings counts them until then.

## D77. Open source under Apache 2.0, with the name and logo kept back (24 Dec 2026)

The owner, 24 Dec 2026: "Let's make engram open source. Update the license accordingly. I just want attribution and fame." This replaces D51.

- **Apache License 2.0**, the official text unaltered in `LICENSE`. Anyone may use, change, share and sell the code, including in closed products. MIT was the simpler alternative; Apache was chosen because section 4 makes whoever shares a copy pass on the credit in `NOTICE`, and section 6 keeps the name out. It also grants patent rights. A copyleft licence (GPL, AGPL) would force changes to be shared, which the owner did not ask for, and sits badly with the closed ML Kit and Play libraries.
- **What the credit does and doesn't do.** The `NOTICE` text must travel with every shared copy, but its place is the sharer's choice: a notice file, the documentation, or a screen. The licence can't make anyone show it inside their app. Keep `NOTICE` to the owner's credit; everything in it binds everyone downstream.
- **The name, logo and icons are not covered** (`assets/LICENSE.md`), so a copy can't pass itself off as Engram.
- **Contributions** come in under the same licence (section 5), with no separate agreement. Contributors keep their copyright, so moving to a different licence later would need their consent. The old clause that let the owner use contributions under any terms is gone.
- **It can't be taken back** for versions already published under it. Later versions could change.
- **Third-party code.** Every npm package in the lockfile is under a permissive or file-level licence that allows this. ML Kit and Google Play libraries are proprietary and are downloaded by the build, not kept here. Models are downloaded on the phone under their own licences. Don't copy GPL or AGPL code into this repository without the owner's say-so: it would force that licence on the app.
- The git history was scanned for keys, tokens and passwords before the change; none were found. Release signing, Play and Supabase values are CI secrets and are not in the repository.
- `docs/TERMS.md` section 6, the README and engrm.app say the same. The website's own code (`engram-web`) is not covered.

## D78. The meaning model is in memory only while Engram is on screen (24 Dec 2026)

Issue #68. From 15 Feb 2027 Google Play limits what an app may hold in the background: 1 GB on a 4 GB phone, and 200 MB of pictures.

- The model is let go the moment Engram is hidden, not after a delay: React Native pauses its timers in the background and Android soon freezes the app, so a delayed step might never run. `ModelKeeper` never lets it go in the middle of its work.
- It is loaded again as soon as Engram is back, not on the first capture, so a new note does not wait for it.
- A note saved or edited while it is away loses its old vector and gets a new one on return. Up to ten such notes are linked one by one; after a longer run all links are worked out afresh, and `meta.meaning_links_due` makes sure of that when the run is cut short.
- **Words in pictures are read one picture at a time.** Each picture is opened whole to be read, and every shared photo used to start at once: thirty 12-megapixel photos took 2.1 GB on the test emulator, 1.8 GB of it still there with Engram hidden. `EngramOcrModule` now queues them, gives each picture's memory back as soon as it is read, and opens one larger than 16 megapixels at half size.
- The picture-reading models (ML Kit) and React Native's cache of decoded pictures go at the same moment (`EngramOcrModule`), never while a picture is being read.

## D79. The note widget shows no words while app lock is on (24 Dec 2026)

Issue #77 left this open. App lock says "Reading anything needs the unlock", and this widget would put a whole note on the home screen, so with app lock on it says "Engram is locked" and a tap unlocks. The words are not even written to the widget file then. The older widgets show only titles and are unchanged.

## D80. Pictures placed inside notes before 0.16 are encrypted (24 Dec 2026)

Issue #65, the last step of D76. `sealOldMedia`, which has encrypted notes' own files since 0.14, now also takes the pictures inside notes' text, trash and earlier versions included.

- **Same file, same name.** The file is encrypted beside the plain one, read back, and moved over it in one step. No note, link or backup changes, and a picture that fails stays plain and readable, to be tried again on the next start.
- **One count.** Settings no longer has a separate sentence for these pictures: "Encrypting pictures, recordings and files: 3 of 4" covers every file, and says so until none is left.
- **No way back to 0.15 or earlier.** Those versions read pictures by path and would show them as broken. 0.16 reads them. That is why this waited a release.
- **Files no note points at are encrypted too, once they are a day old.** A note saved without its picture (0.14 to 0.16) left the picture's file behind. A newer file may still be being written, so it is left for the next start.

## D81. Wait for a file to be written before using it (25 Dec 2026)

In Expo SDK 58, `write`, `move` and `copy` in `expo-file-system` return before the file is there. Sixteen places didn't wait for them, in 0.14 to 0.16. A restored picture could be encrypted while it was still empty or half written, and then stay plain or not open. The emulator test caught it: one of three restored files was not encrypted.

- Every call is now awaited, or uses `writeSync` / `moveSync` where the code around it can't wait.
- A lint rule (`no-restricted-syntax` in `eslint.config.js`) fails the build on a new one.
- The emulator test restores a backup into an empty Engram and checks that every file is encrypted and whole.

## D82. A new note saves itself (26 Dec 2026)

The owner lost a note by switching apps, and asked for back to save without a question. The new-note screen held its words in memory until Save was pressed, so they went whenever Android closed Engram behind another app.

- **An ordinary note from its first saved word.** `NewNote` (`src/lib/newnote.ts`) picks the note's id when the screen opens and writes that one row again and again: while it is typed (D83 has the pace), when Engram leaves the screen, and on back, the X or Save. Writes queue behind each other, so doing all of these at once makes one note. There is no draft file and no draft table: the words are only ever in the encrypted database.
- **On the way out, the note is what the editor last reported, not what it answers.** React Native stops talking to its views as soon as Engram is hidden, so a question to the editor (`getHTML`) is answered only when the person comes back. `NoteEditor` no longer waits for one then. Notes that were already saved went through the same wait, so 0.17 loses an edit to one if Android closes Engram behind another app.
- **Links, tags and a reminder read from the words come after,** when Engram leaves the screen or the note is closed, not at every pause. Otherwise "@pri" on the way to "@priya" would become a tag. If the phone dies while the note is on screen, the words are safe but its links wait for the next edit.
- **Back never asks. "Note saved" has a Delete button** in place of the old Discard, and the trash gives it back. If the note can't be saved, the screen stays and says so, and only then offers to leave without it.
- **Nothing written, nothing kept:** an empty note, a template nobody filled in, an event's name alone, or words that were all taken out again before leaving. Save still keeps an untouched template. An emptied note is only removed as the screen closes, because its words may be about to be pasted back.
- **Its own half-written words are not versions.** Version history starts once the note has been closed.
- **The capture bar keeps its words but does not make a note of them** until they are sent. They are in `meta.capture_draft` in the same database, are shared by every screen with a bar, and are not in a backup.

## D83. Words are saved as they are typed, everywhere (28 Dec 2026)

The owner asked for faster saving ("Set to auto save faster"), still annoyed at notes lost when Engram goes to the background. Until now a new note waited for a second's pause (four seconds at most), and a note that was already saved wrote nothing while it was typed in: an edit was kept only on leaving the field, the screen or Engram.

- **One pace for all three places** (new note, saved note, capture bar): 150 ms after the last letter, and every 300 ms while someone types on. Measured on the CI emulator, where a save takes 15 to 40 ms for a short note and 50 to 85 ms for one of 20,000 characters. The share of 66 ms stalls in JavaScript rose somewhat in steady typing; letters are drawn by Android itself, and its share of late frames did not change.

  | Steady typing, then Engram ended | Before | After |
  | --- | --- | --- |
  | Longest unsaved words, new note (typical) | 4.0 s | 0.35 s |
  | The same, capture bar | 2.1 s | 0.33 s |
  | The same, saved note | never saved while typing | 0.38 s |
  | The same, saved note of 20,000 characters | never saved while typing | 0.44 s |
  | Letters kept of 52, new note (two runs) | 43 and 39 | 50 and 52 |
  | Letters kept of 52, saved note (two runs) | 0 and 0 | 50 and 47 |

- **The pace gives way by itself.** A save that took long is followed by a rest four times as long (three seconds at most), and saves asked for by typing never queue behind each other, so a very long note on a slow phone stays smooth to type in.
- **While typing, the note is what the editor last reported.** It reports every change, so there is no need to ask it (`getHTML`) and wait. Leaving still asks.
- **A saved note's words and what follows from them are now two steps** (`repo.putWords`, then `settleNote`). Tags, links, the meaning vector, translation and notes that name this one by its old title need whole words and take longer, so they wait until the edit is over.
- **An edit cut short is finished at the next launch.** With the words saved but not the rest, a changed title would leave `[[its old title]]` in other notes pointing nowhere. `meta.unsettled:<note id>` holds the title from before the edit, written with the first words and removed once links have followed.
- **Version history keeps the words an edit started from, not its half-typed ones.** Otherwise typing for an afternoon would push real versions out of the 200 that are kept.
- **Each save is one transaction,** so ending Engram in the middle of one can't leave a note out of search.
