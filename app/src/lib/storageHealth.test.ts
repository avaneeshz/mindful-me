import { beforeEach, describe, expect, it } from 'vitest'
import { getStorageHealth, reportStoreWrite, resetStorageHealthForTests } from './storageHealth'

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
})
