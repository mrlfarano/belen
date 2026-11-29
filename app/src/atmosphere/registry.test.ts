import { describe, expect, it } from 'vitest'
import { ATMOSPHERES, BASE_NAME, isCandidate, resolve } from './registry'

describe('atmosphere registry', () => {
  it('resolves every built-in atmosphere', () => {
    for (const [name, atmosphere] of Object.entries(ATMOSPHERES)) {
      expect(resolve(name), name).toBe(atmosphere)
      expect(atmosphere.label.length).toBeGreaterThan(0)
      expect(atmosphere.tone.length).toBeGreaterThan(0)
    }
  })

  it('returns null for names the room does not know — a no-op, never an error', () => {
    expect(resolve('crimson-midnight')).toBeNull()
    expect(resolve('')).toBeNull()
  })

  it('treats the base name as a candidate even though it has no entry', () => {
    expect(resolve(BASE_NAME)).toBeNull()
    expect(isCandidate(BASE_NAME)).toBe(true)
  })

  it('every registered name is a candidate; junk is not', () => {
    for (const name of Object.keys(ATMOSPHERES)) expect(isCandidate(name)).toBe(true)
    expect(isCandidate('junk')).toBe(false)
  })

  it('carries no sensitive-topic entries — the room does not dress grief', () => {
    const names = Object.keys(ATMOSPHERES).join(' ')
    for (const word of ['grief', 'medical', 'legal', 'clinic']) {
      expect(names).not.toContain(word)
    }
  })
})
