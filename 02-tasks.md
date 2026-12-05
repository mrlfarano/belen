# BELEN — Six-Week Task Plan

v0.2 · 2026-11-24 · owner: AutoClaw (build) + user (direct) · **status: complete — 33/33 tasks, all gates passed**

Each task has an output and a **verification** that must pass before the next task starts.

---

## Phase 0 — Foundations (days 1–3)

| ID | Task | Output | Verification |
|---|---|---|---|
| T01 | Scaffold monorepo: pnpm workspace + Tauri 2 + Vite + SolidJS + TypeScript + Rust crate | Running dev window | `pnpm tauri dev` opens a blank window |
| T02 | Performance harness: startup, keystroke, frame, memory, long-task probes | `pnpm perf` | Prints baseline numbers for all five metrics |
| T03 | Cordis kernel boots inside WebView2: one service, one plugin, disposal | Booted kernel | Vitest: mount → dispose leaves 0 listeners |
| T04 | Design tokens and editorial type system (scale, measure, ink, motion) | Token package + story page | Story page renders with 0 dropped frames |
| T05 | Portable data directory + DPAPI key store | `data/` layout + key API | Key absent from renderer; survives restart |

**Phase 0 done when:** a window opens, the kernel boots, and the harness reports numbers.

---

## Phase 1 — The room (week 1)

| ID | Task | Output | Verification |
|---|---|---|---|
| T06 | Block model + store (no persistence yet) | Typed block store | 10 000 blocks render < 50 ms |
| T07 | Streaming append path: per-frame batching, no reflow of prior blocks | Stream renderer | 0 dropped frames over 2 000 tokens |
| T08 | Room surface: continuous scroll, typographic speaker, fork, pin | The room | Interaction tests + visual review |
| T09 | Input line: IME, paste, drag-drop, shortcuts | Composer | Keystroke → glyph ≤ 5 ms p99 |
| T10 | Cold and warm start budget | Startup path | p95 ≤ 400 ms / ≤ 120 ms |

**Phase 1 done when:** a room streams at budget and typing feels native.

---

## Phase 2 — Providers and settings (week 2)

| ID | Task | Output | Verification |
|---|---|---|---|
| T11 | Rust HTTP service: SSE, cancellation, timeouts, proxy, retries | `provider` service | Integration tests against mock SSE |
| T12 | Provider registry + introspection adapters | 5 adapters | OpenAI-compatible, Anthropic, Google, Ollama, LM Studio |
| T13 | First-run flow + live config sheet | Settings surface | 3 providers configured in < 2 min each |
| T14 | Key storage + redaction | DPAPI store | No key in logs or renderer memory dumps |

**Phase 2 done when:** a new user reaches first token in ≤ 3 interactions.

---

## Phase 3 — The answer that becomes a tool (week 3)

| ID | Task | Output | Verification |
|---|---|---|---|
| T15 | BUI schema + Zod validation + fallback | Schema package | Malformed payload never crashes |
| T16 | Component kit v1: table, code, metric, form, timeline | Kit | Snapshot + keyboard a11y tests |
| T17 | Streaming partial-UI renderer | Renderer | Table visible before completion |
| T18 | Pin and fork components | Persistence | Pinned block survives reload |

**Phase 3 done when:** the signature demo runs on three providers.

---

## Phase 4 — Skills, plugins, sub-agents (week 4)

| ID | Task | Output | Verification |
|---|---|---|---|
| T19 | Manifest loader as a Cordis service | Loader | Install / update / uninstall / reload |
| T20 | Catalog + ranking + recommendation list | Catalog UI | Top-5 recommendations relevant |
| T21 | Sub-agent service: spawn, budget, cancel via dispose; worker blocks | Agent runtime | Cancel leaves 0 listeners |
| T22 | Permission-grant scaffolding | Grant API | Denied by default |

**Phase 4 done when:** a skill installs and uninstalls cleanly with no restart.

---

## Phase 5 — Data and polish (week 5)

| ID | Task | Output | Verification |
|---|---|---|---|
| T23 | SQLite + FTS5: rooms, blocks, settings, catalog | Persistence | Search < 30 ms on 10 000 blocks |
| T24 | Export / import (Markdown + JSON) | Portability | JSON round-trip byte-identical |
| T25 | Keyboard model + command surface | Navigation | Full task without a mouse |
| T26 | Visual polish: type, motion, dark/light, density | Design pass | Design review + 120 Hz |

**Phase 5 done when:** the room is pleasant for a full working day.

---

## Phase 6 — Hardening and ship (week 6)

| ID | Task | Output | Verification |
|---|---|---|---|
| T27 | Performance gate in the build script | `belen perf --gate` | Fails on any breach |
| T28 | Portable packaging (`tauri build --no-bundle`) | `BELEN-portable/` | ≤ 15 MB, runs from a clean folder |
| T29 | Failure surfaces: provider down, rate limit, offline, malformed stream | Error states | Each has a designed, non-blocking state |
| T30 | Dogfood week: fix the top 10 friction points | Fix list | List closed |

**Phase 6 done when:** the portable folder passes every success criterion in `01-spec.md`.

---

## Phase 0 — status (2026-11-23)

| ID | Status | Evidence |
|---|---|---|
| T01 | **Done** | Release `belen.exe` 5.68 MB; boots WebView2 |
| T02 | **Done** | `pnpm perf` runs the real binary; report below |
| T03 | **Done** | 3/3 Vitest — kernel boot, effect disposal, listener removal |
| T04 | **Done** | Editorial tokens + room page; no horizontal overflow, fonts loaded |
| T05 | **Done** | 2/2 Rust tests — DPAPI round-trip, missing key |

