import { addDaysISO, clockToMinutes, daysBetweenISO } from '@/domain/quickLog'
import { maxContiguousDuration, moveBounds, type ScheduleBounds } from '@/domain/scheduling'
import type { ActivityList, ScheduledActivity } from '@/domain/types'
import { MINUTES_PER_DAY, overlapsWindow, shortDateLabel, WINDOW_END, WINDOW_START, windowBoundsFor } from '@/domain/windowAxis'

/**
 * Typing an exact start and end — date and time — for the activity being
 * logged, instead of stretching the time strip (tap a time above the strip).
 * A start on the day before is what makes "last night's sleep" possible.
 *
 * Everything here is on the page's minute axis (see `windowAxis.ts`): the
 * page's day at 00:00 is 0, the day before is negative. Pure: no React, no
 * storage, no network.
 */

/** A calendar date (`YYYY-MM-DD`) and a 24-hour clock time (`HH:MM`). */
export interface DatedTime {
  date: string
  time: string
}

function clock(minutesOfDay: number): string {
  return `${String(Math.floor(minutesOfDay / 60)).padStart(2, '0')}:${String(minutesOfDay % 60).padStart(2, '0')}`
}

/** A minute on the page's axis as the date and clock time it falls on. */
export function datedFromAxis(pageDateISO: string, axisMinutes: number): DatedTime {
  const dayOffset = Math.floor(axisMinutes / MINUTES_PER_DAY)
  return { date: addDaysISO(pageDateISO, dayOffset), time: clock(axisMinutes - dayOffset * MINUTES_PER_DAY) }
}

/** The page-axis minute for a date and clock time, or `null` when either is malformed. */
export function axisFromDated(pageDateISO: string, value: DatedTime): number | null {
  const days = daysBetweenISO(pageDateISO, value.date)
  const minutes = clockToMinutes(value.time)
  return days === null || minutes === null ? null : days * MINUTES_PER_DAY + minutes
}

/**
 * The date shown beside a time on the strip, only when the time is outside
 * the page's own 06:00 → 06:00 window (the day before, or past the next
 * morning) — e.g. `"18 Dec"`. `null` inside the window, where the plain time
 * is unambiguous.
 */
export function edgeDateLabel(pageDateISO: string, axisMinutes: number): string | null {
  if (axisMinutes >= WINDOW_START && axisMinutes < WINDOW_END) return null
  return shortDateLabel(datedFromAxis(pageDateISO, axisMinutes).date)
}

/**
 * Bounds for the activity being logged: the page's window, widened to contain
 * the activity being edited (as before) and also the staged start, so a start
 * typed on the day before stays where it was put. The far edge is never
 * widened by the staged range: only what is known to be free counts.
 */
export function stagingBoundsFor(
  editing: Pick<ScheduledActivity, 'startMinutes' | 'durationMinutes'> | null | undefined,
  stagedStart: number | null,
  horizonCap: number,
): ScheduleBounds {
  const bounds = windowBoundsFor(editing, horizonCap)
  return stagedStart === null ? bounds : { floor: Math.min(bounds.floor, stagedStart), horizon: bounds.horizon }
}

/**
 * Whether the time strip's pill is pressed against a real limit: something
 * already logged, or the edge of the window the page can reach. Drives the
 * strip's "Capped" message.
 *
 * A start typed on the day before moves the floor down to that start
 * (`stagingBoundsFor`), so the start always sits on the floor. That floor is
 * not a limit worth announcing: an earlier start is one tap on the time away.
 * There, only an activity ending exactly at the start pins it.
 */
export function stagingPinned(
  activities: ActivityList,
  startMinutes: number,
  durationMinutes: number,
  editingId: string | null,
  horizonCap: number,
): boolean {
  const editing = editingId ? activities.find((a) => a.id === editingId) : null
  const bounds = stagingBoundsFor(editing, startMinutes, horizonCap)
  const { min, max } = moveBounds(activities, startMinutes, durationMinutes, editingId, bounds)
  const startBeforePage = startMinutes < windowBoundsFor(editing, horizonCap).floor
  const startPinned = startBeforePage
    ? activities.some((a) => a.id !== editingId && a.durationMinutes > 0 && a.startMinutes + a.durationMinutes === startMinutes)
    : startMinutes <= min
  return startPinned || startMinutes >= max || durationMinutes >= maxContiguousDuration(activities, startMinutes, editingId, bounds)
}

export type StagingRangeCheck =
  | { ok: true; startMinutes: number; durationMinutes: number }
  | { ok: false; message: string }

/**
 * Whether `start` → `end` can be used for the activity being logged on this
 * page. It must end after it starts, reach into the page's window (something
 * wholly on another day is logged from that day's page), and not overlap
 * anything already logged (`activities` on the page's axis; `editingId` is
 * the activity being edited, which never blocks itself).
 */
export function checkStagingRange(
  pageDateISO: string,
  start: DatedTime,
  end: DatedTime,
  activities: ActivityList,
  editingId: string | null,
  horizonCap: number,
): StagingRangeCheck {
  const startMinutes = axisFromDated(pageDateISO, start)
  const endMinutes = axisFromDated(pageDateISO, end)
  if (startMinutes === null || endMinutes === null) return { ok: false, message: 'Enter a date and time for both the start and the end.' }
  if (endMinutes <= startMinutes) return { ok: false, message: 'The end has to be after the start.' }
  const durationMinutes = endMinutes - startMinutes
  if (!overlapsWindow({ startMinutes, durationMinutes })) {
    const ownPage = datedFromAxis(pageDateISO, startMinutes - WINDOW_START).date
    return { ok: false, message: `That time belongs to ${shortDateLabel(ownPage)}’s page. Open that day to log it there.` }
  }
  const editing = editingId ? activities.find((a) => a.id === editingId) : null
  const bounds = stagingBoundsFor(editing, startMinutes, horizonCap)
  const ceiling = maxContiguousDuration(activities, startMinutes, editingId, bounds)
  if (ceiling <= 0) return { ok: false, message: 'Something is already logged at that start time. Pick a free time.' }
  if (durationMinutes > ceiling) {
    const limit = datedFromAxis(pageDateISO, startMinutes + ceiling)
    return { ok: false, message: `Something else is logged from ${shortDateLabel(limit.date)} ${limit.time}. End it by then.` }
  }
  return { ok: true, startMinutes, durationMinutes }
}
