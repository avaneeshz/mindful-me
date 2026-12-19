import { useEffect, useState } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { DragHandle } from '@/components/ui/DragHandle'
import { useListReorder, type ListReorder } from '@/components/ui/useListReorder'
import { fieldClass } from '@/components/ui/formField'
import { cn } from '@/lib/utils'

export interface EditableItem {
  id: string
  name: string
  /** Shown beside the name, e.g. "3 tickets". */
  meta?: string
  /** When set the delete button is disabled and this explains why. */
  deleteBlocked?: string
}

interface Props {
  items: EditableItem[]
  noun: string
  maxLength: number
  busyKeys: ReadonlySet<string>
  /** Prefix the hook uses for per-item busy keys, e.g. `stage` -> `stage:<id>`. */
  busyPrefix: string
  addBusyKey: string
  orderBusyKey: string
  confirmDeleteText: (item: EditableItem) => string
  onAdd: (name: string) => Promise<boolean>
  onRename: (id: string, name: string) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
  /** Every item's id in the new order, after a row was dragged by its grip (or moved with the arrow keys). */
  onReorder: (orderedIds: string[]) => void
}

export function EditableList(props: Props) {
  const { items, noun, busyKeys, busyPrefix, addBusyKey, orderBusyKey, onAdd, onReorder } = props
  const [newName, setNewName] = useState('')
  const [toDelete, setToDelete] = useState<EditableItem | null>(null)
  const adding = busyKeys.has(addBusyKey)
  const reordering = busyKeys.has(orderBusyKey)
  // Every save waits for the server, so hold the dropped order on screen until its answer lands
  // (a failure then shows the server's order again, with a notice).
  const [held, setHeld] = useState<string[] | null>(null)
  useEffect(() => {
    if (!reordering) setHeld(null)
  }, [reordering])
  const list = useListReorder({
    ids: held ?? items.map((item) => item.id),
    enabled: !reordering,
    onReorder: (orderedIds) => {
      setHeld(orderedIds)
      onReorder(orderedIds)
    },
  })
  const byId = new Map(items.map((item) => [item.id, item]))
  const shown = list.order.flatMap((id) => byId.get(id) ?? [])

  async function add() {
    const name = newName.trim()
    if (!name || adding) return
    if (await onAdd(name)) setNewName('')
  }

  return (
    <div className="flex flex-col gap-sm">
      {items.length === 0 ? <p className="text-body text-ink-dim">No {noun}s yet.</p> : null}
      <ol className="flex flex-col gap-sm">
        {shown.map((item) => (
          <Row
            key={item.id}
            {...props}
            item={item}
            list={items.length > 1 ? list : null}
            busy={busyKeys.has(`${busyPrefix}:${item.id}`)}
            reordering={reordering}
            onAskDelete={() => setToDelete(item)}
          />
        ))}
      </ol>
      <form
        className="flex gap-sm pt-xs"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input
          aria-label={`New ${noun} name`}
          value={newName}
          maxLength={props.maxLength}
          placeholder={`Add a ${noun}…`}
          onChange={(e) => setNewName(e.target.value)}
          className={fieldClass}
        />
        <Button type="submit" variant="outline" disabled={!newName.trim() || adding}>
          {adding ? <Loader2 aria-hidden="true" className="size-[16px] animate-spin" /> : <Plus aria-hidden="true" className="size-[16px]" />}
          Add
        </Button>
      </form>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Delete “${toDelete?.name ?? ''}”?`}
        description={toDelete ? props.confirmDeleteText(toDelete) : undefined}
        confirmLabel={`Delete ${noun}`}
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const target = toDelete
          setToDelete(null)
          if (target) void props.onDelete(target.id)
        }}
      />
    </div>
  )
}

function Row({
  item, list, busy, reordering, noun, maxLength, onRename, onAskDelete,
}: Props & { item: EditableItem; list: ListReorder | null; busy: boolean; reordering: boolean; onAskDelete: () => void }) {
  const [draft, setDraft] = useState(item.name)
  const [seen, setSeen] = useState(item.name)
  // Follow the server's name when it changes (after a save or a reload).
  if (seen !== item.name) {
    setSeen(item.name)
    setDraft(item.name)
  }

  async function commit() {
    const name = draft.trim()
    if (name === item.name) return setDraft(item.name)
    if (!name) return setDraft(item.name)
    if (!(await onRename(item.id, name))) setDraft(item.name)
  }

  const moving = list?.rowProps(item.id)
  const iconBtn =
    'flex size-[36px] shrink-0 items-center justify-center rounded-sm text-ink-dim hover:bg-ink/10 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'
  return (
    <li
      ref={moving?.ref}
      style={moving?.style}
      data-dragging={moving?.['data-dragging']}
      className={cn('flex items-center gap-sm rounded-sm', busy && 'opacity-60', list?.draggingId === item.id && 'bg-surface shadow-elevation-2')}
      aria-busy={busy}
    >
      {list && <DragHandle label={item.name} handle={list.handleProps(item.id)} disabled={busy || reordering} className="size-[36px]" />}
      <input
        aria-label={`${noun} name`}
        value={draft}
        maxLength={maxLength}
        disabled={busy}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setDraft(item.name)
        }}
        className={fieldClass}
      />
      {item.meta ? <span className="w-[130px] shrink-0 text-right text-caption text-ink-dim mobile:hidden">{item.meta}</span> : null}
      <button
        type="button"
        className={iconBtn}
        disabled={busy || Boolean(item.deleteBlocked)}
        title={item.deleteBlocked}
        aria-label={item.deleteBlocked ? `Can’t delete ${item.name}: ${item.deleteBlocked}` : `Delete ${item.name}`}
        onClick={onAskDelete}
      >
        <Trash2 aria-hidden="true" className="size-[16px]" />
      </button>
    </li>
  )
}
