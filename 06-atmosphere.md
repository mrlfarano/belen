# BELEN — Atmosphere

Implementation plan · draft for review · 2026-11-29
Scope: the room's feel follows the conversation's topic — surface, ink, background,
artifact emphasis, tone — swapped live as Cordis fibers, with the user always one
click from pinning or stopping it.
Target release: `0.7.0`.

## 1. Summary

The interface "evolves with what the user says" was a discovery-brief requirement
(`00-discovery-brief.md:12`) that shipped only as far as the manual light/dark
toggle. This plan gives the room a third axis: **atmosphere** — a named look
(storybook, night shift, ledger) that the model suggests mid-conversation and the
room applies in real time, built entirely from mechanisms BELEN already has:

- **Signal:** the model emits one small BUI block — `{ type: 'atmosphere',
  name: 'night-shift' }` — as the *first* block of its ```` ```bui ```` fence.
  No classifier service, no extra provider calls, no broker changes.
- **Safety:** Zod already refuses malformed payloads (`parseBui` → null → prose
  fallback, `app/src/bui/schema.ts:115`). Atmosphere names resolve against a
  registry; an unknown name is a no-op, never a crash and never a lost answer.
- **Application:** an `AtmosphereService` (Cordis `Service`, same shape as the
  skills loader, `app/src/skills/service.ts:14`) flips one attribute on
  `<html>`; the CSS token layer does the rest. Every visual dimension is
  already a custom property (`app/src/styles/tokens.css`).
- **Control:** pin this feel, stop adapting, background-only intensity — a
  small `atmosphere` section in `AppConfig` following the `withChatWidth`
  mutator pattern (`app/src/providers/config.ts:23`).
- **Provenance:** blocks are stamped with the atmosphere they were born in
  (`Block.meta`, `app/src/room/types.ts:18`), so a pinned storybook itinerary
  stays storybook inside a night-shift debugging room. The room grows
  sedimentary strata, not one global paint job.

| Milestone | Outcome | Size |
|---|---|---|
| A1 | Four token sets that compose with light/dark | Small |
| A2 | The `atmosphere` BUI block, parsed lenient, mid-stream | Small |
| A3 | The Cordis service: hysteresis, swap, dispose-to-zero | Medium |
| A4 | Room wiring: real-time apply, provenance stamps, tone line | Medium |
| A5 | Controls: pin / stop / intensity, the announcement block | Small |
| A6 | Perf gate, docs, `0.7.0` release | Small |
| A7 | Modes: the model and reasoning effort follow the atmosphere (D6, §3.8) | Medium |

**Six decisions are yours (§4).** The plan assumes the recommended answer for
each; only D2 (theme orthogonality) is expensive to change after A1.

**What this plan rests on.** I read the frontend surface this touches —
`Room.tsx`, `store.ts`, `types.ts`, `prompt.ts`, `bui/schema.ts`,
`bui/extract.ts`, `bui/partial.ts`, `kernel/index.ts`, `skills/service.ts`,
`providers/types.ts`, `providers/config.ts`, `perf/index.ts`,
`styles/tokens.css` — at `8cee44b`, and the discovery brief's state-of-the-art
survey (§4). Nothing is implemented. Items marked *verify* are expectations,
not observations.

## 2. What the room does today

| Fact | Where |
|---|---|
| Theme switching = `document.documentElement.dataset.theme` + `localStorage['belen-theme']`; the light theme overrides surface/ink/accent/rules only | `Room.tsx:165-168`, `tokens.css:51` |
| All visual dimensions are custom properties: surface, ink, accent, rules, type stacks, 1.25 type scale, `--measure: 66ch`, motion durations | `tokens.css:1-49` |
| BUI arrives as one ```` ```bui ```` fence per reply; `extractBui` regexes the fence at stream `done`, `parseBui` validates `{ v: 1, blocks: ≤64 }`, null → prose fallback | `extract.ts:8-19`, `schema.ts:110-123`, `Room.tsx:345` |
| Mid-stream, `parseBuiPartial` surfaces each *complete top-level block* from truncated JSON — this is why a first-block atmosphere hint is real-time without new parsing machinery | `partial.ts:104-126` |
| Blocks are `{ id, kind, text?, createdAt, pinned?, forkOf?, component?, meta? }`; pin/fork are plain fields in the room snapshot saved to SQLite via `room_save` | `types.ts:18-27`, `Room.tsx:145-163` |
| `fork(id)` copies kind/text/component but **not** `meta` — provenance needs a one-line fix there | `store.ts:59-66` |
| The system prompt is an array joined per send: clock, workspace line, capability lines; `SYSTEM` lists the allowed block types | `Room.tsx:269-276`, `Room.tsx:85-92`, `prompt.ts:9,51` |
| Cordis is in the tree already: `KernelService extends Service`, `root.plugin(...)`, and the skills loader registers plugins with `ctx.effect(() => () => { … })` and unloads with `await fiber.dispose()` | `kernel/index.ts:14-28`, `skills/service.ts:81-101` |
| Config is immutable-copy mutators (`withChatWidth`) round-tripped through `config_get`/`config_set` | `config.ts:23`, `client.ts:42-50` |
| Perf counts dropped frames (>1.5× median frame) via `frameMonitor`, and `streamProbe` drives 2 000 tokens through the frame-batched sink; budgets live in one `BUDGET` table with pass/fail | `perf/index.ts:39-42,115,180` |
| The stream request body carries `model`, a **hardcoded** `max_tokens` (Anthropic path: 4096), messages, tools — `temperature` appears nowhere in `provider.rs`, though the settings form collects it per provider. The config field is dead at the wire | `provider.rs:845-865`, `types.ts:71-72` |

