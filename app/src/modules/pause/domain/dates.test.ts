import { describe, expect, it } from 'vitest'
import { addDays, diffDays, effortVariance, isIsoDate, realDays, reconcileEstimate, validateTicket } from './dates'
import type { TicketInput } from './types'

describe('date arithmetic', () => {
  it('adds and diffs across month and leap boundaries', () => {
    expect(addDays('2028-02-27', 3)).toBe('2028-03-01')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(diffDays('2026-11-01', '2026-11-30')).toBe(29)
    expect(diffDays('2026-11-30', '2026-11-01')).toBe(-29)
  })
  it('validates calendar dates', () => {
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-2-3')).toBe(false)
    expect(isIsoDate('2026-02-28')).toBe(true)
  })
})

describe('reconcileEstimate', () => {
  it('derives expected end from start + days', () => {
    expect(reconcileEstimate({ expectedStart: '2026-12-01', estimatedDays: 5, expectedEnd: null }, 'estimatedDays')).toEqual({
      expectedStart: '2026-12-01', estimatedDays: 5, expectedEnd: '2026-12-06',
    })
  })
  it('re-derives the end when the start moves, keeping the duration', () => {
    const r = reconcileEstimate({ expectedStart: '2026-12-10', estimatedDays: 5, expectedEnd: '2026-12-06' }, 'expectedStart')
    expect(r.expectedEnd).toBe('2026-12-15')
  })
  it('derives days from start + end when the end is edited', () => {
    const r = reconcileEstimate({ expectedStart: '2026-12-01', estimatedDays: null, expectedEnd: '2026-12-09' }, 'expectedEnd')
    expect(r.estimatedDays).toBe(8)
  })
  it('derives days when the start is entered after the end', () => {
    const r = reconcileEstimate({ expectedStart: '2026-12-01', estimatedDays: null, expectedEnd: '2026-12-04' }, 'expectedStart')
    expect(r.estimatedDays).toBe(3)
  })
  it('does nothing with a lone value, and ignores an end before the start', () => {
    const lone = { expectedStart: null, estimatedDays: 4, expectedEnd: null }
    expect(reconcileEstimate(lone, 'estimatedDays')).toEqual(lone)
    const bad = reconcileEstimate({ expectedStart: '2026-12-05', estimatedDays: 2, expectedEnd: '2026-12-01' }, 'expectedEnd')
    expect(bad.estimatedDays).toBe(2)
  })
})

describe('real effort', () => {
  it('needs both dates, in order', () => {
    expect(realDays('2026-12-01', null)).toBeNull()
    expect(realDays('2026-12-05', '2026-12-01')).toBeNull()
    expect(realDays('2026-12-01', '2026-12-04')).toBe(3)
  })
  it('reports variance against the estimate', () => {
    expect(effortVariance(3, 5)).toBe(2)
    expect(effortVariance(null, 5)).toBeNull()
  })
})

describe('validateTicket', () => {
  const ok: TicketInput = {
    categoryId: 'c', stageId: 's', workTypeId: 't', title: 'Do it', summary: '', assignedBy: null, assignedTo: null,
    loggedOn: '2026-11-30', expectedStart: null, estimatedDays: null, expectedEnd: null, actualStart: null, actualEnd: null,
  }
  it('accepts a minimal ticket', () => expect(validateTicket(ok)).toEqual({}))
  it('requires title and type of work', () => {
    const e = validateTicket({ ...ok, title: '  ', workTypeId: '' })
    expect(e.title).toBeTruthy()
    expect(e.workTypeId).toBeTruthy()
  })
  it('rejects reversed dates and bad estimates', () => {
    const e = validateTicket({ ...ok, expectedStart: '2026-12-05', expectedEnd: '2026-12-01', actualStart: '2026-12-05', actualEnd: '2026-12-01', estimatedDays: -1 })
    expect(e.expectedEnd && e.actualEnd && e.estimatedDays).toBeTruthy()
  })
})
