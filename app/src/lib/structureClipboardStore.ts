import { parseStructureClipboard, type StructureClipboard } from '@/domain/structureClipboard'
import { readStoredJSON, writeStoredJSON } from '@/lib/storage'

/** The copy buffer for header buttons and state tiles: ids only, kept on the device so it survives a frame switch. */
const KEY = 'mindful-me:clipboard:structures'

type Listener = () => void
const listeners = new Set<Listener>()
let current: StructureClipboard | null | undefined

export function readStructureClipboard(): StructureClipboard | null {
  if (current === undefined) current = parseStructureClipboard(readStoredJSON(KEY))
  return current
}

export function writeStructureClipboard(value: StructureClipboard | null): void {
  current = value
  writeStoredJSON(KEY, value)
  listeners.forEach((listener) => listener())
}

export function subscribeStructureClipboard(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
