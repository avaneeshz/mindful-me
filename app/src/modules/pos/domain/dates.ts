import type { IsoDate, TicketInput } from './types'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

function toUtc(iso: IsoDate): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO.test(value)) return false
  return new Date(toUtc(value)).toISOString().slice(0, 10) === value
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  return new Date(toUtc(iso) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS)
}

export type EstimateField = 'expectedStart' | 'estimatedDays' | 'expectedEnd'
export interface EstimateTriple {
  expectedStart: IsoDate | null
  estimatedDays: number | null
  expectedEnd: IsoDate | null
}

/**
 * Keeps expected start / estimated days / expected end consistent after the user
 * edits `changed`. Mirrors the database trigger, so what the form shows is what is saved.
 *  - expected start + estimate  -> expected end = start + days
 *  - expected end edited        -> estimate = end - start
 *  - start and end but no days  -> estimate = end - start
 */
export function reconcileEstimate(values: EstimateTriple, changed: EstimateField): EstimateTriple {
  const next = { ...values }
  const { expectedStart: start } = next
  if (changed === 'expectedEnd') {
    if (start && next.expectedEnd && diffDays(start, next.expectedEnd) >= 0) {
      next.estimatedDays = diffDays(start, next.expectedEnd)
    }
    return next
  }
  if (start && next.estimatedDays !== null) {
    next.expectedEnd = addDays(start, next.estimatedDays)
  } else if (start && next.expectedEnd && next.estimatedDays === null && diffDays(start, next.expectedEnd) >= 0) {
    next.estimatedDays = diffDays(start, next.expectedEnd)
  }
  return next
}

/** Real effort in days; null until both actual dates exist and are in order. */
export function realDays(actualStart: IsoDate | null, actualEnd: IsoDate | null): number | null {
  if (!actualStart || !actualEnd) return null
  const days = diffDays(actualStart, actualEnd)
  return days >= 0 ? days : null
}

/** Real minus estimated days: positive = took longer than planned. Null if either is unknown. */
export function effortVariance(estimated: number | null, real: number | null): number | null {
  return estimated === null || real === null ? null : real - estimated
}

export type TicketErrors = Partial<Record<'title' | 'workTypeId' | 'stageId' | 'expectedEnd' | 'actualEnd' | 'estimatedDays' | 'assignedBy' | 'assignedTo', string>>

/** Client-side mirror of the database rules, for inline messages before a save is even attempted. */
export function validateTicket(input: TicketInput): TicketErrors {
  const errors: TicketErrors = {}
  if (!input.title.trim()) errors.title = 'Give the ticket a title.'
  else if (input.title.trim().length > 200) errors.title = 'Keep the title under 200 characters.'
  if (!input.workTypeId) errors.workTypeId = 'Choose a type of work.'
  if (!input.stageId) errors.stageId = 'Choose a stage.'
  if (input.expectedStart && input.expectedEnd && diffDays(input.expectedStart, input.expectedEnd) < 0) {
    errors.expectedEnd = 'Ends before it starts.'
  }
  if (input.actualStart && input.actualEnd && diffDays(input.actualStart, input.actualEnd) < 0) {
    errors.actualEnd = 'Ends before it starts.'
  }
  if (input.estimatedDays !== null && (!Number.isInteger(input.estimatedDays) || input.estimatedDays < 0 || input.estimatedDays > 3650)) {
    errors.estimatedDays = 'Use a whole number from 0 to 3650.'
  }
  if ((input.assignedBy ?? '').length > 100) errors.assignedBy = 'At most 100 characters.'
  if ((input.assignedTo ?? '').length > 100) errors.assignedTo = 'At most 100 characters.'
  return errors
}
