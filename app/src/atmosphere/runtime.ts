import { AtmosphereService } from './service'
// One kernel per app — the shared context lives beside the skills loader
// (skills/runtime.ts), so every service hangs off the same tree.
import { kernel } from '../skills/runtime'

/**
 * The atmosphere service, mounted for the whole app like `skills`. The room
 * reports model suggestions via `candidate`; Settings and the palette drive
 * `setMode`.
 */
export const atmosphere = new AtmosphereService(kernel)
