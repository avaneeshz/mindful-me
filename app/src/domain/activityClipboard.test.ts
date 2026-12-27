import { describe, expect, it } from 'vitest'
import {
  makeActivityClipboard,
  parseActivityClipboard,
} from './activityClipboard'

describe('activity clipboard', () => {
  it('remembers the frame and the unique ids, in order', () => {
    expect(makeActivityClipboard(2, ['a', 'b', 'a'])).toEqual({ kind: 'activities', frame: 2, ids: ['a', 'b'] })
  })

  it('is nothing when nothing was copied', () => {
    expect(makeActivityClipboard(1, [])).toBeNull()
  })

  it('reads stored values defensively', () => {
    expect(parseActivityClipboard({ kind: 'activities', frame: 3, ids: ['x', 4, ''] })).toEqual({
      kind: 'activities',
      frame: 3,
      ids: ['x'],
    })
    expect(parseActivityClipboard('nope')).toBeNull()
    expect(parseActivityClipboard({ kind: 'tiles', frame: 1, ids: ['x'] })).toBeNull()
    expect(parseActivityClipboard({ kind: 'activities', frame: 1 })).toBeNull()
    expect(parseActivityClipboard(null)).toBeNull()
  })
})
