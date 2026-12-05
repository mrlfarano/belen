# Changelog

All notable changes to BELEN are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning is SemVer.

## [Unreleased]

## [0.10.0] — 2026-12-05

### Added

- **Her tools work with the LM Studio and Ollama presets.** The two presets
  chatted without tools while Settings showed every switch on; she is offered
  the same tools as any OpenAI-compatible server now. A model with no tool
  support refuses the table, and the room asks once more without it — one
  line says so, and nothing is sent with tools for the rest of the session.

### Changed

- **The room remembers her tool calls.** History kept prose only, so with a
  local model she saw herself announce a command and then answer out of
  nowhere — and stopped calling anything. Each answer now keeps a short trace
  of the calls it made and what came back, and later sends replay the
  exchange the way the run did.

### Fixed

- **Save keeps the model the dropdown shows.** After Discover models, a saved
  model the server no longer listed stayed selected in the background: the
  dropdown showed the new one and Save wrote the old one back, so every send
  asked for a model that was not loaded.
- **Switching provider starts clean.** The previous provider's model and key
  stayed in the form and were saved — and on Discover, sent — as the new
  provider's. Coming back to the saved provider restores what was saved.
- **No more demo tables and charts in real conversations.** A message with
  "compare", "price", "trend" or "visual" in it drew a canned table or chart
  of made-up models above her answer. The demo's components now appear only
  when no provider is configured.
- **Stop on a sub-agent stops the model.** Stop cancelled the run in the room
  only; the request kept generating on the server, and with a one-request
  server the next message waited for it. Stop and both budgets now abort the
  request, and a sub-agent whose request fails says so instead of sitting at
  "running".
- **The Ollama preset can chat.** Its endpoint names the root, where Ollama
  keeps its own API; the chat endpoint is one level down, under `/v1`. Every
  send from the preset answered 404 while Discover still found the models.

## [0.9.1] — 2026-12-04

### Fixed

- **`Esc` no longer cuts off a running answer when it closes a layer.**
  Dismissing the command palette with `Esc` stopped the stream behind it.
  The room's key handler ran after the palette had already closed, found
  nothing open, and did what a bare `Esc` does. It now runs first and
  leaves the key to the open layer — and claims it, because an `Esc` that
  reaches a text field unclaimed is handed back by WebKit as keydown after
  keydown (three presses once logged 143). With nothing open, `Esc` still
  stops the stream.
- **`BELEN X.Y.Z installed.` is back.** The confirmation never appeared on
  an install whose room was saved: it was written into the room, and the
  saved room was then restored over it. It is now added after the restore,
  as the last line of the room you come back to, and saved with it.

## [0.9.0] — 2026-12-04

### Added

- **A real Mac app.** The macOS release now carries `BELEN.app.zip`: unzip
  it, put `BELEN.app` where you like, double-click. The serif B sits in the
  Dock, in Finder, in Spotlight and in Cmd-Tab — it had no icon because the
  Mac build was a bare executable, which has nowhere to keep one — and
  nothing opens through Terminal or asks for `chmod` any more. Your room
  stays where it was: `data/` sits beside the app as before, so an install
  with a bare `BELEN` keeps everything by dropping `BELEN.app` into the same
  folder; an app in `/Applications`, where that is not allowed, keeps its
  data in `~/Library/Application Support/BELEN`. The app needs macOS 11.
- **Updates work the same inside the app.** An update still swaps one file —
  the executable inside the bundle — and the version Finder shows follows
  it. An install on the bare `BELEN` updates exactly as it did.

## [0.8.0] — 2026-12-04

### Added

- **Find what was said in the room.** `Ctrl+F` (`⌘F` on Mac) opens a find
  pane above the transcript — `⌘K` → "Find in this room" gets there too. The
  room has kept a full-text index of herself since her first builds and
  nothing ever asked it a question; now it answers as you type, with your
  messages, her answers and what a sub-agent reported back, each one a place
  to go: `↓` / `Enter` and `↑` step through the matches, the transcript lands
  on that block and tints it, and `Esc` hands back to the composer without
  moving the reader. Words match whole and by prefix (`trip` finds `trips`),
  and the matches come in the order they were said. Tool results and table
  cells are not indexed: they are somebody else's words.

