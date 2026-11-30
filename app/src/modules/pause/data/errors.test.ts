import { describe, expect, it } from 'vitest'
import { describeFailure, PauseError } from './errors'

describe('describeFailure', () => {
  it('explains a lost connection', () => {
    expect(describeFailure(new TypeError('Failed to fetch')).message).toMatch(/reach the server/)
  })
  it('explains duplicates and in-use rows', () => {
    expect(describeFailure({ code: '23505', message: 'x', details: 'pause_stages_name_uniq' }).message).toMatch(/already taken/)
    expect(describeFailure({ code: '23503', message: 'x' }).message).toMatch(/still in use/)
  })
  it('passes through our own readable rule messages', () => {
    expect(describeFailure({ code: '23514', message: 'A category can have at most 30 stages.' }).message).toBe('A category can have at most 30 stages.')
    expect(describeFailure({ code: '23514', message: 'new row violates check constraint "x"' }).message).toMatch(/isn’t allowed/)
  })
  it('flags expired sessions and server errors', () => {
    expect(describeFailure({ code: 'PGRST301', message: 'JWT expired' }).message).toMatch(/expired/)
    expect(describeFailure({ message: 'boom', status: 503 }).message).toMatch(/server had a problem/)
  })
  it('keeps our own errors and unknowns', () => {
    expect(describeFailure(new PauseError('Nope', 'why')).detail).toBe('why')
    expect(describeFailure('weird').message).toMatch(/unexpected/)
  })
})
