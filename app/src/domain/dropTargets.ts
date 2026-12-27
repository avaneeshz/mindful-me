/**
 * Where a dragged tile or activity lands. Pure geometry and order rules: the screens measure their
 * boxes and pass them in, so the same rules hold for a mouse, a finger, or a native app.
 */
export type TransferMode = 'move' | 'copy'

export interface Point {
  x: number
  y: number
}

export interface Box {
  id: string
  left: number
  top: number
  right: number
  bottom: number
}

/** `into`: onto that tile. `insert`: the gap before the item at `index` (`index` = length is the end). */
export type RowDrop = { kind: 'into'; id: string } | { kind: 'insert'; index: number }

/** The middle share of a tile's width that means "into it"; the rest is "beside it". */
const INTO_SHARE = 0.6
/** How far outside the items a drop still counts as being on their row. */
const EDGE_TOLERANCE = 16

/** True when the point is on the area the boxes cover, give or take `tolerance`. */
export function isOverBoxes(point: Point, boxes: readonly Box[], tolerance = EDGE_TOLERANCE): boolean {
  if (boxes.length === 0) return false
  return (
    point.x >= Math.min(...boxes.map((b) => b.left)) - tolerance &&
    point.x <= Math.max(...boxes.map((b) => b.right)) + tolerance &&
    point.y >= Math.min(...boxes.map((b) => b.top)) - tolerance &&
    point.y <= Math.max(...boxes.map((b) => b.bottom)) + tolerance
  )
}

/** The gap nearest the point, in boxes that may wrap over several lines. */
export function insertIndexAt(point: Point, boxes: readonly Box[]): number {
  if (boxes.length === 0) return 0
  const distance = (b: Box) => Math.max(b.top - point.y, point.y - b.bottom, 0)
  const nearest = Math.min(...boxes.map(distance))
  const line = boxes.flatMap((box, index) => (distance(box) === nearest ? [{ box, index }] : []))
  const before = line.find(({ box }) => point.x < (box.left + box.right) / 2)
  return before ? before.index : line[line.length - 1]!.index + 1
}

/** A category on screen: the area that accepts a drop, and its items in order. */
export interface LaneBoxes {
  id: string
  area: Box
  items: readonly Box[]
}

/** The category under the point and the gap in it; null when the point is on none of them. */
export function laneDropAt(point: Point, lanes: readonly LaneBoxes[]): { laneId: string; index: number } | null {
  const lane = lanes.find((l) => isOverBoxes(point, [l.area], 0))
  return lane ? { laneId: lane.id, index: insertIndexAt(point, lane.items) } : null
}

/** What dropping at `point` on a row of tiles does; null when it isn't on the row. */
export function rowDropAt(point: Point, boxes: readonly Box[], canEnter: (id: string) => boolean): RowDrop | null {
  if (!isOverBoxes(point, boxes)) return null
  const over = boxes.find((b) => point.x >= b.left && point.x <= b.right && point.y >= b.top && point.y <= b.bottom)
  if (over && canEnter(over.id)) {
    const margin = ((over.right - over.left) * (1 - INTO_SHARE)) / 2
    if (point.x >= over.left + margin && point.x <= over.right - margin) return { kind: 'into', id: over.id }
  }
  return { kind: 'insert', index: insertIndexAt(point, boxes) }
}

/** `order` with `moving` taken out and put back, side by side, at the gap `index` of the original order. */
export function orderAfterInsert(order: readonly string[], moving: readonly string[], index: number): string[] {
  const set = new Set(moving)
  const before = order.slice(0, index).filter((id) => !set.has(id))
  const after = order.slice(index).filter((id) => !set.has(id))
  return [...before, ...order.filter((id) => set.has(id)), ...moving.filter((id) => !order.includes(id)), ...after]
}
