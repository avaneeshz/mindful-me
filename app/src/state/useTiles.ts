import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiCreateTile,
  apiDeleteTile,
  apiListTiles,
  apiProvisionDefaultTiles,
  apiReorderTiles,
  apiSetTileColor,
  apiSetTileHidden,
  apiUpdateTile,
  type TileDto,
} from '@/api/tiles'
import { CATEGORIES, CATEGORY_ORDER } from '@/data/activities'
import type { CategoryId } from '@/domain/types'
import { generateId } from '@/domain/scheduling'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { fromBoolean, fromRejectable, serverWrite, type WriteOutcome } from './serverWrite'

/** Matches `provision_default_tiles()`'s own seed exactly (`20260924060000_tiles.sql`) — Lucide icon names can't be recovered from `CATEGORIES[id].icon` (a component reference, not a stable string), so this is the one place both have to be kept in sync by hand. */
const LOCAL_ONLY_TILE_ICON: Record<CategoryId, string> = {
  sleep: 'Moon',
  food: 'Utensils',
  care: 'Droplet',
  downtime: 'Tv',
  movement: 'Footprints',
  work: 'Rocket',
  nature: 'Leaf',
  growth: 'Sparkles',
  home: 'Home',
}

export type TilesStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseTilesResult {
  tiles: TileDto[]
  status: TilesStatus
  error: string | null
  addTile: (label: string, iconKey: string) => TileDto
  renameTile: (id: string, label: string, iconKey: string) => void
  /** `null` clears the tile's colour back to the monochrome default. */
  setTileColor: (id: string, color: string | null) => void
  hideTile: (id: string) => void
  unhideTile: (id: string) => void
  /** Resolves with whether the server kept the new order. */
  reorder: (orderedIds: string[]) => Promise<boolean>
  /** Resolves once the server has confirmed the delete. See `apiDeleteTile`'s `reason` for why it might not have happened. */
  deleteTile: (id: string) => Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }>
  /** Re-reads the tiles from the server (after a server-side change such as making a main tile). */
  reload: () => Promise<void>
}

/** A read-only preview built from the legacy static catalog, so the editor is still meaningfully usable with zero backend configured (rule 6) — mutations here only ever touch in-memory state for the session; there is nowhere to persist them without a real `tiles` table. */
function localOnlyDefaults(): TileDto[] {
  return CATEGORY_ORDER.map((id, index) => ({
    id,
    label: CATEGORIES[id].label,
    iconKey: LOCAL_ONLY_TILE_ICON[id],
    sortOrder: index,
    hidden: false,
    color: null,
  }))
}

/**
 * The effective per-user tile list: fetched from the server with a
 * one-time provision-on-empty bootstrap (mirrors `useHeaderButtons`'s own
 * shape exactly), or a static read-only preview with zero backend
 * configured. Every change goes through `serverWrite`: shown at once, kept
 * only if the server confirms it, rolled back with an on-screen notice if
 * not. Nothing is stored on the device; a reload re-fetches from the server.
 */