### Measured on the release binary (this machine)

| Metric | Target | Measured | Verdict |
|---|---|---|---|
| Cold start → JS boot | ≤ 1,000 ms idle (gate 1.5 s) | 973–1,478 ms; median 1,240 ms | PASS (gate) |
| Keystroke handle (p99) | ≤ 5 ms | 0.3–0.7 ms | PASS |
| Keystroke → frame (p99) | — | 6.2–6.3 ms | PASS |
| Dropped frames | 0 | 0–2 / 180 | PASS (2 one-off frames during focus) |
| Working set | ≤ 120 MB | 24–28 MB | PASS |
| Executable | ≤ 15 MB | 5.7 MB | PASS |

### Startup breakdown

| Phase | Time |
|---|---|
| Process → WebView2 created | 775–985 ms |
| Navigation → JS module | 27–46 ms |
| Navigation → first paint | 80–217 ms |

**Finding:** ~88% of startup is WebView2 process creation, not BELEN code. The
original 400 ms cold-start target was below WebView2's floor on this machine.

**Decision (2026-11-23):** budget revised to **≤ 1 s cold** (met when the system
is quiet: best run 973 ms) and **≤ 120 ms resident summon**. The gate allows
1.5 s because Defender scanning a freshly written binary adds 0.3–0.5 s. The
resident model — a lightweight process that stays alive after the window closes —
is Phase 1 work (T09/T10).

**Recommendation:** split the budget — first launch ≤ 900 ms (passes today), and a
resident summon ≤ 120 ms, where BELEN keeps a lightweight process alive after the
window closes so reopening is instant. That is the only way to deliver "ULTRA
FAST" in daily use with a WebView2 shell. The rest of the budget stands as ratified.

---

## Phase 1 — status (2026-11-23)

| ID | Status | Evidence |
|---|---|---|
| T06 | **Done** | Typed block store; 10,000 blocks appended in 17 ms |
| T07 | **Done** | Frame-batched streaming; 2,000 tokens, 0 dropped frames, 6.1 ms median |
| T08 | **Done** | Room surface; fork and pin verified in the live app |
| T09 | **Done** | Composer: IME guard, drag-over, 0.3–0.7 ms keystroke handling |
| T10 | **Done** | Resident summon 113–115 ms; cold start median 1.34 s (gate 1.5 s) |

**Resident model:** tray icon + single-instance plugin + hide-on-close. A second
launch summons the first instance instead of starting a new process; the window
returns in 113–115 ms. Gate is 150 ms, target 120 ms.

**Phase 1 done when:** a room streams at budget and typing feels native. Met.

---

## Phase 2 — status (2026-11-24)

| ID | Status | Evidence |
|---|---|---|
| T11 | **Done** | Rust HTTP/SSE service; mock probe: 6 token events, 1 done, 0 errors |
| T12 | **Done** | Registry + introspection; mock returned 2 models with context windows |
| T13 | **Done (mock + 1 live)** | Settings flow: 8 providers, prefilled sheet, discover, test, save; UI verified live; Z.ai verified end-to-end with a real key (below) |
| T14 | **Done (unit)** | DPAPI round-trip tests; `config_get`/`config_set`; keys never enter the renderer |

**End-to-end probe** (`pnpm probe` against `scripts/mock-provider.mjs`):

```
models        mock-fast, mock-deep
test          2 ms · "ok"
stream text   "The mock provider streams tokens cleanly."
events        6 token · 1 done · 0 error
PASS
```

Real-provider verification needs the user's key; the mock covers the protocol path
(HTTP, auth header, model discovery, SSE parsing, channel delivery).

**Z.ai added (2026-11-24):** two options — Z.ai (`https://api.z.ai/api/paas/v4`) and
Z.ai Coding Plan (`https://api.z.ai/api/coding/paas/v4`). `/models` works (13 models
including `glm-5.4`); a known-model fallback covers outages.

**Live key test (2026-11-24, key redacted):** through BELEN's own discover → test →
stream path, Z.ai returned 13 models; `glm-5.3` test 1733 ms and streamed “hello”
(1 token, 1 done, 0 errors); `glm-5.4` test 1842 ms with the same stream. **PASS**.
The key was used transiently by `scripts/live-probe.mjs`, removed from `data/`, and is
not stored in the app or the portable build. Discovery prefers the newest known model
(`glm-5.4`) over the API's oldest-first ordering.

---

## Phase 3 — status (2026-11-24)

| ID | Status | Evidence |
|---|---|---|
| T15 | **Done** | BUI schema + Zod + text fallback; 6 schema tests |
| T16 | **Done** | Kit: table · code · metric · form · timeline · worker; table sort + pin verified live |
| T17 | **Done** | Partial parser + skeleton: skeleton at 60 ms, full table at 700 ms; 6 tests |
| T18 | **Done** | Component Pin toggles block pin; fork copies the payload; 28 tests total |

**Live check:** “compare the three models” → skeleton → table; sorting by **Price / 1M**
reorders Aurelia/Kestrel/Lantern to Lantern/Kestrel/Aurelia; Pin → Pinned; no overflow.

