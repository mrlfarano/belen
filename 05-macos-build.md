# BELEN — macOS build

Implementation plan · draft for review · 2026-11-24
Scope: macOS on Apple Silicon. Target release: `0.3.0`.

## 1. Summary

On Windows, BELEN is one portable file — `BELEN.exe` with `data/` beside it —
that updates itself by swapping that file. This plan gives macOS the same shape
with the smallest change that works:

- **Artifact:** one portable binary, `BELEN`, with `data/` beside it. No
  installer, no `.app` bundle.
- **Secrets:** the login Keychain replaces DPAPI.
- **Updates:** the same signed, hash-checked file swap, fed from its own
  manifest (`latest-macos.json`) so a Windows install can never be handed a
  macOS binary.
- **CI:** a new `macos build` workflow on a GitHub-hosted arm64 runner.
  `windows-build.yml` is not edited.

| Milestone | Outcome | Size |
|---|---|---|
| M1 | The Rust crate compiles and runs on HAMMER | Medium |
| M2 | It behaves like a Mac app, and the UI passes on WebKit | Small–medium |
| M3 | CI builds it, `release` signs and publishes it, `0.3.0` ships | Medium |
| M4 (optional) | Developer ID signing and notarization | Needs a paid Apple account |

Five decisions are yours (§4). The plan assumes the recommended answer for
each; only the key store changes M1, so the rest can be changed before M3
without redoing work.

**What this plan rests on.** I read every Rust file, the workflow, the scripts
and the frontend, and checked the crate sources for the behaviours it depends on
(Appendix E). Nothing has been compiled or run on macOS yet. Items marked
*verify* are expectations, not observations.

## 2. What is Windows-specific today

Read from the code at `65ff916`.

| Location | Today | On macOS |
|---|---|---|
| `app/src-tauri/Cargo.toml:27` | The `windows` crate is an unconditional dependency | The crate does not compile |
| `app/src-tauri/src/keys.rs:3`, `:58`, `:77` | DPAPI (`CryptProtectData` / `CryptUnprotectData`) | Does not compile; needs a key store |
| `app/src-tauri/src/perf.rs:4`, `:32` | `GetProcessMemoryInfo` for the working-set number | Does not compile |
| `app/src-tauri/src/updater.rs:217`, `:328` | Hard-codes `BELEN.exe.new` / `BELEN.exe.old` | Compiles, but the names never match a binary called `BELEN` |
| `app/src-tauri/src/updater.rs:369` | `wait_for_process_exit` is a no-op off Windows | Compiles, but a no-op wait breaks the update handoff (C4) |
| `app/src-tauri/src/updater.rs:28`, `:139` | Feed URL and "build with build.ps1" message are Windows-only | Wrong feed; misleading message |
| `app/src-tauri/src/lib.rs:302` | Tray: `show_menu_on_left_click(false)` | A left-click on the menu-bar icon does nothing |
| `app/src-tauri/src/lib.rs:318` | `.run(ctx)` with no run-event callback | Nothing is wired to restore a hidden window when the Dock icon is clicked (*verify*) |
| `app/scripts/perf.mjs:5`, `summon.mjs:7`, `probe.mjs:7`, `live-probe.mjs:7` | Default to a `belen.exe` under `%USERPROFILE%\.belen-target\` | `perf.mjs` looks for a file that never exists on macOS; the other three crash on `join(undefined, …)` — all unless `BELEN_EXE` is set |
| `app/scripts/release.mjs:149`, `:182` | Hard-codes `BELEN.exe` and `latest.json` | Cannot sign or publish a macOS build |
| `app/src/room/Composer.tsx:56` | Hint reads `Ctrl K` | Should read `⌘ K` |
| `AGENTS.md`, `README.md`, `app/README.md`, `01-spec.md:120`, `:167`, `:177` | Windows-only wording; macOS is listed as a v1 non-goal | Out of date once this ships |

Already portable, no change: the frontend logic (the palette shortcut at
`app/src/room/Room.tsx:116` already accepts `metaKey`), `db.rs`, `oauth.rs`,
`provider.rs`, `tauri.conf.json`, the capabilities, and the manifest signature
format.

## 3. The macOS shape

```
BELEN/                   any folder you can write to
├── BELEN                the binary (no extension)
└── data/                same layout as Windows
    ├── belen.db
    ├── config.json
    └── exports/
