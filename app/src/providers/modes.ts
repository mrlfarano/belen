import type { ModeSpec, ProviderConfig, ProviderSpec } from './types'
import { ATMOSPHERES } from '../atmosphere/registry'

/**
 * The spec one send rides on: the provider's resolved spec with the mounted
 * atmosphere's mode layered over it. Config overrides the registry default
 * per atmosphere; absent fields keep what the provider already resolved.
 * The mode's `model` is not a spec field — the room takes it from
 * `modeFor(...).model` and passes it where the provider's model goes.
 */
export function applyMode(spec: ProviderSpec, mode: ModeSpec | undefined): ProviderSpec {
  if (!mode) return spec
  return {
    ...spec,
    temperature: mode.temperature ?? spec.temperature,
    maxTokens: mode.maxTokens ?? spec.maxTokens,
    reasoning: mode.reasoning ?? spec.reasoning,
  }
}

/**
 * The mode for the mounted atmosphere on this provider: the config override
 * when the user set one, otherwise the registry default. Unknown names
 * resolve to no mode.
 */
export function modeFor(
  atmosphereName: string | null,
  provider: ProviderConfig | null | undefined,
): ModeSpec | undefined {
  if (!atmosphereName) return undefined
  const override = provider?.modes?.[atmosphereName]
  if (override) return override
  return ATMOSPHERES[atmosphereName]?.mode
}
