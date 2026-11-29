import { describe, expect, it } from 'vitest'
import { liveSuggestion } from './detect'

const fence = (blocks: string, complete = true) =>
  'Some prose.\n```bui\n{"v":1,"blocks":[' + blocks + ']' + (complete ? '}' : '') + '\n```\n'

describe('liveSuggestion', () => {
  it('returns the name of a leading atmosphere block mid-stream', () => {
    const text = fence(`{"type":"atmosphere","name":"night-shift"},{"type":"text","te`)
    expect(liveSuggestion(text)).toBe('night-shift')
  })

  it('returns null before the atmosphere block is complete', () => {
    const text = fence(`{"type":"atmosphere","nam`)
    expect(liveSuggestion(text)).toBeNull()
  })

  it('ignores an atmosphere block that is not first in the fence', () => {
    const text = fence(`{"type":"text","text":"x"},{"type":"atmosphere","name":"ledger"}`)
    expect(liveSuggestion(text)).toBeNull()
  })

  it('returns null for prose with no fence at all', () => {
    expect(liveSuggestion('Just answering in prose about trip plans.')).toBeNull()
  })

  it('takes the fast path when the marker is absent', () => {
    expect(liveSuggestion('a long answer about anything else'.repeat(200))).toBeNull()
  })
})
