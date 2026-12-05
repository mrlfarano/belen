# Repository Guidelines

Agent instructions for BELEN. It is a portable Windows and macOS (Apple
Silicon) app: one `BELEN.exe` on Windows, `BELEN.app` on macOS, `data/` beside
the app, no installer. It ships through **itself**: releases go to GitHub
Releases, and the app's Settings → About tab installs them over the air.
Repo: `github.com/mrlfarano/belen` (public, MIT).

## Project Overview

- **What it is.** "The interface is the conversation": one continuous chat
  room where the model's answer can become a component (tables and charts,
  through the BUI protocol), use tools (workspace files, web search and
  fetch, commands and file changes behind in-room approvals), run
  sub-agents (`/critic`, `/researcher`) and re-dress itself by topic
  (atmospheres).
- **Machines.** **HAMMER** (Mac — every build happens here, always; its
  self-hosted Actions runner picks up every push to `main`), **illaoi**
  (Mac — where development usually happens; work there unless told
  otherwise) and **MAYA** (Windows — where the Windows exe is tried by
  hand). `hostname -s` says which Mac a session runs on; from the other one
  HAMMER is `ssh la@hammer` over Tailscale.
- **Background**: `app/README.md` (requirements, perf baseline); the release
  procedure is the `build` skill (`.agents/skills/build/SKILL.md`).

## Architecture & Data Flow

```
Webview (WebView2 / WKWebView) — app/src, SolidJS + TypeScript, no Node
├── room/Room.tsx     the room: boot, send, tool rounds, stop, save, keys
├── room/store.ts     room state: order[] + byId{} (token appends are O(1))
├── providers/*       IPC wrappers, presets, tool catalog (zod), tool loop
├── bui/*             the bui fence (model-proposed JSON) → validated → rendered
├── skills/*          Cordis: skills loader, sub-agents (kernel lives here)
├── atmosphere/*      Cordis: topic-driven look, with hysteresis
├── settings/ command/ update/ perf/ styles/   (tokens → base → room → atmosphere .css)
└── invoke('command', args)  ⇄  Channel<StreamEvent>
Rust core — app/src-tauri/src
├── lib.rs            every #[tauri::command], tray, close-to-tray, single instance
├── provider.rs       OpenAI / Anthropic / Google wires, SSE, tool-call assembly, cancel registry
├── tools.rs          the tool broker: Policy read from config.json per call, sandbox, approvals
├── shell.rs          run_command (PowerShell / zsh): secret-free env, timeout, tree kill
├── web.rs            web_search (Bing results page), web_fetch (public addresses only)
├── keys.rs           data root; DPAPI on Windows, login Keychain on macOS
├── db.rs             SQLite belen.db: rooms, blocks, FTS5 index for room search
├── updater.rs        signed manifest, download + hash, exe swap, --wait-pid relaunch
└── oauth.rs  perf.rs
```

- **Boot** (`Room.onMount`, in order): `config_get` (no provider → Settings
  opens) → `skills.restore` (first run installs every built-in skill) →
  theme → `room_load` → `store.hydrate` (tool blocks caught mid-flight load
  as `interrupted`) → `update_last` (a pending update adds
  `BELEN X.Y.Z installed.`) → `window.__belen`, the perf handle.
