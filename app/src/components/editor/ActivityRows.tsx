import { useState, type ReactNode } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fieldClass } from '@/components/ui/formField'
import { type ActivityRow } from '@/domain/pickerHierarchy'
import { colorTintStyle } from '@/components/ui/colorStyles'
import { DragHandle } from '@/components/ui/DragHandle'
import { useListReorder } from '@/components/ui/useListReorder'
import { cn } from '@/lib/utils'

export function RowIconButton({
  label,
  onClick,
  disabled,
  expanded,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  /** Set when the button toggles a panel: reports whether it is open. */
  expanded?: boolean
  children: ReactNode
}) {
  return (
    <button
      aria-expanded={expanded}
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-[32px] shrink-0 items-center justify-center rounded-md text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  )
}

/**
 * Editable sibling list shared by a tile's activities and an activity's
 * subtypes — same rows, same controls, one component. Reorder by dragging a
 * row's grip (or focusing it and using the arrow keys); the pencil opens that
 * row's own editor.
 */
export function EditableActivityList({
  rows,
  subtitle,
  colorFor,
  emptyText,
  onOpen,
  onReorder,
  onHide,
}: {
  rows: ActivityRow[]
  subtitle?: (row: ActivityRow) => string
  /** The colour a row shows (its own or inherited), so the list matches the tiles; none → the default. */
  colorFor?: (row: ActivityRow) => string | null
  emptyText: string
  onOpen: (id: string) => void
  /** The rows' ids in their new order, after a drag or an arrow-key move. */
  onReorder: (orderedIds: string[]) => void
  onHide: (id: string) => void
}) {
  const list = useListReorder({ ids: rows.map((r) => r.id), onReorder })
  if (rows.length === 0) return <p className="text-caption text-ink-dim">{emptyText}</p>
  const byId = new Map(rows.map((r) => [r.id, r]))
  return (
    <ul className="flex flex-col gap-xs">
      {list.order.map((id) => {
        const row = byId.get(id)
        if (!row) return null
        const sub = subtitle?.(row)
        const moving = list.rowProps(row.id)
        return (
          <li
            key={row.id}
            ref={moving.ref}
            data-dragging={moving['data-dragging']}
            className={cn(
              'flex items-center gap-xs rounded-md border border-line-soft bg-bg py-xs pr-xs',
              rows.length > 1 ? 'pl-xs' : 'pl-md',
              list.draggingId === row.id && 'shadow-elevation-2',
            )}
            style={{ ...colorTintStyle(colorFor?.(row) ?? null), ...moving.style }}
          >
            {rows.length > 1 && <DragHandle label={row.name} handle={list.handleProps(row.id)} />}
            <button type="button" onClick={() => onOpen(row.id)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-body font-semibold text-ink">{row.name}</span>
              {sub ? <span className="block truncate text-caption text-ink-dim">{sub}</span> : null}
            </button>
            <RowIconButton label={`Edit ${row.name}`} onClick={() => onOpen(row.id)}>
              <Pencil aria-hidden="true" className="size-[14px]" />
            </RowIconButton>
            <RowIconButton label={`Hide ${row.name}`} onClick={() => onHide(row.id)}>
              <Trash2 aria-hidden="true" className="size-[14px]" />
            </RowIconButton>
          </li>
        )
      })}
    </ul>
  )
}


/** One-line "add" field. `validate` returns an error message to keep the text in place, or null to accept. */
export function AddNameRow({
  label,
  placeholder,
  validate,
  onAdd,
}: {
  label: string
  placeholder: string
  validate: (name: string) => string | null
  onAdd: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      className="flex flex-col gap-xs"
      onSubmit={(e) => {
        e.preventDefault()
        const trimmed = name.trim()
        if (trimmed === '') return
        const problem = validate(trimmed)
        if (problem) {
          setError(problem)
          return
        }
        setError(null)
        onAdd(trimmed)
        setName('')
      }}
    >
      <div className="flex items-center gap-sm">
        <input
          className={cn(fieldClass, 'py-xs')}
          value={name}
          placeholder={placeholder}
          aria-label={label}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
        />
        <Button type="submit" size="inline" className="px-md" disabled={name.trim() === ''}>
          Add
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-caption text-ink-dim">
          {error}
        </p>
      )}
    </form>
  )
}
