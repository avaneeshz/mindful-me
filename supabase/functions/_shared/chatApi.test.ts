import { describe, expect, it } from 'vitest'
import {
  bearerToken,
  isValidIsoDate,
  parseFormat,
  parseInclude,
  parseRange,
  parseRoute,
  renderDayMarkdown,
  sha256,
  toByteaHex,
} from './chatApi'

describe('parseRoute', () => {
  it('ignores the function-name prefix', () => {
    expect(parseRoute('/functions/v1/chat-api/v1/me')).toEqual({ kind: 'me' })
    expect(parseRoute('/chat-api/v1/days/2026-12-07')).toEqual({ kind: 'day', date: '2026-12-07' })
    expect(parseRoute('/v1/range')).toEqual({ kind: 'range' })
    expect(parseRoute('/v1/schema')).toEqual({ kind: 'schema' })
  })
  it('rejects anything else', () => {
    expect(parseRoute('/v1/days').kind).toBe('not_found')
    expect(parseRoute('/v1/days/a/b').kind).toBe('not_found')
    expect(parseRoute('/v2/me').kind).toBe('not_found')
  })
})

describe('dates and ranges', () => {
  it('accepts only real calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true)
    expect(isValidIsoDate('2028-02-29')).toBe(true)
    expect(isValidIsoDate('2026-02-30')).toBe(false)
    expect(isValidIsoDate('2026-2-3')).toBe(false)
    expect(isValidIsoDate(null)).toBe(false)
  })
  it('enforces order and the 92-day cap', () => {
    expect(parseRange('2026-12-01', '2026-12-07').ok).toBe(true)
    expect(parseRange('2026-12-07', '2026-12-01').ok).toBe(false)
    expect(parseRange('2026-01-01', '2026-04-02').ok).toBe(true) // exactly 92 days
    expect(parseRange('2026-01-01', '2026-04-03').ok).toBe(false) // 93 days
    expect(parseRange(null, '2026-12-01').ok).toBe(false)
  })
})

describe('query options', () => {
  it('parses include, rejecting unknown sections', () => {
    expect(parseInclude(null)).toEqual({ ok: true, value: null })
    expect(parseInclude('notes, activities,notes')).toEqual({ ok: true, value: ['notes', 'activities'] })
    expect(parseInclude('health').ok).toBe(false)
  })
  it('parses format', () => {
    expect(parseFormat(null)).toEqual({ ok: true, value: 'json' })
    expect(parseFormat('markdown')).toEqual({ ok: true, value: 'markdown' })
    expect(parseFormat('xml').ok).toBe(false)
  })
})

describe('token helpers', () => {
  it('reads a bearer token', () => {
    expect(bearerToken('Bearer mm_abc')).toBe('mm_abc')
    expect(bearerToken('bearer mm_abc')).toBe('mm_abc')
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken(null)).toBeNull()
  })
  it('hashes to a bytea hex literal matching SHA-256', async () => {
    expect(toByteaHex(await sha256('abc'))).toBe(
      '\\xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})

describe('renderDayMarkdown', () => {
  it('says so plainly when nothing was logged', () => {
    expect(renderDayMarkdown({ date: '2026-12-07', weekday: 'Monday', isEmpty: true })).toContain('Nothing was logged')
  })
  it('renders every section and omits missing values', () => {
    const text = renderDayMarkdown({
      date: '2026-12-07',
      weekday: 'Monday',
      isEmpty: false,
      context: { isDayOff: true, dayOffReason: 'Rest', importantDays: [{ label: 'Birthday' }] },
      activities: [
        {
          name: 'Sleep',
          path: ['Main sleep'],
          start: '2026-12-06T22:30:00+05:30',
          end: '2026-12-07T05:45:00+05:30',
          durationMinutes: 435,
          quality: ['Restful'],
          symptoms: [],
          protectiveResponse: null,
          notes: 'Woke once.',
          fields: [{ label: 'Dreams', type: 'text', value: null }],
          reflections: [{ card: 'Gratitude', note: 'Good day' }],
        },
      ],
      notes: [{ at: '2026-12-07T14:12:00+05:30', source: 'Mirror', entryTypes: ['Voice'], text: 'A thought' }],
      values: [{ label: 'Steps', value: 8420, unit: 'steps' }],
      supplements: [{ name: 'Zinc', taken: true, note: null }],
    })
    expect(text).toContain('22:30–05:45 (7h 15m) Sleep · Main sleep')
    expect(text).toContain('Quality: Restful')
    expect(text).not.toContain('Symptoms')
    expect(text).not.toContain('Dreams')
    expect(text).toContain('Day off: Rest')
    expect(text).toContain('14:12 Mirror [Voice]: A thought')
    expect(text).toContain('Steps: 8420 steps')
    expect(text).toContain('Zinc: taken')
  })
})
