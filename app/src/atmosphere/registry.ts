/**
 * The atmosphere registry — the strict boundary between what the model can
 * say and what the room will do. The BUI schema accepts any short string
 * (schema.ts); only names in this table change the room. Adding an
 * atmosphere is a data change here plus a token set in styles/atmosphere.css.
 */

import type { ModeSpec } from '../providers/types'

export interface Atmosphere {
  /** What settings and the room announcement call it. */
  label: string
  /** One sentence for the system prompt while the atmosphere is mounted. */
  tone: string
  /**
   * The mode the send follows while mounted (§3.8): defaults every provider
   * honours as far as its wire can. `model` stays unset — the user's chosen
   * model keeps answering unless they override the mode per provider.
   */
  mode?: ModeSpec
}

export const ATMOSPHERES: Record<string, Atmosphere> = {
  storybook: {
    label: 'Storybook',
    tone: 'a park guide planning the day — warm, concrete, a little playful; offer itinerary-shaped suggestions',
    mode: { reasoning: 'off', temperature: 0.8 },
  },
  'night-shift': {
    label: 'Night shift',
    tone: 'a staff engineer pairing — precise, terse, evidence first',
    mode: { reasoning: 'high', temperature: 0.2 },
  },
  ledger: {
    label: 'Ledger',
    tone: 'an accountant reading the ledger — exact and numerical; prefer tables and figures to prose',
    mode: { reasoning: 'medium', temperature: 0.1 },
  },
}

/** The name that hands the room back to its base look. */
export const BASE_NAME = 'base'

/** Unknown names are a no-op, never an error. */
export function resolve(name: string): Atmosphere | null {
  return ATMOSPHERES[name] ?? null
}

/** A candidate the service may count toward a switch. */
export function isCandidate(name: string): boolean {
  return name === BASE_NAME || resolve(name) !== null
}
