import { describe, expect, it } from 'vitest'
import {
  makeHeaderButtonClipboard,
  makeStateTileClipboard,
  parseStructureClipboard,
} from './structureClipboard'

describe('structure clipboard', () => {
  it('keeps unique ids in order and is empty for none', () => {
    expect(makeHeaderButtonClipboard(2, ['a', 'b', 'a'])).toEqual({ kind: 'header-buttons', frame: 2, ids: ['a', 'b'] })
    expect(makeHeaderButtonClipboard(1, [])).toBeNull()
    expect(makeStateTileClipboard(3, [19, 19, 20])).toEqual({ kind: 'state-tiles', frame: 3, cards: [19, 20] })
    expect(makeStateTileClipboard(1, [])).toBeNull()
  })

  it('parses stored values defensively', () => {
    expect(parseStructureClipboard({ kind: 'header-buttons', frame: 1, ids: ['x', 3, ''] })).toEqual({
      kind: 'header-buttons',
      frame: 1,
      ids: ['x'],
    })
    expect(parseStructureClipboard({ kind: 'state-tiles', frame: 4, cards: [1, 'a', 999] })).toEqual({
      kind: 'state-tiles',
      frame: 4,
      cards: [1],
    })
    expect(parseStructureClipboard({ kind: 'header-buttons', frame: 9, ids: ['x'] })).toBeNull()
    expect(parseStructureClipboard({ kind: 'nope', frame: 1 })).toBeNull()
    expect(parseStructureClipboard(null)).toBeNull()
  })
})
