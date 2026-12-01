import type { PosCategory, PosStage, PosTicket, PosWorkType } from './types'

const bySort = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder

export function sortedCategories(categories: PosCategory[]): PosCategory[] {
  return [...categories].sort(bySort)
}

export function sortedWorkTypes(types: PosWorkType[]): PosWorkType[] {
  return [...types].sort(bySort)
}

export function stagesOf(stages: PosStage[], categoryId: string): PosStage[] {
  return stages.filter((s) => s.categoryId === categoryId).sort(bySort)
}

/**
 * The type-of-work filter keeps the set of HIDDEN types, so a newly created
 * type is visible by default and "select all" is simply an empty set.
 */
export function visibleTickets(tickets: PosTicket[], hiddenTypeIds: ReadonlySet<string>): PosTicket[] {
  return hiddenTypeIds.size === 0 ? tickets : tickets.filter((t) => !hiddenTypeIds.has(t.workTypeId))
}

export function toggleHidden(hidden: ReadonlySet<string>, typeId: string): Set<string> {
  const next = new Set(hidden)
  if (next.has(typeId)) next.delete(typeId)
  else next.add(typeId)
  return next
}

export function ticketsInStage(tickets: PosTicket[], stageId: string): PosTicket[] {
  return tickets.filter((t) => t.stageId === stageId).sort((a, b) => a.number - b.number)
}

/** Moves `id` one place (`-1` earlier, `+1` later) in `ids`. Returns the same array if it can't move. */
export function moveId(ids: string[], id: string, delta: -1 | 1): string[] {
  const from = ids.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= ids.length) return ids
  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

/** The neighbouring stage a ticket moves to with a left/right step, or null at the edge. */
export function adjacentStage(stages: PosStage[], currentId: string, delta: -1 | 1): PosStage | null {
  const index = stages.findIndex((s) => s.id === currentId)
  return index < 0 ? null : (stages[index + delta] ?? null)
}