## 3. The design

### 3.1 The signal — one block, first in the fence

`BuiBlockSchema` gains a ninth member:

```ts
const AtmosphereBlock = z.object({
  type: z.literal('atmosphere'),
  name: z.string().max(24),
})
```

Deliberately lenient: the name is a plain string at the schema layer and is
resolved strictly at the registry (§3.2). A future provider inventing
`name: 'crimson-midnight'` must not fail the whole payload — that would break
the "malformed payload never crashes" contract from the other direction.
Unknown name → the block is dropped at apply time and the room keeps its
current atmosphere; the rest of the reply renders as it already does.

Convention, enforced by prompt instruction (§3.5): the atmosphere block is the
*first* block of the fence, emitted as soon as the topic shift is clear, before
any other block. The model only ever *suggests*; it can also emit
`{ type: 'atmosphere', name: 'base' }` to hand the room back.

### 3.2 The registry

`app/src/atmosphere/registry.ts`:

```ts
export interface Atmosphere {
  label: string            // "Night shift" — for settings and the toast
  tone: string             // one sentence for the system prompt (§3.5)
  swaps: 'background' | 'full'
}
export const ATMOSPHERES: Record<string, Atmosphere> = {
  'storybook':  { … }, 'night-shift': { … }, 'ledger': { … },
}
export function resolve(name: string): Atmosphere | null
```

`resolve` is the strict boundary: anything not in the table returns null and
nothing happens. The registry is also the policy home for §3.7.

### 3.3 The service — a Cordis fiber

`app/src/atmosphere/service.ts`, mirroring the skills loader's idiom:

- `AtmosphereService extends Service` (`super(ctx, 'atmosphere')`), registered
  once beside the kernel boot.
- `candidate(name)` — called by the room on every atmosphere block, live or at
  `done`. Switching requires **hysteresis: the same name on ≥ 2 consecutive
  candidates** (two replies in a row on-topic), then `apply(name)`.
- `apply(name)` — inside `ctx.effect(() => () => { … })` semantics: set
  `document.documentElement.dataset.atmosphere = name`, insert the background
  layer, register the change; the returned cleanup removes the attribute and
  the layer. Applying a new name disposes the previous fiber first, so exactly
  one atmosphere fiber is ever mounted — the same invariant the skills loader
  keeps with its fiber map (`skills/service.ts:81-101`).
- `stop()` — sets config mode `off` and disposes the fiber. `pin(name)` —
  mode `pinned`: candidates are ignored until `unpin()`.
- Emits `atmosphere/changed` on the context so the room can announce it (A5).

Crossfade rule: the background layer animates opacity over `--dur-slow`
(320 ms) — a compositor-friendly opacity animation, no layout work. Token
changes recalculate style; only `--measure`/`--step-*` changes reflow, and
those are gated to `intensity: full` (§6, risk R3).

### 3.4 Real-time and provenance

- **Mid-stream apply:** `BuiStreamView` already renders partial blocks as they
  complete (`partial.ts:104-126`). It gains one callback — on the first
  complete block of type `atmosphere`, call `service.candidate(name)`. The
  room's `done`-time `extractBui` path (`Room.tsx:345`) calls the same
  `candidate`, covering replies whose fence never parses partially.
- **Provenance:** while atmosphere `A` is mounted, every appended user and
  assistant block is stamped `meta.atmosphere = A` (`types.ts:18` — `meta` is
  already `Record<string,string>` and already persists through `room_save`).
  `store.ts` `fork()` gains the one-line `meta` copy it currently drops.
