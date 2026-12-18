import { useCallback, useEffect, useRef, useState } from 'react'
import { apiListFrameNames, apiSetFrameName } from '@/api/frameNames'
import { normalizeFrameName, parseFrameNames, type FrameNames } from '@/domain/frameNames'
import { readStoredJSON, writeStoredJSON } from '@/lib/storage'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { useAccountOwner } from '@/state/useAccountOwner'
import { fromBoolean, serverWrite } from './serverWrite'

/** The no-backend preview's on-device names. */
const cacheKey = (owner: string) => `mindful-me:frame-names:${owner}`
/** Renames an older version of the app left unsent on this device (frame -> name, `null` = default). Only ever emptied now. */
const outboxKey = (owner: string) => `mindful-me:frame-names:outbox:${owner}`

function loadOutbox(owner: string): Record<string, string | null> {
  const stored = readStoredJSON(outboxKey(owner))
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, string | null>) : {}
}

function setOutbox(owner: string, frame: number, name: string | null | undefined): void {
  const outbox = loadOutbox(owner)
  if (name === undefined) delete outbox[String(frame)]
  else outbox[String(frame)] = name
  writeStoredJSON(outboxKey(owner), outbox)
}

async function flushOutbox(owner: string): Promise<void> {
  for (const [key, name] of Object.entries(loadOutbox(owner))) {
    if (await apiSetFrameName(Number(key), name)) setOutbox(owner, Number(key), undefined)
  }
}

export interface UseFrameNamesResult {
  /** Names the user gave frames; a frame with no entry shows its default. */
  names: FrameNames
  /** Renames a frame. Sent straight to the server; an empty name restores the default. */
  rename: (frame: number, rawName: string) => void
}

/**
 * The user's frame names, read from the server. A rename shows at once and
 * is sent straight away; if the server doesn't confirm it, the old name comes
 * back and an on-screen notice says so. Nothing is stored on the device while
 * signed in (the no-backend preview keeps its names on the device). Renames
 * an older version left in this device's outbox are sent once before the
 * first read, so none is lost in the move.
 */
export function useFrameNames(): UseFrameNamesResult {
  const owner = useAccountOwner()
  const serverMode = supabaseConfigured && owner !== null && owner !== 'local'
  const [names, setNames] = useState<FrameNames>(() =>
    owner && !(supabaseConfigured && owner !== 'local') ? parseFrameNames(readStoredJSON(cacheKey(owner))) : {},
  )
  const namesRef = useRef(names)
  namesRef.current = names

  useEffect(() => {
    if (!owner) {
      setNames({})
      return
    }
    if (!supabaseConfigured || owner === 'local') {
      setNames(parseFrameNames(readStoredJSON(cacheKey(owner))))
      return
    }
    setNames({})
    let cancelled = false
    void (async () => {
      await flushOutbox(owner)
      const server = await apiListFrameNames()
      if (cancelled || server === null) return
      setNames({ ...server })
    })()
    return () => {
      cancelled = true
    }
  }, [owner])

  const rename = useCallback(
    (frame: number, rawName: string) => {
      if (!owner) return
      const name = normalizeFrameName(rawName)
      const put = (value: string | null | undefined) =>
        setNames((current) => {
          const next: Partial<Record<number, string>> = { ...current }
          if (value === null || value === undefined) delete next[frame]
          else next[frame] = value
          return next
        })
      if (!serverMode) {
        setNames((current) => {
          const next: Partial<Record<number, string>> = { ...current }
          if (name === null) delete next[frame]
          else next[frame] = name
          writeStoredJSON(cacheKey(owner), next)
          return next
        })
        return
      }
      const before = namesRef.current[frame]
      void serverWrite({
        failure: name === null ? `Couldn’t reset the name of Frame ${frame}.` : `Couldn’t rename Frame ${frame} to “${name}”.`,
        label: name === null ? `Reset the name of Frame ${frame}` : `Rename Frame ${frame} to “${name}”`,
        key: `frameName:${frame}`,
        apply: () => put(name),
        rollback: () => put(before),
        run: async () => fromBoolean(await apiSetFrameName(frame, name)),
      })
    },
    [owner, serverMode],
  )

  return { names, rename }
}
