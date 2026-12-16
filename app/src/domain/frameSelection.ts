/**
 * Which frames the user ticked in the "Download PDF" pop-up. Pure and ordered:
 * whatever order frames are ticked in, the PDF always lists them in frame order.
 */
export type FrameSelection = ReadonlySet<number>

/** The pop-up opens with only the frame the user is looking at ticked. */
export function initialFrameSelection(currentFrame: number): FrameSelection {
  return new Set([currentFrame])
}

export function toggleFrame(selection: FrameSelection, frame: number): FrameSelection {
  const next = new Set(selection)
  if (next.has(frame)) next.delete(frame)
  else next.add(frame)
  return next
}

export function selectAllFrames(frameCount: number): FrameSelection {
  return new Set(Array.from({ length: frameCount }, (_, i) => i + 1))
}

export function areAllFramesSelected(selection: FrameSelection, frameCount: number): boolean {
  return selection.size === frameCount
}

/** Download needs at least one frame. */
export function canDownloadFrames(selection: FrameSelection): boolean {
  return selection.size > 0
}

/** The ticked frames in frame order (1, 2, 3, 4), however they were ticked. */
export function orderedFrames(selection: FrameSelection): number[] {
  return [...selection].sort((a, b) => a - b)
}

/** `mindful-me-2026-09-11.pdf` for every frame; otherwise the frames are named, e.g. `...-frames-1-3.pdf`. */
export function framesPdfFileName(isoDate: string, frames: readonly number[], frameCount: number): string {
  if (frames.length === frameCount) return `mindful-me-${isoDate}.pdf`
  return `mindful-me-${isoDate}-${frames.length === 1 ? 'frame' : 'frames'}-${frames.join('-')}.pdf`
}
