import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TileRow } from './TileRow'
import { CATEGORIES, CATEGORY_ORDER, cardsForCategory, resetLiveActivityCatalog, setLiveActivityCatalog } from '@/data/activities'
import type { ActivityCard, ActivityList, Category } from '@/domain/types'
import { Sparkles } from 'lucide-react'

const NO_ACTIVITIES: ActivityList = []
const NO_DISMISSED: ReadonlySet<string> = new Set()

function renderRow(overrides: Partial<ComponentProps<typeof TileRow>> = {}): string {
  return renderToStaticMarkup(
    <TileRow
      atCapacity={false}
      activityCount={0}
      usedMinutes={0}
      activities={NO_ACTIVITIES}
      dismissed={NO_DISMISSED}
      onPickCard={() => {}}
      onToggleDismiss={() => {}}
      {...overrides}
    />,
  )
}

describe('the everyday row only logs', () => {
  it('offers no copying, pasting, moving or selecting: those are in Edit mode', () => {
    const html = renderRow()
    expect(html).not.toMatch(/Paste|Copy|Move to|Select|draggable|More actions/)
  })
})

describe('the 9-tile row stays mounted regardless of slot capacity', () => {
  it('renders all 9 tiles when the slot has room', () => {
    const html = renderRow({ atCapacity: false })
    expect(html).toContain('tile-row')
    expect(html.match(/tabindex="-1"/g) ?? []).toHaveLength(0)
    // `renderToStaticMarkup` HTML-escapes "&" to "&amp;".
    for (const label of [
      'Sleep &amp; Rest',
      'Food &amp; Nourishment',
      'Personal Care',
      'Downtime &amp; Errands',
      'Movement &amp; Body Therapy',
      'Work &amp; Projects',
      'Nature &amp; Spirit',
      'Growth &amp; Connection',
      'Home &amp; Chores',
    ]) {
      expect(html).toContain(label)
    }
  })

  it('keeps all 9 tiles mounted, dimmed and withdrawn from the a11y tree, when the slot is full', () => {
    const html = renderRow({ atCapacity: true, activityCount: 1, usedMinutes: 30 })
    expect(html).toContain('tile-row')
    expect(html).toContain('This slot is full')
    expect(html.match(/tabindex="-1"/g) ?? []).toHaveLength(9)
    expect(html).not.toMatch(/<button[^>]*disabled/)
  })

  it('shows no "this slot is full" note once the slot has room', () => {
    expect(renderRow({ atCapacity: false })).not.toContain('This slot is full')
  })
})

