import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabaseClient'
import { cleanFieldLabels, DEFAULT_TICKET_PREFIX } from '../domain/labels'
import type {
  FieldKey,
  PauseBoardData,
  PauseCategory,
  PauseSettings,
  PauseStage,
  PauseTicket,
  PauseWorkType,
  TicketInput,
} from '../domain/types'
import { notConfiguredError } from './errors'

/**
 * Every call goes straight to the server — there is no local copy, queue or
 * retry. A failure is thrown as-is (a PostgREST error or a network TypeError);
 * `describeFailure` turns it into something the user can read.
 */
function client(): SupabaseClient {
  if (!supabase) throw notConfiguredError()
  return supabase
}

function check<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error
  return result.data as T
}

type Row = Record<string, unknown>

const category = (r: Row): PauseCategory => ({ id: r.id as string, name: r.name as string, sortOrder: r.sort_order as number })
const workType = (r: Row): PauseWorkType => ({ id: r.id as string, name: r.name as string, sortOrder: r.sort_order as number })
const stage = (r: Row): PauseStage => ({
  id: r.id as string,
  categoryId: r.category_id as string,
  name: r.name as string,
  sortOrder: r.sort_order as number,
})
const ticket = (r: Row): PauseTicket => ({
  id: r.id as string,
  number: r.ticket_number as number,
  categoryId: r.category_id as string,
  stageId: r.stage_id as string,
  workTypeId: r.work_type_id as string,
  title: r.title as string,
  summary: (r.summary as string) ?? '',
  assignedBy: (r.assigned_by as string | null) ?? null,
  assignedTo: (r.assigned_to as string | null) ?? null,
  loggedOn: r.logged_on as string,
  expectedStart: (r.expected_start as string | null) ?? null,
  estimatedDays: (r.estimated_days as number | null) ?? null,
  expectedEnd: (r.expected_end as string | null) ?? null,
  actualStart: (r.actual_start as string | null) ?? null,
  actualEnd: (r.actual_end as string | null) ?? null,
  realDays: (r.real_days as number | null) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})
const settings = (r: Row | null): PauseSettings =>
  r
    ? { ticketPrefix: (r.ticket_prefix as string) || DEFAULT_TICKET_PREFIX, fieldLabels: cleanFieldLabels(r.field_labels) }
    : { ticketPrefix: DEFAULT_TICKET_PREFIX, fieldLabels: {} }

const ticketColumns = (t: TicketInput) => ({
  category_id: t.categoryId,
  stage_id: t.stageId,
  work_type_id: t.workTypeId,
  title: t.title.trim(),
  summary: t.summary,
  assigned_by: t.assignedBy?.trim() || null,
  assigned_to: t.assignedTo?.trim() || null,
  logged_on: t.loggedOn,
  expected_start: t.expectedStart,
  estimated_days: t.estimatedDays,
  expected_end: t.expectedEnd,
  actual_start: t.actualStart,
  actual_end: t.actualEnd,
})

export async function loadBoard(): Promise<PauseBoardData> {
  const db = client()
  const [cats, stages, types, tickets, set] = await Promise.all([
    db.from('pause_categories').select('*').order('sort_order'),
    db.from('pause_stages').select('*').order('sort_order'),
    db.from('pause_work_types').select('*').order('sort_order'),
    db.from('pause_tickets').select('*').order('ticket_number'),
    db.from('pause_settings').select('*').maybeSingle(),
  ])
  return {
    categories: (check(cats) as Row[]).map(category),
    stages: (check(stages) as Row[]).map(stage),
    workTypes: (check(types) as Row[]).map(workType),
    tickets: (check(tickets) as Row[]).map(ticket),
    settings: settings(check(set) as Row | null),
  }
}

export async function createStarterBoard(): Promise<void> {
  check(await client().rpc('pause_create_starter_board'))
}

// categories
export async function createCategory(name: string): Promise<PauseCategory> {
  return category(check(await client().from('pause_categories').insert({ name: name.trim() }).select().single()) as Row)
}
export async function renameCategory(id: string, name: string): Promise<PauseCategory> {
  return category(check(await client().from('pause_categories').update({ name: name.trim() }).eq('id', id).select().single()) as Row)
}
export async function deleteCategory(id: string): Promise<void> {
  check(await client().from('pause_categories').delete().eq('id', id).select('id').single())
}
export async function reorderCategories(ids: string[]): Promise<void> {
  check(await client().rpc('pause_reorder_categories', { p_ids: ids }))
}

// stages
export async function createStage(categoryId: string, name: string): Promise<PauseStage> {
  return stage(check(await client().from('pause_stages').insert({ category_id: categoryId, name: name.trim() }).select().single()) as Row)
}
export async function renameStage(id: string, name: string): Promise<PauseStage> {
  return stage(check(await client().from('pause_stages').update({ name: name.trim() }).eq('id', id).select().single()) as Row)
}
export async function deleteStage(id: string): Promise<void> {
  check(await client().from('pause_stages').delete().eq('id', id).select('id').single())
}
export async function reorderStages(categoryId: string, ids: string[]): Promise<void> {
  check(await client().rpc('pause_reorder_stages', { p_category_id: categoryId, p_ids: ids }))
}

// types of work
export async function createWorkType(name: string): Promise<PauseWorkType> {
  return workType(check(await client().from('pause_work_types').insert({ name: name.trim() }).select().single()) as Row)
}
export async function renameWorkType(id: string, name: string): Promise<PauseWorkType> {
  return workType(check(await client().from('pause_work_types').update({ name: name.trim() }).eq('id', id).select().single()) as Row)
}
export async function deleteWorkType(id: string): Promise<void> {
  check(await client().from('pause_work_types').delete().eq('id', id).select('id').single())
}
export async function reorderWorkTypes(ids: string[]): Promise<void> {
  check(await client().rpc('pause_reorder_work_types', { p_ids: ids }))
}

// tickets
export async function createTicket(input: TicketInput): Promise<PauseTicket> {
  return ticket(check(await client().from('pause_tickets').insert(ticketColumns(input)).select().single()) as Row)
}
export async function updateTicket(id: string, input: TicketInput): Promise<PauseTicket> {
  return ticket(check(await client().from('pause_tickets').update(ticketColumns(input)).eq('id', id).select().single()) as Row)
}
export async function moveTicket(id: string, stageId: string): Promise<PauseTicket> {
  return ticket(check(await client().from('pause_tickets').update({ stage_id: stageId }).eq('id', id).select().single()) as Row)
}
export async function deleteTicket(id: string): Promise<void> {
  check(await client().from('pause_tickets').delete().eq('id', id).select('id').single())
}

// settings
export async function saveSettings(ticketPrefix: string, labels: Partial<Record<FieldKey, string>>): Promise<PauseSettings> {
  const row = check(
    await client()
      .from('pause_settings')
      .upsert({ ticket_prefix: ticketPrefix, field_labels: labels }, { onConflict: 'user_id' })
      .select()
      .single(),
  ) as Row
  return settings(row)
}
