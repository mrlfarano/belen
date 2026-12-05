# BELEN — a real Mac app

Implementation plan · 2026-12-04
Scope: the macOS build becomes `BELEN.app` — icon in the Dock, Finder, Spotlight
and Cmd-Tab, launched by a double-click — without giving up the single-file
update or the portable `data/` folder.
Target release: `0.9.0`.

## 1. Summary

The Mac build is a bare executable (`build-hammer.sh:69`, `tauri build
--no-bundle`), which is why it has no icon: macOS reads an app's icon from a
bundle, and a bare file has nowhere to keep one. `05-macos-build.md` recorded
the trade-off when the Mac port chose the Windows shape (decision 1) and left
the bundle as "a separate milestone; not sized" (Appendix B).

This is that milestone, sized — and smaller than Appendix B feared, because
two of its three costs turn out not to apply:

- **The bundle is not sealed.** Built locally with `tauri build --bundles
  app`: no `Contents/_CodeResources`, `Signature=adhoc`, `Sealed Resources=
  none`. Tauri only runs `codesign` when an identity is configured. So the
  updater can keep swapping one file — the executable *inside* the bundle —
  and nothing breaks.
- **`data/` can stay portable.** It moves from beside the executable to beside
  the *bundle*, which for an existing install is the same folder it is in
  today.

What remains is real: `BELEN.app` is a folder, so it ships as a zip for a
first install, and the updater has one new job after the swap.

## 2. What a bundle build shows (illaoi, 2026-12-04)

| Fact | Evidence |
|---|---|
| `pnpm tauri build --bundles app` works with today's config | `Finished 1 bundle`, 9.04 MiB |
| Layout | `Contents/Info.plist`, `Contents/MacOS/belen`, `Contents/Resources/BELEN.icns` |
| The icon comes from `icons/icon.png` (512 px, the serif B in a brass ring) — no `.icns` needs adding | `BELEN.icns` 54 KB in the bundle |
| `Info.plist` is XML; both version keys hold the app version | lines 19–22: `CFBundleShortVersionString`, `CFBundleVersion` → `0.8.0` |
| `LSMinimumSystemVersion` is Tauri's default, `10.13` | `plutil -p` |
| The executable in the bundle is byte-identical to `target/release/belen` | same sha256 |
| The bundle is not sealed | no `_CodeResources`; `codesign --verify --deep --strict` reports "code has no resources but signature indicates they must be present" |
| `ditto -c -k --keepParent` → 4.0 MB; `ditto -x -k` restores the executable bit | round-tripped |

## 3. The design

### 3.1 Build

`build-hammer.sh`, Mac leg: `pnpm tauri build --bundles app`, then

- `~/builds/belen/BELEN` — the executable out of `Contents/MacOS`, the update
  payload, exactly as today;
- `~/builds/belen/BELEN.app.zip` — `ditto -c -k --keepParent`, for a first
  install.

`tauri.conf.json` sets `bundle.macOS.minimumSystemVersion` to `11.0`, the floor
the README already promises. The Windows leg, the cross-compile and the
`--no-bundle` builds people run by hand are untouched; `cargo` still writes
`target/release/belen`, so the harness lookup does not move.

### 3.2 Where `data/` lives

`keys.rs::data_root()`, in order:

1. `BELEN_DATA_DIR`, as today — the harness and the rehearsals rely on it.
2. Beside the app: for an executable at `…/X.app/Contents/MacOS/belen`, the
   folder holding `X.app`; for a bare executable, as today.
3. If that folder refuses a new `data/` for want of permission — the app sits
   in `/Applications` — `~/Library/Application Support/BELEN`.

Inside the bundle is the one wrong place: every reinstall would start empty.
An install that already has `data/` beside a bare `BELEN` keeps it by dropping
`BELEN.app` into the same folder.

### 3.3 What an update does inside a bundle

`updater.rs` derives `.new` and `.old` from `current_exe()`, so inside a bundle
they already land in `Contents/MacOS`, and the swap, the relaunch and the
next-start cleanup run as they are. One step is added after the swap: write the
new version into the bundle's `Info.plist` — `CFBundleShortVersionString` and
`CFBundleVersion`, the two keys Finder, Spotlight and LaunchServices read.

Textual and best effort, on purpose: Tauri writes the plist as XML and a
version is digits and dots, so no plist crate is earned here; a plist that is
missing or shaped otherwise leaves a stale number in Finder's Get Info, and
nothing worse. The update itself never fails on it.