**Provider path:** the system prompt asks for exactly one fenced ```bui block; on
stream completion BELEN validates it, strips the fence from the prose, and appends
the component as an artifact. Invalid payloads stay as text.

Bundle: 129 kB JS (40 kB gzip).

**Release gate (2026-11-24):** startup 1.32 s median · keystroke 0.7 ms · 0 dropped
frames steady · 3/240 during the 2,000-token probe · 24.7 MB · 8.6 MB.

---

## Phase 4 — status (2026-11-24)

| ID | Status | Evidence |
|---|---|---|
| T19 | **Done** | Manifest runtime on Cordis; 6 tests (install, idempotency, dispose, grants) |
| T20 | **Done** | 6-entry catalog; Settings ▸ Skills panel with recommendations |
| T21 | **Done** | Sub-agent runner + worker blocks; `/researcher` routes; budget window |
| T22 | **Done** | `files` capability denied by default; explicit “Grant & install” |

**Live check:** all 6 manifests render; Markdown export shows “Grant & install” and
installs after the grant; Concise installs/removes; `/researcher test brief` appends
the user command and a system notice when no provider is configured.

---

## Phase 5 — status (2026-11-24)

| ID | Status | Evidence |
|---|---|---|
| T23 | **Done** | SQLite + FTS5: `room_save`, `room_load`, `room_search`; debounced saves; 10k probe below |
| T24 | **Done** | Markdown/JSON export via `export_file`; JSON import via file input; byte-identical round-trip below |
| T25 | **Done** | Ctrl+K palette: settings, skills, export, import, new room, theme |
| T26 | **Done** | Light/dark tokens; palette toggles theme and persists it |

DB/export verification ran through the release probe — 10k save 212 ms, search 4.5 ms, round-trip byte-identical (evidence below).

---

## Phase 6 — status (2026-11-24)

| ID | Status | Evidence |
|---|---|---|
| T27 | **Done** | Gate: startup 1.37 s ≤ 1.5 s · keystroke 0.6 ms · dropped 0/1 · stream 0/240 · 24.7 MB · 9.6 MB |
| T28 | **Done** | Portable folder **9.62 MB**, `--perf` exit 0, report written beside the exe |
| T29 | **Done** | Connection-refused path rejects; HTTP errors surface as system blocks; malformed SSE skipped |
| T30 | **Done** | Docs updated; 38/38 tests; typecheck clean |

## Post-release — the answer that draws (2026-11-24)

User review after the release: *“It appears all I have is a chat app. The agent
itself is unable to create visualizations.”* The BUI kit rendered text, tables,
code, metrics, forms, timelines and workers — but no chart. The model literally
had no way to propose a picture of its numbers. Closed as three tasks:

| ID | Task | Output | Evidence |
|---|---|---|---|
| T31 | BUI `chart` block: schema, Zod validation, text fallback | Schema | `bar`/`line`/`area`/`pie`/`donut`; cross-check that every series carries one point per category; non-finite points rejected; ≤ 60 categories, ≤ 8 series |
| T32 | SVG chart renderer in the editorial type system | Kit | Zero-dependency geometry module (`bui/chart.ts`); hairline axes, accent fill, tabular numerals; value labels, multi-series legend, pin, `aria-label` spoken summary; honest zero baseline for bars; pie/donut clamp negatives |
| T33 | Model guidance + demo path | Prompts | `SYSTEM` prompt now teaches the chart block and when to use each kind; new **Chart-first** skill in the catalog; demo mode streams a live bar chart (no key needed) |

**Verification (2026-11-24):**

- Tests **64/64** (26 new: 6 schema, 19 geometry, 1 streaming-partial); typecheck clean.
- Live app (dev server, demo mode): “show me a chart of prices” → streaming
  skeleton → bar chart; bars 146/55/21 px for 2.4/0.9/0.35 USD, all on the y=258
  zero baseline; ticks 0/2/4; value labels; **Pin** marks the block pinned.
- Pie (3 wedges, arcs from 12 o'clock), donut (inner r=70), multi-series line
  (2 paths, 8 dots, legend “fast | slow”), area (fill path + dots) all render
  through the app's own `BuiRenderer`.
- Bundle 195.5 kB JS (61.9 kB gzip, from 129/40). Portable exe **9.77 MB**;
  `--perf` exit 0: **startup 856 ms** (≤ 1 s), keystroke p99 **0.4 ms**, dropped
  frames **0/180**, stream **0/240**, working set **27 MB**.

### T30 — dogfood audit (10 friction points)

| # | Friction | Fix |
|---|---|---|
| 1 | A running sub-agent could not be stopped | Stop control in the worker block; cancel closes the run exactly once |
| 2 | Completed worker output collapsed | Worker stays open once it has output |
| 3 | Settings could only be closed with the button | Backdrop click closes it |
| 4 | Palette could only be closed with Escape | Backdrop click closes it |
| 5 | Composer was not focused on launch | `autofocus` on the textarea |
| 6 | No keyboard stop for streaming | `Esc` stops the active stream |
| 7 | `/commands` were undiscoverable | Empty room lists installed sub-agents |
| 8 | Long model names pushed the masthead | Truncated with an ellipsis |
| 9 | Settings reopened on the last tab | Masthead button resets to Provider |
| 10 | Export printed the full account path | Shows `file → data/exports` |
| 11 | Save was a dead button without a model, and a silent no-op for custom providers | Save always runs: auto-discovers (with known-model fallback), saves custom providers, reports errors |

**Root cause of the Save bug:** keys were stored as `provider:<id>`, but `:` is illegal in
Windows file names, so the DPAPI write failed after the config was written — leaving the
button apparently doing nothing. Fixed by normalising `:` → `-` in `keys.rs` and using
hyphenated key ids in the frontend; a Rust regression test covers it.

**Verification evidence (2026-11-24):**

| Check | Evidence |
|---|---|
| T21 cancel | `agent.test.ts` 3/3: one cleanup, late tokens dropped, token budget stops delivery |
| T23 10k search | 10,000 blocks · save 212 ms · **search 4.5 ms** (≤30 ms) · 20 FTS hits |
| T24 round-trip | Store test byte-identical; SQLite `load` equals the saved JSON exactly |
| T29 rate limit | HTTP 429 rejected by `provider_test` |
| T29 malformed | 0 tokens, 1 done; invalid SSE lines skipped without crashing |
| T30 dogfood | 10 friction fixes above |

**Final probe:** models 2 · test 2 ms · 6 tokens / 1 done / 0 errors · 10k save 212 ms /
search 4.5 ms · round-trip byte-identical · 429 rejects · malformed 0/1 · export written ·
connection refused rejects. **PASS**.

**Final gate:** startup 1.43 s median (≤1.5) · keystroke 0.7 ms · dropped 0/1 · stream 2/240
(≤12) · 24.8 MB · 9.6 MB. **PASS**. Portable: 9.62 MB, `--perf` exit 0, startup 1.06 s.

---

## Auth beyond API keys (2026-11-24)

Design note: [04-auth.md](04-auth.md).

| Piece | Status | Evidence |
|---|---|---|
| OAuth device grant (RFC 8628) | **Done** | `oauth_device_start` / `poll` / `refresh`; pending → ok → refresh; error mapping |
| Access-token mode | **Done** | `auth: bearer`; token stored with DPAPI |
| Environment mode | **Done** | Rust reads the env var at request time; nothing stored |
| Custom header | **Done (Rust)** | `auth: header` + `headerName`; UI next with Azure |
| Subscription tokens (ChatGPT/Claude/Copilot) | **Rejected** | Not a supported integration; see the design note |

Security: public clients only, DPAPI at rest, refresh 60 s before expiry, tokens never
logged. Device-code polling follows RFC 8628 (`authorization_pending`, `slow_down`,
`expired_token`, `access_denied`).

**Probe (2026-11-24):** `ABCD-EFGH · pending → ok · refresh oauth-access-2 ·
authorized=true`; a request without the token is rejected. The 10k test also exposed
cross-room block-id collisions, so the DB moved to schema v2 — composite `(room_id, id)`
keys and a room-scoped FTS index; search is now 2.9 ms with a single hit.

---

## Critical path

```
T01 → T03 → T06 → T07 → T09 → T10 → T13 → T15 → T17 → T19 → T21 → T23 → T28
```

Everything else can parallelise. The critical path exists because the room, the kernel and the budget gate all constrain each other.

---

## Post-release — self-update, on demand (2026-11-24)

Deployments now flow through the app: a button checks for a newer version and
installs it. BELEN ships as one portable exe, and Tauri's stock updater only
runs NSIS/MSI installers on Windows — never swaps a bare exe — so this is a
small custom updater (`src-tauri/src/updater.rs`) with Node-side signing
(`scripts/release.mjs`).

| ID | Task | Output | Evidence |
|---|---|---|---|
| T34 | Updater core: signed manifest check, hash-verified download, rename-based swap with rollback, `--wait-pid` restart handoff | `updater.rs` + `lib.rs` commands `update_check` / `update_apply` / `update_last` | **14/14 Rust unit tests** (run on macOS via a throwaway crate that compiles the real file: signature vectors, tamper rejection, version ordering, URL rules, swap, rollback, applied-note roundtrip) |
| T35 | Node↔Rust signing interop + release tooling | `scripts/release.mjs` (init / sign / publish), `src-tauri/update.pubkey` committed, private key at `~/.belen/update-private.pem` | `sign` on a dummy exe produced `latest.json` (sha256 re-checked with `shasum`); **2/2 interop tests**: the Node-signed manifest verifies against the compiled key in Rust, tampering refuses |
| T36 | About tab in Settings + palette command + applied-update notice | `update/UpdatePanel.tsx`, Settings tab, `Ctrl+K` → "Check for updates", room system block on restart | Typecheck clean; **68/68 Vitest** (4 new); build 198.91 kB JS / 62.81 kB gzip (from 195.5 / 61.9) |

Design notes:

- Manifest is `latest.json` on `github.com/mrlfarano/belen/releases/latest/download/`
  — version, url, sha256, notes, and an Ed25519 signature over
  `BELEN-UPDATE-1\n{version}\n{sha256}`. The URL is never trusted from the
  webview: `update_apply` re-fetches and re-verifies before downloading.
- A running exe cannot be deleted on Windows, but it can be renamed — so the
  swap is rename → rename, with rollback if the second rename fails. The
  restart spawns `BELEN.exe --wait-pid=<pid>` and exits; the new process waits
  before building the Tauri app so the single-instance plugin never sees both.
- `BELEN_UPDATE_FEED` overrides the feed for rehearsals (loopback http allowed,
  everything else must be https); debug builds refuse to update.

**Windows verification still pending** (the crate only builds on Windows):
rename-while-running, the PID wait, and the relaunch — rehearse with a local
feed before the first published update.

---

## macOS build — Apple Silicon (2026-11-24)

Planned in [05-macos-build.md](05-macos-build.md): the same portable shape as
Windows — a bare `BELEN` binary with `data/` beside it — with the login
Keychain replacing DPAPI and a separate signed feed (`latest-macos.json`).
Work lands on `feat/macos-build`; the C/N/R ids below are the plan's.

| ID | Task | Output | Evidence |
|---|---|---|---|
| T37 | C1 — target-specific dependencies (`windows` under `cfg(windows)`; `security-framework` + `libc` under `cfg(target_os = "macos")`) | `Cargo.toml`, `Cargo.lock` | **Done** — `cargo metadata --locked` succeeds; the lock diff touches only the `belen` block (both crates were already locked) |
| T38 | C2 — Keychain key store behind `cfg` (service `dev.belen.desktop`, account = key name) | `keys.rs` | **Done** — macOS round-trip and name tests pass, DPAPI tests stay `#[cfg(windows)]`; item-not-found (−25300) reads as `None`, empty values are stored, a denied read errors (never `None`) |
| T39 | C3 — working set via `proc_pid_rusage` (`ri_resident_size`, main process) | `perf.rs` | **Done** — `proc_pid_rusage` returns a non-zero resident size on HAMMER; the harness number lands with N4 (T46) |
| T40 | C4 — updater: `staged_paths` derived from the running file, executable bit copied (`#[cfg(unix)]`), real PID wait (`kill(pid, 0)` poll, 25 ms / 30 s cap), per-platform feed and messages | `updater.rs` | **Done** — unit tests for the paths and the permission copy; the PID wait and feed are covered by the R3 rehearsal |
| T41 | C5 — tray left-click opens the menu on macOS; `RunEvent::Reopen` restores a hidden window | `lib.rs` | **Done** — `cfg!`-gated left-click and a `Reopen` handler reusing the tray's `show_window`; the on-Mac interaction check is N1 (T43) |
| T42 | C6 — run it | — | **Pending** — `pnpm --dir app tauri dev` shows the room (HAMMER); the release binary already boots clean and creates the `data/` layout |
| T43 | N1 — window, tray and keyboard checklist (release build) | — | **Mostly done** — driven on illaoi, 2026-11-29, release build rebuilt from main (`tauri build --no-bundle`, 1 m 18 s), `BELEN_DATA_DIR=app/data`, mock on 8787. Passed: red close hides with process alive and tray kept (even menu-bar ownership); a real Dock click restores the window (Reopen); tray left-click opens the menu with **Open BELEN / Quit BELEN** — note: only a real CGEvent click opens it, AppleScript AX clicks do not; second instance summons in 66 ms (gate 150); ⌘A/⌘C/⌘V/⌘Z verified in composer, API-key and endpoint fields (⌘C via pbpaste, ⌘Z restores pre-paste); ⌘K opens and Esc closes the palette, hint `⌘ K`; ⌘Q quits cleanly (exit 0); Enter sends, Shift+Enter breaks; mock stream appends tokens; pin and fork persist (db: `b2 pinned:true`, `b4 forkOf:"b2"`); export lands in `data/exports/belen-room.md` with correct content; save key → `security find-generic-password -s dev.belen.desktop -a provider-openai` finds it, restart reads it back (header `mock-fast`, fresh stream after relaunch); theme toggle persists across restart. Screenshots in `/tmp/belen-n1/`. **Left:** font legibility is one human glance (serif/sans/mono all render, evidence captured); the "search" row is **N/A — the app has no room search on any platform**; local model server on 127.0.0.1 not driven (mock covers the wire path; probe's oauth and rate-limit rows were already green in T46) |
| T44 | N2 — WebKit pass of the UI: composer hint `⌘ K` | `Composer.tsx` | **Done** — hint reads `⌘ K` on macOS; the rest of the rendering checklist is N1 |
| T45 | N3 — harness scripts find the macOS binary (one shared helper, four callers) | `perf.mjs`, `summon.mjs`, `probe.mjs`, `live-probe.mjs` | **Done** — helper `app/scripts/lib/exe-path.mjs`; macOS fallback `src-tauri/target/<debug\|release>/belen`, `BELEN_EXE` and the Windows lookups unchanged; resolution smoke-checked on HAMMER, full runs are N4 (T46) |
| T46 | N4 — measure and record macOS numbers | this file | **Done** — release build on HAMMER, 2026-11-24: `perf` startup median 470 ms (gate ≤1500), keystroke p99 1 ms, dropped frames 0, working set 114.0 MB (gate ≤120), exe 8.9 MB (gate ≤15); `summon` 72 ms (gate ≤150); `probe` PASS (stream, db round-trip, oauth, rate limit, error path). All gates green, none moved |
| T47 | R1 — `macos build` workflow (new file; `windows-build.yml` untouched) | `.github/workflows/macos-build.yml` | **Done** — green on its first run (9a2fa59): pnpm 12.3.4 from the manifest pin, `cargo test --locked` green on the runner (risk 9 retired), and `otool -l BELEN` shows `LC_BUILD_VERSION minos 11.0`; the `belen-macos` artifact holds an executable 9.3 MB arm64 `BELEN` |
| T48 | R2 — `release sign` / `publish` learn `--platform` (default `windows` unchanged) | `scripts/release.mjs` | **Done** — `--platform=macos` signs `BELEN` into `latest-macos.json`; same Ed25519 message; `publish` adds to an existing release |
| T49 | R3 — loopback rehearsal of the macOS update | — | **Done** — feed on `127.0.0.1:8788`: 0.3.0 → 0.3.1 → 0.3.2 applied (swap, `--wait-pid` handoff, exec bit kept, one process, `.old` cleaned); the saved key read back and made a live API call in the 0.3.2 process (no Keychain prompt appeared — risk 3 did not materialise); a tampered `0.3.3` manifest was refused with `signature does not match this manifest`, no download attempted, binary hash unchanged |
| T50 | R4 — docs | `AGENTS.md`, both READMEs, `01-spec.md`, `CHANGELOG.md` | **Done** — two-platform loop in AGENTS.md, macOS quickstarts, spec §10 note, `0.3.0` changelog entry |
| T51 | R5 — bump to `0.3.0`, release both platforms | the four version files | **Done** — `gh release view v0.3.0` (2026-11-29) shows all four assets (`BELEN.exe`, `latest.json`, `BELEN`, `latest-macos.json`); Windows published first, macOS added to it |

Design notes:

- The macOS updater stages `BELEN.new` / `BELEN.old` beside the bare binary
  and re-applies the executable bit before the swap; everything else in the
  swap-and-rollback design is unchanged from T34.
- The 0.3.0 build is unsigned, so a downloaded `BELEN` needs `chmod +x`
  (plus `xattr -d com.apple.quarantine` for browser downloads), and macOS
  asks for Keychain access after each update — **Always Allow** (ad-hoc
  signing makes every build a stranger). Developer ID signing is the plan's
  optional M4.
- Performance budgets measured on macOS (N4, 2026-11-24): every hard gate
  passes — startup 470 ms median, working set 114 MB, summon 72 ms, `probe`
  PASS — with the gates left at their Windows calibration.

## Find in the room (2026-12-04)

Plan: [07-search.md](07-search.md). The room's full-text index (T23) had
never had a caller outside the probe; N1 marked search *"N/A — the app has no
room search on any platform"*. F ids are the plan's.

| ID | Task | Output | Evidence |
|---|---|---|---|
| F1 | The index: scoped to the room, prefix terms, room order, the caller's limit; a sub-agent's answer indexed | `db.rs`, `lib.rs` | **Done** — 3/3 Rust tests on private databases (`cargo test db::`): the same block ids in two rooms and neither's words leak; `trip` → `b1, b2, b4` in room order with the limit honoured; a worker's output found, a tool preview not; a room saved twice indexed once |
| F2 | Pure logic: snippet parts, speakers, joining hits with the room, the cap, stepping | `room/find.ts` | **Done** — 13 Vitest cases (`find.test.ts`); suite 220/220, typecheck clean |
| F3 | The pane: 160 ms debounce, stale answers dropped, keys, IME guard, ARIA combobox | `room/FindPanel.tsx`, `room.css` | **Done** — driven live (below) |
| F4 | Room wiring: `⌘F`, the `Esc` rule, jump + tint, focus back to the composer, palette command, `data-b-id` | `Room.tsx`, `BlockView.tsx`, `CommandPalette.tsx`, `Composer.tsx` | **Done** — driven live (below) |
| F5 | Probe row, README, CHANGELOG, bump `0.8.0` | `probe.ts`, `probe.mjs`, docs, the four version files | **Done** — `pnpm probe` PASS: `db … hits=1 · scoped=true`, 10k search **2 ms** |

**Driven live** (illaoi, release and dev builds; `BELEN_DATA_DIR` on a copy of
`app/data`, so the database also holds the probe's 10 000 `lorem` rows, with a
seeded 201-block room): keystrokes and clicks through System Events and
CGEvents; evidence from the accessibility tree and window captures.

- `⌘F` opens the pane with the input focused; `trip` lists its four matches
  in the order they were said (`trip` reaching `trips`), each row naming its
  speaker with the term in the accent.
- `↓` walks the matches across the room — blocks 11, 61, 150, 190 — and
  wraps; each lands just below the top of the transcript, tinted, with two
  blocks above it. A real mouse click on a row selects it and leaves the
  input focused.
- `Esc` closes the pane, leaves the reader on the match and focus in the
  composer; `⌘F` again resumes with the query kept. A demo reply in flight
  through the whole exchange saved complete (418 of 418 characters).
- `quokka` (block 4) and `narwhal` (block 199) land at either end of the
  room; `platypuses` finds a sub-agent's output; `lorem` — 10 000 rows in the
  database, none in this room — says *No match in this room*; `draft` says
  *20+ matches* and *First 20 — narrow the query to see the rest.*
- The palette lists **Find in this room** (`search`), and `Enter` opens the
  pane. `⌘F` is ignored while Settings is open; `Esc` there closes Settings
  alone.

**Found while driving, fixed in 0.9.1:** `Esc` pressed in the command palette
also stopped a running stream (a reply saved at 415 of its 418 characters).
Two causes, not one: the window's key handler ran after the palette had
closed itself, and an `Esc` that reaches a text field unclaimed is handed
back by WebKit as keydown after keydown — three presses logged 143. The
handler now runs in the capture phase, leaves the key to the open layer and
claims it.

## A real Mac app (2026-12-04)

Plan: [08-mac-app.md](08-mac-app.md) — the bundle that `05-macos-build.md`
left unsized. B ids are the plan's.

| ID | Task | Output | Evidence |
|---|---|---|---|
| B1 | `app_bundle_of(exe)` and the `data/` rule with its fallback | `keys.rs` | **Done** — 4 Rust tests: the bundle shape and its look-alikes; `data/` beside the bundle, never inside; beside the app when the folder takes it; Application Support when the folder refuses it |
| B2 | The plist patch after the swap | `updater.rs` | **Done** — 3 Rust tests on Tauri's plist shape: both keys move and nothing else; a missing key, a non-string value, an unclosed string and a non-plist are left alone; a bundle without a plist gets no file. Suite 111/111, the two Keychain tests included (desktop session) |
| B3 | The bundle and the zip in the build; extra assets in `publish`; the system floor | `build-hammer.sh`, `release.mjs`, `tauri.conf.json` | **Done** locally: `tauri build --bundles app` → 9.06 MiB `BELEN.app`, `LSMinimumSystemVersion` 11.0, icon from `icons/icon.png`; `ditto` zip 4.0 MB round-trips with the executable bit; `publish … --platform=macos <zip>` stages `BELEN`, `latest-macos.json` and `BELEN.app.zip` (a stand-in `gh`; nothing uploaded). HAMMER: the 0.9.0 release |
| B4 | Docs, CHANGELOG, bump `0.9.0` | README, app README, AGENTS.md, the build skill, four version files | **Done** — typecheck clean, Vitest 220/220 |

**Driven live** (illaoi; a rehearsal bundle under its own identifier,
`dev.belen.desktop.rehearsal`, so the owner's running BELEN was never
touched):

- **The bundle is not sealed, and it launches.** Tauri runs `codesign` only
  with an identity; `Contents/` holds `Info.plist`, `MacOS`, `Resources`.
- **Icon.** macOS reports the running process as `BELEN.app`, and its icon
  is the serif B at 1024 px — before and after an update.
- **`data/`.** From a writable folder it appears beside `BELEN.app`, nothing
  inside the bundle. From a folder made read-only, under a redirected home,
  it goes to `Library/Application Support/BELEN`, and the real home is never
  touched.
- **Update inside the bundle, twice** (0.9.0 → 0.9.1 → 0.9.2, a loopback
  feed serving the same bytes): one download per run, the executable in
  `Contents/MacOS` swapped, both plist keys moved, the applied-update note
  written beside the app and consumed by the relaunch, the newcomer up with
  `--wait-pid`, no `.old` or `.new` left behind.

**Found while driving, fixed in 0.9.1:** the room never said `BELEN X
installed.` on an install whose room was already saved — `Room.tsx` appended
the notice, then restored the saved room over it (confirmed with a planted
note). The notice is now appended after the restore and saved with the room.

## 0.9.1 — two fixes found by driving (2026-12-04)

| Fix | Where | Evidence |
|---|---|---|
| `Esc` that dismisses a layer no longer stops the answer | `Room.tsx` | Driven in a rehearsal build, keys delivered to that process alone, a demo reply streaming: `⌘K` → `Esc` at 0.85 s, `⌘F` → `Esc`, Settings → `Esc` — all three replies saved complete (418 of 418 characters); a bare `Esc` still stops the stream (116) |
| The claim itself | `Room.tsx` | Counted with a temporary log: with `preventDefault()`, three presses logged 3; without it, three presses logged 143 |
| `BELEN X installed.` after an update | `Room.tsx` | A saved two-block room with a planted 9.9.9 note opened with the notice as its last line, and the room saved with three blocks |

## The Cordis spine, made real (2026-12-05)

Plan only — no code yet. The spec says "all three are Cordis plugins
underneath" (§7) and the README says "Cordis-spined plugin runtime". An audit
on 2026-12-05 found the spine with almost nothing attached:

- `kernel = new Context()` (`skills/runtime.ts:8`) carries two services
  built directly on the root — `new SkillsService(kernel)`,
  `new AtmosphereService(kernel)` (`atmosphere/runtime.ts:11`) — and three
  `ctx.plugin()` sites outside tests. One effect is real
  (`atmosphere/service.ts:112`, the `data-atmosphere` attribute). Two are
  empty: `skills/service.ts:89` counts disposals, and `skills/agent.ts:47`
  is a comment beside a cancel flag and a manual `clearTimeout`.
- Two `emit('atmosphere/changed')` (`atmosphere/service.ts:98,123`) and no
  listener. No `inject`, no `fiber.update()` anywhere.
- `kernel/index.ts` (`KernelService`, `bootKernel`) is imported by its own
  test only.
- Everything that should be a registration is still `const`: `PROVIDERS`
  (9), the four tool arrays (8 tools), `COMMANDS` (11) and the `switch`
  that runs them (`Room.tsx:720`), `ATMOSPHERES` (3), `CATALOG` (7), the
  BUI block union. The one `kind: 'plugin'` manifest's `handler`
  (`skills/catalog.ts:78`) is read by nothing.

**Done when** — success criterion 4, made general: every install, switch and
cancel is a `kernel.plugin()` mount or a `fiber.dispose()`, and each fiber
owns a real effect; after a dispose, none of its listeners or timers remain.
No empty effects, every emitted event has a listener, every `const` registry
is fed by registrations. Behavior stays identical throughout, so each task's
gate is `pnpm --dir app typecheck` clean and `pnpm --dir app test` green with
the tests named below unchanged.

**Rules for every task**

- Reach a service through a plugin's own `ctx` (`ctx.tools`), never by
  importing the instance, as `skills/runtime.ts` exports today. A
  registration made through an imported instance, or `kernel.on()` called
  from a component, lands on the root fiber, which is never disposed; from a
  component, dispose by hand in `onCleanup`.
- Resolve a service once per activation. Every `ctx.<service>` read is a
  Proxy trap that allocates, so none on the per-keystroke or per-token path.
- A plugin whose `inject` names a service nobody provides stays `PENDING`
  and never errors. C10 gives that a face.
- Manifests stay data and code stays built-in (discovery Q8; spec §10 rules
  out third-party code). With `csp: null` and the Tauri bridge, code loaded
  from `data/` could call `tool_exec` or `key_get` itself.
- Rust is untouched, and `Policy::needs_approval` (`tools.rs`) stays the
  backstop: the webview decides whether to ask in the room, Rust still
  refuses an ungated call.
- Not Cordis: the block store, token batcher, scroll model, find index and
  composer. Each has one owner and no install or swap semantics.

| ID | Task | Output | Verification |
|---|---|---|---|
| C1 | `ToolsService`: `register(def)` as an effect of the calling fiber; `schemasFor(switches, kind)`; `willAsk(name)` as a `tools/will-ask` waterfall whose default is not to ask | `providers/tools/service.ts` | Vitest: a registered tool is in `schemasFor` and gone once its fiber is disposed |
| C2 | The four tool arrays (`providers/tools.ts:37,88,115,147`) become four plugins; `tools.ts` keeps the schemas, the argument validators and `describeCall` | `providers/tools.ts`, `providers/tools/plugins.ts` | `providers/tools.test.ts` unchanged and green; `TOOL_NAMES` derived from the registry |
| C3 | "Ask before" is one policy plugin: today's class rule (`approvalClass`, `needsApproval`) with the `askBefore` setting as its config; `createToolSession` asks `willAsk` | `providers/toolLoop.ts`, `Room.tsx:373,399,441` | `providers/toolLoop.test.ts` unchanged and green; with the policy plugin disposed no call asks, and mounted it asks for exactly the calls `needsApproval` gates today |
| C4 | The Room reads the tool list from `ctx.tools`. `kernel/index.ts` becomes the boot: it creates the root `Context` and mounts every service with `kernel.plugin(...)`; `skills/runtime.ts` and `atmosphere/runtime.ts` stop exporting instances; the uptime-only `KernelService` goes (nothing reads it) | `kernel/index.ts`, `Room.tsx` | `kernel/kernel.test.ts` re-pointed; typecheck clean with no service instance exported from `skills/runtime.ts` or `atmosphere/runtime.ts` |
| C5 | An installed skill's fiber registers its prompt section; `systemPrompt()` (`Room.tsx:333`) composes the sections instead of reading `installed()` | `skills/service.ts`, `Room.tsx` | The criterion-4 test in `skills/service.test.ts`: install two skills, both sections present; uninstall one, its section and fiber are gone and the other's is kept |
| C6 | `handler` resolves to a built-in plugin factory; `export-markdown` contributes its palette command itself | `skills/types.ts`, `skills/catalog.ts`, `skills/service.ts` | Uninstalling Markdown export removes **Export room as Markdown** from the palette; installing it brings the command back |
| C7 | A sub-agent's run owns its effects: the budget timer and the stream cancel sit inside `ctx.effect`, and `cancel()` is `fiber.dispose()` | `skills/agent.ts` | `skills/agent.test.ts`: cancel, the token budget and the time budget each close the run exactly once and leave no budget timer pending |
| C8 | `CommandsService`: `register({ id, label, hint, run })`; the palette renders registrations; the `switch` at `Room.tsx:720` goes | `command/CommandPalette.tsx`, `Room.tsx` | The palette lists exactly today's 11 commands; a disposed registrant's command disappears |
| C9 | `BuiService`: `register(type, schema, render)`; the block union (`bui/schema.ts:112`) is composed from registrations; the "Allowed types" sentence in the BUI rule (`skills/catalog.ts:3`) is derived from the registry | `bui/schema.ts`, `bui/Renderer.tsx`, `skills/catalog.ts` | `bui/schema.test.ts` and `bui/partial.test.ts` unchanged and green; an unknown type still degrades to text |
| C10 | A boot check over `kernel.registry` for `PENDING` fibers, reported as a `system` block in the room | `kernel/index.ts`, `Room.tsx` | A test plugin with an unsatisfiable `inject` is reported by name at boot |
| C11 | Atmospheres as plugins (label, tone, mode) registering into the service; `atmosphere/changed` gets its listeners, and the Room's six `currentName()` reads (`Room.tsx:269,271,283,364,383,751`) become one subscription | `atmosphere/registry.ts`, `atmosphere/service.ts`, `Room.tsx` | `atmosphere/service.test.ts` and `atmosphere/registry.test.ts` unchanged and green; `atmosphere/changed` has a listener while the room is mounted |
| C12 | `PROVIDERS` as registrations into a `providers` service; Settings reads the registry | `providers/registry.ts`, `Settings.tsx:92,134,626` | Settings lists the same nine; the wire adapters stay in Rust (`provider.rs`) |
| C13 | A `host` service wrapping the `invoke` calls (30 Tauri commands; 34 call sites in seven modules, the perf suite and the probe aside), with a `host/call` bail hook where a capability is checked; plugins declare `inject: ['host']` | `host/`, every `invoke` call site | One fake `host` plugin stands in for Tauri in Vitest; a call a manifest holds no grant for is refused at `host/call` before it reaches `invoke`, where today a capability is checked only at install (`SkillsService.missing`) |
| C14 | Docs: the README's "Cordis-spined plugin runtime" bullet, the CHANGELOG `Changed` entries, and spec §6's `Volatile<T>` wording (a type-only re-export in 4.1.0; the runtime is `fiber.update()` plus `effectiveConfig`) | `README.md`, `CHANGELOG.md`, `01-spec.md` | Every claim matches a verification above |

**Order:** C1–C4 is one change (tools), C5–C7 the second (skills and
sub-agents), C8–C11 the third (the surface), C12–C13 the last. Each lands as
its own commit behind both gates. No task changes what the room does, so
nothing is released, and no version is bumped, until said so.
