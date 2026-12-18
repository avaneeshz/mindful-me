import { afterEach, describe, expect, it } from 'vitest'
import { CONNECTION_REASON, fromBoolean, fromReasoned, serverWrite, type WriteOutcome } from './serverWrite'
import { clearWriteFailures, getWriteFailures } from './writeFailures'

afterEach(() => clearWriteFailures())

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

describe('serverWrite', () => {
  it('keeps the change and reports nothing when the server confirms', async () => {
    const screen: string[] = []
    const out = await serverWrite({
      failure: 'Couldn’t add tile “Work”.',
      label: 'Add tile',
      apply: () => screen.push('Work'),
      rollback: () => screen.pop(),
      run: async () => fromBoolean(true),
    })
    expect(out.ok).toBe(true)
    expect(screen).toEqual(['Work'])
    expect(getWriteFailures()).toHaveLength(0)
  })

  it('rolls the screen back and names the failed operation when the request fails', async () => {
    const screen: string[] = []
    const out = await serverWrite({
      failure: 'Couldn’t add tile “Work”.',
      label: 'Add tile',
      apply: () => screen.push('Work'),
      rollback: () => screen.pop(),
      run: async () => fromBoolean(false),
    })
    expect(out).toEqual({ ok: false, refused: false, message: CONNECTION_REASON })
    expect(screen).toEqual([])
    const [failure] = getWriteFailures()
    expect(failure.title).toBe('Couldn’t add tile “Work”.')
    expect(failure.retry).toBeTypeOf('function')
  })

  it('treats a thrown request as a failure, not a crash', async () => {
    const out = await serverWrite({ failure: 'Couldn’t save.', label: 'x', run: async () => Promise.reject(new Error('network')) })
    expect(out.ok).toBe(false)
    expect(getWriteFailures()).toHaveLength(1)
  })

  it('shows the server’s own reason for a refusal and offers no retry', async () => {
    const out = await serverWrite({
      failure: 'Couldn’t rename the activity.',
      label: 'Rename',
      run: async () => fromReasoned({ ok: false, reason: 'duplicate_name' }, () => 'That name is already used.'),
    })
    expect(out).toEqual({ ok: false, refused: true, message: 'That name is already used.' })
    expect(getWriteFailures()[0].reason).toBe('That name is already used.')
    expect(getWriteFailures()[0].retry).toBeUndefined()
  })

  it('Retry applies and sends the same change again', async () => {
    const screen: string[] = []
    let calls = 0
    await serverWrite({
      failure: 'Couldn’t add tile.',
      label: 'Add tile',
      apply: () => screen.push('Work'),
      rollback: () => screen.pop(),
      run: async () => fromBoolean(++calls > 1),
    })
    expect(screen).toEqual([])
    getWriteFailures()[0].retry!()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toBe(2)
    expect(screen).toEqual(['Work'])
  })

  it('sends writes to the same record in order, and skips the later ones when an earlier one fails', async () => {
    const first = deferred<WriteOutcome<boolean>>()
    const order: string[] = []
    const a = serverWrite({ failure: 'A failed.', label: 'A', key: 'tile:1', run: () => (order.push('A'), first.promise) })
    const b = serverWrite({ failure: 'B failed.', label: 'B', key: 'tile:1', run: async () => (order.push('B'), fromBoolean(true)) })
    await Promise.resolve()
    expect(order).toEqual(['A'])
    first.resolve(fromBoolean(false))
    const [ra, rb] = await Promise.all([a, b])
    expect(ra.ok).toBe(false)
    expect(rb.ok).toBe(false)
    expect(order).toEqual(['A'])
    expect(getWriteFailures().map((f) => f.title)).toEqual(['B failed.', 'A failed.'])
  })

  it('starts a key afresh once its earlier writes are over', async () => {
    await serverWrite({ failure: 'A failed.', label: 'A', key: 'tile:2', run: async () => fromBoolean(false) })
    const later = await serverWrite({ failure: 'B failed.', label: 'B', key: 'tile:2', run: async () => fromBoolean(true) })
    expect(later.ok).toBe(true)
  })
})

describe('serverWrite rollback order', () => {
  it('undoes later changes to the same record newest first, then the failed one', async () => {
    let label = 'X'
    const first = deferred<WriteOutcome<boolean>>()
    const rename = (from: string, to: string, run: () => Promise<WriteOutcome<boolean>>) =>
      serverWrite({ failure: `Rename to ${to} failed.`, label: to, key: 'tile:3', apply: () => (label = to), rollback: () => (label = from), run })
    const a = rename('X', 'Y', () => first.promise)
    const b = rename('Y', 'Z', async () => fromBoolean(true))
    expect(label).toBe('Z')
    first.resolve(fromBoolean(false))
    await Promise.all([a, b])
    expect(label).toBe('X')
  })

  it('skips apply on the first send when the screen already shows the change, but applies it on Retry', async () => {
    let applied = 0
    await serverWrite({ failure: 'f', label: 'l', alreadyApplied: true, apply: () => (applied += 1), run: async () => fromBoolean(false) })
    expect(applied).toBe(0)
    getWriteFailures()[0].retry!()
    await new Promise((r) => setTimeout(r, 0))
    expect(applied).toBe(1)
  })
})
