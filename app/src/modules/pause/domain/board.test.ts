import { describe, expect, it } from 'vitest'
import { adjacentStage, moveId, toggleHidden, visibleTickets } from './board'
import { cleanFieldLabels, labelFor, ticketKey } from './labels'
import type { PauseStage, PauseTicket } from './types'

const t = (id: string, workTypeId: string) => ({ id, workTypeId }) as PauseTicket

describe('type-of-work filter', () => {
  const tickets = [t('1', 'a'), t('2', 'b'), t('3', 'c')]
  it('shows everything when nothing is hidden (select all)', () => {
    expect(visibleTickets(tickets, new Set())).toHaveLength(3)
  })
  it('supports multi-select by hiding the rest', () => {
    expect(visibleTickets(tickets, new Set(['c'])).map((x) => x.id)).toEqual(['1', '2'])
  })
  it('toggles without mutating', () => {
    const base = new Set(['a'])
    expect([...toggleHidden(base, 'a')]).toEqual([])
    expect([...toggleHidden(base, 'b')]).toEqual(['a', 'b'])
    expect([...base]).toEqual(['a'])
  })
})

describe('moveId', () => {
  it('moves within bounds and stops at the edges', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveId(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
    expect(moveId(['a', 'b', 'c'], 'x', 1)).toEqual(['a', 'b', 'c'])
  })
})

describe('adjacentStage', () => {
  const stages = [{ id: 's1' }, { id: 's2' }] as PauseStage[]
  it('steps and stops at the ends', () => {
    expect(adjacentStage(stages, 's1', 1)?.id).toBe('s2')
    expect(adjacentStage(stages, 's1', -1)).toBeNull()
    expect(adjacentStage(stages, 's2', 1)).toBeNull()
  })
})

describe('labels', () => {
  it('builds the displayed ticket id', () => expect(ticketKey('OPS', 7)).toBe('OPS-7'))
  it('falls back to defaults and honours renames', () => {
    expect(labelFor({ ticketPrefix: 'P', fieldLabels: {} }, 'assignedTo')).toBe('Assigned to')
    expect(labelFor({ ticketPrefix: 'P', fieldLabels: { assignedTo: 'Delegated to' } }, 'assignedTo')).toBe('Delegated to')
  })
  it('cleans stored labels', () => {
    expect(cleanFieldLabels({ assignedTo: '  Delegate  ', bogus: 'x', loggedOn: '', assignedBy: 'Assigned by' })).toEqual({ assignedTo: 'Delegate' })
    expect(cleanFieldLabels(null)).toEqual({})
  })
})
