import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cacheGet,
  cacheKeys,
  flushDeviceCache,
  initDeviceCache,
  isDeviceCacheActive,
  resetDeviceCacheForTests,
} from './deviceCache'
import { listStoredKeys, readStoredJSON, removeStored, tryWriteStoredJSON, writeStoredJSON } from './storage'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}

const realWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
let local: ReturnType<typeof memoryStorage>

beforeEach(() => {
  resetDeviceCacheForTests()
  globalThis.indexedDB = new IDBFactory()
  local = memoryStorage()
  Object.defineProperty(globalThis, 'window', { value: { localStorage: local }, configurable: true })
})

afterEach(() => {
  resetDeviceCacheForTests()
  if (realWindow) Object.defineProperty(globalThis, 'window', realWindow)
  else delete (globalThis as { window?: unknown }).window
})

/** A fresh start of the app on the same device: memory gone, disk kept. */
async function restart(): Promise<void> {
  await flushDeviceCache()
  resetDeviceCacheForTests()
  expect(await initDeviceCache()).toBe(true)
}

describe('the large device cache', () => {
  it('moves caches out of localStorage at start, and leaves everything else there', async () => {
    local.map.set('mindful-me:header-buttons:snapshot:f2', '[{"id":"b1"}]')
    local.map.set('mindful-me:board:2026-12-16', '[]')
    local.map.set('sb-ref-auth-token', '{"refresh_token":"rt"}')
    local.map.set('mindful-me:syncQueue:v1', '[]')

    expect(await initDeviceCache()).toBe(true)

    expect([...local.map.keys()].sort()).toEqual(['mindful-me:syncQueue:v1', 'sb-ref-auth-token'])
    expect(readStoredJSON('mindful-me:header-buttons:snapshot:f2')).toEqual([{ id: 'b1' }])
    expect(listStoredKeys().sort()).toEqual([
      'mindful-me:board:2026-12-16',
      'mindful-me:header-buttons:snapshot:f2',
      'mindful-me:syncQueue:v1',
      'sb-ref-auth-token',
    ])
  })

  it('keeps cache writes across a restart without touching localStorage', async () => {
    await initDeviceCache()
    expect(tryWriteStoredJSON('mindful-me:notes:journal', [{ id: 'n1' }])).toBe(true)
    writeStoredJSON('mindful-me:frame', 2)
    expect(local.map.has('mindful-me:notes:journal')).toBe(false)
    expect(local.map.get('mindful-me:frame')).toBe('2')

    await restart()
    expect(readStoredJSON('mindful-me:notes:journal')).toEqual([{ id: 'n1' }])
  })

  it('removes entries from disk too', async () => {
    await initDeviceCache()
    writeStoredJSON('mindful-me:board:2026-01-01', [])
    removeStored('mindful-me:board:2026-01-01')
    await restart()
    expect(cacheKeys()).toEqual([])
  })

  it('lets what a localStorage-only session wrote win over the older copy on disk', async () => {
    await initDeviceCache()
    writeStoredJSON('mindful-me:board:2026-12-16', ['old'])
    await flushDeviceCache()
    resetDeviceCacheForTests()
    // That session's start-up fell back to localStorage and wrote there.
    local.map.set('mindful-me:board:2026-12-16', '["new"]')
    await initDeviceCache()
    expect(cacheGet('mindful-me:board:2026-12-16')).toBe('["new"]')
    expect(local.map.size).toBe(0)
  })

  it('without IndexedDB, keeps using localStorage exactly as before', async () => {
    delete (globalThis as { indexedDB?: unknown }).indexedDB
    expect(await initDeviceCache()).toBe(false)
    expect(isDeviceCacheActive()).toBe(false)
    writeStoredJSON('mindful-me:board:2026-12-16', [])
    expect(local.map.get('mindful-me:board:2026-12-16')).toBe('[]')
  })

  it('gives up after the timeout and leaves localStorage untouched when IndexedDB never answers', async () => {
    globalThis.indexedDB = { open: () => ({}) } as unknown as IDBFactory
    local.map.set('mindful-me:board:2026-12-16', '["kept"]')
    expect(await initDeviceCache(20)).toBe(false)
    expect(readStoredJSON('mindful-me:board:2026-12-16')).toEqual(['kept'])
  })
})