```

| Concern | Windows (today) | macOS (this plan) |
|---|---|---|
| Binary | `BELEN.exe` | `BELEN` |
| Data | `data/` beside the executable | Same |
| Keys at rest | DPAPI, `data/keys/*.dpapi` | Login Keychain: service `dev.belen.desktop`, account = key name |
| Update feed | `…/releases/latest/download/latest.json` | `…/releases/latest/download/latest-macos.json` |
| Update | Signed manifest, hash check, rename swap, `--wait-pid` relaunch | Same, plus the executable bit and a real PID wait (C4) |
| Build | MAYA, self-hosted runner, `scripts/build.ps1` | GitHub-hosted macOS runner, plain `pnpm tauri build --no-bundle` |
| Manual test copy | `%USERPROFILE%\belen-dev\BELEN.exe` | Built on HAMMER: `app/src-tauri/target/release/belen` |

## 4. Decisions

| # | Decision | Recommended | Why, and what you give up |
|---|---|---|---|
| 1 | How the app is packaged | A bare portable binary | It is the Windows model, so `data_root()` and the file-swap updater carry over almost unchanged. You give up Mac polish: no app icon, and macOS runs a bare binary through Terminal (*verify*). A `.app` bundle fixes that, but `data/` then has to move out of the bundle and an update becomes a directory replacement — Appendix B. |
| 2 | Code signing | None for `0.3.0` | A Developer ID and notarization need the paid Apple Developer Program. Without them, a downloaded `BELEN` is stopped by Gatekeeper on first run and needs a short bypass (Appendix A). Self-updates are not affected. See M4. |
| 3 | CPU architectures | Apple Silicon only | HAMMER and the arm64 runners build it natively. A universal binary roughly doubles the file, past the 15 MB budget. Intel Macs are left out. |
| 4 | Update feed | A separate `latest-macos.json` | Today's `latest.json` points at one file. If it ever pointed at a macOS binary, every Windows install would "successfully" update itself into something that cannot run. A separate feed changes nothing on the Windows side. |
| 5 | Key store | Login Keychain through `security-framework` | Same property as DPAPI: a copied `data/` folder carries no secrets. The crate is already in the dependency tree, so the lock gains no new packages. The cost is a Keychain prompt after each update (Appendix A). |

## 5. Milestones

### M0 — Baseline (HAMMER)

| # | Step | Verify |
|---|---|---|
| B1 | `pnpm --dir app install --frozen-lockfile` — there is no `node_modules` on HAMMER today | `pnpm --dir app typecheck` clean; `pnpm --dir app test` green. Note the test count. |
| B2 | Check the Rust toolchain. HAMMER's default `rustc` is 1.94.1; MAYA builds with 1.98.1. The macOS crates I could check declare floors of at most 1.77.2, but the exact locked versions are not cached here. | `rustc --version`. Only if M1 fails with "requires rustc …": `rustup update stable`. |
| B3 | Confirm the Windows baseline. True on 2026-11-24: the last `windows build` is green at `65ff916`, and `v0.2.1` is the Latest release with `BELEN.exe` and `latest.json`. | `gh run list --repo mrlfarano/belen --limit 1` |
| B4 | Work on a branch (`feat/macos-build`). | Push to `main` at each milestone boundary — that is what triggers the Windows build. |

### M1 — The crate compiles and runs on macOS

| ID | Task | Files | Evidence |
|---|---|---|---|
| C1 | Target-specific dependencies | `Cargo.toml`, `Cargo.lock` | `cargo metadata --locked` succeeds; the lock diff touches only the `belen` block |
| C2 | Keychain key store | `keys.rs` | New macOS tests pass; the DPAPI tests stay `#[cfg(windows)]` |
| C3 | Working set on macOS | `perf.rs` | `pnpm perf` reports a non-zero working set |
| C4 | Updater: paths, executable bit, PID wait, feed | `updater.rs` | New unit tests, then the M3 rehearsal |
| C5 | Tray and Dock behaviour | `lib.rs` | M2 checklist |
| C6 | Run it | — | `pnpm --dir app tauri dev` shows the room |

**C1.** Move `windows` to `[target.'cfg(windows)'.dependencies]` unchanged (same
version, same features), and add:

```toml
[target.'cfg(target_os = "macos")'.dependencies]
security-framework = "3"   # Keychain; already locked at 3.7.0
libc = "0.2"               # rusage and kill(); already locked
```

Update the lock with `cargo metadata --manifest-path app/src-tauri/Cargo.toml`,
then confirm with `cargo metadata --locked --manifest-path
app/src-tauri/Cargo.toml`, and commit it. Both crates are already locked, so
only the `belen` block should change. Stop if the diff adds packages.

**C2.** `data_root()` and the key-name rules stay shared. The storage goes
behind `cfg`: today's DPAPI code, untouched, under `#[cfg(windows)]`; on macOS,
`security_framework::passwords` — `set_generic_password` to write,
`generic_password(PasswordOptions::new_generic_password(service, account))` to
read.

| Case | Windows today | macOS |
|---|---|---|
| Never saved | `None` | Status `-25300` (`errSecItemNotFound`) → `None` |
| Saved, even as `""` | `Some("")` | `Some([])` — store empty values, because `clearOAuth` writes `""` |
| Read blocked because the user denied the Keychain prompt | n/a | `Err(…)`, never `None` — otherwise the UI reports "not connected" instead of the real cause |

Tests: `dpapi_roundtrip` and `colon_names_normalize` become `#[cfg(windows)]`.
Add a macOS round trip (set, get, delete, under a unique account name so reruns
do not collide) and a macOS name test. `missing_key_is_none` runs on both.
The empty `data/keys/` directory is still created by shared startup code
(`lib.rs:293`); it is harmless, so leave it.

**C3.** On macOS report `ri_resident_size` from `proc_pid_rusage`. It is the
main process only, the same meaning as `WorkingSetSize`: WebKit's content
process is separate, as WebView2's processes are on Windows. `libc` exposes
`proc_pid_rusage`, `rusage_info_v4` and `RUSAGE_INFO_V4`. The Windows function
stays, under `#[cfg(windows)]`.

**C4.** Four changes. On Windows all four produce today's behaviour.

1. Derive the swap names from the running file: `BELEN.exe` →
   `BELEN.exe.new` / `.old` (unchanged); `BELEN` → `BELEN.new` / `.old`. One
   `staged_paths(exe)` helper serves both `apply()` and `cleanup_leftovers()`.
2. Copy the running executable's permissions onto the downloaded file before
   the swap (`#[cfg(unix)]`). `File::create` writes mode `0644`. Without this
   step the update succeeds, the relaunch fails with "Permission denied", and
   the install is left with a `BELEN` that cannot run.
3. Replace the no-op `wait_for_process_exit` with a macOS one: poll
   `libc::kill(pid, 0)` every 25 ms, same 30 s cap, proceed on timeout. The
   wait is not optional. The single-instance plugin's macOS code connects to
   the running instance and calls `std::process::exit(0)`; a new version that
   does not wait for the old one to die exits on the spot.
4. `DEFAULT_FEED` and the "updates are disabled in debug builds" message, per
   platform.

Add unit tests for 1 and 2. The M3 rehearsal covers 3.

**C5.** Two changes in the builder:

```rust
.show_menu_on_left_click(cfg!(target_os = "macos"))   // Mac users left-click; Windows unchanged
// …
.build(tauri::generate_context!())
.expect("error while building BELEN")
.run(|app, event| {
    #[cfg(target_os = "macos")]
    if let tauri::RunEvent::Reopen { .. } = event {
        show_window(app);   // Dock-icon click restores a hidden window
    }
});
```

No custom menu is needed. Tauri installs a default macOS menu bar (About,
Edit with ⌘C/⌘V/⌘Z, Quit) unless the app sets one, so text fields get their
shortcuts for free. *Verify* in M2.

**Done when:**

- `pnpm --dir app build && cargo test --manifest-path app/src-tauri/Cargo.toml`
  is green on HAMMER, including the 14 updater tests that until now only ran
  through a throwaway crate (`02-tasks.md`, T34). The `pnpm build` matters:
  `generate_context!` embeds `dist/`.
- `pnpm --dir app tauri dev` boots and shows the room.
- On Windows, after pushing: `windows build` is green, and
  `scripts\build.ps1 -Test` is green on MAYA.

### M2 — Behaves like a Mac app, and passes on WebKit

The UI has only ever rendered in WebView2 (Chromium). On macOS it renders in
WKWebView (WebKit), and macOS has its own window and menu conventions. Nothing
here changes Windows.

| ID | Task | Files | Evidence |
|---|---|---|---|
| N1 | Window, tray and keyboard checks | — | Checklist |
| N2 | WebKit pass of the UI | `Composer.tsx:56` (hint → `⌘ K`) | Checklist |
| N3 | Harness scripts find the macOS binary | the four scripts, plus one small helper | `perf`, `summon`, `probe` run on macOS |
| N4 | Measure, and record | `02-tasks.md` | macOS numbers beside the Windows ones |

**N3.** On Windows the binary lookup stays exactly as it is. On macOS it falls
back to `src-tauri/target/<debug|release>/belen`, and the "Run: …build.ps1"
hints say the right thing. Four scripts repeat the lookup, so put it in one
small helper instead of four copies.

**Checklist** — release build, `pnpm --dir app tauri build --no-bundle`:

| Area | Check | Passes when |
|---|---|---|
| Window | Red close button | The window hides; BELEN stays in the menu bar |
| | Click the Dock icon | The window comes back |
| Tray | Left-click the menu-bar icon | The menu opens, with "Open BELEN" and "Quit BELEN" |
| | Launch a second copy while running | The first window is summoned; the second exits |
| Keyboard | ⌘C, ⌘V, ⌘A, ⌘Z in the composer and the API-key field | Work |
| | ⌘K, Esc | The palette opens and closes; the hint reads `⌘ K` |
| | ⌘Q | Quits |
| Room | Type; Enter sends; Shift+Enter breaks | As on Windows |
| | Stream from `pnpm mock` | Tokens append; scroll follows; table and chart render |
| | Fork, pin, search, export | As on Windows; the export lands in `data/exports` |
| Settings | Save an API key, restart | The key is read back; `security find-generic-password -s dev.belen.desktop -a <name>` finds it |
| | OAuth device flow against the mock | As on Windows |
| | Theme toggle, restart | The choice persists |
| Rendering | Serif, sans and mono text | Legible, with the right measure — macOS picks different fonts from the same stacks ("Iowan Old Style" is first in the serif stack) |
| | Long room (200+ blocks), scrollbars, blurred surfaces | Render correctly |
| Provider | Local model server on `127.0.0.1` | Works |

**N4.** Run `pnpm perf` (release build), `pnpm summon`, and `pnpm probe` with
`pnpm mock` running. Write the numbers next to the Windows ones. The gates are
calibrated for Windows (the 1.5 s start gate allows for Defender), so do not
move them to make macOS pass. A red gate is a finding to bring back, with
numbers.

**Done when:** every checklist row passes or has an agreed fix, and the three
harness scripts run on macOS with their results recorded.

### M3 — CI, release tooling, release

| ID | Task | Files | Evidence |
|---|---|---|---|
| R1 | `macos build` workflow | `.github/workflows/macos-build.yml` (new) | Green on push; the `belen-macos` artifact holds `BELEN` |
| R2 | `release sign` and `publish` learn platforms | `scripts/release.mjs` | Signs and publishes both builds |
| R3 | Rehearse the macOS update on a loopback feed | — | Checklist |
| R4 | Docs | §9 | Review |
| R5 | Bump to `0.3.0`, release both platforms | the four version files | Four assets on `v0.3.0` |

**R1.** A new file beside `windows-build.yml`. The Windows workflow is not
edited, per AGENTS.md (CI files are sensitive; smallest edit). Same triggers:
push to `main` and manual dispatch, no `pull_request`. It differs in three
ways. It runs on a GitHub-hosted arm64 runner. It needs no wrapper script,
because macOS has none of MAYA's traps. And it is the only CI job that runs
tests. Full draft in Appendix C. Confirm three things in the first run: pnpm is
installed at `12.3.4` (the manifest is under `app/`, not the repo root); the
Rust tests pass on the runner (risk 9); and `otool -l BELEN | grep -A4
LC_BUILD_VERSION` shows the pinned deployment target.

**R2.** One flag, `--platform=macos`. The default stays `windows`, so today's
commands behave exactly as before.

| | `windows` (default) | `macos` |
|---|---|---|
| Asset name | `BELEN.exe` | `BELEN` |
| Manifest name | `latest.json` | `latest-macos.json` |
| Default URL | `…/v{version}/BELEN.exe` | `…/v{version}/BELEN` |

The signed message is unchanged: `BELEN-UPDATE-1\n{version}\n{sha256}`. Nothing
changes in the Rust verification. `publish` keeps its "create the release, or
upload to it if it exists" logic, so the second platform's call adds its two
assets to the same release.

**R3.** Before anything is published, on HAMMER — the same rehearsal
`02-tasks.md` asked for on Windows:

1. Build A at `0.3.0`. Copy it to `~/belen-rehearsal/BELEN`, launch it, save a
   key.
2. Build B at `0.3.1`: bump, build, revert. Do not commit.
3. Serve a feed folder on `127.0.0.1:8788` holding `BELEN` (a copy of B) and a
   manifest signed with
   `pnpm --dir app release sign <B> --platform=macos --out=<feed>/latest-macos.json --url=http://127.0.0.1:8788/BELEN`.
4. Relaunch A with `BELEN_UPDATE_FEED=http://127.0.0.1:8788/latest-macos.json`.
   About → Check for updates → Update & restart.
5. Corrupt the hash in the manifest and repeat. The update is refused and
   nothing changed.

Passes when: About shows `0.3.1`; exactly one BELEN process is running;
`BELEN.old` is gone after the next start; `BELEN` is executable; the saved key
still unlocks (a Keychain prompt here is expected — Appendix A); the room
shows the "installed" notice.

**Done when:** `v0.3.0` holds `BELEN.exe`, `latest.json`, `BELEN` and
`latest-macos.json`; a Windows 0.2.1 install updates to it over the air; and
the macOS rehearsal passes. The first real macOS update happens with the next
release, since this is the first macOS build.

### M4 — Optional: signing and notarization

Signing and notarization need the Apple Developer Program (US$99 a year). With
a Developer ID Application certificate: `codesign --sign … --timestamp --options
runtime BELEN`, then `xcrun notarytool submit`. It buys two things: a
downloaded `BELEN` opens without a bypass, and — if the signature carries a
stable identifier — no Keychain prompt after updates. Both need checking on a
real certificate. Nothing here can be tested on HAMMER today: it has no signing
identity. Not sized.

## 6. What is verified where

| Check | HAMMER | GitHub macOS runner | MAYA |
|---|---|---|---|
| `typecheck`, Vitest | ✓ | ✓ every push | — |
| `cargo test` | ✓ | ✓ every push | ✓ manual: `scripts\build.ps1 -Test` |
| `tauri build --no-bundle` | ✓ | ✓ every push | ✓ every push |
| Manual UI checklist | ✓ macOS | — | ✓ Windows |
| `perf`, `summon`, `probe` | ✓ macOS numbers | — | ✓ Windows numbers |
| Update | ✓ loopback rehearsal | — | ✓ real |

The macOS workflow is the first CI job to run any tests: the Windows workflow
only builds.

## 7. Risks and open items

| # | Risk | Handling |
|---|---|---|
| 1 | **Windows is verified only on MAYA.** HAMMER cannot run the Windows side of any change. | Every shared-code change is written to preserve Windows behaviour (C4). A push to `main` plus `-Test` on MAYA is the gate before any release. |
| 2 | **The UI has never rendered in WebKit.** `vite.config.ts` targets `esnext`, so nothing is down-levelled for JavaScriptCore. The newest syntax in first-party code is a regex lookbehind (`room/Room.tsx:205`), supported since Safari 16.4. Dependencies were not audited. | M2 checklist. If something fails to parse, set `build.target` to a WebKit-safe level. That is a shared change, so re-run the Windows gates. |
| 3 | **Keychain prompts.** macOS grants a keychain item to the app that created it. An ad-hoc-signed binary is identified by its code hash, so every new build — each update, each dev rebuild — is a stranger and macOS asks before handing over saved keys. *Verify* in M1: save a key, rebuild, read it. | Expected at this signing level; documented in Appendix A. A stable signing identity is the fix (M4). |
| 4 | **First install is rough without signing:** `chmod +x`, Gatekeeper, and Terminal. | Appendix A has the steps. R3 should include one manual install from a browser download. Fixed by M4 or a `.app` bundle. |
| 5 | **The signing key is not where AGENTS.md says.** `~/.belen/update-private.pem` does not exist on HAMMER (existence checked only), and `BELEN_UPDATE_KEY` is not visible to a non-interactive shell. `release sign` cannot run without it. | Find where it lives before R5. This blocks the release, not M1 or M2. |
| 6 | **A Windows-only release breaks the macOS feed.** `latest-macos.json` is fetched from whichever release is "latest". If that release has no macOS assets, Mac installs get a 404 when they check. | Rule for AGENTS.md: every release publishes both platforms. |
| 7 | MAYA's runner must be up for the Windows leg. | Existing rule; unchanged. |
| 8 | HAMMER's Rust (1.94.1) is older than MAYA's (1.98.1), and the lock was resolved there. | B2. |
| 9 | The CI runner may not have an unlocked keychain, so the round-trip test fails there for environmental reasons. | If it fails only on the runner, skip on that one status code. Never skip on HAMMER. |
| 10 | `app/src-tauri/gen/schemas/` is generated by the build and committed. Building on macOS may add or change files there. | Check `git status` after the first build. Commit generated files as they are; do not hand-edit. |
| 11 | Performance budgets are unmeasured on macOS. | N4. |

## 8. Not doing

| Rejected | Why |
|---|---|
| `keyring` crate to replace DPAPI and Keychain with one API | It rewrites the working Windows key store, which cannot be tested from HAMMER. |
| One manifest with a per-platform table | Backward-compatible only if the top-level fields stay Windows-only — a subtle change to what the Windows updater verifies. Separate feeds give the same safety for free. Revisit if platforms multiply. |
| `tauri-plugin-updater` for macOS | It replaces `.app` bundles, not bare binaries, so it would mean two update mechanisms. |
| A universal (Intel) binary | Decision 3. |
| Linux | Not asked. Platform functions are gated in `cfg(windows)` / `cfg(target_os = "macos")` pairs, so Linux fails to compile rather than silently doing nothing. |
| A `build.sh` wrapper | macOS has none of MAYA's traps. |
| Editing `windows-build.yml` | It works, it is sensitive, and a second workflow is the smaller change. |
| A monochrome menu-bar icon | Polish. The full-colour icon works as it is. |

## 9. Documentation changes (R4)

| File | Change |
|---|---|
| `AGENTS.md` | "The Rust crate compiles only on Windows" becomes both platforms, and HAMMER builds and runs it too. The loop gains the macOS leg: second workflow, `belen-macos` artifact, both `release` commands, and the rule that every release publishes both platforms. Add the HAMMER test command: `cargo test --manifest-path app/src-tauri/Cargo.toml`. |
| `README.md`, `app/README.md` | "Native Windows room" becomes Windows and macOS (Apple Silicon). Add a macOS quickstart and the first-install steps. "Encrypted with DPAPI" becomes "DPAPI on Windows, Keychain on macOS". `Ctrl+K` gains "(⌘K on Mac)". Add the macOS perf numbers. |
| `01-spec.md` | §10: macOS leaves the non-goal list, with a dated note as the spec does elsewhere. Line 120: keys cover Keychain. Line 167: the data layout. Success criterion 5 gets a macOS equivalent. |
| `02-tasks.md` | A "macOS build" section with the task IDs above and their evidence, in the T34–T36 pattern. |
| `CHANGELOG.md` | `## [0.3.0]` — macOS build on Apple Silicon; Keychain; a note on the Keychain prompt and on first install. |

## 10. Definition of done

1. HAMMER: frontend gates green, `cargo test` green, the release build runs, and
   the M2 checklist passes.
2. CI: `macos build` is green on every push, and `windows build` still is.
3. MAYA: `scripts\build.ps1 -Test` is green.
4. `v0.3.0` has four assets. A Windows 0.2.1 install updates to it over the
   air. The macOS loopback rehearsal passes.
5. The documents in §9 are updated, and AGENTS.md describes the two-platform
   loop.

## Appendix A — macOS behaviour to know

- **First install, unsigned.** Download `BELEN`, then `chmod +x BELEN`. If a
  browser downloaded it, also `xattr -d com.apple.quarantine BELEN`. Then
  double-click it. *Verify* the exact wording of the Gatekeeper dialog in R3.
- **A Keychain prompt after an update.** "BELEN wants to use your confidential
  information stored in … in your keychain." Choose **Always Allow**. Deny and
  BELEN reports that the key could not be read.
- **A bare binary runs through Terminal.** *Verify.* Expect a Terminal window to
  stay open while BELEN runs, and closing it to kill BELEN.
- **Put BELEN somewhere writable.** In `/Applications` the app cannot create
  `data/` and fails at start. `~/Apps/BELEN/` works.
- **Deleting the folder leaves Keychain entries.** Clear keys in Settings
  first, or remove them in Keychain Access (search `dev.belen.desktop`).
- **Environment-variable auth.** A GUI-launched app does not see your shell's
  variables, so the `env` auth mode only works when BELEN is started from a
  shell that exports them.
- **Keys do not move between platforms.** A `data/` folder copied from Windows
  brings rooms and config, not keys. Enter them once more.

## Appendix B — If you later want a `.app` bundle

M1 and M2 carry over unchanged.

| Concern | Bare binary (this plan) | `.app` bundle |
|---|---|---|
| Launch | Through Terminal (*verify*) | Native: Dock, Finder, Spotlight, app icon |
| `data/` | Beside the executable | Must sit beside the `.app`. Inside the bundle, every update would delete it. |
| Update | File swap, the current updater | Replace a directory: download an archive, extract, swap, relaunch — or adopt `tauri-plugin-updater`, which already does this |
| Signing | Optional | Effectively required: a bundle is sealed, so a changed executable inside it breaks the signature |
| Config | None | `bundle.icon` gains `icon.icns` (already in the repo) and a minimum system version |

A separate milestone; not sized.

## Appendix C — Draft `macos-build.yml`

```yaml
# Dev-loop build for macOS: every push to main builds the portable Apple
# Silicon binary on a GitHub-hosted runner, mirroring windows-build.yml.
# Push to main and manual dispatch only (no pull_request), like the Windows
# build. Signing stays a manual step on HAMMER.
name: macos build

on:
  push:
    branches: [main]
  workflow_dispatch:

concurrency:
  group: macos-build
  cancel-in-progress: true

env:
  # Without this the binary inherits the runner's OS version as its minimum.
  MACOSX_DEPLOYMENT_TARGET: "11.0"

jobs:
  build:
    runs-on: macos-15          # arm64; GitHub retires images, so bump when it does
    timeout-minutes: 30
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          package_json_file: app/package.json   # reads packageManager: pnpm@12.3.4

      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm
          cache-dependency-path: app/pnpm-lock.yaml

      - run: pnpm install --frozen-lockfile

      - uses: dtolnay/rust-toolchain@stable

      - uses: Swatinem/rust-cache@v2
        with:
          workspaces: app/src-tauri -> target

      - name: Frontend gates
        # pnpm build first: cargo test compiles generate_context!, which embeds dist/.
        run: |
          pnpm typecheck
          pnpm test
          pnpm build

      - name: Rust tests
        run: cargo test --locked --manifest-path src-tauri/Cargo.toml

      - name: Build portable binary
        run: pnpm tauri build --no-bundle

      - name: Stage binary for release
        run: |
          bin=src-tauri/target/release/belen
          [ -f "$bin" ] || { echo "build produced no binary at $bin"; exit 1; }
          mkdir -p ../artifact
          cp "$bin" ../artifact/BELEN
          chmod +x ../artifact/BELEN
          echo "BELEN $(node -p "require('./src-tauri/tauri.conf.json').version") built for macOS."

      - uses: actions/upload-artifact@v4
        with:
          name: belen-macos
          path: artifact/BELEN
          retention-days: 7
```

Action versions are the usual current majors. Confirm them when implementing.

## Appendix D — Release commands for both platforms

After both workflows are green (AGENTS.md step 5, once per workflow):

```bash
rm -rf /tmp/belen-rel && mkdir -p /tmp/belen-rel/win /tmp/belen-rel/mac
gh run download <windows-run-id> --repo mrlfarano/belen -n belen-windows -D /tmp/belen-rel/win
gh run download <macos-run-id>   --repo mrlfarano/belen -n belen-macos   -D /tmp/belen-rel/mac

NOTES="one line for the update dialog"
pnpm --dir app release sign /tmp/belen-rel/win/BELEN.exe --out=/tmp/belen-rel/win/latest.json --notes="$NOTES"
pnpm --dir app release sign /tmp/belen-rel/mac/BELEN --platform=macos --out=/tmp/belen-rel/mac/latest-macos.json --notes="$NOTES"

pnpm --dir app release publish /tmp/belen-rel/win/BELEN.exe /tmp/belen-rel/win/latest.json
pnpm --dir app release publish /tmp/belen-rel/mac/BELEN /tmp/belen-rel/mac/latest-macos.json --platform=macos
```

Windows first: that call creates the release, and the macOS call adds to it.
Signing hashes bytes only, so a lost executable bit in the downloaded artifact
does not matter; `chmod +x` it if you want to run it by hand.

## Appendix E — What was checked, and against which version

| Behaviour | Checked in | Locked in `Cargo.lock` |
|---|---|---|
| Left-click on a tray icon only opens the menu when `show_menu_on_left_click` is set | `tray-icon` 0.24.2 | 0.25.1 |
| A default macOS menu is installed unless the app sets one; `RunEvent::Reopen` is passed to the app's callback | `tauri` 2.11.5 | 2.12.7 |
| Single instance uses a Unix socket in `/tmp`; a second instance sends its args and exits | `tauri-plugin-single-instance` 2.5.5 | 2.5.5 |
| Password API names; item-not-found is status `-25300` | `security-framework` 3.6.0 | 3.7.0 |
| `proc_pid_rusage`, `rusage_info_v4`, `RUSAGE_INFO_V4` exist | `libc` 0.2.189 | 0.2.191 |
| `macos-15` is arm64; `macos-latest` is macOS 26 | `actions/runner-images` README | — |

Three rows check a neighbouring version of the locked one. Recheck them if the
locked versions behave differently.
