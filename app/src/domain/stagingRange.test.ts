import { describe, expect, it } from 'vitest'
import { axisFromDated, checkStagingRange, datedFromAxis, edgeDateLabel, stagingBoundsFor, stagingPinned } from './stagingRange'
import type { ScheduledActivity } from './types'

const PAGE = '2026-12-19'

function activity(id: string, startMinutes: number, durationMinutes: number): ScheduledActivity {
  return { id, name: 'X', path: [], startMinutes, durationMinutes, flags: [], status: 'planned' } as unknown as ScheduledActivity
}

describe('date and time on the page axis', () => {
  it('round-trips the day before, the page day and the next morning', () => {
    expect(datedFromAxis(PAGE, -120)).toEqual({ date: '2026-12-18', time: '22:00' })
    expect(datedFromAxis(PAGE, 600)).toEqual({ date: '2026-12-19', time: '10:00' })
    expect(datedFromAxis(PAGE, 1500)).toEqual({ date: '2026-12-20', time: '01:00' })
    for (const m of [-120, 0, 600, 1439, 1500, 1800]) expect(axisFromDated(PAGE, datedFromAxis(PAGE, m))).toBe(m)
  })

  it('rejects malformed input', () => {
    expect(axisFromDated(PAGE, { date: '', time: '10:00' })).toBeNull()
    expect(axisFromDated(PAGE, { date: PAGE, time: '25:00' })).toBeNull()
  })

  it('shows a date only for a time outside the page window', () => {
    expect(edgeDateLabel(PAGE, 600)).toBeNull()
    expect(edgeDateLabel(PAGE, 1500)).toBeNull()
    expect(edgeDateLabel(PAGE, -120)).toBe('18 Dec')
    expect(edgeDateLabel(PAGE, 1800 + 60)).toBe('20 Dec')
  })
})

describe('checkStagingRange', () => {
  const at = (date: string, time: string) => ({ date, time })

  it('accepts last night’s sleep that started the day before', () => {
    const result = checkStagingRange(PAGE, at('2026-12-18', '22:00'), at('2026-12-19', '07:00'), [], null, 1800)
    expect(result).toEqual({ ok: true, startMinutes: -120, durationMinutes: 540 })
  })

  it('needs the end after the start', () => {
    const result = checkStagingRange(PAGE, at(PAGE, '10:00'), at(PAGE, '09:00'), [], null, 1800)
    expect(result).toMatchObject({ ok: false, message: 'The end has to be after the start.' })
  })

  it('sends a range wholly on another day to that day’s page', () => {
    const result = checkStagingRange(PAGE, at('2026-12-18', '22:00'), at(PAGE, '05:30'), [], null, 1800)
    expect(result).toMatchObject({ ok: false })
    expect(!result.ok && result.message).toContain('18 Dec')
  })

  it('never overlaps something already logged', () => {
    const logged = [activity('a', 420, 60)] // 07:00–08:00
    const into = checkStagingRange(PAGE, at('2026-12-18', '22:00'), at(PAGE, '07:30'), logged, null, 1800)
    expect(into).toMatchObject({ ok: false })
    expect(!into.ok && into.message).toContain('19 Dec 07:00')
    const onTop = checkStagingRange(PAGE, at(PAGE, '07:15'), at(PAGE, '09:00'), logged, null, 1800)
    expect(onTop).toMatchObject({ ok: false })
    // The activity being edited never blocks itself.
    expect(checkStagingRange(PAGE, at(PAGE, '07:15'), at(PAGE, '07:45'), logged, 'a', 1800)).toMatchObject({ ok: true })
  })

  it('also counts activities from the day before that the page doesn’t show', () => {
    const evening = [activity('e', -300, 60)] // 18 Dec 19:00–20:00
    const result = checkStagingRange(PAGE, at('2026-12-18', '19:30'), at(PAGE, '07:00'), evening, null, 1800)
    expect(result).toMatchObject({ ok: false })
  })

  it('stops at the next thing logged after the page window', () => {
    const result = checkStagingRange(PAGE, at(PAGE, '23:00'), at('2026-12-20', '08:00'), [], null, 1800 + 60)
    expect(result).toMatchObject({ ok: false })
  })
})

describe('stagingBoundsFor', () => {
  it('widens the floor to a staged start on the day before, never the far edge', () => {
    expect(stagingBoundsFor(null, 600, 1800)).toEqual({ floor: 360, horizon: 1800 })
    expect(stagingBoundsFor(null, -120, 1800)).toEqual({ floor: -120, horizon: 1800 })
  })
})

describe('stagingPinned', () => {
  const CAP = 3000

  it('does not call a start typed on the day before capped', () => {
    // 18 Dec 22:00 -> 07:00, nothing else logged
    expect(stagingPinned([], -120, 540, null, CAP)).toBe(false)
  })

  it('still reports a start on the day before that meets something logged', () => {
    expect(stagingPinned([activity('a', -240, 120)], -120, 540, null, CAP)).toBe(true)
  })

  it('still reports the page’s own edges and neighbours', () => {
    expect(stagingPinned([], 360, 60, null, CAP)).toBe(true)
    expect(stagingPinned([], 600, 60, null, CAP)).toBe(false)
    expect(stagingPinned([activity('a', 660, 30)], 600, 60, null, CAP)).toBe(true)
  })
})
