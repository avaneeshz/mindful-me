import { describe, expect, it } from 'vitest'
import { addDaysISO, protectedDates, selectDisposableKeys, type RetentionInput } from './storageRetention'

const TODAY = '2026-12-16'

function input(keys: string[], patch: Partial<RetentionInput> = {}): RetentionInput {
  return {
    keys,
    todayISO: TODAY,
    urgent: false,
    serverBacked: true,
    unsyncedText: [],
    nothingPending: true,
    currentFrame: 1,
    ...patch,
  }
}

describe('addDaysISO', () => {
  it('crosses month and year boundaries', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('protectedDates', () => {
  it('keeps every date an unsynced change mentions, two days either side', () => {
    const dates = protectedDates(['[{"referenceDateISO":"2026-09-10"}]'])
    expect([...dates].sort()).toEqual(['2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'])
  })
})

describe('selectDisposableKeys', () => {
  it('never selects the sign-in, queues, preferences or unknown keys', () => {
    const keys = [
      'sb-abc-auth-token',
      'mindful-me:syncQueue:v1',
      'mindful-me:pendingWrites:v1',
      'mindful-me:pendingWrites:idMap:v1',
      'mindful-me:day-offs:outbox',
      'mindful-me:frame',
      'mindful-me:header-buttons:snapshot',
      'something-else:2020-01-01',
    ]
    expect(selectDisposableKeys(input(keys, { urgent: true }))).toEqual([])
  })

  it('drops past days of the today-only dismissed list, even without a server', () => {
    const keys = ['mindful-me:dismissed:2026-12-14', 'mindful-me:dismissed:2026-12-15', 'mindful-me:dismissed:2026-12-16']
    expect(selectDisposableKeys(input(keys, { serverBacked: false }))).toEqual(['mindful-me:dismissed:2026-12-14'])
  })

  it('keeps 60 days of board and checklist copies in routine clean-up', () => {
    const keys = [
      'mindful-me:board:2026-10-16',
      'mindful-me:board:2026-10-17',
      'mindful-me:supplements:btn-1:2026-08-01',
      'mindful-me:supplements::f3btn-1:2026-08-01',
      'mindful-me:supplements:btn-1:2026-12-01',
    ]
    expect(selectDisposableKeys(input(keys))).toEqual([
      'mindful-me:board:2026-10-16',
      'mindful-me:supplements:btn-1:2026-08-01',
      'mindful-me:supplements::f3btn-1:2026-08-01',
    ])
  })

  it('never drops board days without a server: they are the only copy', () => {
    expect(selectDisposableKeys(input(['mindful-me:board:2020-01-01'], { serverBacked: false, urgent: true }))).toEqual([])
  })

  it('keeps any day an unsynced change still mentions', () => {
    const keys = ['mindful-me:board:2026-08-01', 'mindful-me:board:2026-08-03', 'mindful-me:board:2026-08-10']
    const unsyncedText = ['[{"referenceDateISO":"2026-08-02"}]']
    expect(selectDisposableKeys(input(keys, { unsyncedText, nothingPending: false }))).toEqual(['mindful-me:board:2026-08-10'])
  })

  it('urgent clean-up keeps only the last two days', () => {
    const keys = ['mindful-me:board:2026-12-13', 'mindful-me:board:2026-12-14', 'mindful-me:board:2026-12-16']
    expect(selectDisposableKeys(input(keys, { urgent: true }))).toEqual(['mindful-me:board:2026-12-13'])
  })

  it('urgent clean-up drops other frames’ buttons, categories and notes when nothing is waiting to sync', () => {
    const keys = [
      'mindful-me:header-buttons:snapshot',
      'mindful-me:header-buttons:snapshot:f2',
      'mindful-me:header-button-groups:snapshot',
      'mindful-me:header-button-groups:snapshot:f4',
      'mindful-me:notes:journal',
      'mindful-me:notes::f3journal',
    ]
    expect(selectDisposableKeys(input(keys, { urgent: true, currentFrame: 2 }))).toEqual([
      'mindful-me:header-buttons:snapshot',
      'mindful-me:header-button-groups:snapshot',
      'mindful-me:header-button-groups:snapshot:f4',
      'mindful-me:notes:journal',
      'mindful-me:notes::f3journal',
    ])
  })

  it('keeps every frame’s caches while anything is waiting to sync, or outside urgent clean-up', () => {
    const keys = ['mindful-me:header-buttons:snapshot:f2', 'mindful-me:notes::f3journal']
    expect(selectDisposableKeys(input(keys, { urgent: true, nothingPending: false }))).toEqual([])
    expect(selectDisposableKeys(input(keys, { urgent: false }))).toEqual([])
  })
})
