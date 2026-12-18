import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { authStorage, setStorageFullHandler } from '@/lib/authStorage'
import { getStorageHealth, resetStorageHealthForTests } from '@/lib/storageHealth'
import { freeDeviceStorage } from './deviceStorageCleanup'

/** A browser-like store that refuses writes past `quota` characters, like a full device. */
function quotaStorage(quota: number) {
  const map = new Map<string, string>()
  const used = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0)
  return {
    map,
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const previous = map.has(k) ? k.length + map.get(k)!.length : 0
      if (used() - previous + k.length + v.length > quota) {
        const error = new Error('The quota has been exceeded.')
        error.name = 'QuotaExceededError'
        throw error
      }
      map.set(k, v)
    },
    removeItem: (k: string) => void map.delete(k),
  }
}

const NOW = new Date(2026, 11, 16, 12)
const SESSION_KEY = 'sb-ref-auth-token'
const SESSION = JSON.stringify({ access_token: 'a'.repeat(900), refresh_token: 'rt-2' })
const realWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
let store: ReturnType<typeof quotaStorage>

beforeEach(() => {
  resetStorageHealthForTests()
  store = quotaStorage(20_000)
  Object.defineProperty(globalThis, 'window', { value: { localStorage: store }, configurable: true })
})

afterEach(() => {
  setStorageFullHandler(null)
  if (realWindow) Object.defineProperty(globalThis, 'window', realWindow)
  else delete (globalThis as { window?: unknown }).window
})

/** Fills the store with old board days until only `left` characters remain. */
function fillWithOldDays(left: number): void {
  let day = 0
  for (;;) {
    const key = `mindful-me:board:2026-0${1 + Math.floor(day / 28)}-${String(1 + (day % 28)).padStart(2, '0')}`
    const free = 20_000 - [...store.map].reduce((n, [k, v]) => n + k.length + v.length, 0)
    if (free - left <= key.length + 1) return
    store.map.set(key, 'x'.repeat(Math.min(1_000, free - left - key.length)))
    day += 1
  }
}

describe('keeping the sign-in on a full device', () => {
  it('without clean-up, a full device refuses the rotated session (the old sign-out bug)', () => {
    fillWithOldDays(50)
    expect(() => authStorage.setItem(SESSION_KEY, SESSION)).toThrow('quota')
    expect(store.getItem(SESSION_KEY)).toBeNull()
    expect(getStorageHealth().deviceStorageFull).toBe(true)
  })

  it('makes room from old cached days and saves the session', () => {
    fillWithOldDays(50)
    setStorageFullHandler(() => freeDeviceStorage({ urgent: true, serverBacked: true }, NOW))
    authStorage.setItem(SESSION_KEY, SESSION)
    expect(store.getItem(SESSION_KEY)).toBe(SESSION)
    expect(getStorageHealth().deviceStorageFull).toBe(false)
  })

  it('never makes room by dropping a day with a change still waiting to sync', () => {
    fillWithOldDays(50)
    const days = [...store.map.keys()]
    // Every cached day is mentioned by the queue: nothing may go, so the save is refused.
    store.map.delete(days[0])
    store.map.set('mindful-me:syncQueue:v1', JSON.stringify(days.slice(1).map((k) => ({ referenceDateISO: k.slice(-10) }))))
    setStorageFullHandler(() => freeDeviceStorage({ urgent: true, serverBacked: true }, NOW))
    expect(() => authStorage.setItem(SESSION_KEY, SESSION)).toThrow('quota')
    expect(days.slice(1).every((k) => store.map.has(k))).toBe(true)
  })
})

describe('routine clean-up', () => {
  it('signed in with nothing waiting to be sent, removes every device copy of the account’s data', () => {
    store.map.set('mindful-me:board:2026-01-05', '[]')
    store.map.set('mindful-me:board:2026-12-10', '[]')
    store.map.set('mindful-me:dismissed:2026-12-01', '[]')
    store.map.set('mindful-me:header-buttons:snapshot:f2', '[]')
    store.map.set(SESSION_KEY, SESSION)
    expect(freeDeviceStorage({ urgent: false, serverBacked: true }, NOW)).toBe(4)
    expect([...store.map.keys()].sort()).toEqual([SESSION_KEY])
  })

  it('while an older change is still waiting to be sent, drops only copies past the kept window', () => {
    store.map.set('mindful-me:syncQueue:v1', JSON.stringify([{ id: 'q', referenceDateISO: '2026-12-10' }]))
    store.map.set('mindful-me:board:2026-01-05', '[]')
    store.map.set('mindful-me:board:2026-12-10', '[]')
    store.map.set('mindful-me:header-buttons:snapshot:f2', '[]')
    expect(freeDeviceStorage({ urgent: false, serverBacked: true }, NOW)).toBe(1)
    expect(store.map.has('mindful-me:board:2026-12-10')).toBe(true)
    expect(store.map.has('mindful-me:header-buttons:snapshot:f2')).toBe(true)
  })
})
