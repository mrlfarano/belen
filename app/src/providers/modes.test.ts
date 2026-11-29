import { describe, expect, it } from 'vitest'
import { applyMode, modeFor } from './modes'
import type { ModeSpec, ProviderConfig, ProviderSpec } from './types'

const spec = (over: Partial<ProviderSpec> = {}): ProviderSpec => ({
  kind: 'openai',
  baseUrl: 'https://api.example.com/v1',
  ...over,
})

const provider = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'main',
  label: 'Main',
  kind: 'openai',
  baseUrl: 'https://api.example.com/v1',
  model: 'gpt-4o',
  temperature: 0.7,
  maxTokens: 4096,
  ...over,
})

describe('applyMode', () => {
  it('layers reasoning, temperature and max tokens over the spec', () => {
    const next = applyMode(spec(), {
      reasoning: 'high',
      temperature: 0.2,
      maxTokens: 8192,
    })
    expect(next).toMatchObject({ reasoning: 'high', temperature: 0.2, maxTokens: 8192 })
    expect(next.kind).toBe('openai')
  })

  it('keeps the values the provider already resolved where the mode is silent', () => {
    const next = applyMode(spec({ temperature: 0.5 }), { reasoning: 'medium' })
    expect(next.temperature).toBe(0.5)
    expect(next.reasoning).toBe('medium')
    expect(next.maxTokens).toBeUndefined()
  })

  it('returns the spec untouched without a mode', () => {
    const base = spec({ temperature: 0.5 })
    expect(applyMode(base, undefined)).toBe(base)
  })
})

describe('modeFor', () => {
  it('falls back to the registry default per atmosphere', () => {
    expect(modeFor('night-shift', provider())).toMatchObject({ reasoning: 'high' })
    expect(modeFor('storybook', provider())).toMatchObject({
      reasoning: 'off',
      temperature: 0.8,
    })
  })

  it('prefers the provider override for that atmosphere', () => {
    const override: ModeSpec = { model: 'o3', reasoning: 'medium' }
    const mode = modeFor('night-shift', provider({ modes: { 'night-shift': override } }))
    expect(mode).toEqual(override)
  })

  it('resolves to no mode for the base look and unknown names', () => {
    expect(modeFor(null, provider())).toBeUndefined()
    expect(modeFor('base', provider())).toBeUndefined()
    expect(modeFor('crimson-midnight', provider())).toBeUndefined()
  })
})
