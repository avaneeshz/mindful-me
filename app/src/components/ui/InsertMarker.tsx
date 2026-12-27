/** The line that shows which gap a dragged item will land in. The parent must be `relative`. */
export function InsertMarker({
  at,
  index,
  count,
  gap = 8,
}: {
  /** The gap: before the item at this index, or after the last one. Null shows nothing. */
  at: number | null
  /** The item this marker sits on, and how many there are. */
  index: number
  count: number
  gap?: number
}) {
  const before = at === index
  const after = index === count - 1 && at === count
  if (!before && !after) return null
  const offset = -(gap / 2 + 1.5)
  return (
    <span
      aria-hidden="true"
      data-insert-marker=""
      className="pointer-events-none absolute inset-y-0 z-20 w-[3px] rounded-full bg-ink"
      style={before ? { left: offset } : { right: offset }}
    />
  )
}
