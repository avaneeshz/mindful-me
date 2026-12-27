import { useCallback, useState, useSyncExternalStore } from 'react'
import { apiDeleteHeaderButton, apiSetHeaderButtonHidden } from '@/api/headerButtons'
import { apiSetReflectionCardHidden } from '@/api/reflectionCardOverrides'
import { apiCopyHeaderButton, apiCopyStateTile, copyFailureMessage, type CopyStructureResult } from '@/api/structureCopy'
import { isUuid } from '@/domain/headerButtons'
import { makeHeaderButtonClipboard, makeStateTileClipboard, type StructureClipboard } from '@/domain/structureClipboard'
import { describeCopied, describeTransfer, type TransferVerb } from '@/domain/transferWords'
import { getFrame } from '@/lib/frame'
import { readStructureClipboard, subscribeStructureClipboard, writeStructureClipboard } from '@/lib/structureClipboardStore'
import { writeActivityClipboard } from '@/lib/clipboardStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { showNotice } from '@/state/actionNotice'

/** The category something goes into, with its name for the message. */
export interface CategoryRef {
  id: string
  label: string
}

/** One header button or state tile (its card number as text), with its name for the message. */
export interface StructureItem {
  id: string
  name: string
}

export interface UseStructureTransferResult {
  /** False without a backend — copying is server-side. */
  enabled: boolean
  /** How many of this kind are copied and ready to paste. */
  copiedCount: number
  busy: boolean
  /** Remembers these, for a paste. */
  copy: (items: readonly StructureItem[]) => void
  /** `withLog` also brings the logged data. */
  paste: (category: CategoryRef, withLog: boolean) => Promise<void>
  /** Copies straight into a category, leaving the copy buffer alone. */
  copyTo: (items: readonly StructureItem[], category: CategoryRef) => Promise<void>
}

const UNREACHABLE = 'That couldn’t be undone. Check your connection.'

/** Takes copied buttons away again. One with log data can only be hidden. */
async function removeButtons(ids: readonly string[]): Promise<string | null> {
  let hidden = 0
  for (const id of ids) {
    const result = await apiDeleteHeaderButton(id)
    if (result.ok) continue
    if (result.reason !== 'has_history' || !(await apiSetHeaderButtonHidden(id, true))) return UNREACHABLE
    hidden += 1
  }
  return hidden > 0 ? 'Undone. The copy has log data, so it is kept with your hidden items.' : null
}

/** State tiles are never deleted, only hidden — the same as their bin does. */
async function removeTiles(ids: readonly string[]): Promise<string | null> {
  for (const id of ids) if (!(await apiSetReflectionCardHidden(Number(id), true)).ok) return UNREACHABLE
  return 'Undone. The copy is kept in Settings → Hidden items.'
}

/**
 * Copy / paste for header buttons (`tileCard`: those of one state tile, or null for the header's) or
 * for state tiles. Copying remembers ids on this device (and the frame they were in); pasting goes
 * through the server, which names a copy "Name (n)" when the destination already has that name and
 * copies the structure only unless the log data was asked for. `reload` refreshes the screen after.
 * Every outcome is one `showNotice` with Undo.
 */
export function useStructureTransfer(
  kind: StructureClipboard['kind'],
  reload: () => void,
  tileCard: number | null = null,
): UseStructureTransferResult {
  const stored = useSyncExternalStore(subscribeStructureClipboard, readStructureClipboard, () => null)
  const clipboard = stored?.kind === kind ? stored : null
  const copiedIds = !clipboard ? [] : clipboard.kind === 'header-buttons' ? clipboard.ids : clipboard.cards.map(String)
  const [busy, setBusy] = useState(false)
  const noun = kind === 'header-buttons' ? 'button' : 'state tile'

  const copy = useCallback(
    (items: readonly StructureItem[]): void => {
      const ids = items.map((item) => item.id)
      const next = kind === 'header-buttons' ? makeHeaderButtonClipboard(getFrame(), ids) : makeStateTileClipboard(getFrame(), ids.map(Number))
      if (!next) return
      // One copy at a time: the latest one is what a paste means, wherever it was made.
      writeActivityClipboard(null)
      writeStructureClipboard(next)
      showNotice(
        describeCopied(
          items.map((item) => item.name),
          noun,
        ),
      )
    },
    [kind, noun],
  )

  async function run(
    verb: TransferVerb,
    items: readonly { id: string; name?: string }[],
    frame: number,
    category: CategoryRef,
    withLog: boolean,
  ): Promise<void> {
    if (busy || items.length === 0) return
    setBusy(true)
    const created: string[] = []
    let problem: string | null = null
    try {
      for (const { id } of items) {
        const result: CopyStructureResult =
          kind === 'header-buttons'
            ? await apiCopyHeaderButton(id, isUuid(category.id) ? category.id : null, tileCard, withLog)
            : await apiCopyStateTile(Number(id), frame, category.id, withLog)
        if (!result.ok) {
          problem = copyFailureMessage(result)
          break
        }
        created.push(result.id)
      }
      if (created.length > 0) reload()
    } finally {
      setBusy(false)
    }
    const names = items.map((item) => item.name)
    showNotice(
      describeTransfer(verb, names, noun, category.label, created.length, problem),
      created.length === 0
        ? undefined
        : async () => {
            const kept = await (kind === 'header-buttons' ? removeButtons(created) : removeTiles(created))
            reload()
            return kept
          },
    )
  }

  return {
    enabled: supabaseConfigured,
    copiedCount: copiedIds.length,
    busy,
    copy,
    paste: async (category, withLog) => {
      if (clipboard) {
        await run(
          'Pasted',
          copiedIds.map((id) => ({ id })),
          clipboard.frame,
          category,
          withLog,
        )
      }
    },
    copyTo: (items, category) => run('Copied', items, getFrame(), category, false),
  }
}
