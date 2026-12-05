/**
 * Find in the room — the half Vitest can cover without a DOM: the index's
 * snippet, who spoke, which hits are still places to go, and walking the
 * matches. `FindPanel` draws it; the index itself is the `room_search` command.
 */
import type { Block, BlockKind } from './types'

/** One row from the index: a block, and the words around the match. */
export type SearchHit = { id: string; snippet: string }

/** Matches the pane shows. The index is asked for one more, which is how the
 *  pane tells "exactly this many" from "this many and more". */
export const FIND_LIMIT = 20

export type SnippetPart = { text: string; match: boolean }

/** The index marks the matched terms `<<like this>>`. A marker left open — a
 *  shift operator in pasted code, say — is the text it is. */
export function parseSnippet(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = []
  let rest = snippet
  for (;;) {
    const open = rest.indexOf('<<')
    const close = open < 0 ? -1 : rest.indexOf('>>', open + 2)
    if (close < 0) break
    if (open > 0) parts.push({ text: rest.slice(0, open), match: false })
    if (close > open + 2) parts.push({ text: rest.slice(open + 2, close), match: true })
    rest = rest.slice(close + 2)
  }
  if (rest) parts.push({ text: rest, match: false })
  return parts
}

/** Who said it, the way the room's typography says it. */
export const SPEAKER: Record<BlockKind, string> = {
  user: 'You',
  assistant: 'BELEN',
  text: 'BELEN',
  worker: 'Sub-agent',
  system: 'Notice',
  tool: 'Tool',
  artifact: 'Artifact',
}

export type Match = { id: string; speaker: string; parts: SnippetPart[] }

/** What the pane makes of one answer from the index. */
export function toMatches(
  hits: SearchHit[],
  byId: Record<string, Block>,
): { matches: Match[]; more: boolean } {
  return {
    // A hit whose block left the room since the last save is no place to go.
    matches: hits.slice(0, FIND_LIMIT).flatMap((hit) => {
      const block = byId[hit.id]
      if (!block) return []
      return [{ id: hit.id, speaker: SPEAKER[block.kind], parts: parseSnippet(hit.snippet) }]
    }),
    more: hits.length > FIND_LIMIT,
  }
}

/** The next — or previous — match, wrapping past either end as a browser's
 *  find does. */
export function stepIndex(index: number, delta: 1 | -1, count: number): number {
  if (count === 0) return 0
  return (index + delta + count) % count
}

/** The line beside the input: how many matches there are. */
export function countLabel(count: number, more: boolean): string {
  if (count === 0) return ''
  if (more) return `${FIND_LIMIT}+ matches`
  return count === 1 ? '1 match' : `${count} matches`
}

/** `empty` — nothing typed yet; `busy` — the index is being asked. */
export type FindStatus = 'empty' | 'busy' | 'idle' | 'failed'

/** The line under the results when they need a word: none, too many to show,
 *  or the index refused. */
export function findNote(status: FindStatus, count: number, more: boolean, error: string): string {
  if (status === 'failed') return `Search failed: ${error}`
  if (count > 0) return more ? `First ${FIND_LIMIT} — narrow the query to see the rest.` : ''
  if (status === 'busy') return 'Searching…'
  return status === 'idle' ? 'No match in this room.' : ''
}