### Fixed

- **`room_search` answers for the room that asked.** The command searched
  every room ever saved in the database, so on an install that had run the
  probe, ten thousand rows of `lorem ipsum` from the probe's own room could
  take every one of the twenty places before the room's matches. The search
  is scoped to its room, takes the caller's limit, and the probe checks it.

## [0.7.1] — 2026-11-29

### Fixed

- **Restarting no longer corrupts the room.** The block-id counter restarted
  at `b1` every launch while a restored room kept its saved ids, so the first
  message after an update overwrote the oldest block and duplicated the
  transcript's order. The counter now advances past everything the room
  restored. Found by driving 0.7.0 live.
- **An atmosphere suggestion that fails says so.** The suggestion ran as a
  fire-and-forget promise; a failure died as an unhandled rejection with the
  room none the wiser.
- **The mock provider can rehearse atmospheres.** Replies about trips,
  debugging and money follow the bui convention — atmosphere block first —
  so the adaptation loop is testable offline; every other reply is unchanged.


## [0.7.0] — 2026-11-29

### Added

- **Atmosphere — the room's feel follows the topic.** Chat about a trip and the
  room dresses for planning; drift into debugging and it dresses for work; talk
  money and it goes ledger. The model opens its bui fence with an atmosphere
  block, and the room cross-fades a full token set — paper, ink, accent,
  rules — with two consecutive replies required before anything changes, so a
  conversation that flits between topics never strobes. Three sets ship
  (storybook, night shift, ledger) plus the base look; blocks keep the
  atmosphere they were born in, so a pinned itinerary stays storybook after
  the room moves on. Stop or pin from ⌘ K ("Pin this feel", "Stop adapting")
  or Settings → Chat → Atmosphere. Sensitive conversations are never dressed:
  the instruction and the registry both refuse.

### Changed

- **The model can follow the feel (modes).** Each atmosphere carries a mode —
  storybook answers loose and fast, night shift reasons hard at low
  temperature, ledger goes exact and literal. Modes stay inside the
  configured provider, and local servers (Ollama, LM Studio) simply keep
  their answers as they were.
- **Temperature and max tokens finally reach the wire.** The settings form
  always collected them, but the broker never sent them; they ride every
  request now, and Anthropic's max tokens makes room for thinking budgets
  instead of sitting at a hardcoded 4 096.


## [0.6.1] — 2026-11-25

### Fixed

- **Settings no longer draws its hints over its controls.** Every explanation
  line in Settings (conversation width, workspace, tools, ask-before) carried a
  negative top margin that pulled it up across the buttons, input or choices
  above it. The hint now sits below the control it belongs to.

## [0.6.0] — 2026-11-25

### Fixed

- **Her tools work again — local models included.** Every tool call died with
  `missing required key callId`: the stream shipped the call id as `call_id`
  while the room reads `callId`, so the id never reached the executor and
  nothing ran. The wire now speaks camelCase end to end, cloud providers too.

### Added

- **`/new` clears the room.** Type it in the composer to stop any running
  stream and start over — the same reset as the command palette's New room.

## [0.5.0] — 2026-11-25

### Changed

- **Her tools are on from the first run.** Web search and page reading, file
  changes and commands used to stay off until switched on in Settings → Chat →
  Tools, which is why she came out with nothing but the clock. They are on
  until you switch them off, and an install that already saved a choice keeps
  it. Commands and file changes still wait for you in the room.
- **Your home folder is the workspace** when Settings names none, so the file
  tools and commands have somewhere to work. The model is told the root on
  every send. Choose another folder in Settings → Chat to change it.
- **All seven built-in skills install themselves** before anyone has chosen
  skills in Settings → Skills, with the capabilities they need. A saved list
  is kept as it is, even an empty one.
- **Web search needs no key.** She reads Bing's results page under the app's
  own name instead of calling Tavily, and the Tavily key field is gone from
  Settings. This is not an offered API: if the page changes or the engine
  refuses, search says so instead of coming back empty, and nothing works
  around a refusal. Searches go out at least a second apart, at most twenty a
  minute.
