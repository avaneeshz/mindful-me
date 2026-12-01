import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSessionStorage } from './storage'

/** A tiny stand-in for a browser storage area that can be told to refuse writes. */
function fakeArea(refuse: () => boolean = () => false) {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (refuse()) throw new Error('QuotaExceededError')
      data.set(k, v)
    },
    removeItem: (k: string) => void data.delete(k),
  }
}

let refuseLocal = false
let local: ReturnType<typeof fakeArea>
let tab: ReturnType<typeof fakeArea>

beforeEach(() => {
  refuseLocal = false
  local = fakeArea(() => refuseLocal)
  tab = fakeArea()
  vi.stubGlobal('window', { localStorage: local, sessionStorage: tab })
})
afterEach(() => vi.unstubAllGlobals())

describe('createSessionStorage', () => {
  it('stores and reads normally when the device has room', () => {
    const fallback = vi.fn()
    const store = createSessionStorage(fallback)
    store.setItem('k', 'v')
    expect(local.data.get('k')).toBe('v')
    expect(store.getItem('k')).toBe('v')
    expect(fallback).not.toHaveBeenCalled()
  })

  it('frees the old copy and saves again when the device refuses a replacement', () => {
    const fallback = vi.fn()
    const store = createSessionStorage(fallback)
    store.setItem('k', 'old')
    // Refuses only while the old copy is still there, as a nearly full device does.
    local.setItem = (k, v) => {
      if (local.data.has(k)) throw new Error('QuotaExceededError')
      local.data.set(k, v)
    }
    store.setItem('k', 'new')
    expect(local.data.get('k')).toBe('new')
    expect(store.getItem('k')).toBe('new')
    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it('keeps the newest session for this tab when the device keeps refusing, and says so', () => {
    const fallback = vi.fn()
    const store = createSessionStorage(fallback)
    store.setItem('k', 'old')
    refuseLocal = true
    store.setItem('k', 'new')
    expect(store.getItem('k')).toBe('new') // not the stale 'old' that was freed
    expect(tab.data.get('k')).toBe('new')
    expect(fallback).toHaveBeenCalledWith('k', expect.stringContaining('full'))
    store.removeItem('k')
    expect(store.getItem('k')).toBeNull()
  })

  it('goes back to the device once it has room again', () => {
    const store = createSessionStorage()
    refuseLocal = true
    store.setItem('k', 'a')
    refuseLocal = false
    store.setItem('k', 'b')
    expect(local.data.get('k')).toBe('b')
    expect(store.getItem('k')).toBe('b')
  })
})
