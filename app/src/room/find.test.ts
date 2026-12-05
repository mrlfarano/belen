import { describe, expect, it } from 'vitest'
import {
  countLabel,
  findNote,
  FIND_LIMIT,
  parseSnippet,
  SPEAKER,
  stepIndex,
  toMatches,
} from './find'
import type { Block, BlockKind } from './types'

describe('parseSnippet', () => {
  it('is plain text when the index marked nothing', () => {
    expect(parseSnippet('the answer is 42')).toEqual([{ text: 'the answer is 42', match: false }])
  })

  it('marks what the index marked, in order', () => {
    expect(parseSnippet('…the <<trip>> to Lisbon… and <<trips>> again')).toEqual([
      { text: '…the ', match: false },
      { text: 'trip', match: true },
      { text: ' to Lisbon… and ', match: false },
      { text: 'trips', match: true },
      { text: ' again', match: false },
    ])
  })

  it('leaves an unclosed marker as the text it is', () => {
    // A shift operator in pasted code, say.
    expect(parseSnippet('x << y')).toEqual([{ text: 'x << y', match: false }])
  })

  it('reads a snippet that is only the match', () => {
    expect(parseSnippet('<<trip>>')).toEqual([{ text: 'trip', match: true }])
  })
})

describe('toMatches', () => {
  const byId: Record<string, Block> = {
    b1: { id: 'b1', kind: 'user', createdAt: 0 },
    b2: { id: 'b2', kind: 'assistant', createdAt: 0 },
    b3: { id: 'b3', kind: 'worker', createdAt: 0 },
  }

  it('says who spoke, from the block each hit points at', () => {
    const { matches, more } = toMatches(
      [
        { id: 'b1', snippet: '<<trip>>?' },
        { id: 'b3', snippet: 'quokkas' },
      ],
      byId,
    )
    expect(more).toBe(false)
    expect(matches).toEqual([
      {
        id: 'b1',
        speaker: 'You',
        parts: [
          { text: 'trip', match: true },
          { text: '?', match: false },
        ],
      },
      { id: 'b3', speaker: 'Sub-agent', parts: [{ text: 'quokkas', match: false }] },
    ])
  })

  it('drops a hit whose block left the room since the last save', () => {
    const { matches } = toMatches(
      [
        { id: 'gone', snippet: 'x' },
        { id: 'b2', snippet: 'y' },
      ],
      byId,
    )
    expect(matches.map((m) => m.id)).toEqual(['b2'])
  })

  it('shows the limit, and says there is more when the index answers with one extra', () => {
    const rows = Array.from({ length: FIND_LIMIT + 1 }, () => ({ id: 'b2', snippet: '' }))
    const capped = toMatches(rows, byId)
    expect(capped.more).toBe(true)
    expect(capped.matches).toHaveLength(FIND_LIMIT)
    expect(toMatches(rows.slice(1), byId).more).toBe(false)
  })
})

describe('SPEAKER', () => {
  it('names every speaker the room has', () => {
    const kinds: BlockKind[] = ['user', 'assistant', 'text', 'worker', 'system']
    expect(kinds.map((kind) => SPEAKER[kind])).toEqual([
      'You',
      'BELEN',
      'BELEN',
      'Sub-agent',
      'Notice',
    ])
  })
})

describe('stepIndex', () => {
  it('walks forward and back', () => {
    expect(stepIndex(0, 1, 3)).toBe(1)
    expect(stepIndex(2, -1, 3)).toBe(1)
  })

  it('wraps past either end, as a browser’s find does', () => {
    expect(stepIndex(2, 1, 3)).toBe(0)
    expect(stepIndex(0, -1, 3)).toBe(2)
  })

  it('stays on the first with nothing to walk', () => {
    expect(stepIndex(4, 1, 0)).toBe(0)
  })
})

describe('the pane’s wording', () => {
  it('counts the matches, and says when there are more than it shows', () => {
    expect(countLabel(0, false)).toBe('')
    expect(countLabel(1, false)).toBe('1 match')
    expect(countLabel(3, false)).toBe('3 matches')
    expect(countLabel(FIND_LIMIT, true)).toBe('20+ matches')
  })

  it('explains a list that is still being asked for, empty, capped or refused', () => {
    expect(findNote('empty', 0, false, '')).toBe('')
    expect(findNote('busy', 0, false, '')).toBe('Searching…')
    expect(findNote('busy', 2, false, '')).toBe('')
    expect(findNote('idle', 0, false, '')).toBe('No match in this room.')
    expect(findNote('idle', 3, false, '')).toBe('')
    expect(findNote('idle', FIND_LIMIT, true, '')).toBe(
      'First 20 — narrow the query to see the rest.',
    )
    expect(findNote('failed', 0, false, 'disk on fire')).toBe('Search failed: disk on fire')
  })
})
