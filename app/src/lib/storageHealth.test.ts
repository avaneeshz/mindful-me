import { describe, expect, it } from 'vitest'
import { isLowSpace } from './storageHealth'

const MB = 1024 * 1024
describe('isLowSpace', () => {
  it('is false with plenty of room', () => expect(isLowSpace(100 * MB, 2000 * MB)).toBe(false))
  it('is true when under 50 MB is left', () => expect(isLowSpace(980 * MB, 1000 * MB)).toBe(true))
  it('is true when 90% or more is used', () => expect(isLowSpace(900 * MB, 1000 * MB)).toBe(true))
  it('is false when the browser reports no quota', () => expect(isLowSpace(0, 0)).toBe(false))
})