- **Blocks keep their stratum:** `BlockView` renders the stamp as
  `data-b-atmosphere`; CSS scopes pinned blocks to their birth atmosphere's
  accent rule, so a pinned storybook table stays storybook after the room
  moves to night shift. Full per-block restyling is explicitly *out of scope*
  for `0.7.0` — the stamp is stored from day one so it can be styled later
  without a migration.

### 3.5 The prompt

Two changes beside the existing lines (array joined at `Room.tsx:269-276`):

1. `SYSTEM` (`Room.tsx:85-92`) — `atmosphere` joins the allowed block types,
   with the convention: *"When the conversation's topic clearly shifts to one
   of: storybook (trip and event planning), night-shift (programming and
   tools), ledger (money and numbers) — open your bui fence with an
   atmosphere block. Never emit one in sensitive conversations (grief, health
   bad news, legal trouble): leave the room as it is."*
2. `atmosphereLine(active)` beside `workspaceLine` (`prompt.ts:51`) — one
   sentence while an atmosphere is mounted, so tone survives across turns:
   *"The room is dressed for {label}. Keep tone and suggestions in that
   register."*

### 3.6 Config and controls

`AppConfig` gains `atmosphere?: { mode: 'auto' | 'pinned' | 'off'; pinned?:
string; intensity: 'background' | 'full' }` with a `withAtmosphere(config,
patch)` mutator beside `withChatWidth` (`config.ts:23`). Settings → CHAT gets
an **Atmosphere** section in the tools/width idiom: mode radio, intensity
radio, nothing else. The room announcement is a `system` block — the kind the
export notice already uses — reading *"Atmosphere: night shift — topic:
programming · Pin this feel"*, where the chip sets `mode: 'pinned'`. When
`mode: 'off'`, candidates are counted but never applied, so re-enabling is
instant.

### 3.7 When not to adapt

Ships in v1, not later. The do-not-adapt instruction lives in the `SYSTEM`
line (§3.5); the registry carries no sensitive entries to inherit; and the
user's stop switch is always visible. The wrong background in a grief
conversation is unrecoverable — the feature must be able to do nothing.

### 3.8 Modes — the brain follows the feel

An atmosphere that only re-dresses the room wastes half its leverage. The
model that answers should also follow: trip planning wants a fast, cheap,
loose model; debugging wants the strongest reasoner at low temperature. The
shape to steal is omp's: named **roles** bound to model + per-message
thinking effort + fallback chains, so subsystems ask for a role, never a
model id. BELEN's version:

- `ProviderConfig.modes?: Record<string, ModeSpec>` with
  `ModeSpec = { model?: string; reasoning?: 'off' | 'low' | 'medium' |
  'high'; temperature?: number; maxTokens?: number }` — *within the
  configured provider*: a mode picks another model from the same `/models`
  list on the same `baseUrl`, never another provider, never a key the user
  has not saved. No cross-provider billing surprises.
- `Atmosphere.mode?: string` in the registry (§3.2) — `storybook` → a fast
  cheap model at low effort, `night-shift` → the strongest reasoner, `ledger`
  → precise and literal. `base` carries no mode: today's behaviour.
