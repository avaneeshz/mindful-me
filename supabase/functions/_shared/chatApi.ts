/**
 * Pure helpers for the `chat-api` edge function (the read-only data API for an
 * external chatbot). No Deno or network imports here, so Vitest can run it.
 * Everything the contract document (CHATBOT-DATA-CONTRACT.md) promises about
 * parameters and the Markdown rendering lives in this file.
 */

export const SCHEMA_VERSION = '1.0'
export const MAX_RANGE_DAYS = 92
export const RATE_LIMIT_PER_MINUTE = 60

export const SECTIONS = ['activities', 'notes', 'values', 'supplements', 'context'] as const
export type Section = (typeof SECTIONS)[number]

export type Route =
  | { kind: 'me' }
  | { kind: 'schema' }
  | { kind: 'day'; date: string }
  | { kind: 'range' }
  | { kind: 'not_found' }

/** Strips everything up to the last `/v1/` (Supabase's own `/functions/v1/` prefix comes first). */
export function parseRoute(pathname: string): Route {
  const idx = pathname.lastIndexOf('/v1/')
  const rest = idx >= 0 ? pathname.slice(idx + 4) : pathname.endsWith('/v1') ? '' : null
  if (rest === null) return { kind: 'not_found' }
  const parts = rest.split('/').filter(Boolean)
  if (parts.length === 1 && parts[0] === 'me') return { kind: 'me' }
  if (parts.length === 1 && parts[0] === 'schema') return { kind: 'schema' }
  if (parts.length === 1 && parts[0] === 'range') return { kind: 'range' }
  if (parts.length === 2 && parts[0] === 'days') return { kind: 'day', date: parts[1] }
  return { kind: 'not_found' }
}

/** True only for a real calendar date written YYYY-MM-DD (so 2026-02-30 is rejected). */
export function isValidIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export type ParamResult<T> = { ok: true; value: T } | { ok: false; message: string }

export function parseRange(from: string | null, to: string | null): ParamResult<{ from: string; to: string }> {
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    return { ok: false, message: '`from` and `to` must be real dates written YYYY-MM-DD.' }
  }
  if (to < from) return { ok: false, message: '`from` must not be after `to`.' }
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) {
    return { ok: false, message: `A range may cover at most ${MAX_RANGE_DAYS} days. Make several calls.` }
  }
  return { ok: true, value: { from, to } }
}

/** `null` means "all sections". */
export function parseInclude(raw: string | null): ParamResult<Section[] | null> {
  if (raw === null || raw.trim() === '') return { ok: true, value: null }
  const wanted = raw.split(',').map((s) => s.trim()).filter(Boolean)
  const bad = wanted.filter((s) => !(SECTIONS as readonly string[]).includes(s))
  if (bad.length > 0) {
    return { ok: false, message: `Unknown section: ${bad.join(', ')}. Allowed: ${SECTIONS.join(', ')}.` }
  }
  return { ok: true, value: [...new Set(wanted)] as Section[] }
}

export function parseFormat(raw: string | null): ParamResult<'json' | 'markdown'> {
  if (raw === null || raw === '' || raw === 'json') return { ok: true, value: 'json' }
  if (raw === 'markdown') return { ok: true, value: 'markdown' }
  return { ok: false, message: '`format` must be `json` or `markdown`.' }
}

export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Postgres `bytea` as accepted by PostgREST: `\x` + hex. */
export function toByteaHex(bytes: Uint8Array): string {
  return '\\x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  return m ? m[1] : null
}

// ---------------------------------------------------------------------------
// Markdown rendering — the same data as the JSON day object, for pasting into
// an LLM. Missing data is omitted from the text, never invented.
// ---------------------------------------------------------------------------

interface Day {
  date: string
  weekday: string
  isEmpty: boolean
  context?: { isDayOff?: boolean; dayOffReason?: string | null; importantDays?: { label: string }[] }
  activities?: Array<{
    name: string
    path: string[]
    start: string
    end: string
    durationMinutes: number
    quality: string[]
    symptoms: string[]
    protectiveResponse: string | null
    notes: string | null
    fields: Array<{ label: string; type: string; value: string | string[] | null }>
    reflections: Array<{ card: string; note: string | null }>
  }>
  notes?: Array<{ at: string; source: string; entryTypes: string[]; text: string }>
  values?: Array<{ label: string; value: number; unit: string | null }>
  supplements?: Array<{ name: string; taken: boolean; note: string | null }>
  totals?: { loggedMinutes: number }
}

function clock(iso: string): string {
  return iso.slice(11, 16)
}

