import type { FieldKey, PauseSettings } from './types'

export const DEFAULT_TICKET_PREFIX = 'PAUSE'
export const LABEL_MAX = 40

export const DEFAULT_FIELD_LABELS: Record<FieldKey, string> = {
  assignedBy: 'Assigned by',
  assignedTo: 'Assigned to',
  loggedOn: 'Logged on',
  expectedStart: 'Expected start',
  estimatedDays: 'Estimated days',
  expectedEnd: 'Expected end',
  actualStart: 'Started on',
  actualEnd: 'Finished on',
  realDays: 'Real effort (days)',
  workType: 'Type of work',
  category: 'Category',
  stage: 'Stage',
}

export const EMPTY_SETTINGS: PauseSettings = { ticketPrefix: DEFAULT_TICKET_PREFIX, fieldLabels: {} }

export function labelFor(settings: PauseSettings, key: FieldKey): string {
  const custom = settings.fieldLabels[key]?.trim()
  return custom ? custom : DEFAULT_FIELD_LABELS[key]
}

/** The unique id shown on a ticket, e.g. PAUSE-12. */
export function ticketKey(prefix: string, number: number): string {
  return `${prefix || DEFAULT_TICKET_PREFIX}-${number}`
}

export function isValidPrefix(value: string): boolean {
  return /^[A-Za-z0-9]{1,10}$/.test(value)
}

/** Keeps only known keys with a non-blank, trimmed, length-capped label that differs from the default. */
export function cleanFieldLabels(raw: unknown): PauseSettings['fieldLabels'] {
  const out: PauseSettings['fieldLabels'] = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const key of Object.keys(DEFAULT_FIELD_LABELS) as FieldKey[]) {
    const value = (raw as Record<string, unknown>)[key]
    if (typeof value !== 'string') continue
    const trimmed = value.trim().replace(/\s+/g, ' ').slice(0, LABEL_MAX)
    if (trimmed && trimmed !== DEFAULT_FIELD_LABELS[key]) out[key] = trimmed
  }
  return out
}
