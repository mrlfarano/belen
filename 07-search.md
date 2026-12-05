# BELEN — Find in the room

Implementation plan · 2026-12-04
Scope: `Ctrl+F` / `⌘F` finds what was said in the room — a pane over the
transcript that answers as you type, steps through the matches, and lands the
reader on the block.
Target release: `0.8.0`.

## 1. Summary

The room has kept a full-text index since T23 (`blocks_fts`, FTS5, 2.9–4.5 ms
on 10 000 blocks) and nothing in the app has ever asked it a question: the
only caller of `room_search` is the probe (`app/src/providers/probe.ts:248`,
`:283`), and the N1 checklist marks the search row *"N/A — the app has no room
search on any platform"*. This plan turns the idle index into the one thing a
long room lacks: a way back to what was said.

- **Surface:** a find pane between the masthead and the transcript — in the
  layout, not over it. The transcript shrinks to make room, so a match is
  never hidden behind the pane, and the reader keeps the context around it.
- **Signal:** the existing Tauri command, made honest for a caller that shows
  its rows: scoped to one room in SQL, prefix-matching, with a caller-chosen
  limit. No classifier, no extra provider call, no new dependency.
- **Jump:** the hit is where the reader lands, never where the window starts:
  the reading window opens two blocks above it — the room's existing scroll
  model (`scroll-model.ts:42-55`), no new scroll machinery — and the block
  settles just below the top of the transcript with that much context above.
  Older blocks load as they do on any scroll up.
- **Safety:** a query that errors, a room that is empty, a hit whose block is
  gone: each ends in a line of text in the pane. Nothing blocks the room.

Two things this plan does **not** do, because the pitch for it assumed a
BELEN that does not exist:

