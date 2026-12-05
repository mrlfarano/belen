import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { invoke } from '@tauri-apps/api/core'
import type { Block } from './types'
import {
  countLabel,
  FIND_LIMIT,
  findNote,
  stepIndex,
  toMatches,
  type FindStatus,
  type SearchHit,
} from './find'

/** Keystrokes get this long to settle before the index is asked. */
const DEBOUNCE_MS = 160

type Props = {
  roomId: string
  /** The room's blocks: a hit needs the one it points at. */
  byId: Record<string, Block>
  /** What was typed when the pane was last dismissed; it resumes from there. */
  initialQuery: string
  /** Every query as it is typed, so the room can keep the last one. */
  onQuery: (query: string) => void
  /** Where the current match is — null when there is none. */
  onSelect: (blockId: string | null) => void
  /** The pane changed height; the transcript behind it gives up that room. */
  onResize: () => void
}

/**
 * Find in the room. Asks the room's index a little behind the typing, shows
 * who said what around each match, and walks the transcript to whichever is
 * current. The room owns the keys that open and dismiss it.
 */
export default function FindPanel(props: Props) {
  const [hits, setHits] = createSignal<SearchHit[]>([])
  const [index, setIndex] = createSignal(0)
  const [status, setStatus] = createSignal<FindStatus>('empty')
  const [error, setError] = createSignal('')
  const listId = createUniqueId()
  let root: HTMLElement | undefined
  let input: HTMLInputElement | undefined
  let list: HTMLDivElement | undefined
  let observer: ResizeObserver | undefined
  let timer: number | undefined
  let composing = false
  /** Bumped on every query, so an answer to an older one is dropped. */
  let asked = 0

  const found = createMemo(() => toMatches(hits(), props.byId))
  const count = () => found().matches.length
  /** Step 5 of a list that shrank to 3 is its last match, not none. */
  const active = () => Math.min(index(), Math.max(0, count() - 1))

  const ask = (text: string) => {
    if (timer) window.clearTimeout(timer)
    const seq = ++asked
    const query = text.trim()
    props.onQuery(text)
    if (!query) {
      setHits([])
      setStatus('empty')
      return
    }
    setStatus('busy')
    timer = window.setTimeout(async () => {
      try {
        const rows = await invoke<SearchHit[]>('room_search', {
          query,
          roomId: props.roomId,
          // One more than the pane shows: the extra row says "and more".
          limit: FIND_LIMIT + 1,
        })
        if (seq !== asked) return
        setHits(rows)
        setIndex(0)
        setStatus('idle')
      } catch (e) {
        if (seq !== asked) return
        setHits([])
        setStatus('failed')
        setError(String(e))
      }
    }, DEBOUNCE_MS)
  }

  const onKey = (e: KeyboardEvent) => {
    if (composing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex(stepIndex(active(), 1, count()))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex(stepIndex(active(), -1, count()))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      setIndex(stepIndex(active(), e.shiftKey ? -1 : 1, count()))
    }
  }

  // The current match is where the room points, for as long as the pane is open.
  createEffect(() => {
    props.onSelect(found().matches[active()]?.id ?? null)
  })

  // Keys, not the pointer, moved through the list: keep the current row in view.
  createEffect(() => {
    void count()
    list?.children[active()]?.scrollIntoView({ block: 'nearest' })
  })

  onMount(() => {
    if (input) {
      input.value = props.initialQuery
      input.focus()
    }
    ask(props.initialQuery)
    if (typeof ResizeObserver !== 'undefined' && root) {
      observer = new ResizeObserver(() => props.onResize())
      observer.observe(root)
    }
  })

  onCleanup(() => {
    if (timer) window.clearTimeout(timer)
    observer?.disconnect()
    props.onSelect(null)
  })

  return (
    <section class="find" role="search" aria-label="Find in this room" ref={root}>
      <div class="find-inner">
        <div class="find-row">
          <input
            ref={input}
            class="find-input"
            type="text"
            placeholder="Find in this room…"
            autocomplete="off"
            spellcheck={false}
            role="combobox"
            aria-expanded={count() > 0}
            aria-controls={listId}
            aria-activedescendant={count() > 0 ? `${listId}-${active()}` : undefined}
            onInput={(e) => ask(e.currentTarget.value)}
            onCompositionStart={() => (composing = true)}
            onCompositionEnd={() => (composing = false)}
            onKeyDown={onKey}
          />
          <span class="find-count" aria-live="polite">
            {countLabel(count(), found().more)}
          </span>
        </div>

        <Show when={findNote(status(), count(), found().more, error())} keyed>
          {(text) => <p class="find-note">{text}</p>}
        </Show>

        <div class="find-results" role="listbox" id={listId} aria-label="Matches" ref={list}>
          <For each={found().matches}>
            {(match, i) => (
              <div
                class="find-hit"
                classList={{ active: i() === active() }}
                role="option"
                id={`${listId}-${i()}`}
                aria-selected={i() === active()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setIndex(i())}
              >
                <span class="find-who">{match.speaker}</span>
                <span class="find-snippet">
                  <For each={match.parts}>
                    {(part) => (part.match ? <mark>{part.text}</mark> : part.text)}
                  </For>
                </span>
              </div>
            )}
          </For>
        </div>
      </div>
    </section>
  )
}
