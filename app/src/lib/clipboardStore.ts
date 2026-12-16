import { parseActivityClipboard, type ActivityClipboard } from '@/domain/activityClipboard'
import { readStoredJSON, writeStoredJSON } from '@/lib/storage'

/**
 * The copy buffer, kept on the device so a copy survives switching frames (which reloads the app)
 * and is shared by every part of the screen. Not account data: it holds only ids.
 */
const KEY = 'mindful-me:clipboard:activities'

type Listener = () => void
const listeners = new Set<Listener>()
let current: ActivityClipboard | null | undefined

export function readActivityClipboard(): ActivityClipboard | null {
  if (current === undefined) current = parseActivityClipboard(readStoredJSON(KEY))
  return current
}

export function writeActivityClipboard(value: ActivityClipboard | null): void {
  current = value
  writeStoredJSON(KEY, value)
  listeners.forEach((listener) => listener())
}

export function subscribeActivityClipboard(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
