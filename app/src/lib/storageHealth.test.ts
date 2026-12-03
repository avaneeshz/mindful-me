import { beforeEach, describe, expect, it } from 'vitest'
import { checkDeviceStorage, getStorageHealth, reportStoreWrite, resetStorageHealthForTests } from './storageHealth'

describe('device storage health', () => {
  beforeEach(resetStorageHealthForTests)

  it('flags a refused write and clears once that store writes again', () => {
    reportStoreWrite('sync-queue', false)
    expect(getStorageHealth().deviceStorageFull).toBe(true)
    reportStoreWrite('sync-queue', true)
    expect(getStorageHealth().deviceStorageFull).toBe(false)
  })

  it('stays flagged while any store is still failing', () => {
    reportStoreWrite('day-cache', false)
    reportStoreWrite('sync-queue', true)
    expect(getStorageHealth().deviceStorageFull).toBe(true)
    reportStoreWrite('day-cache', true)
    expect(getStorageHealth().deviceStorageFull).toBe(false)
  })

  it('flags blocked storage when the browser refuses a test write, and clears when it allows it', () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, 'window')
    const make = (throws: boolean) => ({
      localStorage: {
        setItem: () => { if (throws) throw new Error('QuotaExceededError') },
        getItem: () => '1',
        removeItem: () => {},
      },
    })
    try {
      Object.defineProperty(globalThis, 'window', { value: make(true), configurable: true })
      checkDeviceStorage()
      expect(getStorageHealth().storageBlocked).toBe(true)
      Object.defineProperty(globalThis, 'window', { value: make(false), configurable: true })
      checkDeviceStorage()
      expect(getStorageHealth().storageBlocked).toBe(false)
    } finally {
      if (real) Object.defineProperty(globalThis, 'window', real)
      else delete (globalThis as { window?: unknown }).window
    }
  })
})