| The pitch said | The code says | So |
|---|---|---|
| search across rooms | `README.md:11` — *"One room, not a chat client."* `store.clear()` empties `room-1` in place (`store.ts:80-86`); nothing ever loads a second one | There is nothing to search across. The scope that matters is the opposite one: rows from **other** rooms (the probe's `probe-room`, `probe-big`) must not leak *into* the room's results |
| each hit shows its room and date | `createdAt` is `performance.now()` (`store.ts:21`) — milliseconds since the page loaded, not a time of day; after a restart it means nothing | A hit shows who spoke and the words around the match. A real timestamp is a data-model change with a migration, and its own plan |

## 2. What the room does today

| Fact | Where |
|---|---|
| `room_search(query)` searches **every** room's rows, whole tokens only, and returns at most 20 `{ id, snippet }` | `lib.rs:257-260`, `db.rs:132-161` |
| Block ids are `b1, b2, …` per room and collide across rooms; the index is keyed `(room_id, id)` since schema v2 | `db.rs:36-50`, `02-tasks.md` auth section |
| `save_room` deletes the room's rows and re-inserts them in `order`, so rowid order **is** document order | `db.rs:64-111` |
| Only `text` is indexed. A sub-agent's answer sits in `meta.output` and its `text` is just the skill's name; a tool block's preview is `meta.output` too | `db.rs:98-108`, `store.ts:52-53` |
| The room saves 500 ms after a change; `--perf` runs never save | `Room.tsx:164-171` |
| The transcript renders a window: following — the newest `visibleCount` blocks; reading history — everything from a frozen `anchor` down, older blocks loading 120 at a time near the top | `scroll-model.ts:42-63`, `Room.tsx:745-770` |
| `Esc` is global: it stops the stream when no overlay is open | `Room.tsx:195-204` |
| The palette is the command surface (`⌘K` / `Ctrl+K`), a modal list in `.palette-panel` | `CommandPalette.tsx:15-26`, `room.css:498-569` |
| `BlockView` is one `<article class="block">` per block with no id on it | `BlockView.tsx:21-31` |

## 3. The design

### 3.1 The index — `room_search(query, roomId, limit)`

- **Scoped.** `WHERE blocks_fts MATCH ?1 AND room_id = ?2`. The filter rides
  the same FTS scan (plan: `SCAN blocks_fts VIRTUAL TABLE INDEX …:M3`, no
  sort, 0.34 ms for 21 rows out of 20 000) so the limit is applied to the
  room's own rows — a stale row from another room can no longer use up the
  budget.
- **Prefix.** Each whitespace-separated term is a quoted phrase with a `*`:
  `trip` finds `trip`, `trips`, `triplicate`. Find-as-you-type otherwise
  flickers between results and "no match" on every incomplete word.
- **Ordered.** `ORDER BY rowid` — consumed by the virtual table, so it costs
  nothing and document order stops being an accident.
- **Limit is the caller's.** The pane asks for one row more than it shows;
  the extra row is how it tells "exactly 20" from "20 and more" without a
  second field in the payload.
- **A sub-agent's answer is indexed, its label is not.** For `worker` blocks
  the index holds `meta.output` alone — the block's own `text` is the skill's
  name, and a row reading *"Sub-agent — researcher the researcher found…"*
  says the same thing twice. Tool previews and component payloads are not
  indexed either: they are someone else's words (a file, a shell), and a
  match there would send the reader to a `<details>`, not to something BELEN
  said.
- **Seams for tests.** `open_at(path)` and `*_in(&Connection, …)` beside the
  public functions, so a unit test gets a private database instead of racing
  other tests through `BELEN_DATA_DIR`.

### 3.2 The pane — `FindPanel.tsx`, in the layout

```
┌ BELEN ────────────────────────────── model · Chat · Settings ┐
├──────────────────────────────────────────────────────────────┤
│ Find in this room…                               3 matches  │  ← input row
│ YOU        …the <<database>> world…                          │  ← listbox
│ BELEN      the answer is 42…                                 │
├──────────────────────────────────────────────────────────────┤
│ transcript · the hit tinted, centred                         │
└ composer ────────────────────────────────────────────────────┘
```

A grid row (`.room.finding { grid-template-rows: auto auto 1fr auto }`),
not a fixed overlay: no offset to keep in step with the masthead, and no
match can land under the pane. While the room is following a stream the pane's
`ResizeObserver` re-pins the bottom each time the pane changes height, so the
newest tokens are never cut off.

- **Debounce 160 ms**, and every request carries a sequence number — an answer
  that arrives after a newer query was typed is dropped.
- **Keyboard:** `↓` / `Enter` next, `↑` / `Shift+Enter` previous, wrapping
  like a browser's find; `Esc` closes from anywhere and returns focus to the
  composer. Arrow keys and Enter are ignored during an IME composition, the
  same guard the composer uses.
- **Mouse:** a row is clicked without taking focus from the input.
- **ARIA:** `role="search"`, a combobox input with `aria-activedescendant`,
  the rows a `listbox` of `option`s; the count is a polite live region.
- **Rows:** who spoke (`You`, `BELEN`, `Sub-agent`, `Notice`) in the palette's
  mono caps, then the snippet with the matched terms in the accent — the
  index marks them `<<…>>`, split into parts and rendered as `<mark>`, never
  as HTML.
- **The query survives.** Dismissing the pane keeps its text in the room;
  `⌘F` again resumes where it left off.

### 3.3 The jump

`jumpToBlock(id)` in `Room.tsx`:

1. `setFollowing(false)`, `setAnchor(index - 2)` (never below 0) — the window
   opens two blocks above the hit. Nothing in `scroll-model.ts` changes.
2. `setHitId(id)` — `BlockView` tints the block (`hit` class) for as long as
   the pane is open and this is its current match.
3. Next microtask (after Solid's render flush — the idiom `resetScroll` and
   the prepend compensation already rely on), the scroller is set so the hit
   sits `JUMP_LEAD` (96 px) below the top of the transcript; then once more
   after the next frame's layout.

Why not at the very top, and why two passes: blocks the scroller keeps out of
view (`content-visibility: auto`) are only *estimated* until they are laid
out. A window starting at the hit leaves `scrollTop` in the first 48 px,
which is where `onScroll` asks for older blocks; 120 of them arrive at their
estimated heights, the compensation is computed from those, and the real
layout then moves the hit under the pane's edge — seen live, twice. Two
blocks of context and a 96 px lead keep the arrival clear of that zone, and
because those two blocks are on screen once the scroll lands, the second pass
measures their real height.

Near the end of the room the scroller clamps at the bottom and `onScroll`
turns following back on — the hit is still on screen. Near the start the
anchor is 0, so there is nothing older to ask for.

### 3.4 Keys and layers

| Key | Today | After |
|---|---|---|
| `⌘F` / `Ctrl+F` | browser default (none in a webview) | opens the pane; closes the palette first; ignored while Settings is open |
| `Esc` | stops the stream when no overlay is open | closes the pane first; otherwise as today |
| `⌘K` | toggles the palette | also closes the pane, so the two chrome layers never stack |
| Palette | — | gains **Find in this room** (`find`) |

One layer per `Esc`: with Settings open above the pane, `Esc` is Settings' to
handle, and the window handler leaves both alone.

## 4. Decisions

| # | Decision | Options | Recommended |
|---|---|---|---|
| D1 | Where the pane lives | A layout row that shrinks the transcript · a fixed overlay with a reserved inset · the palette as a modal | **Layout row.** The overlay needs an inset kept in step with a pane whose height changes; the modal hides the transcript exactly when the reader needs to see it |
| D2 | Stepping | `↓`/`↑` select and jump · select in the list, `Enter` to go | **Select and jump.** Two steps for one visit is a modal's answer; a find pane's is the reader's |
| D3 | Query semantics | Whole tokens (today) · token prefixes · trigram substrings | **Prefixes.** Trigrams would break one- and two-letter Latin queries and need a re-index of every database |
| D4 | What is indexed | `text` only · `text` + sub-agent output · everything shown | **`text` + sub-agent output.** Tool previews are other people's words; component payloads (table cells) are a later, separate slice |
| D5 | When results update | On `Enter` · as you type | **As you type**, 160 ms behind. A find box that waits for `Enter` is a query form |

## 5. Milestones and verification

Work lands on `main` as one change plus the release. F ids are the plan's.

| ID | Task | Files | Verification |
|---|---|---|---|
| F1 | The index: scoped, prefix, ordered, caller's limit; sub-agent output indexed; seams | `db.rs`, `lib.rs` | Rust unit tests on a private database: a room's search never returns another room's rows (same block ids in both); document order with the limit honoured and the extra row returned; a sub-agent's answer is found, a tool preview is not |
| F2 | Pure logic: snippet parts, speaker labels, joining hits with the room, the cap, wrap-around stepping | `room/find.ts` | Vitest |
| F3 | The pane: debounce, stale answers dropped, keyboard model, IME guard, ARIA | `room/FindPanel.tsx`, `room.css` | Typecheck; driven live in the real binary |
| F4 | Room wiring: `⌘F`, the `Esc` rule, jump + tint, focus back to the composer, palette command, `data-b-id` | `Room.tsx`, `BlockView.tsx`, `CommandPalette.tsx`, `Composer.tsx` | Driven live: a word from an old reply tints and centres its block; `↓` walks the matches; `Esc` leaves focus in the composer; a stream in flight survives both |
| F5 | Probe row (scoped search in the real binary), README, CHANGELOG, bump `0.8.0` | `probe.ts`, `probe.mjs`, docs, the four version files | `pnpm probe` PASS with the new row; `typecheck` and `test` green; HAMMER build green |

**Done when:** `⌘F` and a word from an old reply tint that block and settle
it just below the top of the transcript, `↓` walks the matches in the order
they were said, `Esc` returns to the composer with the reader left on the
match, and rows from another room never appear in the pane.

## 6. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | **The pane moves the transcript.** It shrinks the scroller twice — open and each time the result list changes height | The scroller is top-anchored, so what the reader sees stays put; following re-pins on every pane resize; the height only changes while the reader types, i.e. while they are looking at the pane |
| R2 | **The index lags the room by one save** — up to 500 ms, and never in `--perf` runs | A hit whose block is gone is dropped; a block not yet saved is simply not found yet. Acceptable for a room that saves on every pause |
| R3 | **`content-visibility: auto` blocks above the jump** are only estimated until they lay out, so a landing computed from them is wrong by their real height | Two blocks of context — both on screen once the scroll lands — and a second pass after the frame's layout (§3.3). Verified live: the hit settles 96 px down at the top, the middle and the end of a 203-block room |
| R4 | **CJK.** `unicode61` makes each run of ideographs one token, so Chinese and Japanese match contiguous runs, not substrings | Unchanged from the index's behaviour today; a trigram index is the escalation, and it costs the Latin short queries (D3) |
| R5 | **`Esc` in the palette stops the stream.** The palette closes itself in its own key handler before the window handler runs, which then sees no overlay and stops the stream | Confirmed live on the 0.8.0 dev build (a reply saved at 415 of its 418 characters) and fixed in 0.9.1: the window handler runs in the capture phase, leaves `Esc` to the open layer, and claims it — an unclaimed `Esc` comes back from WebKit as keydown after keydown. The evidence is in `02-tasks.md` |
