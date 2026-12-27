import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { StructureTransferBar } from './StructureTransferBar'

const base = {
  targets: [
    { id: 'g1', label: 'Morning' },
    { id: 'g2', label: 'Evening' },
  ],
  targetId: 'g2',
  onTargetChange: vi.fn(),
  busy: false,
  message: null,
  onCopy: vi.fn(),
  onPaste: vi.fn(),
}

describe('StructureTransferBar', () => {
  it('keeps its place with nothing selected: a hint and a disabled Copy', () => {
    const html = renderToStaticMarkup(
      <StructureTransferBar {...base} kind="header-buttons" selectedCount={0} clipboard={null} />,
    )
    expect(html).toMatch(/disabled=""[^>]*>.*Copy/)
    expect(html).toContain('Select buttons to copy')
    expect(html).not.toContain('Paste')
  })

  it('offers Copy for a selection', () => {
    const html = renderToStaticMarkup(
      <StructureTransferBar {...base} kind="header-buttons" selectedCount={2} clipboard={null} />,
    )
    expect(html).toContain('Copy 2 buttons')
    expect(html).not.toContain('Paste')
  })

  it('offers both paste choices and a category picker once something is copied', () => {
    const html = renderToStaticMarkup(
      <StructureTransferBar
        {...base}
        kind="state-tiles"
        selectedCount={0}
        clipboard={{ kind: 'state-tiles', frame: 1, cards: [19] }}
      />,
    )
    expect(html).toContain('Paste 1 state tile (forms only)')
    expect(html).toContain('Paste with log data')
    expect(html).toMatch(/selected=""[^>]*>Evening/)
    expect(html).toContain('Click a category to paste into it.')
  })

  it('ignores a clipboard of the other kind and disables while busy', () => {
    const other = renderToStaticMarkup(
      <StructureTransferBar
        {...base}
        kind="header-buttons"
        selectedCount={0}
        clipboard={{ kind: 'state-tiles', frame: 1, cards: [19] }}
      />,
    )
    expect(other).not.toContain('Paste')
    const busy = renderToStaticMarkup(
      <StructureTransferBar
        {...base}
        busy
        message="Copied 1 button."
        kind="header-buttons"
        selectedCount={1}
        clipboard={{ kind: 'header-buttons', frame: 1, ids: ['a'] }}
      />,
    )
    expect(busy).toContain('disabled')
    expect(busy).toContain('Copied 1 button.')
  })
})
