import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { EditableList, type EditableItem } from './EditableList'

function render(items: EditableItem[], busyKeys: string[] = []) {
  return renderToStaticMarkup(
    <EditableList
      items={items}
      noun="stage"
      maxLength={60}
      busyKeys={new Set(busyKeys)}
      busyPrefix="stage"
      addBusyKey="stage:new"
      orderBusyKey="stage:order"
      confirmDeleteText={() => ''}
      onAdd={async () => true}
      onRename={async () => true}
      onDelete={async () => true}
      onReorder={() => undefined}
    />,
  )
}

describe('POS EditableList', () => {
  const items = [
    { id: 'a', name: 'Drafted' },
    { id: 'b', name: 'Done' },
  ]

  it('orders items by a drag grip, with no arrow buttons', () => {
    const html = render(items)
    expect(html).toContain('aria-label="Reorder Drafted. Drag, or use the arrow keys."')
    expect(html).toContain('aria-label="Reorder Done. Drag, or use the arrow keys."')
    expect(html).not.toMatch(/aria-label="Move [^"]* (up|down|left|right)"/)
  })

  it('shows no grip for a single item, and disables the grips while a new order is saving', () => {
    expect(render([items[0]!])).not.toContain('Reorder Drafted')
    expect(render(items, ['stage:order'])).toMatch(/aria-label="Reorder Drafted[^"]*"[^>]*disabled=""|disabled=""[^>]*aria-label="Reorder Drafted/)
  })
})
