import { describe, expect, it } from 'vitest'
import {
  describeActivityCount,
  describeTransferResult,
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

  it('pluralises counts', () => {
    expect(describeActivityCount(1)).toBe('1 activity')
    expect(describeActivityCount(2)).toBe('2 activities')
  })

  it('describes what a transfer did', () => {
    expect(describeTransferResult('copied', 2, 2, 'Work', null)).toBe('Copied 2 activities to Work.')
    expect(describeTransferResult('moved', 1, 1, 'Work', null)).toBe('Moved 1 activity to Work.')
    expect(describeTransferResult('moved', 1, 2, 'Work', 'It can’t be moved there.')).toBe(
      'Moved 1 activity to Work. It can’t be moved there.',
    )
    expect(describeTransferResult('copied', 0, 1, 'Work', 'Needs a connection.')).toBe('Needs a connection.')
    expect(describeTransferResult('copied', 0, 1, 'Work', null)).toBe('Nothing was copied.')
  })
})