- The send path resolves `atmosphere → mode → request`: `spec.model`
  overridden by `mode.model` when present, `temperature` forwarded from the
  mode (falling back to the provider's saved value), and the reasoning knob
  mapped per wire: OpenAI `reasoning_effort`, Anthropic
  `thinking: { type: 'enabled', budget_tokens }` (with `max_tokens` raised
  above the budget — the current hardcoded 4096 becomes mode-aware), Google
  `generationConfig.thinkingConfig`. Ollama and LM Studio carry none of
  these: the mode **degrades silently** to model/temperature/tone — the same
  "never promise what the broker would refuse" rule as `toolPrompt`
  (`prompt.ts:9`).
- In-flight streams finish on the mode they started with; the next send
  picks up the new one. One fibre, one stream, no mid-flight surgery.
- The broker finally forwards `temperature`/`max_tokens` from config —
  fixing the dead settings fields (§2) is on this path, not scope creep.

The announcement block (§3.6) says what changed: *"Atmosphere: night shift —
topic: programming · model now `o3` · Pin this feel"* — a mode switch is
visible, never silent.

## 4. Decisions

| # | Decision | Options | Recommended |
|---|---|---|---|
| D1 | How the topic is sensed | Model emits the block (zero cost, rides existing T15/T17 guarantees) · separate classifier call per turn (extra latency + provider cost, works when the model forgets) | **Model emits it.** Forgetting to adapt is a harmless no-op; a wrong classifier is not |
| D2 | Theme orthogonality | Each atmosphere defines both light and dark variants, and wins over the theme toggle's surface/ink · atmospheres only tint dark | **Atmosphere wins, both variants.** Six CSS blocks (3 × 2) in A1; expensive to retrofit after ships |
| D3 | When a swap may apply | Mid-stream, when the block completes · only between replies | **Mid-stream.** The partial parser already surfaces it (`partial.ts:104-126`); a background crossfade mid-stream is paint-only |
| D4 | Default state | Auto on from first run, one click to stop · opt-in | **Auto on.** Same philosophy as 0.5.0's "her tools are on from the first run"; a feature nobody sees is a feature that costs maintenance for nothing |
| D5 | v1 set | `storybook`, `night-shift`, `ledger` · plus `kitchen` and a CJK-aware `vertical` now | **Three + base.** Three proves the loop with named, reviewable looks; more sets are data, added without code |
| D6 | Modes (§3.8) ship with atmospheres in `0.7.0` · or defer to `0.8.0` | **Ship together.** The broker work (forward temperature, mode-aware `max_tokens`) is required plumbing either way — the dead settings fields (§2) get fixed by the same slice. Modes stay same-provider only, and `base` = today's behaviour, so nothing changes for users who never leave auto |

## 5. Milestones and verification

Work lands on `main` (no branch split — the loop is one PR-sized change per
milestone). A/N ids are the plan's.

| ID | Task | Files | Verification |
|---|---|---|---|
| A1 | Four token sets: `[data-atmosphere='…']` overrides for surface/ink/accent/rules, both themes; `body::before` background layer per set; `intensity: background` uses surface tokens only | `tokens.css`, new `atmosphere.css` | Every set × both themes renders in the room; contrast of `--ink` on `--paper` ≥ 4.5:1 computed from the CSS values (small node check); swapping sets changes no `offsetHeight` of the room body (paint-only proof at L1) |
| A2 | `AtmosphereBlock` in `BuiBlockSchema`; registry `resolve()`; block drops silently when unknown | `bui/schema.ts`, `atmosphere/registry.ts` | Vitest: valid block parses; unknown name parses (schema lenient) and `resolve` returns null; malformed block inside a payload still fails *that block*, prose fallback intact — the existing schema test file grows these three cases |
| A3 | `AtmosphereService`: candidate + hysteresis (≥ 2), apply/dispose via `ctx.effect`, exactly-one-fiber invariant, `atmosphere/changed` event | `atmosphere/service.ts` | Vitest: two consecutive candidates switch once; A→B→A flapping never swaps; dispose leaves zero listeners and restores the attribute (mirrors `kernel.test.ts:45`'s event pattern) |
| A4 | Room wiring: `BuiStreamView` first-block callback and `done`-path `candidate`; provenance stamps on append; `fork()` copies `meta`; `atmosphereLine()` in the system array; `SYSTEM` instruction + allowed types | `Room.tsx`, `BuiStreamView.tsx`, `store.ts`, `prompt.ts` | Vitest: streaming a fence whose first block is `atmosphere` flips the attribute before `done`; stamps land on user and assistant blocks; fork preserves the stamp; prompt contains the tone line only while mounted |
| A5 | Controls: `withAtmosphere` mutator, CHAT section, announcement system block with pin chip, `stop()` | `providers/types.ts`, `config.ts`, `Settings.tsx`, `Room.tsx` | Vitest on the mutator (same shape as the width tests); manual pass: pin → flapping candidates no longer swap; stop → attribute gone; re-enable → next candidate applies |
| A6 | `atmosphereProbe` in the perf harness: 4 swaps during a 2 000-token stream, `swapDroppedFrames` budget row (0); README + CHANGELOG; bump `0.7.0` in the four manifests; release both platforms via `/build` | `perf/index.ts`, docs, version manifests | `pnpm --dir app perf` green with swaps interleaved — gates untouched, none moved; a red gate is a finding, not a recalibration |
| A7 | Modes (§3.8, D6): `ModeSpec` in config, per-wire reasoning mapping in the broker, mode-aware model/temperature/`max_tokens`, silent degradation table per provider kind, announcement text | `providers/types.ts`, `provider.rs`, `Room.tsx` send path, `atmosphere/registry.ts` | Rust unit tests: request body per family carries `reasoning_effort` / `thinking.budget_tokens` + raised `max_tokens` / `thinkingConfig` exactly when the mode asks and the wire supports it, and degrades to temperature-only on Ollama; vitest on mode resolution (same-provider guard, unknown mode → base); manual: mode switch announced, in-flight stream unaffected |

**Done when:** a conversation that drifts from trip planning into debugging
re-dresses the room by the second reply, a pinned itinerary keeps its accent,
`Esc`–`⌘K` shows a working "stop adapting", and the perf report shows the new
row green beside the untouched old ones.

## 6. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **The model doesn't emit the block** — adaptation silently never happens on some providers | *Verify* during A4 on all three configured providers; the `SYSTEM` instruction names the trigger topics; a miss is a no-op, never an error. If emission proves unreliable, D1's classifier is the escalation, kept out of v1 |
| R2 | **Strobing** — topics alternate, the room re-dresses every reply | Hysteresis ≥ 2 consecutive candidates + per-reply evaluation only. The A3 test pins the flapping case |
| R3 | **`intensity: full` reflows the room** — `--measure`/`--step-*` changes relayout every block; a 200-block room could drop a frame | L1 (`background`) swaps touch only paint properties and must pass the 0-dropped-frames gate; `full` additionally re-runs the swap probe on the 500-block `probe-big` room (`probe.ts:261`) — if it can't hold the gate, `full` swaps are deferred to idle (stream not active) rather than the gate being moved |
| R4 | **Kitsch** — "trip to Disney World" reads as clip-art, not BELEN | Atmospheres are BELEN's own typesetting tinted per topic (A1 values are ink/paper/accent and one restrained gradient) — never imported artwork, never emoji walls |
| R5 | **Creep factor** — the room changes and the user doesn't know why | Every swap announces the system block with the topic name; Settings → CHAT has Off; the announcement is the first thing A5 ships, not an afterthought |
| R6 | **A11y** — motion and contrast | Crossfade is opacity-only and killed under `prefers-reduced-motion`; A1's contrast check runs per set × theme; `forced-colors` mode falls back to base |
| R7 | **Cost drift** — an atmosphere silently re-routing to a bigger model spends more per token exactly when the user is relaxed and chatting | Modes switch only within the configured provider's saved model list, never to another provider or key; the announcement names the model every time; Settings shows the mode table next to the provider so the mapping is inspectable, and `base` (no mode) remains what every non-atmosphere conversation uses |

## 7. Release

Minor bump, feature gate-free (D4 auto-on): `0.7.0` in
`app/package.json`, `app/src-tauri/tauri.conf.json`,
`app/src-tauri/Cargo.toml` + lock entry, CHANGELOG under
`## [0.7.0]`, both platforms through `/build` — Windows first, macOS adds.

---

### Appendix A — the four sets, sketched

Values are direction, not final — A1's job is to land them as reviewable CSS.

| Token | base (today) | storybook | night-shift | ledger |
|---|---|---|---|---|
| `--paper` | `#0a0a0b` | warm cream `#f7f0e3` / `#efe6d3` | near-black blue `#07090d` | ledger grey-green `#0d0f0e` / pale `#eef0ea` |
| `--ink` | `#f2efe9` | dark walnut `#3a2f23` | cool white `#e8ecf2` | black `#141613` / deep green-black |
| `--accent` | brass `#c8a26a` | park-map green `#4a7c59` | terminal cyan `#5fb3a1` | double-entry red `#a03c2e` |
| background | none | faint 6 pt map-grid | scanline-free deep gradient | column-rule watermark |
| `--measure` | `66ch` | `62ch` | `72ch` | `58ch`, two-column artifact tables |
| type emphasis | serif speaker | rounded display on titles | mono on labels | tabular numerals everywhere |
| tone line | — | "a park guide planning the day" | "a staff engineer pairing" | "an accountant reading the ledger" |

### Appendix B — what this plan rests on

Read at `8cee44b`–`04e0f26` (2026-11-29): `Room.tsx`, `store.ts`, `types.ts`,
`prompt.ts`, `bui/schema.ts`, `bui/extract.ts`, `bui/partial.ts`,
`bui/Renderer.tsx` (mount path), `BuiStreamView.tsx`, `kernel/index.ts`,
`kernel.test.ts`, `skills/service.ts`, `providers/types.ts`,
`providers/config.ts`, `providers/client.ts`, `perf/index.ts`,
`providers/probe.ts`, `styles/tokens.css`, `styles/room.css`,
`00-discovery-brief.md` §4, `01-spec.md` §6, and — for §3.8 — the broker's
wire layer `provider.rs` (stream request bodies, where `temperature` is
never sent and `max_tokens` is hardcoded). Nothing has been implemented;
no browser has rendered an atmosphere. Items marked *verify* are
expectations from reading, not observations.
