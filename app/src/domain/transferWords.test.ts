import { describe, expect, it } from 'vitest'
import { countOf, describeCopied, describeTransfer } from './transferWords'

describe('transfer wording', () => {
  it('names one item and counts several', () => {
    expect(describeTransfer('Moved', ['Oral Care'], 'activity', 'Home & Chores')).toBe('Moved Oral Care to Home & Chores.')
    expect(describeTransfer('Pasted', ['a', 'b'], 'button', 'Evening')).toBe('Pasted 2 buttons into Evening.')
    expect(describeTransfer('Moved', ['Mood'], 'button', null)).toBe('Moved Mood.')
    expect(describeTransfer('Pasted', [undefined], 'state tile', 'Later')).toBe('Pasted 1 state tile into Later.')
    expect(countOf(0, 'activity')).toBe('0 activities')
  })
  it('says how many landed when not all did, and why when none did', () => {
    expect(describeTransfer('Copied', ['a', 'b', 'c'], 'activity', 'Work', 1, 'No connection.')).toBe('Copied 1 of 3 activities to Work. No connection.')
    expect(describeTransfer('Copied', ['a'], 'activity', 'Work', 0, 'No connection.')).toBe('No connection.')
  })
  it('explains how to paste without a keyboard', () => {
    expect(describeCopied(['Mood'], 'button')).toBe('Copied Mood. Right-click or hold where you want it, then choose Paste.')
  })
})
