# Builds

`.github/workflows/android.yml` runs these jobs: **build** (checks, then the x86_64 APK for the emulator), **phone** (the arm64 APK and Play bundle, only for a release or a run started by hand), **smoke** (installs the emulator APK and walks through the app), **release** (publishes the phone APK) and **play** (uploads the bundle to closed testing). The shared setup (Node, Java, Gradle, ccache, `npm ci`) is in `.github/actions/setup`.

## What makes a run slow

From runs on GitHub's free Linux runners in November 2026, when every push built two APKs:

| Job | Time |
|---|---|
| Build: install, typecheck, lint, tests, then both APKs | about 16 min |
| Smoke: boot an emulator and run the walkthrough | about 8 min |

A GitHub runner starts empty every time, so the C++ of React Native and of each native library is compiled from scratch on every run. That is most of the build job.

## Timings, December 2026

| Run | Build | Phone | Smoke | Whole run |
|---|---|---|---|---|
| Push to `main` (6 Dec) | 7.3 min (Gradle 5.7) | not run | 12 min | 19.5 min |
| Release, before the phone job was split out (6 Dec) | 18 min (x86_64 8.3, then arm64 7.6) | in build | 12.6 min | 31 min |

Since 26 Dec 2026 the walkthrough also runs `scripts/autosave.sh` (D82), which adds about 10 min; the smoke job then takes about 35.

In the smoke job, setting up the emulator takes about 1.5 min (35 s of it downloading the system image) and booting 26 s; the walkthrough itself is about 10.5 min, of which about 8 min are fixed `sleep` waits in `scripts/smoke.sh`, including up to 5 min waiting for the language model.

## What is already done about it

- **Document-only changes start no run.** Edits to `*.md` and `docs/**` are ignored.
- **One APK per ordinary push.** A push to `main` builds only the x86_64 APK the emulator needs. The arm64 phone APK is built for a release, or when you start a run by hand (Actions, Android, Run workflow).
- **Gradle's caches are kept** between runs (`gradle/actions/setup-gradle`, the Gradle build cache, parallel workers, more memory).
- **A newer push cancels the older run** on the same branch.
- **The phone build runs beside the emulator test** (Dec 2026). It used to run after the x86_64 build in the same job, so the emulator test waited for both. A release should now take about the emulator path alone, roughly 21 min instead of 31.
- **Compiled C++ is kept between runs** with ccache (Dec 2026), one cache per CPU architecture. Gradle's build cache does not keep CMake output, so React Native, Reanimated, op-sqlite and ExecuTorch were compiled from scratch every run. The build log prints the hit rate after each build ("C++ compile cache hits"). Expected saving: 1 to 2 min per build once the cache is warm; not yet measured.
- **Shallow clone:** `actions/checkout` already fetches one commit by default.

## Ideas looked at and not taken (Dec 2026)

- **Splitting lint and tests into their own job:** they take about 20 s; a separate job would spend longer installing packages than it saves.
- **Caching an emulator snapshot:** would save under a minute (the system image download and boot), adds a large cache that competes with Gradle's, and changes how the emulator starts in a test that has been sensitive to it. The bigger lever in the smoke job is replacing fixed sleeps with waits for what the step needs.
- **Docker layer caching:** nothing is built in Docker.
- **Skipping the release's emulator test when `main` already passed on the same commit:** main pushes usually carry `[skip ci]`, so the same commit is rarely tested twice.


## Skipping a run

- **Docs-only pushes** (`*.md`, `docs/**`, `LICENSE`) start no run. Nothing to do.
- **Other pushes that need no build** (status records, notes): end the last commit message with `[skip ci]`. Also accepted: `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]`. GitHub checks only the head commit of the push.
- **Pushes that must build** (code, `package.json`, `app.json`, `modules/`, `plugins/`, `supabase/`, the workflow): never skip. Test locally first; see `AGENTS.md`.
- Pushing a `release/vX.Y.Z-beta.N` branch or a `v*` tag always runs the release, so do not mark those commits.

## Using your own machine as the runner

This is the big one. A machine that keeps its files between runs compiles only what changed, so the build job drops to a few minutes.

1. On GitHub: the repository, Settings, Actions, Runners, **New self-hosted runner**. Pick Linux x64 (or macOS) and run the commands it shows on your machine. Leave the default label `self-hosted`.
2. On that machine, install: Node 22, JDK 17, and the Android SDK with the command-line tools, platform tools, the platform and build tools React Native 0.88 asks for, and the NDK (Gradle downloads a missing NDK itself if the SDK licences are accepted). Set `ANDROID_HOME`.
3. On GitHub: Settings, Secrets and variables, Actions, **Variables**, add `ENGRAM_RUNNER` with the value `self-hosted`.

From then on the build job runs on your machine and does not wipe `node_modules` or the previous build. To go back, delete the variable.

The emulator job stays on GitHub's runners unless you change its `runs-on` too; it needs KVM (Linux with virtualisation enabled).

**Security.** A self-hosted runner executes whatever the workflow says. Pull requests are always sent to GitHub's runners for that reason, so a stranger's pull request never runs on your machine. Keep it that way if the repository is public.

## Releasing

Push a branch named `release/vX.Y.Z-beta.N` from a commit on `main`. Betas are ordinary releases; `-alpha` and `-rc` names, and any release whose `docs/release-notes.md` starts with `<!-- prerelease -->`, are published as pre-releases. See "Releasing" in `AGENTS.md`. **Push the release branch before main has that commit, or with a commit main lacks.** A new branch at a commit main already has shows no changed paths, so `paths-ignore` skips the run (this happened with `release/v0.8.0-beta.3` and `release/v0.11.0-beta.6`). Start it by hand with `gh workflow run android.yml --ref release/vX.Y.Z-beta.N`: a manual run on a `release/v*` branch builds the phone APK and publishes the release, so no extra commit is needed.

A release run also uploads the AAB to Google Play's closed testing track with the notes in `docs/whatsnew.txt` (`docs/PLAY.md`, "Uploading from CI"). Update that file with the release notes. Its job runs beside the GitHub release and cannot fail it.
