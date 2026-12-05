# BELEN

**The interface is the conversation.** A native Windows and macOS (Apple Silicon) room where the model's answer can become the tool you need.

This is the app workspace. Product context lives one level up in [../01-spec.md](../01-spec.md).

## Requirements

- Windows 11 + WebView2 Runtime
- macOS 11+ (Apple Silicon)
- Node 24+, pnpm 12+
- Rust 1.98 (MSVC + Visual Studio 2026 Build Tools on Windows, Xcode command-line tools on macOS)

## Quickstart

Windows:

```powershell
pnpm install
powershell -ExecutionPolicy Bypass -File scripts/build.ps1
```

Then run `%USERPROFILE%\.belen-target\debug\belen.exe`.

macOS (Apple Silicon):

```bash
pnpm install
pnpm tauri build --bundles app     # --no-bundle for the bare executable alone
```

Then open `src-tauri/target/release/bundle/macos/BELEN.app`.

A downloaded release is unsigned. Unzip `BELEN.app.zip` and put `BELEN.app`
in a writable folder (`~/Apps/`) — or in `/Applications`, where `data/`
cannot sit beside it and goes to `~/Library/Application Support/BELEN`
instead. macOS stops the first launch: after trying to open it once,
**System Settings → Privacy & Security → Open Anyway** (macOS 14 and
earlier: right-click `BELEN.app` → **Open**). An install with a bare `BELEN`
keeps its `data/` by dropping `BELEN.app` into the same folder.

After an update, macOS may ask for Keychain access ("BELEN wants to use your
confidential information…") — choose **Always Allow**, or saved keys cannot
be read.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Vite dev server on `127.0.0.1:1420` |
| `pnpm build` | Production frontend into `dist/` |
| `pnpm test` | Cordis kernel tests (Vitest) |
| `pnpm typecheck` | TypeScript check |
| `pnpm perf` | Launch the real binary in `--perf` mode and print the budget report |
| `pnpm summon` | Measure resident summon latency |
| `pnpm mock` | Local OpenAI-compatible mock provider on `:8787` |
| `pnpm probe` | End-to-end provider probe (discover, test, stream) |
| `scripts/build.ps1` | Debug build (VsDevCmd + machine overrides) |
| `scripts/build.ps1 -Release` | Release build with LTO |
| `scripts/build.ps1 -TauriBuild` | Portable build, no installer |
| `pnpm tauri build --bundles app` | The Mac app: `BELEN.app`, with the bare executable beside it |
| `scripts/build.ps1 -Test` | Rust unit tests (DPAPI, updater) |
| `pnpm release init` | Create the update signing keypair (once) |
| `pnpm release sign <BELEN.exe>` | Hash + sign the exe, write `latest.json` |
| `pnpm release publish <exe> [json]` | Upload exe + manifest to the GitHub release |

## Architecture

```
Webview (WebView2 / WKWebView)
├── SolidJS room · BUI renderer · streaming append path
├── Cordis kernel (Context · Fiber · Service · reversible effects)
└── provider / agent / manifest-loader services (proxies)

Rust core
├── Tauri commands + channels
├── key store        → DPAPI on Windows (data/keys/*.dpapi), login Keychain on macOS
├── data root        → data/ beside the executable (beside BELEN.app on macOS)
├── updater          → signed manifest check, exe swap, restart handoff
└── perf snapshot    → working set, exe size, boot time
```

Cordis's core dependencies are pure TypeScript (`cosmokit`, `@standard-schema/spec`),
so the kernel runs inside the webview without shipping Node. The official
`@cordisjs/plugin-loader` is Node-only and is not used; BELEN has its own
manifest loader.

## Performance budget

| Metric | Target |
|---|---|
| Cold start → JS boot | ≤ 400 ms |
| Warm launch | ≤ 120 ms |
| Keystroke handle (p99) | ≤ 5 ms |
| Dropped frames | 0 |
| Idle working set | ≤ 120 MB |
| Portable folder | ≤ 15 MB |

`pnpm perf` runs the suite against the real binary and exits non-zero on a hard
failure. The debug build is expected to miss the startup target; the release
build is the number that counts.

macOS (Apple Silicon, release build, 2026-11-24): startup median **470 ms**
across 3 runs, keystroke p99 **1 ms**, dropped frames **0**, idle working set
**114.0 MB**, executable **8.9 MB** — all hard gates pass. Summon (second
instance → first window) **72 ms** against the 150 ms gate.

## Portable

Copy `%USERPROFILE%\.belen-target\release\belen.exe` to any folder as `BELEN.exe`.
Data (`config.json`, `belen.db`, `keys/`, `exports/`) is created in `data/` beside it — on macOS beside `BELEN.app`, or in `~/Library/Application Support/BELEN` when the app sits in `/Applications`.
No installer, no admin rights, no registry. The portable folder measures **9.8 MB**
with the perf report included.

## Updates

The app updates itself in place. Settings → About (or the `Ctrl+K` palette,
`⌘K` on Mac) checks a signed manifest (`latest.json` on Windows,
`latest-macos.json` on macOS) on the GitHub releases, and after confirmation
downloads, hash-verifies and swaps the executable — the one inside
`BELEN.app` on macOS — then restarts through a `--wait-pid` handoff so the
single-instance lock never rejects the new process.
`data/` is untouched; debug builds refuse to update. The Ed25519 public key lives
at `src-tauri/update.pubkey`; the matching private key stays outside the repo
(`~/.belen/update-private.pem`, override with `BELEN_UPDATE_KEY`) — losing it
means existing installs can only be updated by hand. Rehearse locally with
`BELEN_UPDATE_FEED=http://127.0.0.1:8788/latest.json`.

## Machine-specific notes

The build wrapper exists because this machine has two traps: a global Cargo
config from another project that injects a foreign `app.res`, and a repository
path long enough to hit Windows' 260-character `MAX_PATH` in Cargo's default
target directory. Both are handled in `scripts/build.ps1`; details in
[../03-toolchain.md](../03-toolchain.md).