- **Both platforms build on HAMMER.** Every push to `main` — a merged PR —
  runs the `build` workflow on HAMMER's self-hosted runner: the macOS binary
  natively, the Windows exe cross-compiled there for the first time, and the
  Rust tests with them — all but the two that write to the login Keychain,
  which the runner cannot reach and skips by name. The hosted macOS workflow
  and MAYA's runner workflow are gone.

### Fixed

- **Web tools could not run with no workspace attached.** The room sent every
  tool call without its workspace argument, and Tauri refuses a call that is
  missing a required argument — before the broker ever saw it. The argument
  is optional now.

## [0.4.0] — 2026-11-25

### Added

- **Tools the user switches on** (Settings → Chat → Tools). Every one of them
  stays off until turned on, and the Rust broker reads the switches itself for
  each call, so nothing depends on the webview's good behaviour.
  - **Clock.** She knows the date and the local time — one line rebuilt for
    every send, in the room and in sub-agents. This part is always on.
  - **Web.** `web_search` (Tavily; the key goes into the encrypted key store)
    and `web_fetch`, which reads public http(s) pages only: loopback, private
    and link-local addresses are refused, every redirect hop is checked again,
    and DNS is pinned to the address that passed the check.
  - **Change files.** `workspace_write` and `workspace_edit` inside the
    attached workspace, behind the read tools' path rules — including through
    symlinks and junctions, even towards a file that does not exist yet. An
    edit replaces exactly one match or says why it did not; a write lands
    whole or not at all.
  - **Run commands.** `run_command` — PowerShell on Windows, zsh on macOS —
    from the workspace or a subfolder of it. Commands run in their own
    process group; a time limit (default 60 s, max 5 min) or `Esc` takes the
    whole tree with them. Variables that look like credentials never reach a
    command.
- **Approvals in the room.** By default each command and each file change
  waits as its own block, showing the whole command or the file's before and
  after, with *Allow once / Allow for this session / Deny*. `Esc` is a deny.
  Changeable under "Ask before".
- Tool rounds per send went from 6 to 12.

### Fixed

- **Tool calls never ran.** The broker refused every tool call as
  "cancelled": a stream counted as cancelled once it was no longer
  registered, and a stream unregisters the moment the model's reply ends —
  which is always before the renderer dispatches the call. Only streams the
  user actually cancelled count now.
- **The tool result never got back to the model.** The run was stopped the
  moment the first reply's stream ended, while the tool call was only being
  dispatched — so the follow-up round, where the model reads the result, was
  always cancelled on arrival. The round's own completion now decides.
- **The tool loop never ended on a final answer.** After one tool call,
  further rounds were started until the limit ("Paused after 6 tool rounds"),
  each rebuilding its history from the first message. A round now ends the
  run when it makes no new calls, and each round carries the exchanges before
  it.

### Changed

- The spec's "no network except the provider" gained one exception: the web
  tools, and only while they are switched on.

## [0.3.0] — 2026-11-25

### Added

- **macOS build (Apple Silicon).** BELEN now also ships as a portable bare
  binary — `BELEN`, no `.app` bundle — with the same `data/` layout beside
  it as on Windows. Every push builds it in CI (`macos build` workflow,
  `belen-macos` artifact).
- **Keychain key storage on macOS.** API keys and OAuth tokens are stored
  as generic passwords in the login Keychain (service `dev.belen.desktop`);
  Windows keeps DPAPI. No secrets live in `data/` on either platform.
- **Separate macOS update feed.** macOS installs check a signed
  `latest-macos.json`, so a Windows install can never be handed a macOS
  binary (or vice versa). Releases now publish both platforms.
- **First run on macOS (unsigned build).** Put `BELEN` in a writable folder
  (for example `~/Apps/BELEN/` — not `/Applications`), run `chmod +x
  BELEN`, and for browser downloads `xattr -d com.apple.quarantine BELEN`.
  After an update macOS may ask for Keychain access — choose **Always
  Allow**, or saved keys cannot be read.

## [0.2.2] — 2026-11-24

### Added

