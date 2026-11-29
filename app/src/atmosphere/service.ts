import { Context, Service, type Fiber } from '@deepseek-ai/cordis'
import { BASE_NAME, isCandidate, resolve } from './registry'

declare module '@deepseek-ai/cordis' {
  interface Context {
    atmosphere: AtmosphereService
  }
  interface Events {
    'atmosphere/changed': (payload: { name: string; label: string }) => void
  }
}

/** Consecutive on-topic candidates required before the room re-dresses. */
const HYSTERESIS = 2

export type AtmosphereMode = 'auto' | 'pinned' | 'off'

/** The element the attribute goes on; null under node tests. */
const rootEl = (): HTMLElement | null =>
  typeof document !== 'undefined' ? document.documentElement : null

/**
 * Applies an atmosphere by flipping one attribute on <html>; the CSS token
 * layer (styles/atmosphere.css) does everything else. The same hysteresis and
 * one-mounted-fibre discipline as the skills loader: the room may suggest
 * wildly, the room re-dresses rarely.
 */
export class AtmosphereService extends Service {
  private fiber: Fiber | null = null
  private current: string | null = null
  private candidateName: string | null = null
  private streak = 0
  private disposals = 0
  private mode: AtmosphereMode = 'auto'

  constructor(ctx: Context) {
    super(ctx, 'atmosphere')
  }

  /** The name currently mounted, or null for the base look. */
  currentName(): string | null {
    return this.current
  }

  /** Test/diagnostic counter: every swap must run exactly one teardown. */
  disposalCount(): number {
    return this.disposals
  }

  /**
   * The room reports every atmosphere suggestion here — live from a
   * streaming fence's first block, and again from the done-time extraction.
   * Two consecutive candidates apply; flapping never does.
   */
  async candidate(name: string): Promise<void> {
    if (this.mode !== 'auto') return
    if (name === this.current || !isCandidate(name)) {
      this.candidateName = null
      this.streak = 0
      return
    }
    if (name === this.candidateName) {
      this.streak += 1
    } else {
      this.candidateName = name
      this.streak = 1
    }
    if (this.streak < HYSTERESIS) return
    this.candidateName = null
    this.streak = 0
    await this.apply(name)
  }

  /**
   * `pinned` applies the given name now and ignores every candidate after.
   * `off` hands the room back to base and ignores candidates. Either way the
   * mount state stays consistent for a later return to `auto`.
   */
  async setMode(mode: AtmosphereMode, pinnedName?: string): Promise<void> {
    this.mode = mode
    if (mode === 'pinned' && pinnedName && resolve(pinnedName)) {
      await this.apply(pinnedName)
      return
    }
    if (mode === 'off') await this.apply(BASE_NAME)
  }

  private async apply(name: string): Promise<void> {
    if (name === this.current) return

    if (name === BASE_NAME) {
      if (this.fiber) {
        const previous = this.fiber
        this.fiber = null
        await previous.dispose()
      }
      this.current = null
      this.ctx.emit('atmosphere/changed', { name: BASE_NAME, label: 'Base' })
      return
    }

    const atmosphere = resolve(name)
    if (!atmosphere) return

    if (this.fiber) {
      const previous = this.fiber
      this.fiber = null
      await previous.dispose()
    }

    const el = rootEl()
    this.fiber = this.ctx.plugin((ctx) => {
      ctx.effect(() => {
        if (el) el.dataset.atmosphere = name
        return () => {
          this.disposals += 1
          if (el) delete el.dataset.atmosphere
        }
      })
    })
    await this.fiber.await()
    this.current = name
    this.ctx.emit('atmosphere/changed', { name, label: atmosphere.label })
  }
}
