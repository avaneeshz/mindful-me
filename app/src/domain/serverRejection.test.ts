import { describe, expect, it } from 'vitest'
import { isPermanentRejection, rejectionMessage } from './serverRejection'

describe('serverRejection', () => {
  it('treats constraint, data and rule errors as refusals but not network failures', () => {
    expect(isPermanentRejection({ code: '23505', message: 'x' })).toBe(true)
    expect(isPermanentRejection({ code: 'P0001', message: 'x' })).toBe(true)
    expect(isPermanentRejection({ code: '22023', message: 'x' })).toBe(true)
    expect(isPermanentRejection({ code: '42501', message: 'x' })).toBe(true)
    expect(isPermanentRejection({ message: 'Failed to fetch' })).toBe(false)
    expect(isPermanentRejection({ code: 'PGRST301', message: 'JWT expired' })).toBe(false)
    expect(isPermanentRejection(null)).toBe(false)
  })

  it('words a duplicate name for the subject', () => {
    expect(rejectionMessage({ code: '23505', message: 'duplicate_state_tile_name' }, 'state tile', 'Gra')).toBe(
      'A state tile called “Gra” already exists in this frame. Choose a different name.',
    )
    expect(
      rejectionMessage({ code: '23505', message: 'violates unique constraint "header_buttons_label_per_frame_idx"' }, 'button', 'Arm'),
    ).toContain('A button called “Arm” already exists in this frame')
  })

  it('words other refusals plainly', () => {
    expect(rejectionMessage({ code: '22023', message: 'name_too_long' })).toBe('That name is too long. Shorten it and try again.')
    expect(rejectionMessage({ code: 'P0001', message: 'some_rule_broken' })).toBe(
      'The server refused this change: some rule broken. Nothing was saved.',
    )
  })
})
