import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { fieldClass } from '@/components/ui/formField'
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