describe('tile progress — spoken via aria-label, no visible "x/y" badge any more', () => {
  // Section B replaced the old visible "x/y" numeric badge with a flat
  // progress bar (fill width = done/total) — the exact count is still
  // announced to assistive tech through each tile's own aria-label, just no
  // longer duplicated as visible text on the tile.
  it('reads "0 of N done" when nothing is locked', () => {
    const html = renderRow()
    const sleepCount = cardsForCategory('sleep').length
    expect(html).toContain(`Sleep &amp; Rest, 0 of ${sleepCount} done`)
  })

  it('counts an auto-locked item once its scheduled-today count reaches its limit', () => {
    const activities: ActivityList = [
      { id: 'a1', name: 'Night Sleep', path: [], startMinutes: 0, durationMinutes: 480, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
    ]
    const html = renderRow({ activities })
    expect(html).toContain(`Sleep &amp; Rest, 1 of ${cardsForCategory('sleep').length} done`)
  })

  it('counts a manually-dismissed item without any matching activity at all', () => {
    const html = renderRow({ dismissed: new Set(['Slow down']) })
    expect(html).toContain(`Sleep &amp; Rest, 1 of ${cardsForCategory('sleep').length} done`)
  })

  it('reports every tile’s own real item count', () => {
    const html = renderRow()
    for (const categoryId of CATEGORY_ORDER) {
      const label = CATEGORIES[categoryId].label.replace('&', '&amp;')
      const count = cardsForCategory(categoryId).length
      expect(html).toContain(`${label}, 0 of ${count} done`)
    }
  })
})

describe('whole-tile lock treatment', () => {
  it('marks the whole tile locked once every one of its own items is locked', () => {
    const activities: ActivityList = [
      { id: 'a1', name: 'Night Sleep', path: [], startMinutes: 0, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a2', name: 'Day Sleep', path: [], startMinutes: 60, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a3', name: 'Bed Exercise', path: [], startMinutes: 120, durationMinutes: 15, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a4', name: 'Bed Exercise', path: [], startMinutes: 150, durationMinutes: 15, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
    ]
    const dismissed = new Set(['Supplements', 'Slow down', 'Sleep'])
    const sleepCount = cardsForCategory('sleep').length
    const html = renderRow({ activities, dismissed })
    expect(html).toContain(`Sleep &amp; Rest, ${sleepCount} of ${sleepCount} done`)
    expect(html).toContain('width:100%')
  })

  it('stays inside the row rather than disappearing once fully locked', () => {
    const activities: ActivityList = [
      { id: 'a1', name: 'Night Sleep', path: [], startMinutes: 0, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a2', name: 'Day Sleep', path: [], startMinutes: 60, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a3', name: 'Bed Exercise', path: [], startMinutes: 120, durationMinutes: 15, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
      { id: 'a4', name: 'Bed Exercise', path: [], startMinutes: 150, durationMinutes: 15, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
    ]
    const dismissed = new Set(['Supplements', 'Slow down'])
    const html = renderRow({ activities, dismissed })
    expect(html).toContain('Sleep &amp; Rest')
    expect(html.match(/class="tile-row/g)).toHaveLength(1)
  })
})

describe('slot-full notice copy', () => {
  it('reports the slot’s real entry count and real total', () => {
    const html = renderRow({ atCapacity: true, activityCount: 2, usedMinutes: 45 })
    expect(html).toContain('2 activities totalling 45 minutes')
  })
})

describe('the tile-category popup (dialog, not the old inline expand panel)', () => {
  // No tile is tapped in a static SSR-string render, so the dialog always
  // starts closed here — same reachability limit the old inline panel had
  // (it also only opened via a measured pointer click, untestable in this
  // suite). This just pins down what the CLOSED state must never leak.
  it('renders every tile aria-pressed="false" and no tile aria-pressed="true", by default', () => {
    const html = renderRow()
    expect(html.match(/aria-pressed="false"/g) ?? []).toHaveLength(9)
    expect(html).not.toContain('aria-pressed="true"')
  })

  it('renders no dialog content, overlay, or item chips while every tile is closed', () => {
    const html = renderRow()
    expect(html).not.toContain('item-chip-row')
    expect(html).not.toContain('bg-black/45')
    expect(html).not.toContain('Close')
  })

  it('leaves no trace of the old inline expand-panel markup', () => {
    const html = renderRow()
    expect(html).not.toContain('panel-outer')
    expect(html).not.toContain('panel-inner')
    expect(html).not.toContain('activity-panel')
  })
})

describe('monochrome, flat-progress-bar tile row (Section A/B — no colour anywhere)', () => {
  it('uses no colour anywhere — no per-category or tile-accent tokens, only ink/surface/line', () => {
    const html = renderRow()
    // The old shared-accent blue and every per-category token are both
    // gone — tiles are plain ink-on-surface now, same as everything else
    // in the monochrome theme.
    expect(html).not.toContain('tile-accent')
    expect(html).not.toContain('--cat-sleep-deep')
    expect(html).not.toContain('#2F6FE0')
    expect(html).not.toContain('#2f6fe0')
    expect(html).toContain('text-ink')
  })

  it('tiles are flex-1/min-w-0 (fill the row edge-to-edge), not a fixed width', () => {
    const html = renderRow()
    expect(html).not.toContain('w-[104px]')
    expect(html).toContain('flex-1')
    expect(html).toContain('min-w-0')
  })

  it('renders no separate numeric "x/y" badge on the tile — done/total is now spoken only, via aria-label', () => {
    const activities: ActivityList = [
      { id: 'a1', name: 'Night Sleep', path: [], startMinutes: 0, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
    ]
    const html = renderRow({ activities })
    const sleepCount = cardsForCategory('sleep').length
    // "1/N" (the old visible badge format) does not appear anywhere in the
    // tile markup; the aria-label still carries the real count in words.
    expect(html).not.toContain(`>1/${sleepCount}<`)
    expect(html).toContain(`Sleep &amp; Rest, 1 of ${sleepCount} done`)
  })

  it('the progress bar fill is a real done/total WIDTH percentage (Section B — replaces the old water-fill HEIGHT gauge)', () => {
    const activities: ActivityList = [
      { id: 'a1', name: 'Night Sleep', path: [], startMinutes: 0, durationMinutes: 30, flags: [], quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null, status: 'planned', timezone: 'UTC' },
    ]
    const sleepCount = cardsForCategory('sleep').length
    const expectedPct = Math.round((1 / sleepCount) * 100)
    const html = renderRow({ activities }) // Sleep & Rest: 1 of N
    expect(html).toContain(`width:${expectedPct}%`)
    expect(html).not.toMatch(/height:\d+%/)
  })

  it('an empty tile (0 done) still renders the bar track, at 0% fill', () => {
    const html = renderRow()
    expect(html).toContain('width:0%')
  })

  it('a fully-done tile fills to 100% and carries no separate dimming treatment', () => {
    const cards = cardsForCategory('growth')
    const activities: ActivityList = cards
      .filter((c) => c.disappear.mode === 'auto')
      .map((c, i) => ({
        id: `g${i}`,
        name: c.name,
        path: [],
        startMinutes: i * 30,
        durationMinutes: 15,
        flags: [],
        quality: [], symptoms: [], notes: null, reflections: [], fieldSelections: {}, dreamsNote: null,
        status: 'planned' as const,
        timezone: 'UTC',
      }))
    const dismissed = new Set(cards.filter((c) => c.disappear.mode === 'manual').map((c) => c.name))
    const html = renderRow({ activities, dismissed })
    const growthCount = cards.length
    expect(html).toContain(`Growth &amp; Connection, ${growthCount} of ${growthCount} done`)
    expect(html).toContain('width:100%')
    expect(html).not.toContain('saturate')
    expect(html).not.toContain('opacity-80')
  })
})

describe('arbitrary tile count (PICKER-CUSTOM-1 — no longer a fixed 9)', () => {
  afterEach(() => {
    resetLiveActivityCatalog()
  })

  function liveCategory(id: string, label: string): Category {
    return { id, label, deep: '', light: '', onDeep: 'text-charcoal', icon: Sparkles }
  }
  function liveCard(name: string, categoryId: string): ActivityCard {
    return { name, categoryId, icon: Sparkles, color: '', onColor: 'text-charcoal', disappear: { mode: 'manual' } }
  }

  it('renders fewer than 9 tiles when a live user only has that many', () => {
    const categories = { t1: liveCategory('t1', 'Only Tile') }
    setLiveActivityCatalog(categories, ['t1'], [liveCard('Solo Activity', 't1')])
    const html = renderRow()
    expect(html.match(/aria-pressed="false"/g) ?? []).toHaveLength(1)
    expect(html).toContain('Only Tile')
  })

  it('renders more than 9 tiles when a live user has added extras — every one of them, not truncated', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`)
    const categories = Object.fromEntries(ids.map((id) => [id, liveCategory(id, `Tile ${id}`)]))
    const cards = ids.map((id) => liveCard(`Activity ${id}`, id))
    setLiveActivityCatalog(categories, ids, cards)
    const html = renderRow()
    expect(html.match(/aria-pressed="false"/g) ?? []).toHaveLength(12)
    for (const id of ids) expect(html).toContain(`Tile ${id}`)
  })

  it('the row container is a reflowing grid, not a single non-wrapping flex row, so an arbitrary count never squeezes/overflows', () => {
    // The actual reflow behaviour is CSS (`.tile-row` in styles/index.css) —
    // untestable without a real layout engine (this suite has no jsdom, see
    // `.claude/agent-memory/full-stack-engineer/feedback_hook_testing_no_jsdom.md`).
    // What IS verifiable here: the row still renders exactly one `.tile-row`
    // container regardless of tile count, so nothing pagination/duplicates it.
    const ids = Array.from({ length: 15 }, (_, i) => `t${i}`)
    const categories = Object.fromEntries(ids.map((id) => [id, liveCategory(id, `Tile ${id}`)]))
    setLiveActivityCatalog(categories, ids, ids.map((id) => liveCard(`Activity ${id}`, id)))
    const html = renderRow()
    expect(html.match(/class="tile-row/g)).toHaveLength(1)
  })
})
