import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fieldClass, labelClass } from '@/components/ui/formField'
import { cn } from '@/lib/utils'
import type { PauseBoardApi } from '../data/usePauseBoard'
import { moveId, sortedCategories, sortedWorkTypes, stagesOf } from '../domain/board'
import { cleanFieldLabels, DEFAULT_FIELD_LABELS, DEFAULT_TICKET_PREFIX, isValidPrefix, LABEL_MAX } from '../domain/labels'
import { FIELD_KEYS, type FieldKey, type PauseBoardData } from '../domain/types'
import { EditableList, type EditableItem } from './EditableList'
import { Modal } from './Modal'

export type CustomizeTab = 'board' | 'types' | 'fields'

const TABS: { id: CustomizeTab; label: string }[] = [
  { id: 'board', label: 'Categories & stages' },
  { id: 'types', label: 'Types of work' },
  { id: 'fields', label: 'Field names' },
]

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function CustomizeDialog({
  tab,
  onTab,
  onClose,
  data,
  board,
}: {
  tab: CustomizeTab
  onTab: (tab: CustomizeTab) => void
  onClose: () => void
  data: PauseBoardData
  board: PauseBoardApi
}) {
  return (
    <Modal open wide onClose={onClose} title="Customize Pause" description="Everything saves to the server as you go.">
      <div role="tablist" aria-label="Customize" className="mb-lg flex gap-xs overflow-x-auto rounded-md bg-ink/[0.06] p-xs">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`pause-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`pause-panel-${t.id}`}
            onClick={() => onTab(t.id)}
            className={cn(
              'h-segment shrink-0 rounded-sm px-lg text-body font-semibold transition-colors',
              tab === t.id ? 'bg-inv-bg text-inv-ink' : 'text-ink-dim hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`pause-panel-${tab}`} aria-labelledby={`pause-tab-${tab}`}>
        {tab === 'board' ? <BoardTab data={data} board={board} /> : null}
        {tab === 'types' ? <TypesTab data={data} board={board} /> : null}
        {tab === 'fields' ? <FieldsTab data={data} board={board} /> : null}
      </div>
    </Modal>
  )
}

function BoardTab({ data, board }: { data: PauseBoardData; board: PauseBoardApi }) {
  const categories = sortedCategories(data.categories)
  const items: EditableItem[] = categories.map((c) => {
    const count = data.tickets.filter((t) => t.categoryId === c.id).length
    return {
      id: c.id,
      name: c.name,
      meta: `${plural(stagesOf(data.stages, c.id).length, 'stage')} · ${plural(count, 'ticket')}`,
      deleteBlocked: count > 0 ? `Move or delete its ${plural(count, 'ticket')} first.` : undefined,
    }
  })

  return (
    <div className="flex flex-col gap-2xl">
      <section aria-labelledby="pause-cats">
        <h3 id="pause-cats" className="mb-xs text-brand font-semibold text-ink">Categories</h3>
        <p className="mb-md text-caption text-ink-dim">Each category is a row on the board, top to bottom in this order. Name them anything — Easy, Hard, a project.</p>
        <EditableList
          items={items}
          noun="category"
          maxLength={60}
          busyKeys={board.pending}
          busyPrefix="category"
          addBusyKey="category:new"
          orderBusyKey="category:order"
          confirmDeleteText={() => 'Its stages will be deleted with it. This can’t be undone.'}
          onAdd={board.addCategory}
          onRename={board.renameCategory}
          onDelete={board.removeCategory}
          onMove={(id, delta) => {
            const ids = moveId(categories.map((c) => c.id), id, delta)
            void board.reorderCategories(ids)
          }}
        />
      </section>

      {categories.map((category) => {
        const stages = stagesOf(data.stages, category.id)
        const stageItems: EditableItem[] = stages.map((s) => {
          const count = data.tickets.filter((t) => t.stageId === s.id).length
          return {
            id: s.id,
            name: s.name,
            meta: count ? plural(count, 'ticket') : undefined,
            deleteBlocked: count > 0 ? `Move its ${plural(count, 'ticket')} to another stage first.` : undefined,
          }
        })
        return (
          <section key={category.id} aria-labelledby={`pause-stages-${category.id}`}>
            <h3 id={`pause-stages-${category.id}`} className="mb-xs text-brand font-semibold text-ink">Stages in {category.name}</h3>
            <p className="mb-md text-caption text-ink-dim">Left to right on the board. Use one stage or as many as you like.</p>
            <EditableList
              items={stageItems}
              noun="stage"
              horizontal
              maxLength={60}
              busyKeys={board.pending}
              busyPrefix="stage"
              addBusyKey={`stage:new:${category.id}`}
              orderBusyKey={`stage:order:${category.id}`}
              confirmDeleteText={() => 'This stage will be removed from the board.'}
              onAdd={(name) => board.addStage(category.id, name)}
              onRename={board.renameStage}
              onDelete={board.removeStage}
              onMove={(id, delta) => void board.reorderStages(category.id, moveId(stages.map((s) => s.id), id, delta))}
            />
          </section>
        )
      })}
    </div>
  )
}

function TypesTab({ data, board }: { data: PauseBoardData; board: PauseBoardApi }) {
  const types = sortedWorkTypes(data.workTypes)
  const items: EditableItem[] = types.map((t) => {
    const count = data.tickets.filter((x) => x.workTypeId === t.id).length
    return {
      id: t.id,
      name: t.name,
      meta: count ? plural(count, 'ticket') : undefined,
      deleteBlocked: count > 0 ? `Used by ${plural(count, 'ticket')}. Change those first.` : undefined,
    }
  })
  return (
    <section>
      <p className="mb-md text-caption text-ink-dim">Every ticket has one type of work, and you can filter the board by them — for example Technical, Creative, Innovative.</p>
      <EditableList
        items={items}
        noun="type"
        maxLength={40}
        busyKeys={board.pending}
        busyPrefix="type"
        addBusyKey="type:new"
        orderBusyKey="type:order"
        confirmDeleteText={() => 'No ticket uses it, so nothing else changes.'}
        onAdd={board.addWorkType}
        onRename={board.renameWorkType}
        onDelete={board.removeWorkType}
        onMove={(id, delta) => void board.reorderWorkTypes(moveId(types.map((t) => t.id), id, delta))}
      />
    </section>
  )
}

function FieldsTab({ data, board }: { data: PauseBoardData; board: PauseBoardApi }) {
  const { settings } = data
  const [prefix, setPrefix] = useState(settings.ticketPrefix)
  const [labels, setLabels] = useState<Partial<Record<FieldKey, string>>>(settings.fieldLabels)
  const saving = board.pending.has('settings')
  const prefixOk = isValidPrefix(prefix)
  const dirty = prefix !== settings.ticketPrefix || JSON.stringify(cleanFieldLabels(labels)) !== JSON.stringify(settings.fieldLabels)

  return (
    <form
      className="flex flex-col gap-lg"
      onSubmit={(event) => {
        event.preventDefault()
        if (prefixOk && !saving) void board.saveSettings(prefix, cleanFieldLabels(labels))
      }}
    >
      <p className="text-caption text-ink-dim">Rename any field to fit how you work — “Assigned to” can become “Delegated to”. Leave a box empty to use the original name.</p>
      <div>
        <label htmlFor="pause-prefix" className={`${labelClass} mb-xs block`}>Ticket id prefix</label>
        <input
          id="pause-prefix"
          value={prefix}
          maxLength={10}
          aria-invalid={!prefixOk}
          onChange={(e) => setPrefix(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())}
          className={cn(fieldClass, 'max-w-[200px]')}
        />
        <p className={cn('mt-xs text-caption', prefixOk ? 'text-ink-dim' : 'font-semibold text-ink')}>
          {prefixOk ? `Tickets read ${prefix}-1, ${prefix}-2 …` : 'Use 1–10 letters or numbers.'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-lg mobile:grid-cols-1">
        {FIELD_KEYS.map((key) => (
          <div key={key}>
            <label htmlFor={`pause-label-${key}`} className={`${labelClass} mb-xs block`}>{DEFAULT_FIELD_LABELS[key]}</label>
            <input
              id={`pause-label-${key}`}
              value={labels[key] ?? ''}
              maxLength={LABEL_MAX}
              placeholder={DEFAULT_FIELD_LABELS[key]}
              onChange={(e) => setLabels((l) => ({ ...l, [key]: e.target.value }))}
              className={fieldClass}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-end gap-sm">
        <Button
          variant="ghost"
          disabled={saving}
          onClick={() => {
            setPrefix(DEFAULT_TICKET_PREFIX)
            setLabels({})
          }}
        >
          Reset to defaults
        </Button>
        <Button type="submit" disabled={!dirty || !prefixOk || saving}>
          {saving ? <Loader2 aria-hidden="true" className="size-[16px] animate-spin" /> : null}
          {saving ? 'Saving…' : 'Save names'}
        </Button>
      </div>
    </form>
  )
}
