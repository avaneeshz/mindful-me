import { describe, expect, it } from 'vitest'
import { insertIndexAt, isOverBoxes, laneDropAt, orderAfterInsert, rowDropAt, type Box } from './dropTargets'

/** Two lines of three 100x80 boxes with 10px gaps. */
const boxes: Box[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => {
  const left = (i % 3) * 110
  const top = Math.floor(i / 3) * 90
  return { id, left, top, right: left + 100, bottom: top + 80 }
})
const anyTile = () => true

describe('rowDropAt', () => {
  it('goes into a tile over its middle', () => {
    expect(rowDropAt({ x: 160, y: 40 }, boxes, anyTile)).toEqual({ kind: 'into', id: 'b' })
  })
  it('goes beside a tile over its edges and in the gaps', () => {
    expect(rowDropAt({ x: 115, y: 40 }, boxes, anyTile)).toEqual({ kind: 'insert', index: 1 })
    expect(rowDropAt({ x: 205, y: 40 }, boxes, anyTile)).toEqual({ kind: 'insert', index: 2 })
    expect(rowDropAt({ x: 105, y: 40 }, boxes, anyTile)).toEqual({ kind: 'insert', index: 1 })
  })
  it('never goes into a tile that cannot take the item', () => {
    expect(rowDropAt({ x: 160, y: 40 }, boxes, (id) => id !== 'b')).toEqual({ kind: 'insert', index: 2 })
  })
  it('is nothing away from the row', () => {
    expect(rowDropAt({ x: 160, y: 400 }, boxes, anyTile)).toBeNull()
    expect(rowDropAt({ x: 0, y: 0 }, [], anyTile)).toBeNull()
  })
})

describe('laneDropAt', () => {
  const area = (id: string, top: number): Box => ({ id, left: 0, right: 400, top, bottom: top + 180 })
  const lanes = [
    { id: 'morning', area: area('morning', 0), items: boxes },
    { id: 'empty', area: area('empty', 200), items: [] },
  ]
  it('finds the category and the gap in it', () => {
    expect(laneDropAt({ x: 160, y: 40 }, lanes)).toEqual({ laneId: 'morning', index: 2 })
    expect(laneDropAt({ x: 390, y: 130 }, lanes)).toEqual({ laneId: 'morning', index: 6 })
    expect(laneDropAt({ x: 50, y: 300 }, lanes)).toEqual({ laneId: 'empty', index: 0 })
  })
  it('is nothing away from every category', () => {
    expect(laneDropAt({ x: 50, y: 190 }, lanes)).toBeNull()
  })
})

describe('insertIndexAt', () => {
  it('uses the line under the pointer when the items wrap', () => {
    expect(insertIndexAt({ x: 5, y: 120 }, boxes)).toBe(3)
    expect(insertIndexAt({ x: 330, y: 120 }, boxes)).toBe(6)
    expect(insertIndexAt({ x: 330, y: 40 }, boxes)).toBe(3)
  })
})

describe('isOverBoxes', () => {
  it('allows a small tolerance', () => {
    expect(isOverBoxes({ x: -10, y: 10 }, boxes)).toBe(true)
    expect(isOverBoxes({ x: -40, y: 10 }, boxes)).toBe(false)
  })
})

describe('orderAfterInsert', () => {
  it('moves one or several, forwards and backwards', () => {
    expect(orderAfterInsert(['a', 'b', 'c', 'd'], ['a'], 3)).toEqual(['b', 'c', 'a', 'd'])
    expect(orderAfterInsert(['a', 'b', 'c', 'd'], ['d'], 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(orderAfterInsert(['a', 'b', 'c', 'd'], ['c', 'a'], 4)).toEqual(['b', 'd', 'a', 'c'])
  })
  it('leaves the order alone in the gaps beside the item itself', () => {
    expect(orderAfterInsert(['a', 'b', 'c'], ['b'], 1)).toEqual(['a', 'b', 'c'])
    expect(orderAfterInsert(['a', 'b', 'c'], ['b'], 2)).toEqual(['a', 'b', 'c'])
  })
  it('adds an item that was not in the order yet', () => {
    expect(orderAfterInsert(['a', 'b'], ['new'], 1)).toEqual(['a', 'new', 'b'])
  })
})
