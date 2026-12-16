import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DownloadFramesDialogView } from './DownloadFramesDialog'
import { initialFrameSelection, selectAllFrames } from '@/domain/frameSelection'

const noop = () => {}

function render(selection: ReadonlySet<number>, pending = false, error: string | null = null) {
  return renderToStaticMarkup(
    <DownloadFramesDialogView
      open
      frameCount={4}
      frameNames={(f) => (f === 2 ? 'Work' : `Frame ${f}`)}
      selection={selection}
      pending={pending}
      error={error}
      onToggleFrame={noop}
      onToggleAll={noop}
      onDownload={noop}
      onClose={noop}
    />,
  )
}

describe('DownloadFramesDialogView', () => {
  it('lists all four frames plus Select all, with only the current frame ticked', () => {
    const html = render(initialFrameSelection(3))
    expect(html.match(/type="checkbox"/g)).toHaveLength(5)
    expect(html.match(/checked=""/g)).toHaveLength(1)
    expect(html).toContain('Select all')
    expect(html).toContain('Work')
  })

  it('ticks everything, Select all included, when all frames are chosen', () => {
    expect(render(selectAllFrames(4)).match(/checked=""/g)).toHaveLength(5)
  })

  it('disables Download and explains why when nothing is ticked', () => {
    const html = render(new Set())
    expect(html).toContain('Tick at least one frame to download.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Download<\/button>/)
  })

  it('shows progress while building and an alert after a failure', () => {
    expect(render(initialFrameSelection(1), true)).toContain('Preparing…')
    expect(render(initialFrameSelection(1), false, 'Could not build the file — try again.')).toContain('role="alert"')
  })
})