- **Read-only workspace tools.** Attach a workspace in Settings → Chat and the
  model can list, read and search its files through a Rust broker (`tool_exec`)
  — path-validated, size-capped, nothing writable. Streamed tool calls are
  assembled by call id, arguments are validated before dispatch, and the loop
  is bounded at six model↔tool rounds per send.
- **Conversation width setting** in Settings → Chat (narrow / default / wide).
- **Jump to latest ↓** button while reading history.

### Fixed

- Streaming stays put and stays intact: a follow-up send or Escape while an
  answer is streaming no longer bleeds the old stream into the new reply (runs
  are generation-guarded and aborted in Rust via `provider_cancel`), and the
  tokens received in the last frame are kept, not dropped.
- Auto-scroll follows streamed text as it grows, not just new blocks; a
  ResizeObserver re-pins after late layout (components, webfonts), and reading
  history freezes the visible window so appends never shift the page.
- Multibyte characters split across network chunks no longer arrive as
  mojibake — SSE lines are decoded only once complete (`drain_lines`).
- Sub-agents now receive the recent conversation, so `/critic` actually
  reviews BELEN's last answer instead of an empty room.
- Worker output and long unbroken text no longer push the transcript into
  horizontal scrolling.

## [0.2.1] — 2026-11-24

### Added

- **Push-to-build pipeline.** Every push to `main` builds the portable exe on
  the Windows machine via a self-hosted runner and stages it for testing.

### Fixed

- The About tab now always shows the running app's version — previously it
  stayed blank until a check succeeded.

## [0.2.0] — 2026-11-24

### Added

- **Self-update, on demand.** Settings → About (also in the `Ctrl+K` palette)
  checks the release feed for a signed manifest, shows the new version and
  notes, and installs after confirmation: the portable exe is hash-verified,
  swapped in place and restarted; `data/` is untouched. Nothing checks or
  downloads unless you click.
- **Release tooling.** `pnpm release init / sign / publish` generates the
  Ed25519 update keypair (private key kept outside the repo), signs the built
  exe into `latest.json`, and uploads both to the GitHub release via `gh`.
- MIT license; repository README with an animated demo of the room.

## [0.1.0] — 2026-11-24

First public release.

### Added

- **The room.** Single continuous typographic surface with block types
  `user`, `assistant`, `text`, `tool`, `artifact`, `worker`, `system`; speaker
  rendered as typography, never bubbles. Virtualised long rooms (blocks beyond
  ~200, `content-visibility: auto`) with no reflow while streaming.
- **BUI protocol (v1).** Declarative, versioned JSON component format — the
  model proposes, BELEN renders. Inline tables (sortable, filterable, pinnable)
  and charts; unknown blocks degrade to text.
- **Fork and pin.** Any assistant block can be forked into a branch or pinned
  as persistent context.
- **Command surface.** `Ctrl+K` summons chrome, `Esc` returns to the room.
- **Provider support.** OpenAI-compatible, Anthropic, Google, Ollama, LM
  Studio; streaming across all of them.
- **Auth.** API-key and OAuth modes; keys encrypted at rest with DPAPI in
  `data/keys/*.dpapi`.
- **Cordis kernel.** Reversible-effect runtime (Context · Fiber · Service) in
  pure TypeScript inside WebView2, with a custom manifest loader for skills and
  plugins (no Node shipped).
- **Built-in skills.** `export-markdown`, `concise`, `table-first`, `cite`,
  `researcher`, `critic`.
- **Performance harness.** `pnpm perf` enforces the budget (cold start ≤ 400 ms,
  warm launch ≤ 120 ms, p99 keystroke ≤ 5 ms, 0 dropped frames, idle working set
  ≤ 120 MB, portable folder ≤ 15 MB) against the real binary; `pnpm summon`
  measures resident summon latency.
- **Portable build.** `scripts/build.ps1 -TauriBuild` produces a no-installer
  portable exe (~10 MB with data beside it).
- **Dev tooling.** Mock OpenAI-compatible provider (`pnpm mock`) and end-to-end
  provider probe (`pnpm probe`); Vitest suite for the kernel, BUI, room store,
  and skills.