- **One send**: `Composer` → `Room.send` (`/new`; `/<sub-agent> <prompt>`;
  otherwise a user block) → `streamReal`: `resolveSpec` → `applyMode` (the
  mounted atmosphere's mode) → `toolsFor(config, provider.kind)` → system
  prompt = clock line + workspace root + atmosphere directive and line +
  `SYSTEM` + installed skill instructions + `toolPrompt` →
  `provider_stream` → tokens batched per animation frame into the active
  block.
- **Tool rounds**: a `toolCall` event → `createToolSession` (zod
  `validateToolArgs` → approval gate → `tool_exec`). On `done`,
  `extractBui` turns a fenced payload into an artifact block and
  `afterRound` starts the next round with the exchange appended, bounded by
  `MAX_TOOL_ROUNDS = 12`. A later send replays the exchange too:
  `roomHistory` (`room/history.ts`) returns the last 20 turns, each answer
  carrying the tool calls it made and their result previews.
- **Stop** (`Esc` or a new send): `stopStream` → `provider_cancel`; every
  callback checks `alive()`; `batcher.flush()` runs before `setActive(null)`.
  A sub-agent (`/critic`, `/researcher`) streams under an id of its own, so
  Stop and both of its budgets abort its request the same way.
- **Persistence**: `scheduleSave` (500 ms debounce) → `room_save`, which
  rewrites the room's `blocks` and FTS rows in one transaction.
  `config_set` replaces `data/config.json` wholesale, so callers merge
  (`mergeConfig`, the `with*` helpers). Secrets stay out of config:
  `key_set` / `key_get` → `data/keys/<name>.dpapi` or a Keychain item under
  `dev.belen.desktop`.
- **Self-update**: `update_check` fetches the feed
  (`https://github.com/mrlfarano/belen/releases/latest/download/latest.json`,
  `latest-macos.json` on macOS; fields `version, pubDate, url, sha256,
  notes, signature`) and verifies the Ed25519 signature over
  `BELEN-UPDATE-1\n{version}\n{sha256}` against the key compiled in from
  `app/src-tauri/update.pubkey`. `update_apply` re-fetches and re-verifies,
  downloads to `<exe>.new`, swaps through `<exe>.old` (rolled back on
  failure), writes `data/update.json`, relaunches with `--wait-pid` and
  exits; `data/` is never touched. The next start removes `.old` / `.new`;
  the webview's `update_last` consumes the marker. Inside a `BELEN.app` the
  same swap replaces `Contents/MacOS/belen` and rewrites the version in
  `Info.plist` — possible because the bundle is not sealed; a signing
  identity would end in-bundle updates.
- **Trust boundary**: the webview decides what to advertise; Rust decides
  again on every call — "the renderer's validation is convenience, not
  trust": `Policy::from_config` → approval gate → cancellation gate → web
  tools (25 s bound) / `run_command` / the blocking dispatcher (5 s).
  `toolsFor`, `needsApproval` and the zod bounds in TS mirror
  `Policy::allowed`, `Policy::needs_approval`, `ALLOWED_TOOLS` and the
  limits in `tools.rs`: the two sides change together.

## Key Directories

| Path | Purpose |
|---|---|
| `app/src/` | Webview. `room/` holds the room UI and its pure logic modules (`scroll-model.ts`, `find.ts`, `history.ts`, `prompt.ts`, `approval.ts`, `clock.ts`, `stream.ts`); `providers/`, `bui/`, `skills/`, `atmosphere/` as above; `settings/`, `command/`, `update/`, `perf/`, `styles/` |
| `app/src-tauri/` | Rust core (`src/`), `tauri.conf.json`, `Cargo.toml` / `Cargo.lock`, `capabilities/default.json` (`core:default` only), `update.pubkey`, `icons/`, `gen/schemas/` (generated, tracked) |
| `app/scripts/` | Build and release (`build-hammer.sh`, `build.ps1`, `release.mjs`) and the test harness (`mock-provider.mjs`, `probe.mjs`, `live-probe.mjs`, `perf.mjs`, `summon.mjs`, binary lookup in `lib/exe-path.mjs`) |
| `.github/workflows/build.yml` | The only workflow: HAMMER's self-hosted runner |
| `.agents/skills/build/SKILL.md` | The release procedure (skill `build`) |
| `00-…` … `08-*.md` | Spec and plans — see the pointers below |
| `portable/` | Snapshot from the initial commit (an old `BELEN.exe` and a `data/` with a room db and one DPAPI key blob). Nothing reads it; it is not a build output |

Plan docs, reached by need: `01-spec.md` is the living product spec (BUI
protocol in §5, revised in place by dated notes); `02-tasks.md` is the task
log (`T01`–`T51`, reusing each plan's own ids — `A1`, `F3`, `B2` — so an id
only resolves with its plan name); `06-atmosphere.md` is the one plan code
cites by name ("plan 06 §3.8", "A1/R3"); `07-search.md` covers the find
pane; `08-mac-app.md` the `.app` bundle and the `data_root()` order. `00`,
`03`, `04` and `05` are historical snapshots whose headers ("draft for
review") are stale: the code and `CHANGELOG.md` are the truth.

## Development Commands

Every pnpm command runs in `app/` — there is no root package. Use
`pnpm --dir app <script>` or `cd app`.

```bash
pnpm --dir app install      # pnpm pinned by "packageManager"; HAMMER builds with --frozen-lockfile
pnpm --dir app typecheck    # tsc --noEmit — the gate
pnpm --dir app test         # vitest run — the gate
pnpm --dir app dev          # Vite on 127.0.0.1:1420 (strictPort)
pnpm --dir app build        # frontend into app/dist
```

Rust tests, by machine (there is no pnpm script for them; Linux is not a
build target — `perf.rs` defines `working_set_bytes` for Windows and macOS
only):

| Where | Command (from `app/`) | What runs |
|---|---|---|
| macOS desktop session (HAMMER, illaoi) | `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Everything, the two Keychain tests included |
| HAMMER over SSH, or the runner | the same, inside `build-hammer.sh` | The first run fails with "User interaction is not allowed"; the script then re-runs it with `-- --skip keychain_roundtrip --skip keychain_names_normalize` |
| MAYA | `powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -Test` | The Windows-only tests (DPAPI, the PowerShell command path) |

**Building the binaries — on HAMMER, always.** A push to `main` runs
`app/scripts/build-hammer.sh` on HAMMER's runner; by hand — in a clone of
your own: besides the runner's working copy under `~/actions-runner/_work`,
which the runner resets on every job, HAMMER keeps none. Clone one first,
once:

```bash
ssh la@hammer 'git clone https://github.com/mrlfarano/belen ~/dev/belen'
ssh la@hammer 'zsh -lc "cd ~/dev/belen && git pull --ff-only && zsh app/scripts/build-hammer.sh"'
```

`macos` or `windows` as the first argument builds one platform. Done means
the last line printed is `HAMMER_BUILD_OK`; the outputs sit in
`~/builds/belen/`: `BELEN` (the macOS update payload), `BELEN.app.zip` (a
first install) and `BELEN.exe`. The runner publishes `belen-macos` and
`belen-windows` as artifacts (7 days); the zip exists only on HAMMER.
Watch a run with `gh run list --repo mrlfarano/belen --limit 1` and
`gh run watch <run-id> --repo mrlfarano/belen --exit-status`.

On MAYA, build only through `app/scripts/build.ps1` — it overrides a
machine-global `~/.cargo/config.toml` from another project and keeps Cargo's
output out of the long repo path (`CARGO_TARGET_DIR=%USERPROFILE%\.belen-target`,
which dodges MAX_PATH). The first matching flag wins, and it needs Visual
Studio 2026 **Community** (`VsDevCmd.bat`, path hard-coded):

| Flag | Runs |
|---|---|
| `-Dev` | `pnpm tauri dev` |
| `-TauriBuild` | `pnpm tauri build --no-bundle` — the portable exe, no installer |
| `-Test` | `cargo test` |
| `-Release` | `cargo build --release` (Rust only) |
| none | `cargo build` |

A local macOS build is `pnpm --dir app tauri build --bundles app`: the bundle
lands in `src-tauri/target/release/bundle/macos/BELEN.app` (its executable is
`Contents/MacOS/belen`), the bare binary in `src-tauri/target/release/belen`.

**Shipping.** To cut a release, to send a change to installed apps, or when
the user says "build" or "make the executables", follow
`.agents/skills/build/SKILL.md` step by step — that skill is the procedure
and pauses for an explicit go before anything public; these are the facts it
assumes:

- The manifests and the changelog are the ground truth, not the git tag.
- The version lives in four places: `app/package.json`,
  `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml` and the `belen`
  entry of `app/src-tauri/Cargo.lock` (hand-edit only its `version` line).
  `pnpm release sign` refuses when the first three disagree; the lock is
  enforced by `cargo test --locked` on HAMMER.
- A changelog entry is a new `## [X.Y.Z] — YYYY-MM-DD` heading below
  `## [Unreleased]`, with `### Added` / `Changed` / `Fixed` only when they
  have entries. Each line is `- **Bold lead-in.** What changed and why the
  user cares`, present tense, user-facing, the app is "she".
- Publishing is Windows first, then macOS, and always both platforms: both
  update feeds are fetched from whichever release is Latest. The first
  `publish` creates the `vX.Y.Z` release with both Windows assets in one
  operation and the second adds the macOS pair; never draft-first, never
  create or move tags by hand.
- Done means the About tab shows the new version and the room shows
  `BELEN X.Y.Z installed.` Docs-only pushes build too; no release follows.

Rules learned the hard way:

- **Never delete or recreate a git tag under a published release.** It
  silently re-drafts the release and `releases/latest/download/` 404s for
  minutes. Fix a wrong tag by cutting the release properly, not by surgery.
- **HAMMER's runner is a login-time service**
  (`~/Library/LaunchAgents/actions.runner.mrlfarano-belen.HAMMER.plist`).
  A run sitting `queued` means HAMMER is down or not logged in, or another
  build holds the `hammer-build` concurrency group. Check with
  `gh api repos/mrlfarano/belen/actions/runners`; on HAMMER,
  `cd ~/actions-runner && ./svc.sh status`. MAYA's runner is still
  registered, but no workflow uses it.
- **HAMMER's runner runs repository code.** Give a workflow that targets
  `[self-hosted, hammer]` only `push` to `main` and `workflow_dispatch` —
  never `pull_request`, nor anything else a fork can set off.
- **To try an exe on MAYA by hand**, put it in `%USERPROFILE%\belen-dev\`,
  so the real install and its `data/` stay untouched. A running BELEN locks
  its exe, and closing its window only hides it to the tray: quit from the
  tray's "Quit BELEN" before replacing the file.
- **Cross-compiling to Windows: no `+crt-static`.** Under HAMMER's lld-link,
  rustc's crt-static directives collide with the `static_vcruntime` crate
  Tauri always uses, and the C runtime is left out (`undefined symbol:
  strlen`). `build.ps1` sets it on MAYA, where link.exe is used. Tauri links
  the Visual C++ runtime statically by itself, so the exe needs no
  redistributable either way. The details sit in `app/scripts/build-hammer.sh`.
- **HAMMER's login Keychain and its `gh` login answer "User interaction is
  not allowed" outside a desktop session** — over `ssh la@hammer`, and on
  the runner. There `build-hammer.sh` skips the two Keychain tests (see the
  table above) and `pnpm release publish` fails. Both work in a desktop
  session on HAMMER.
- **The updater refuses debug builds and non-HTTPS feeds.** Loopback http is
  allowed for rehearsals via `BELEN_UPDATE_FEED`; a `tauri dev` build never
  updates.
- **Signing key**: `~/.belen/update-private.pem` (chmod 600). The original
  lives on HAMMER; a copy is on illaoi, where the repo and releases live.
  The public key is committed at `app/src-tauri/update.pubkey` and compiled
  into every binary. Losing the private key means existing installs can only
  be updated by hand — back it up offline; regenerate only on the user's
  explicit say-so, and never commit a `.private.pem`.
- **CI files are sensitive here.** `.github/workflows/build.yml` runs on
  HAMMER's runner, with that machine's tools and Keychain behind it. Change
  it only on the user's explicit ask, with the smallest edit.

## Code Conventions & Common Patterns

**Formatting** — nothing enforces it (no prettier, eslint, editorconfig,
rustfmt.toml or clippy config anywhere). TS and TSX: 2-space indent, single
quotes, no semicolons (a leading `;` only guards ASI), trailing commas,
`import type`, `class=` / `classList`, lowercase `onInput` / `onKeyDown`,
wrapped near 100 columns, component files PascalCase with
`export default function`. Rust: rustfmt defaults, 4-space indent.

**TypeScript and SolidJS**

- Scalars are `createSignal`s; the room is a `createStore` written through
  `produce` for multi-field changes and through path setters for one field
  (`setRoom('byId', id, 'text', (t) => (t ?? '') + delta)`).
- Non-reactive run state stays in plain `let`s inside the component
  (`streaming`, `runSeq`, `liveStreamId`); props are read through getters
  (`const b = () => props.block`); `createEffect` syncs config into a
  service; `onCleanup` clears timers and listeners.
- Module-level state is deliberate and rare: the block-id counter
  (`room/store.ts`) and the singletons `kernel`, `skills`, `atmosphere`
  (`*/runtime.ts`).
- Testability shapes files: logic lives in `.ts` modules and `.tsx`
  components stay thin, because Vitest runs in `node` with no DOM.
- Boundaries validate with zod: `z.strictObject` per tool,
  `BuiBlockSchema = z.discriminatedUnion('type', …)`. `parseBui` returns
  `null` on failure so the caller falls back to text.

**Cordis** (`skills/`, `atmosphere/`): a service is
`class X extends Service` with `super(ctx, 'name')` and a
`declare module '@deepseek-ai/cordis'` augmentation of `Context`. Installing
is `ctx.plugin((ctx) => ctx.effect(() => () => teardown))`; every uninstall
runs exactly one teardown (`disposalCount()` is the test hook).

**Rust core**

- Commands return `Result<T, String>` with `map_err(|e| e.to_string())`;
  messages shown to the user are lowercase sentences.
- Structs that cross IPC carry `#[serde(rename_all = "camelCase")]`; enums
  also need `rename_all_fields` (without it `call_id` reached the webview
  under the wrong name and every tool call died). TS arguments are camelCase
  (`streamId`, `argsJson`, `callId`, `workspaceRoot`, `roomId`), Rust
  parameters snake_case.
- Streaming rides a `Channel<StreamEvent>` (`token | toolCall | done |
  error`). A non-2xx response becomes an `error` event and `Ok(())`; a
  transport error rejects the IPC call.
- Tools return structured outcomes, never IPC errors:
  `ToolOutcome { ok, content, truncated, error, denied }`. A refusal is
  `ok: true, denied: true, content: {"error":"denied: …"}`.
- Config is hand-editable, so absent keeps the default and
  present-but-wrong counts as off; a `tools` section that is not an object,
  or an unreadable `config.json`, turns everything off. `toolsOf`
  (`providers/config.ts`) mirrors the rule.
- Deny by default: tool paths are relative only (no `..`, nothing absolute)
  and canonicalised against the root, so symlinks and junctions that escape
  are refused; credential-shaped names and BELEN's own `data/` are refused;
  `run_command` drops environment names containing
  `KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE`; `web_fetch` vets every
  resolved address and every redirect hop.
- Limits are named constants with a doc comment saying why
  (`MAX_TOOL_ROUNDS`, `RESULT_CONTENT_LIMIT`, `HYSTERESIS`, `*_TIMEOUT`,
  `*_LIMIT`).

**Comments, names, commits**: doc comments explain why, often with the
history ("Used to …", "without it …"). Test names are behavioural sentences
(`nothing_that_looks_like_a_credential_reaches_a_command`,
`'disposes a plugin and runs every reversible effect exactly once'`).
Commit subjects are sentences, with no conventional-commit prefixes.
`README.md` and `app/README.md` share their Commands table: change both.

**Invariants**

- Block ids come from one process-wide counter; `hydrate` advances it past
  the highest saved id, or the first new message overwrites the oldest block.
- A run never survives a restart: `queued | running | awaiting` tool blocks
  load as `interrupted`.
- "No longer registered" is not "cancelled": a stream unregisters when it
  ends, and its tools dispatch after that. Only `provider_cancel` marks a
  stream cancelled.
- A round ending is not the run ending: stop after a round only when no
  `done` arrived (`DONE_GRACE_MS`), and `await session.pending` before
  `takeRound()`.
- `config_set` replaces the file — merge first.
- Settings saves the model the dropdown shows: after a discovery the held
  model is one the endpoint listed (`modelAfterDiscovery`), and choosing a
  different provider clears the model and the key.
- Room history replays tool exchanges from traces kept on the blocks
  (`roomHistory` in `room/history.ts`): an answer records the calls it made,
  with arguments that parse and fit in 1 KB (`traceArguments`); its tool
  blocks keep the bounded `meta` the room shows (`label`, `preview` up to
  4 000 chars, `output` up to 300, `status`, `ms`, `callId`, `name`), and the
  `output` preview is what a replayed call gets back. The run's full
  arguments and results stay in memory; a call with no result block is not
  replayed; the search index holds text and sub-agent output only.
- A key the room acts on must be claimed. The capture-phase handler in
  `Room.tsx` runs first, claims `Esc` with `preventDefault()`, and returns
  early while a layer (palette, Settings, find) is open; each layer takes
  `Esc` in its own handler. In WKWebView an unclaimed `Esc` that reaches a
  text field comes back as keydown after keydown.
- Atmosphere: two consecutive identical candidates, one live suggestion per
  send, only the fence's first block counts, exactly one teardown per swap.
  An `atmosphere` block validates but renders nothing.
- `updater::handle_startup_args()` stays the first statement of `run()`: the
  `--wait-pid` handoff precedes the single-instance plugin. The download URL
  is re-fetched in Rust, never taken from the webview.
- Tools are advertised for every `ProviderKind` (`TOOL_KINDS` in
  `providers/tools.ts`, pinned by tests); a kind no adapter knows gets none.
  A server that turns the tool table away (`refusedTools`: a 4xx that is not
  credentials, a missing model or a rate limit) gets the round once more
  without tools, and nothing with tools for the rest of the session.
- Temperature and max tokens reach the wire only through a mounted
  atmosphere's mode (`applyMode`); `resolveSpec` carries neither.
- `Room.send` types a canned table or chart artifact for text matching
  `/chart|graph|trend|price|plot|visual/i` or `/compare/i` only without a
  provider (the demo).

**Touch points**

- Add a tool — TS: `providers/tools.ts` (schema in the matching `*_TOOLS`
  array, `SCHEMAS`, `describeCall`, `approvalClass` and `needsApproval` when
  gated, `toolsFor`), `room/approval.ts` (preview), `room/prompt.ts`
  (`toolPrompt`), `settings/Settings.tsx` (switch). Rust: `tools.rs`
  (`ALLOWED_TOOLS`, `Policy::allowed`, `Policy::needs_approval`,
  `dispatch`), or a new module with `handles()` and an `exec_under` branch
  (`shell.rs` and `web.rs` are the models). The tests that pin the catalog
  are `providers/tools.test.ts` and the `tools.rs` test module.
- Add a skill or sub-agent: `skills/catalog.ts` (`CATALOG`; `kind: 'skill'`
  instructions join the system prompt, `kind: 'sub-agent'` becomes
  `/<id> <prompt>`, `budget` bounds a sub-agent). New capability names:
  `skills/types.ts`.
- Add a provider preset: `providers/registry.ts`, `settings/Settings.tsx`
  (`ENV_DEFAULTS`), `providers/tools.ts` (`TOOL_KINDS` when it streams tool
  calls). A new wire dialect also needs `ProviderKind` in
  `providers/types.ts` and the `stream` match, `discover`, `test`,
  `apply_auth` and history mappers in `src-tauri/src/provider.rs`. The Ollama
  preset names the server's root: `ollama_root` and `openai_base` there
  decide where each kind's API lives.
- Add a palette command: `command/CommandPalette.tsx` (`CommandId`,
  `COMMANDS`) and `handleCommand` in `Room.tsx`.
- Add an atmosphere: `atmosphere/registry.ts`, `styles/atmosphere.css` (a
  dark block and a `[data-theme='light']` variant), the
  `atmosphereDirective` wording in `room/prompt.ts`, the hint in
  `settings/Settings.tsx`, `atmosphereProbe` in `perf/index.ts`, and
  `styles/atmosphere.test.ts`.
- Add a BUI block type: `bui/schema.ts`, `bui/Renderer.tsx`
  (`BuiBlockView`), the "Allowed block types" sentence in `Room.tsx`,
  `BUI_RULE` in `skills/catalog.ts`, `styles/room.css`, `bui/schema.test.ts`.
- Add a Tauri command: `#[tauri::command] fn` in the owning module plus the
  `generate_handler!` list in `lib.rs`; on the TS side a wrapper in
  `providers/client.ts` or `update/update.ts`, or a direct `invoke`. No
  capability entry is needed: `capabilities/default.json` is `core:default`
  and `csp` is `null`.

## Important Files

| File | Why it matters |
|---|---|
| `app/src/main.tsx` | Webview entry: mounts the room, then runs `--perf` or `--probe` mode when the app was started with that flag |
| `app/src-tauri/src/main.rs` → `lib.rs::run()` | Process entry: update leftovers and the `--wait-pid` handoff come first, then Tauri |
| `app/src/room/Room.tsx`, `app/src-tauri/src/lib.rs` | The two hubs everything else hangs off; the other key modules are in the Architecture map |
| `app/src-tauri/tauri.conf.json` | App identity and version (`BELEN`, `dev.belen.desktop`), window, bundle; `csp: null` |
| `app/src-tauri/Cargo.toml`, `Cargo.lock` | Dependencies and the release profile (`lto`, `opt-level = "s"`, `strip`) |
| `app/src-tauri/capabilities/default.json` | The webview's permissions: `core:default` only |
| `app/src-tauri/update.pubkey` | The update key compiled into every binary |
| `app/package.json` | Scripts and the pinned pnpm version |
| `.github/workflows/build.yml` | CI — sensitive |
| `.agents/skills/build/SKILL.md` | Release procedure |
| `CHANGELOG.md` | User-facing history, written per release |

## Runtime/Tooling Preferences

- **Runtime**: Node 24+ (README; pinned nowhere — no `engines`, no
  `.nvmrc`; the locked Vitest 5 has no Node 25 in its `engines`), pnpm
  `12.3.4` (`packageManager` in `app/package.json`), Rust 1.98 per the
  README (`Cargo.toml` declares `rust-version = "1.77"`; there is no
  toolchain file). Run the Tauri CLI only as `pnpm tauri …`. The webview
  ships no Node: Cordis's Node-only plugin loader is deliberately unused.
- `zod` sits in `devDependencies` while `src/` imports it at runtime (Vite
  bundles it), so a production-only install cannot build.
- **Platforms**: Windows 11 with the WebView2 Runtime, VS 2026 Community and
  the Windows SDK; macOS 11+ with the Xcode command-line tools. HAMMER's
  cross toolchain: `brew install llvm lld`,
  `rustup target add x86_64-pc-windows-msvc`, cargo-xwin (Windows SDK cached
  in `~/Library/Caches/cargo-xwin`).
- **Environment variables**: `BELEN_DATA_DIR` (moves `data/`; every harness
  script points it at the git-ignored `app/data/`), `BELEN_UPDATE_FEED`
  (rehearsal feed), `BELEN_UPDATE_KEY` and `BELEN_UPDATE_URL` (release
  tool), `BELEN_EXE` (the binary a harness script drives — on Windows
  `pnpm perf` measures the **debug** exe unless this names
  `%USERPROFILE%\.belen-target\release\belen.exe`), `BELEN_PERF_RUNS`,
  `MOCK_PORT`, `MOCK_URL`, `BELEN_LIVE_KEY`, `BELEN_LIVE_URL`,
  `BELEN_LIVE_MODEL`, `CARGO_TARGET_DIR`.
- **Where data lives**: `BELEN_DATA_DIR` → `data/` beside the executable
  (beside the `.app` bundle) → `~/Library/Application Support/BELEN` when
  that folder is not writable. It holds `config.json`, `belen.db`, `keys/`
  and `exports/`. macOS ships two shapes from one build: `BELEN`, the update
  payload, and `BELEN.app.zip`, a first install.
- **HAMMER**: the runner is `~/actions-runner`, and its working copy
  `~/actions-runner/_work/belen/belen` is the only checkout there
  (`~/dev/belen` is what the by-hand clone above creates); every build lands in
  `~/builds/belen/`. Every pnpm run there rewrites
  `app/pnpm-lock.yaml` (`build-hammer.sh` restores it; after any other pnpm
  run, `git checkout -- app/pnpm-lock.yaml`) and the build installs with
  `--frozen-lockfile`, so a dependency change ships with a regenerated lock.
  Stage files by name.
- **Never commit**: `*.private.pem`, `app/data/` (DPAPI keys, and the
  plaintext provider key `pnpm live` writes to `probe.json`), `app/dist`,
  `app/src-tauri/target`, `latest.json`. Tracked on purpose:
  `app/src-tauri/gen/schemas/` (expect diffs after a Tauri bump),
  `app/src-tauri/update.pubkey`, `portable/`.

## Testing & QA

- **Gates before every push**: `pnpm --dir app typecheck` and
  `pnpm --dir app test`. HAMMER's build repeats both and runs the Rust
  tests; run those yourself whenever `src-tauri/` changes. Nothing lints or
  formats.
- **Vitest** (`app/vitest.config.ts`): `environment: 'node'`,
  `include: ['src/**/*.test.ts']`, no globals (import from `'vitest'`), no
  DOM, no component rendering, no coverage config or threshold. Tests sit
  beside their module as `<module>.test.ts`. Inject collaborators
  (`startSubAgent(opts, stream)`, `createTokenBatcher(flush, schedule)`)
  and assert teardown with `disposalCount()`.
  `styles/atmosphere.test.ts` reads the CSS off disk. One wall-clock
  assertion exists (`store.test.ts`: 10 000 blocks under 50 ms).
- **Rust**: inline `#[cfg(test)] mod tests` at the end of each core file —
  no `tests/` directory, no dev-dependencies (temp dirs are hand-rolled as
  `belen-<tag>-<pid>`). `web::tests::live_search_reads_the_real_results_page`
  is `#[ignore]` because it asks the real search engine:
  `cargo test --manifest-path app/src-tauri/Cargo.toml -- --ignored live_search`.
  Tests run in parallel threads and `BELEN_DATA_DIR` is one variable per
  process: a test that needs it takes a turn with
  `let _data_dir = crate::keys::use_data_dir(&dir);` (never `set_var` by
  hand) and drops the guard before removing the folder. Build JSON arguments
  with `serde_json::json!`, not `format!`: a Windows path's backslashes would
  arrive unescaped. In a macOS desktop session
  `keychain_names_normalize` overwrites and then deletes the real
  `provider-zai-oauth` Keychain item: run the Keychain tests only in a
  desktop session, and only when touching `keys.rs`.
- **Performance gates** (`pnpm perf`, exit 1 on any breach): `startupMs`
  ≤ 1500 (median of 3 runs), `keystrokeP99Ms` ≤ 5, `droppedFrames` 0,
  `workingSetBytes` ≤ 120 MiB, `exeBytes` ≤ 15 MiB, `streamDroppedFrames`
  ≤ 12. `pnpm summon` gates the resident summon at ≤ 150 ms. Neither runs
  in CI. Before releasing a performance-sensitive change, run both on MAYA
  against the release exe. A red gate is a finding to bring back with
  numbers, never a limit to move. The README's 400 ms / 120 ms table is the
  spec target; the numbers above are what is enforced.
- **Offline end-to-end**: `pnpm --dir app mock` serves an OpenAI-compatible
  provider on `127.0.0.1:8787` (streaming reply, a 429 path, a malformed
  stream, the OAuth device flow); `pnpm --dir app probe` then drives the
  real binary with `--probe` and prints `PASS` or `FAIL` (exit 0 / 1). Both
  need a built binary and an existing `app/data/`. `pnpm --dir app live`
  runs the same probe against a real provider (`BELEN_LIVE_KEY` required).
- **Driving the real app by hand**: `--perf` writes `data/perf.json` and
  exits; `--probe` runs the probe; a second launch with `--summon-t0=<ms>`
  writes `data/summon.json`. On Windows, relaunch with
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=<port>"`
  to attach over the DevTools protocol; from the page,
  `window.__TAURI_INTERNALS__.invoke(cmd, args)` calls any command and
  `window.__belen` exposes the store. To quit, call `invoke('exit_app')` —
  the window's close button only hides it.
- **CI** (`.github/workflows/build.yml`): every push to `main` and a manual
  dispatch run `build-hammer.sh` on `[self-hosted, hammer]` under
  `zsh -l`, with `CARGO_TARGET_DIR=<workspace>/../.belen-target`, and upload
  `belen-macos` and `belen-windows`. The tests are the macOS stage of that
  script; perf, summon, the probes, the Windows Rust tests and signing
  never run in CI.