A sealed bundle is the one thing this design cannot update in place: replacing
the executable would break the seal. It does not exist today (§2); it arrives
with a signing identity, which is M4 of the Mac plan, and with it a whole-bundle
update.

### 3.4 Release

macOS ships three assets. The feed is unchanged: `latest-macos.json` still
points at the bare `BELEN`, so every install in the field — bare or bundled —
updates the same way.

| Asset | For |
|---|---|
| `BELEN.app.zip` | a first install: unzip, drag where you like, double-click |
| `BELEN` | updates, both install shapes |
| `latest-macos.json` | the feed |

`release.mjs publish` takes any number of extra files after the manifest and
uploads them beside the asset.

## 4. Decisions

| # | Decision | Options | Recommended |
|---|---|---|---|
| D1 | Where `data/` lives | Application Support only · beside the app only · beside the app, Application Support when that folder is not writable | **Beside, with the fallback.** "One portable folder" stays true on macOS, and an app in `/Applications` still works |
| D2 | What an update replaces | The whole bundle, from an archive · the executable inside it | **The executable.** No archive handling, no second update shape, and §2 shows there is no seal to break |
| D3 | Signing | Ad hoc, as today · a self-signed certificate · Developer ID (M4) | **Ad hoc.** A stable identity would end the Keychain prompt after each update only if every update were signed with it too, which is M4's problem |

## 5. Milestones and verification

| ID | Task | Files | Verification |
|---|---|---|---|
| B1 | `app_bundle_of(exe)` and the `data/` rule, with the fallback | `keys.rs` | Rust unit tests: the folder beside the bundle; beside a bare executable; a folder that refuses `data/` sends it to Application Support |
| B2 | The plist patch after the swap | `updater.rs` | Rust unit tests on Tauri's plist shape: both keys move, other keys do not, a missing key or a non-string value leaves the file alone; a bundle without a plist is left alone |
| B3 | The bundle and the zip in the build; extra assets in `publish`; the system floor | `build-hammer.sh`, `release.mjs`, `tauri.conf.json` | HAMMER's build green with `BELEN.app.zip` in `~/builds/belen/` |
| B4 | README, AGENTS.md, the build skill, CHANGELOG, bump `0.9.0` | docs, the four version files | Gates green; release holds five assets |

**Driven live** (illaoi, a rehearsal bundle under its own identifier,
`dev.belen.desktop.rehearsal`, so the owner's running BELEN was never
touched):

- Launched from a writable folder: macOS reports the bundle, the running
  app's icon is the B at 1024 px, and `data/` appeared beside `BELEN.app` —
  nothing inside it.
- Launched from a folder made read-only, under a redirected home: no `data/`
  beside the app; `belen.db` and `keys/` in `…/Library/Application Support/
  BELEN`, the real home untouched.
- Update over loopback, twice (0.9.0 → 0.9.1 → 0.9.2, the feed serving the
  same bytes): **Update & restart** downloaded once per run, the executable
  in `Contents/MacOS` was swapped, both plist keys moved, the applied-update
  note was written beside the app and consumed by the relaunch, the newcomer
  came up with `--wait-pid`, no `.old` or `.new` was left, and macOS still
  showed the B.

**Done when:** a Mac user unzips `BELEN.app.zip`, double-clicks, sees the B in
the Dock with the room they already had beside it, and the next update lands
without the icon or the version in Finder going stale.

## 6. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **The unsealed bundle might not launch.** `codesign --verify` fails on it; whether LaunchServices cared was an observation, not a reading | Observed: it launches by direct exec and relaunches after an update, with no seal to re-sign |
| R2 | **Moving the app moves its data away from it.** `data/` beside the bundle only exists where the bundle was | Documented in the quickstart: move `data/` along, or let it live in Application Support |
| R3 | **`.old` sits in `Contents/MacOS` from an update until the next start.** Harmless there, and `cleanup_leftovers` removes it first thing | None needed; noted so nobody mistakes it for bundle content |
| R4 | **The workflow stages two files.** `build.yml` copies `BELEN` and `BELEN.exe` into the artifact; the zip is not in it | The workflow is sensitive and stays untouched. Releases take the zip from `~/builds/belen/` on HAMMER over ssh, as the binaries already do; adding it to the artifact is the owner's call |
| R5 | **First install still meets Gatekeeper.** The bundle is unsigned: a browser download is stopped on first launch | **Open Anyway** in System Settings → Privacy & Security (right-click → Open on macOS 14 and earlier) — a shorter road than today's `chmod +x` through Terminal. Not rehearsed: it needs a browser download and would put a system dialog on the owner's screen |
