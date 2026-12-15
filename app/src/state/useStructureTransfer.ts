import { useCallback, useState, useSyncExternalStore } from 'react'
import { apiCopyHeaderButton, apiCopyStateTile, copyFailureMessage, type CopyStructureResult } from '@/api/structureCopy'
import {
  describeStructureCount,
  describeStructureResult,
  makeHeaderButtonClipboard,
  makeStateTileClipboard,
  type StructureClipboard,
} from '@/domain/structureClipboard'
import { getFrame } from '@/lib/frame'
import { readStructureClipboard, subscribeStructureClipboard, writeStructureClipboard } from '@/lib/structureClipboardStore'
import { supabaseConfigured } from '@/lib/supabaseClient'

export interface UseStructureTransferResult {
  /** False without a backend — pasting is a server-side copy. */
  enabled: boolean
  clipboard: StructureClipboard | null
  busy: boolean
  /** The last outcome, for an on-screen status line. */
  message: string | null
  clearMessage: () => void
  copyButtons: (ids: readonly string[]) => void
  copyTiles: (cards: readonly number[]) => void
  /** `groupId` is the category it lands in; `tileCard` makes it one of that state tile's buttons. */
  pasteButtons: (groupId: string | null, tileCard: number | null, withLog: boolean) => Promise<void>
  pasteTiles: (groupId: string | null, withLog: boolean) => Promise<void>
}

/**
 * Copy / paste for header buttons and state tiles. Copying remembers ids on this device (and the
 * frame they were in); pasting goes through the server (`copy_header_button` / `copy_state_tile`),
 * which names a copy "Name (n)" when the destination already has that name and copies the
 * structure only unless the log data was asked for. `reload` refreshes the screen after a paste.
 */
export function useStructureTransfer(reload: () => void | Promise<void>): UseStructureTransferResult {
  const clipboard = useSyncExternalStore(subscribeStructureClipboard, readStructureClipboard, () => null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const copyButtons = useCallback((ids: readonly string[]): void => {
    const next = makeHeaderButtonClipboard(getFrame(), ids)
    if (!next || next.kind !== 'header-buttons') return
    writeStructureClipboard(next)
    setMessage(`Copied ${describeStructureCount('header-buttons', next.ids.length)}. Choose a category and paste.`)
  }, [])

  const copyTiles = useCallback((cards: readonly number[]): void => {
    const next = makeStateTileClipboard(getFrame(), cards)
    if (!next || next.kind !== 'state-tiles') return
    writeStructureClipboard(next)
    setMessage(`Copied ${describeStructureCount('state-tiles', next.cards.length)}. Choose a category and paste.`)
  }, [])

  const run = useCallback(
    async (
      kind: StructureClipboard['kind'],
      count: number,
      one: (index: number) => Promise<CopyStructureResult>,
    ): Promise<void> => {
      setBusy(true)
      setMessage(null)
      let done = 0
      let error: string | null = null
      try {
        for (let i = 0; i < count; i += 1) {
          const result = await one(i)
          if (result.ok) done += 1
          else {
            error = copyFailureMessage(result.reason)
            break
          }
        }
        if (done > 0) await reload()
        setMessage(describeStructureResult(kind, done, count, error))
      } finally {
        setBusy(false)
      }
    },
    [reload],
  )

  const pasteButtons = useCallback(
    async (groupId: string | null, tileCard: number | null, withLog: boolean): Promise<void> => {
      if (!clipboard || clipboard.kind !== 'header-buttons') return
      const ids = clipboard.ids
      await run('header-buttons', ids.length, (i) => apiCopyHeaderButton(ids[i]!, groupId, tileCard, withLog))
    },
    [clipboard, run],
  )

  const pasteTiles = useCallback(
    async (groupId: string | null, withLog: boolean): Promise<void> => {
      if (!clipboard || clipboard.kind !== 'state-tiles') return
      const { cards, frame } = clipboard
      await run('state-tiles', cards.length, (i) => apiCopyStateTile(cards[i]!, frame, groupId, withLog))
    },
    [clipboard, run],
  )

  return {
    enabled: supabaseConfigured,
    clipboard,
    busy,
    message,
    clearMessage: useCallback(() => setMessage(null), []),
    copyButtons,
    copyTiles,
    pasteButtons,
    pasteTiles,
  }
}
