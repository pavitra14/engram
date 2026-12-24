# Google Play release

_Written 17 Nov 2026. F-Droid was considered and dropped (D52): the code was all rights reserved then, and F-Droid takes only free software. The code is open source since 24 Dec 2026 (D77), but ML Kit is proprietary, so F-Droid's main repository still would not take it._

## What is in the repo

- **Release signing:** `plugins/withReleaseSigning.js` signs release builds with Engram's own key when `ENGRAM_KEYSTORE_PATH`, `ENGRAM_KEYSTORE_PASSWORD`, `ENGRAM_KEY_ALIAS` and `ENGRAM_KEY_PASSWORD` are set. Without them the build keeps the template debug key. CI sets them for release builds from the repository secrets below.
- **Play bundle:** release builds also produce `engram.aab` (arm64), built by the `phone` job and uploaded with the phone APK as the `engram-phone` artifact. From 0.9 the release job attaches it to the GitHub release as `engram-vX.Y.Z.aab`, **only when it was signed with the release key**. Without the four secrets the bundle is debug-signed, Play would refuse it, and the job leaves it off with a warning.
- **Target SDK 36** is set in `app.json` through `expo-build-properties`. Play requires 36 for new apps. Do not set `compileSdkVersion`: Expo SDK 58's libraries need 37, which is the default (a 36 override broke the build on 17 Nov).
- **In-app links** to the Privacy Policy, Terms and Contact are in Settings, under About.
- `SYSTEM_ALERT_WINDOW` is blocked in `app.json`; nothing in the app draws over other apps.
- The release job prints the merged manifest's permissions and counts Firebase and Play services entries in the APK, so they can be compared with the Play Console declarations.

## Owner steps (cannot be done by an agent)

1. **Make a keystore** on your own machine and back it up in two places. Losing the upload key is recoverable through Play support; losing a key used for GitHub APKs means every tester reinstalls.

   ```
   keytool -genkeypair -v -keystore engram-release.jks -alias engram -keyalg RSA -keysize 4096 -validity 10000
   base64 -w0 engram-release.jks     # macOS: base64 -i engram-release.jks
   ```
2. **Add four GitHub secrets** (Settings, Secrets and variables, Actions): `ENGRAM_KEYSTORE_BASE64` (the base64 output), `ENGRAM_KEYSTORE_PASSWORD`, `ENGRAM_KEY_ALIAS` (`engram`), `ENGRAM_KEY_PASSWORD`.
3. **Choose the signing arrangement** in Play Console when you create the app. Default: Play App Signing, with this key as the upload key; GitHub builds are then signed by a different key from the Play ones, so a person cannot update from one to the other. To share one signature, upload this key as the app signing key at creation (it cannot be changed later).
4. **Play Console account.** A personal account created after 13 Nov 2023 must run a closed test with 12 or more testers, opted in for 14 continuous days, before applying for production. Testers must install from Play, not from GitHub.
5. ~~Add the **governing law** to the Privacy Policy and Terms (here and in `engram-web`).~~ Done 13 Dec 2026: laws of India, courts at Jabalpur, chosen by the owner.
6. **Register the package and signing fingerprint** in the Android Developer Console, which also covers Google's developer verification of sideloaded apps (enforced from 30 Sep 2026 in Brazil, Indonesia, Singapore and Thailand; global in 2027).

## Uploading from CI (6 Dec 2026)

Every release run (`release/v*` branch or `v*` tag) now ends with a **Upload to Google Play closed testing** job, after the build and the emulator test, beside the GitHub release job.

- **Key:** the repository secret `PLAY_SERVICE_ACCOUNT_JSON`, a Google Cloud service account JSON key (not an API key). The account has no Cloud IAM roles; its rights come from Play Console, Users and permissions, for Engram only: view app information and release to testing tracks.
- **Track:** `alpha`, Play's built-in closed testing track, unless the repository variable `PLAY_TRACK` names another (a custom closed track has its own name). The job stops with the list of tracks if the name is wrong.
- **What's new:** `docs/whatsnew.txt`, in the form Play Console takes pasted notes: `<en-US>` … `</en-US>`, one block per language, each at most 500 characters. **Update it with `docs/release-notes.md` for every release.** The build job checks its form and length, so a bad file fails the build before anything is uploaded.
- **Script:** `scripts/play.mjs` (Node, no packages). `node scripts/play.mjs notes` prints the notes and their lengths. `check` signs in, lists the tracks and their version codes, and throws the edit away; the **Play check** workflow runs it, only when started by hand. `upload` sends the bundle, refuses a version code already on a track, puts the release on the track with the notes and commits. If Play only takes drafts (an app not yet reviewed) the release is saved as a draft; if Play wants changes sent for review by hand, it says so in a warning.
- **Failure never touches the GitHub release.** The Play job is separate and `continue-on-error`. Without the secret, or with a debug-signed bundle, it uploads nothing and leaves a warning. If it fails, upload `engram-vX.Y.Z.aab` from the GitHub release by hand.
- **Not yet run.** Neither the check nor an upload has been run against Play (the owner chose not to on 6 Dec). The first release after 0.12 is the first real test; read the Play job's log. versionCode 12 (0.12.0) was uploaded by hand.

## Console checklist

- Store listing: title, short and full description, 512 px icon, 1024x500 feature graphic, 2 to 8 phone screenshots (`docs/screenshots`), category, contact email, website.
- Privacy policy URL: https://engrm.app/privacy
- Data safety form. Local only; optional Engram Cloud sync (off for everyone for now); no ads; the feature flags are read from Supabase at launch; model and language-pack downloads. **App activity: app interactions**, collected only if the person opts in (optional), not shared, not linked to the person's identity, used for analytics; no device or other ids. Coarse location is not stored (the IP address is never kept with the counts). Match `docs/PRIVACY.md`.
- Content rating questionnaire, target audience (not for children), no ads, no login needed.
- Permission declarations. Check against the list the release job prints. Expected: microphone, camera, calendar read and write, notifications, foreground service (media playback, for audio), biometric, internet. From 0.10, Play's in-app update check (opt-in) runs through Google Play; it sends nothing Engram collects.
- Account deletion: Engram Cloud sign-in is flagged off. If the flag is ever turned on, Play requires an in-app and a web way to delete the account.
- Production access application after the closed test, then a staged rollout.

## Open checks

- The AAB is arm64 only, like the APK. Play will then show the app only on 64-bit phones. Add armeabi-v7a only if the native libraries (executorch, ML Kit, op-sqlite) all ship it.
- 16 KB page alignment of the native libraries has not been checked. Play requires it for apps targeting Android 15 or later. Check the first AAB with `zipalign -c -P 16 4` on the extracted APK, or the Play Console pre-launch report.
- The first release signed with the real key forces one more reinstall for people on the debug-signed betas (backup, install, restore).
- Unverified features listed in `docs/STATUS.md` (backup with media restore, Devanagari text, the crash screen) should be checked on the S24 Ultra before a public release.
