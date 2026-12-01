/** Dates are plain calendar days as 'YYYY-MM-DD' (no time, no zone). */
export type IsoDate = string

export interface PauseCategory {
  id: string
  name: string
  sortOrder: number
}

export interface PauseStage {
  id: string
  categoryId: string
  name: string
  sortOrder: number
}

export interface PauseWorkType {
  id: string
  name: string
  sortOrder: number
}

export interface PauseTicket {
  id: string
  /** Per-user running number; shown as PREFIX-number. */
  number: number
  categoryId: string
  stageId: string
  workTypeId: string
  title: string
  summary: string
  assignedBy: string | null
  assignedTo: string | null
  loggedOn: IsoDate
  expectedStart: IsoDate | null
  estimatedDays: number | null
  expectedEnd: IsoDate | null
  actualStart: IsoDate | null
  actualEnd: IsoDate | null
  /** Computed by the database from the actual dates. */
  realDays: number | null
  createdAt: string
  updatedAt: string
}

/** What the ticket form edits and what a save sends. */
export type TicketInput = Omit<PauseTicket, 'id' | 'number' | 'realDays' | 'createdAt' | 'updatedAt'>

export const FIELD_KEYS = [
  'assignedBy',
  'assignedTo',
  'loggedOn',
  'expectedStart',
  'estimatedDays',
  'expectedEnd',
  'actualStart',
  'actualEnd',
  'realDays',
  'workType',
  'category',
  'stage',
] as const
export type FieldKey = (typeof FIELD_KEYS)[number]

export interface PauseSettings {
  ticketPrefix: string
  fieldLabels: Partial<Record<FieldKey, string>>
}

export interface PauseBoardData {
  categories: PauseCategory[]
  stages: PauseStage[]
  workTypes: PauseWorkType[]
  tickets: PauseTicket[]
  settings: PauseSettings
}
