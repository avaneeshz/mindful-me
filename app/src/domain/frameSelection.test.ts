import { describe, expect, it } from 'vitest'
import {
  areAllFramesSelected,
  canDownloadFrames,
  framesPdfFileName,
  initialFrameSelection,
  orderedFrames,
  selectAllFrames,
  toggleFrame,
} from './frameSelection'

describe('frame selection', () => {
  it('starts with only the current frame ticked', () => {
    expect(orderedFrames(initialFrameSelection(3))).toEqual([3])
  })

  it('toggles a frame on and off without mutating the old selection', () => {
    const start = initialFrameSelection(1)
    const on = toggleFrame(start, 2)
    expect(orderedFrames(on)).toEqual([1, 2])
    expect(orderedFrames(start)).toEqual([1])
    expect(orderedFrames(toggleFrame(on, 1))).toEqual([2])
  })

  it('lists frames in frame order whatever order they were ticked in', () => {
    expect(orderedFrames(toggleFrame(toggleFrame(initialFrameSelection(4), 2), 1))).toEqual([1, 2, 4])
  })

  it('selects all frames and knows when all are selected', () => {
    expect(orderedFrames(selectAllFrames(4))).toEqual([1, 2, 3, 4])
    expect(areAllFramesSelected(selectAllFrames(4), 4)).toBe(true)
    expect(areAllFramesSelected(initialFrameSelection(1), 4)).toBe(false)
  })

  it('cannot download with nothing ticked', () => {
    expect(canDownloadFrames(toggleFrame(initialFrameSelection(1), 1))).toBe(false)
    expect(canDownloadFrames(initialFrameSelection(1))).toBe(true)
  })

  it('names the file after the frames it holds', () => {
    expect(framesPdfFileName('2026-09-11', [1, 2, 3, 4], 4)).toBe('mindful-me-2026-09-11.pdf')
    expect(framesPdfFileName('2026-09-11', [3], 4)).toBe('mindful-me-2026-09-11-frame-3.pdf')
    expect(framesPdfFileName('2026-09-11', [1, 3], 4)).toBe('mindful-me-2026-09-11-frames-1-3.pdf')
  })
})
