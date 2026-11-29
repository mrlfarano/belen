import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { AtmosphereService } from './service'

describe('AtmosphereService', () => {
  const boot = async () => {
    const root = new Context()
    const changed: Array<{ name: string; label: string }> = []
    root.plugin((ctx) => {
      ctx.on('atmosphere/changed', (payload) => changed.push(payload))
    })
    const fiber = root.plugin(AtmosphereService)
    await fiber.await()
    return { root, service: root.atmosphere, changed, fiber }
  }

  it('applies an atmosphere on two consecutive candidates, not one', async () => {
    const { service, changed } = await boot()
    await service.candidate('night-shift')
    expect(service.currentName()).toBeNull()
    expect(changed).toHaveLength(0)

    await service.candidate('night-shift')
    expect(service.currentName()).toBe('night-shift')
    expect(changed).toEqual([{ name: 'night-shift', label: 'Night shift' }])
  })

  it('flapping candidates never swap — topic strobing re-dresses nothing', async () => {
    const { service, changed } = await boot()
    for (const name of ['storybook', 'night-shift', 'storybook', 'night-shift', 'storybook']) {
      await service.candidate(name)
    }
    expect(service.currentName()).toBeNull()
    expect(changed).toHaveLength(0)
  })

  it('an unknown name breaks the streak and never applies', async () => {
    const { service, changed } = await boot()
    await service.candidate('night-shift')
    await service.candidate('crimson-midnight')
    await service.candidate('night-shift')
    expect(service.currentName()).toBeNull()
    expect(changed).toHaveLength(0)
  })

  it('the base name clears the room and runs exactly one teardown', async () => {
    const { service } = await boot()
    await service.candidate('ledger')
    await service.candidate('ledger')
    expect(service.currentName()).toBe('ledger')
    expect(service.disposalCount()).toBe(0)

    await service.candidate('base')
    await service.candidate('base')
    expect(service.currentName()).toBeNull()
    expect(service.disposalCount()).toBe(1)
  })

  it('swapping runs one teardown per previous mount — never zero, never two', async () => {
    const { service } = await boot()
    await service.candidate('ledger')
    await service.candidate('ledger')
    await service.candidate('night-shift')
    await service.candidate('night-shift')
    expect(service.currentName()).toBe('night-shift')
    expect(service.disposalCount()).toBe(1)
  })

  it('a pinned atmosphere ignores every candidate until unpinned', async () => {
    const { service } = await boot()
    await service.setMode('pinned', 'storybook')
    expect(service.currentName()).toBe('storybook')

    await service.candidate('night-shift')
    await service.candidate('night-shift')
    expect(service.currentName()).toBe('storybook')
  })

  it('off hands the room back to base and ignores candidates; auto resumes', async () => {
    const { service } = await boot()
    await service.candidate('night-shift')
    await service.candidate('night-shift')
    expect(service.currentName()).toBe('night-shift')

    await service.setMode('off')
    expect(service.currentName()).toBeNull()

    await service.candidate('ledger')
    await service.candidate('ledger')
    expect(service.currentName()).toBeNull()

    await service.setMode('auto')
    await service.candidate('ledger')
    // One candidate after resume is still only a streak of one.
    expect(service.currentName()).toBeNull()
    await service.candidate('ledger')
    expect(service.currentName()).toBe('ledger')
  })

  it('a mounted atmosphere survives disposing the service fibre — it owns its own fibre, like a skill', async () => {
    const { service, fiber } = await boot()
    await service.candidate('ledger')
    await service.candidate('ledger')
    const teardowns = service.disposalCount()
    expect(teardowns).toBe(0)

    await fiber.dispose()
    expect(service.disposalCount()).toBe(teardowns)
  })
})
