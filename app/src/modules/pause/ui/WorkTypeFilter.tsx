import * as Popover from '@radix-ui/react-popover'
import { Check, ChevronDown, Settings2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { sortedWorkTypes, toggleHidden } from '../domain/board'
import type { PauseWorkType } from '../domain/types'

/** The toggle at the top of the board: pick which types of work are on screen (any combination). */
export function WorkTypeFilter({
  label,
  workTypes,
  hidden,
  onChange,
  onManage,
}: {
  label: string
  workTypes: PauseWorkType[]
  hidden: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  onManage: () => void
}) {
  const types = sortedWorkTypes(workTypes)
  const shown = types.filter((t) => !hidden.has(t.id)).length
  const summary = shown === types.length ? 'All' : `${shown} of ${types.length}`

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="outline" aria-label={`${label}: ${summary} shown`}>
          {label}
          <span className="rounded-full bg-ink/10 px-sm text-caption">{types.length === 0 ? 'None yet' : summary}</span>
          <ChevronDown aria-hidden="true" className="size-[14px]" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-[min(280px,calc(100vw-32px))] rounded-md border border-line bg-surface p-sm shadow-elevation-2"
        >
          {types.length === 0 ? (
            <p className="px-sm py-md text-body text-ink-dim">No types yet. Add the first one to start tagging tickets.</p>
          ) : (
            <>
              <div className="flex items-center justify-between px-sm pb-sm">
                <Button variant="accent" size="inline" onClick={() => onChange(new Set())} disabled={hidden.size === 0}>
                  Select all
                </Button>
                <Button
                  variant="accent"
                  size="inline"
                  onClick={() => onChange(new Set(types.map((t) => t.id)))}
                  disabled={shown === 0}
                >
                  Clear
                </Button>
              </div>
              <ul className="flex max-h-[280px] flex-col overflow-y-auto" role="group" aria-label={label}>
                {types.map((type) => {
                  const on = !hidden.has(type.id)
                  return (
                    <li key={type.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => onChange(toggleHidden(hidden, type.id))}
                        className="flex min-h-control w-full items-center gap-md rounded-sm px-sm text-left text-body text-ink hover:bg-ink/10"
                      >
                        <span
                          className={cn(
                            'flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border',
                            on ? 'border-inv-bg bg-inv-bg text-inv-ink' : 'border-line',
                          )}
                        >
                          {on ? <Check aria-hidden="true" className="size-[12px]" /> : null}
                        </span>
                        <span className="truncate">{type.name}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          <div className="mt-sm border-t border-line-soft pt-sm">
            <Popover.Close asChild>
              <Button variant="accent" size="inline" className="gap-sm px-sm" onClick={onManage}>
                <Settings2 aria-hidden="true" className="size-[14px]" />
                Add or edit types
              </Button>
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

