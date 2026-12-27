import { describe, expect, it, vi } from 'vitest'
import { dismissNotice, getNotice, showNotice, undoNotice } from './actionNotice'

describe('actionNotice', () => {
  it('keeps only the latest, and an old id cannot close a new one', () => {
    showNotice('one')
    const old = getNotice()!.id
    showNotice('two')
    dismissNotice(old)
    expect(getNotice()?.text).toBe('two')
    dismissNotice(getNotice()!.id)
    expect(getNotice()).toBeNull()
  })
  it('undoes once and says so', async () => {
    const undo = vi.fn(async () => null)
    showNotice('Moved.', undo)
    await Promise.all([undoNotice(), undoNotice()])
    expect(undo).toHaveBeenCalledTimes(1)
    expect(getNotice()?.text).toBe('Undone.')
  })
  it('says what could not be put back', async () => {
    showNotice('Moved.', async () => 'It has been logged since.')
    await undoNotice()
    expect(getNotice()?.text).toBe('It has been logged since.')
    showNotice('Moved.', () => Promise.reject(new Error('x')))
    await undoNotice()
    expect(getNotice()?.text).toContain('couldn’t be undone')
  })
  it('does not cover a newer message with "Undone."', async () => {
    let finish = () => {}
    showNotice('Moved.', () => new Promise((r) => (finish = () => r(null))))
    const pending = undoNotice()
    showNotice('Copied.')
    finish()
    await pending
    expect(getNotice()?.text).toBe('Copied.')
  })
})
