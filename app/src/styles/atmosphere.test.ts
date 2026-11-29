import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Atmospheres are paint-only by contract: the swap must never reflow prior
 * blocks (plan 06-atmosphere.md, A1/R3). These tests read the CSS as source
 * — vitest stubs CSS imports, so the files come off disk — and hold both
 * sides of that contract: readable ink in every set × theme, and not a
 * single layout token inside an atmosphere block.
 */

const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

interface TokenSet {
  selector: string
  props: Record<string, string>
}

const blocks = (css: string, filter: (selector: string) => boolean): TokenSet[] => {
  const out: TokenSet[] = []
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim()
    if (!filter(selector)) continue
    const props: Record<string, string> = {}
    for (const decl of match[2].split(';')) {
      const [key, ...rest] = decl.split(':')
      const value = rest.join(':').trim()
      if (key?.trim().startsWith('--') && value) props[key.trim()] = value
    }
    out.push({ selector, props })
  }
  return out
}

/** WCAG 2.x contrast ratio between two #rrggbb colours. */
const contrast = (a: string, b: string): number => {
  const lum = (hex: string): number => {
    const channels = [0, 2, 4].map((i) => {
      const raw = parseInt(hex.slice(1 + i, 3 + i), 16) / 255
      return raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const PAINT_PROPS: Record<string, true> = {
  '--paper': true,
  '--paper-raised': true,
  '--paper-sunken': true,
  '--ink': true,
  '--ink-dim': true,
  '--ink-faint': true,
  '--accent': true,
  '--accent-soft': true,
  '--accent-line': true,
  '--rule': true,
  '--rule-strong': true,
}

const ATMOSPHERES = ['storybook', 'night-shift', 'ledger'] as const

describe('atmosphere token sets', () => {
  const sets: TokenSet[] = [
    ...blocks(read('tokens.css'), (s) => s === ':root' || s === ":root[data-theme='light']"),
    ...blocks(
      read('atmosphere.css'),
      (s) => s.startsWith(':root[data-atmosphere'),
    ),
  ]

  it('every atmosphere defines both a dark and a light variant', () => {
    for (const name of ATMOSPHERES) {
      for (const theme of ['', "[data-theme='light']"]) {
        const selector = `:root[data-atmosphere='${name}']${theme}`
        expect(sets.find((set) => set.selector === selector), selector).toBeDefined()
      }
    }
  })

  it('ink reads on paper in every set × theme (WCAG AA body text)', () => {
    expect(sets.length).toBeGreaterThanOrEqual(8)
    for (const set of sets) {
      const paper = set.props['--paper']
      const ink = set.props['--ink']
      expect(paper, set.selector).toBeDefined()
      expect(ink, set.selector).toBeDefined()
      const ratio = contrast(paper, ink)
      expect(ratio, `${set.selector}: ${paper} on ${ink} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('atmosphere blocks carry paint tokens only — no layout token may sneak in', () => {
    const atmosphereSets = blocks(read('atmosphere.css'), (s) => s.startsWith(':root[data-atmosphere'))
    expect(atmosphereSets).toHaveLength(6)
    for (const set of atmosphereSets) {
      for (const prop of Object.keys(set.props)) {
        expect(PAINT_PROPS[prop] === true, `${set.selector} sets ${prop}`).toBe(true)
      }
    }
  })
})