export function useTiles(): UseTilesResult {
  const [tiles, setTiles] = useState<TileDto[]>(() => (supabaseConfigured ? [] : localOnlyDefaults()))
  const tilesRef = useRef(tiles)
  tilesRef.current = tiles
  const [status, setStatus] = useState<TilesStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)

  useEffect(() => {
    if (hasFetchedRef.current) return
    if (!supabaseConfigured) {
      setStatus('ready')
      return
    }
    hasFetchedRef.current = true
    let cancelled = false
    setStatus('loading')

    async function loadAndProvisionIfNeeded(): Promise<void> {
      let server = await apiListTiles()
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your tiles right now.')
        return
      }
      if (server.length === 0) {
        const provisioned = await apiProvisionDefaultTiles()
        if (cancelled) return
        if (provisioned) {
          server = await apiListTiles()
          if (cancelled) return
        }
      }
      if (server === null) {
        setStatus('error')
        setError('Could not load your tiles right now.')
        return
      }
      setTiles(server)
      setStatus('ready')
    }

    void loadAndProvisionIfNeeded()
    return () => {
      cancelled = true
    }
  }, [])

  const addTile = useCallback(
    (label: string, iconKey: string): TileDto => {
      const id = generateId()
      const maxSortOrder = tilesRef.current.reduce((max, t) => Math.max(max, t.sortOrder), -1)
      const created: TileDto = { id, label, iconKey, sortOrder: maxSortOrder + 1, hidden: false, color: null }
      if (!supabaseConfigured) {
        setTiles((prev) => [...prev, created])
        return created
      }
      void serverWrite({
        failure: `Couldn’t add tile “${label}”.`,
        label: `Add tile “${label}”`,
        key: `tile:${id}`,
        apply: () => setTiles((prev) => (prev.some((t) => t.id === id) ? prev : [...prev, created])),
        rollback: () => setTiles((prev) => prev.filter((t) => t.id !== id)),
        run: async () => fromRejectable(await apiCreateTile(id, label, iconKey)),
      })
      return created
    },
    [],
  )

  /** Changes one tile's fields on screen, sends them, and restores the tile's previous fields if the server doesn't confirm. */
  const patchTile = useCallback(
    (id: string, patch: Partial<TileDto>, words: { failure: string; label: string }, run: () => Promise<WriteOutcome<unknown>>): void => {
      if (!supabaseConfigured) {
        setTiles((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))
        return
      }
      const before = tilesRef.current.find((t) => t.id === id)
      const previous: Partial<TileDto> = before ? Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof TileDto]])) : {}
      void serverWrite({
        ...words,
        key: `tile:${id}`,
        apply: () => setTiles((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t))),
        rollback: () => setTiles((prev) => prev.map((t) => (t.id === id ? { ...t, ...previous } : t))),
        run,
      })
    },
    [],
  )

  const renameTile = useCallback(
    (id: string, label: string, iconKey: string): void =>
      patchTile(id, { label, iconKey }, { failure: `Couldn’t save tile “${label}”.`, label: `Edit tile “${label}”` }, async () =>
        fromRejectable(await apiUpdateTile(id, label, iconKey)),
      ),
    [patchTile],
  )

  const setTileColor = useCallback(
    (id: string, color: string | null): void => {
      const name = tilesRef.current.find((t) => t.id === id)?.label ?? 'this tile'
      patchTile(id, { color }, { failure: `Couldn’t change the colour of “${name}”.`, label: `Set tile colour${color ? ` ${color}` : ' to default'}` }, async () =>
        fromBoolean(await apiSetTileColor(id, color)),
      )
    },
    [patchTile],
  )

  const setHidden = useCallback(
    (id: string, hidden: boolean): void => {
      const name = tilesRef.current.find((t) => t.id === id)?.label ?? 'this tile'
      patchTile(id, { hidden }, { failure: `Couldn’t ${hidden ? 'hide' : 'restore'} tile “${name}”.`, label: `${hidden ? 'Hide' : 'Restore'} tile “${name}”` }, async () =>
        fromBoolean(await apiSetTileHidden(id, hidden)),
      )
    },
    [patchTile],
  )

  const hideTile = useCallback((id: string) => setHidden(id, true), [setHidden])
  const unhideTile = useCallback((id: string) => setHidden(id, false), [setHidden])

  const reorder = useCallback(async (orderedIds: string[]): Promise<boolean> => {
    const orderIndex = new Map(orderedIds.map((id, index) => [id, index]))
    const apply = () => setTiles((prev) => prev.map((t) => (orderIndex.has(t.id) ? { ...t, sortOrder: orderIndex.get(t.id)! } : t)))
    if (!supabaseConfigured) {
      apply()
      return true
    }
    const previousOrder = new Map(tilesRef.current.map((t) => [t.id, t.sortOrder]))
    const saved = await serverWrite({
      failure: 'Couldn’t save the new tile order.',
      label: 'Reorder tiles',
      key: 'tile:order',
      apply,
      rollback: () => setTiles((prev) => prev.map((t) => (previousOrder.has(t.id) ? { ...t, sortOrder: previousOrder.get(t.id)! } : t))),
      run: async () => fromBoolean(await apiReorderTiles(orderedIds)),
    })
    return saved.ok
  }, [])

  const deleteTile = useCallback(
    async (id: string): Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }> => {
      // Zero backend configured (rule 6): every OTHER mutation here
      // (add/rename/hide/reorder) updates local state unconditionally —
      // delete used to be the one exception, returning an `'unreachable'`
      // error that implied a transient problem a retry could fix, when in
      // this mode it never can (found in review). There's no real
      // server-side history to check in this mode either, so the delete
      // always succeeds locally, consistent with the rest of the preview.
      if (!supabaseConfigured) {
        setTiles((prev) => prev.filter((t) => t.id !== id))
        return { ok: true }
      }
      const result = await apiDeleteTile(id)
      if (result.ok) setTiles((prev) => prev.filter((t) => t.id !== id))
      return result
    },
    [],
  )

  const reload = useCallback(async (): Promise<void> => {
    const server = await apiListTiles()
    if (server === null) return
    setTiles(server)
  }, [])

  return { tiles, status, error, reload, addTile, renameTile, setTileColor, hideTile, unhideTile, reorder, deleteTile }
}
