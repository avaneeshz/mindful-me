import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearWriteFailures, getWriteFailures, MAX_WRITE_FAILURES, reportWriteFailure, retryAllWriteFailures } from './writeFailures'

afterEach(() => clearWriteFailures())

describe('writeFailures', () => {
  it('keeps every failure past the number shown, so none loses its Retry', () => {
    for (let i = 0; i < MAX_WRITE_FAILURES + 3; i += 1) reportWriteFailure({ title: `Couldn’t log “${i}”.`, reason: 'r', retry: () => {} })
    expect(getWriteFailures()).toHaveLength(MAX_WRITE_FAILURES + 3)
  })

  it('keeps two different failed changes that read the same', () => {
    reportWriteFailure({ title: 'Couldn’t log “Running”.', reason: 'r', retry: () => {} })
    reportWriteFailure({ title: 'Couldn’t log “Running”.', reason: 'r', retry: () => {} })
    expect(getWriteFailures()).toHaveLength(2)
  })

  it('folds an identical refusal into one notice', () => {
    reportWriteFailure({ title: 'Couldn’t rename “Work”.', reason: 'Name taken.' })
    reportWriteFailure({ title: 'Couldn’t rename “Work”.', reason: 'Name taken.' })
    expect(getWriteFailures()).toHaveLength(1)
  })

  it('Retry all re-sends oldest first and keeps refusals on screen', () => {
    const order: string[] = []
    reportWriteFailure({ title: 'a', reason: 'r', retry: () => order.push('a') })
    reportWriteFailure({ title: 'refused', reason: 'no' })
    reportWriteFailure({ title: 'b', reason: 'r', retry: () => order.push('b') })
    retryAllWriteFailures()
    expect(order).toEqual(['a', 'b'])
    expect(getWriteFailures().map((f) => f.title)).toEqual(['refused'])
  })

  it('does nothing when nothing can be retried', () => {
    const listener = vi.fn()
    reportWriteFailure({ title: 'refused', reason: 'no' })
    retryAllWriteFailures()
    expect(getWriteFailures()).toHaveLength(1)
    expect(listener).not.toHaveBeenCalled()
  })
})