function duration(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`
}

export function renderDayMarkdown(day: Day): string {
  const out: string[] = [`## ${day.weekday}, ${day.date}`]
  const ctx = day.context
  if (ctx?.isDayOff) out.push(`Day off${ctx.dayOffReason ? `: ${ctx.dayOffReason}` : ''}`)
  for (const d of ctx?.importantDays ?? []) out.push(`Important day: ${d.label}`)

  if (day.isEmpty) {
    out.push('', 'Nothing was logged this day.')
    return out.join('\n')
  }

  if (day.activities?.length) {
    out.push('', '### Activities')
    for (const a of day.activities) {
      const title = [a.name, ...a.path].join(' · ')
      out.push(`- ${clock(a.start)}–${clock(a.end)} (${duration(a.durationMinutes)}) ${title}`)
      if (a.quality.length) out.push(`  - Quality: ${a.quality.join(', ')}`)
      if (a.symptoms.length) out.push(`  - Symptoms: ${a.symptoms.join(', ')}`)
      if (a.protectiveResponse) out.push(`  - Protective response: ${a.protectiveResponse}`)
      if (a.notes) out.push(`  - Notes: ${a.notes}`)
      for (const f of a.fields) {
        const value = Array.isArray(f.value) ? f.value.join(', ') : f.value
        if (value) out.push(`  - ${f.label}: ${value}`)
      }
      for (const r of a.reflections) out.push(`  - Reflection (${r.card})${r.note ? `: ${r.note}` : ''}`)
    }
  }

  if (day.notes?.length) {
    out.push('', '### Notes')
    for (const n of day.notes) {
      const types = n.entryTypes.length ? ` [${n.entryTypes.join(', ')}]` : ''
      out.push(`- ${clock(n.at)} ${n.source}${types}: ${n.text}`)
    }
  }

  if (day.values?.length) {
    out.push('', '### Daily values')
    for (const v of day.values) out.push(`- ${v.label}: ${v.value}${v.unit ? ` ${v.unit}` : ''}`)
  }

  if (day.supplements?.length) {
    out.push('', '### Supplements')
    for (const s of day.supplements) out.push(`- ${s.name}: ${s.taken ? 'taken' : 'not taken'}${s.note ? ` (${s.note})` : ''}`)
  }

  return out.join('\n')
}

export function renderRangeMarkdown(days: Day[]): string {
  return days.map(renderDayMarkdown).join('\n\n')
}

// ---------------------------------------------------------------------------
// /v1/schema — a hand-written JSON Schema of the day object. Kept next to the
// renderer so a field cannot be added to one and forgotten in the other.
// ---------------------------------------------------------------------------

const nullableString = { type: ['string', 'null'] }
const stringArray = { type: 'array', items: { type: 'string' } }

export const DAY_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Day',
  type: 'object',
  required: ['date', 'weekday', 'timeZone', 'isEmpty', 'context', 'activities', 'notes', 'values', 'supplements', 'totals'],
  properties: {
    date: { type: 'string', format: 'date' },
    weekday: { type: 'string' },
    timeZone: { type: 'string', description: 'IANA time zone of the user' },
    isEmpty: { type: 'boolean' },
    context: {
      type: 'object',
      properties: {
        isDayOff: { type: 'boolean' },
        dayOffReason: nullableString,
        importantDays: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' } } } },
      },
    },
    activities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          path: stringArray,
          start: { type: 'string', description: 'ISO 8601 with the user UTC offset' },
          end: { type: 'string', description: 'ISO 8601 with the user UTC offset' },
          durationMinutes: { type: 'integer' },
          crossesMidnight: { type: 'boolean' },
          status: { enum: ['planned', 'completed'] },
          quality: stringArray,
          symptoms: stringArray,
          protectiveResponse: nullableString,
          notes: nullableString,
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                type: { enum: ['text', 'multi'] },
                value: { oneOf: [{ type: 'string' }, stringArray, { type: 'null' }] },
              },
            },
          },
          reflections: {
            type: 'array',
            items: { type: 'object', properties: { card: { type: 'string' }, note: nullableString } },
          },
        },
      },
    },
    notes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          at: { type: 'string' },
          source: { type: 'string' },
          entryTypes: stringArray,
          text: { type: 'string' },
          frame: { type: 'integer', minimum: 1, maximum: 4 },
          frameName: { type: 'string' },
        },
      },
    },
    values: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          label: { type: 'string' },
          value: { type: 'number' },
          unit: nullableString,
          frame: { type: 'integer' },
          frameName: { type: 'string' },
        },
      },
    },
    supplements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          taken: { type: 'boolean' },
          note: nullableString,
          frame: { type: 'integer' },
          frameName: { type: 'string' },
        },
      },
    },
    totals: {
      type: 'object',
      properties: {
        loggedMinutes: { type: 'integer' },
        minutesByActivity: { type: 'object', additionalProperties: { type: 'integer' } },
      },
    },
  },
}
