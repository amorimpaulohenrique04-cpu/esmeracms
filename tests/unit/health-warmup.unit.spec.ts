import { describe, expect, it } from 'vitest'

import { createWarmup } from '@/server/health/warmup'

describe('aquecimento antes de receber visitas', () => {
  it('fica pronto depois da primeira carga e não repete o trabalho', async () => {
    let loads = 0
    const ready = createWarmup(async () => { loads += 1; return true })
    expect([await ready(), await ready(), await ready()]).toEqual([true, true, true])
    expect(loads).toBe(1)
  })

  it('checagens simultâneas dividem a mesma carga', async () => {
    let loads = 0
    const ready = createWarmup(async () => { loads += 1; return true })
    await Promise.all([ready(), ready()])
    expect(loads).toBe(1)
  })

  it('falha na carga mantém fora do ar e tenta de novo', async () => {
    const results: Array<() => boolean> = [() => { throw new Error('banco fora') }, () => false, () => true]
    const ready = createWarmup(async () => results.shift()!())
    expect([await ready(), await ready(), await ready()]).toEqual([false, false, true])
  })
})
