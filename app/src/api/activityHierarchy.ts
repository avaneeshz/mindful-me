import { supabase, supabaseForFrame } from '@/lib/supabaseClient'
import type { ActivityPlace, ActivityRow } from '@/domain/pickerHierarchy'

interface ActivityRowDb {
  id: string
  name: string
  tile_id: string | null
  parent_id: string | null
  icon_key: string | null
  hidden: boolean
  sort_order: number
  disappear_mode: 'manual' | 'auto'
  disappear_limit: number | null
  color?: string | null
  note_label?: string | null
  second_note_label?: string | null
}

function fromRow(row: ActivityRowDb): ActivityRow {
  return {
    id: row.id,
    name: row.name,
    tileId: row.tile_id,
    parentId: row.parent_id,
    iconKey: row.icon_key,
    hidden: row.hidden,
    sortOrder: row.sort_order,
    disappearMode: row.disappear_mode,
    disappearLimit: row.disappear_limit,
    color: row.color ?? null,
    noteLabel: row.note_label ?? null,
    secondNoteLabel: row.second_note_label ?? null,
  }
}

/** This user's own full activity tree, flat (`public.list_activities()`) — `state/useActivityHierarchy.ts` turns it into a tree per tile via `domain/pickerHierarchy.ts`. Same null-on-failure contract as every other `api/*` list function here. */
export async function apiListActivities(frame?: number): Promise<ActivityRow[] | null> {
  const client = frame === undefined ? supabase : supabaseForFrame(frame)
  if (!client) return null
  const { data, error } = await client.rpc('list_activities')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] list_activities failed — staying on local data', error.message)
    return null
  }
  return ((data ?? []) as ActivityRowDb[]).map(fromRow)
}

/** Gives a user with zero owned `activities` rows a full copy of the shared catalog (`public.provision_default_activities()`), linked to their own tiles (provisioning those first if needed). Idempotent server-side. */
export async function apiProvisionDefaultActivities(): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('provision_default_activities')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] provision_default_activities failed', error.message)
    return false
  }
  return true
}

/**
 * `reason: 'duplicate_name'` is a PERMANENT rejection (`create_activity`'s
 * own `duplicate_top_level_name`/`duplicate_sibling_name`,
 * `20260927060000_activities_unique_top_level_name_per_user.sql`) — never
 * one a retry can fix, unlike `'unreachable'`. Distinguished from the
 * generic case so the caller can actually roll back the optimistic local
 * insert instead of leaving a phantom activity that can never sync (found
 * in code review: the client-side `isTopLevelNameTaken` pre-check closes
 * the common case, but a stale multi-tab/multi-device local activity list
 * can still race past it to a server that knows better).
 */
export type CreateActivityResult = { ok: true; id: string } | { ok: false; reason: 'duplicate_name' | 'unreachable' }

/** Exactly one of `tileId` (a new top-level activity) or `parentId` (a new drill-down option, at any depth) must be set. `id` is client-supplied for the same idempotent-retry reason every create RPC in this schema takes one. */
export async function apiCreateActivity(input: {
  id: string
  name: string
  tileId?: string | null
  parentId?: string | null
  iconKey?: string | null
  /** Top-level only (see `ActivityRow.disappearMode`'s own doc comment) — ignored server-side for a drill-down option. */
  disappearMode?: 'manual' | 'auto'
  disappearLimit?: number | null
}): Promise<CreateActivityResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { data, error } = await supabase.rpc('create_activity', {
    p_id: input.id,
    p_name: input.name,
    p_tile_id: input.tileId ?? null,
    p_parent_id: input.parentId ?? null,
    p_icon_key: input.iconKey ?? null,
    p_disappear_mode: input.disappearMode ?? 'manual',
    p_disappear_limit: input.disappearLimit ?? null,
  })
  if (error) {
    if (error.message.includes('duplicate_top_level_name') || error.message.includes('duplicate_sibling_name')) {
      return { ok: false, reason: 'duplicate_name' }
    }
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] create_activity failed — kept locally, will retry on next load', error.message)
    return { ok: false, reason: 'unreachable' }
  }
  return { ok: true, id: data as string }
}

/** Same `reason` contract as `apiCreateActivity` — see that type's own doc comment. */
export type UpdateActivityResult = { ok: true } | { ok: false; reason: 'duplicate_name' | 'unreachable' }

export async function apiUpdateActivity(
  id: string,
  name: string,
  iconKey?: string | null,
  disappear?: { mode: 'manual' | 'auto'; limit: number | null },
): Promise<UpdateActivityResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('update_activity', {
    p_id: id,
    p_name: name,
    p_icon_key: iconKey ?? null,
    p_disappear_mode: disappear?.mode ?? null,
    p_disappear_limit: disappear?.limit ?? null,
  })
  if (error) {
    if (error.message.includes('duplicate_top_level_name') || error.message.includes('duplicate_sibling_name')) {
      return { ok: false, reason: 'duplicate_name' }
    }
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] update_activity failed — kept locally, will retry on next load', error.message)
    return { ok: false, reason: 'unreachable' }
  }
  return { ok: true }
}

/** `color` null clears it (the activity inherits again). Normalized `#rrggbb` only — see `domain/colors.ts`. */
export async function apiSetActivityColor(id: string, color: string | null): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('set_activity_color', { p_id: id, p_color: color })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] set_activity_color failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

export async function apiSetActivityHidden(id: string, hidden: boolean): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('set_activity_hidden', { p_id: id, p_hidden: hidden })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] set_activity_hidden failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

export async function apiReorderActivities(orderedIds: string[]): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('reorder_activities', { p_ordered_ids: orderedIds })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] reorder_activities failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

/** Same `{ok:false, reason}` contract as `apiDeleteTile` — `'has_history'` means the server found real `scheduled_activities` history under this node (rule 11: hide instead), `'unreachable'` means the request itself failed. */
export async function apiDeleteActivity(
  id: string,
): Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('delete_activity', { p_id: id })
  if (error) {
    if (error.message.includes('activity_has_history_use_hide')) return { ok: false, reason: 'has_history' }
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] delete_activity failed', error.message)
    return { ok: false, reason: 'unreachable' }
  }
  return { ok: true }
}

/** Titles the activity's own notes; `second` null means no second note. */
export async function apiSetActivityNoteLabels(id: string, first: string | null, second: string | null): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('set_activity_note_labels', {
    p_id: id,
    p_note_label: first,
    p_second_note_label: second,
  })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[activityHierarchy] set_activity_note_labels failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

export type CopyActivityResult = { ok: true } | { ok: false; reason: 'not_found' | 'invalid_target' | 'unreachable' }
export type MoveActivityResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'invalid_target' | 'duplicate_name' | 'unreachable' }

/**
 * Deep-copies an activity (forms only — never its logged history) into a tile of the frame on
 * screen, or into another activity as a subtype. The source may belong to any of the user's frames. The server names the copy "Name (n)"
 * when the name is already taken there (`public.copy_activity`).
 */
export async function apiCopyActivity(sourceId: string, place: ActivityPlace, newId: string): Promise<CopyActivityResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('copy_activity', {
    p_source_id: sourceId,
    ...('tileId' in place ? { p_tile_id: place.tileId } : { p_parent_id: place.parentId }),
    p_new_id: newId,
  })
  if (!error) return { ok: true }
  if (error.message.includes('activity_not_found_or_not_owned')) return { ok: false, reason: 'not_found' }
  if (error.message.includes('invalid_tile') || error.message.includes('invalid_parent')) return { ok: false, reason: 'invalid_target' }
  // eslint-disable-next-line no-console
  console.warn('[activityHierarchy] copy_activity failed', error.message)
  return { ok: false, reason: 'unreachable' }
}

/** Moves a top-level activity to another tile of the same frame; its logged history goes with it (`public.move_activity`). */
export async function apiMoveActivity(id: string, tileId: string): Promise<MoveActivityResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('move_activity', { p_id: id, p_tile_id: tileId })
  if (!error) return { ok: true }
  if (error.message.includes('activity_not_found_or_not_owned')) return { ok: false, reason: 'not_found' }
  if (error.message.includes('invalid_tile') || error.message.includes('only_top_level')) return { ok: false, reason: 'invalid_target' }
  if (error.message.includes('duplicate_')) return { ok: false, reason: 'duplicate_name' }
  // eslint-disable-next-line no-console
  console.warn('[activityHierarchy] move_activity failed', error.message)
  return { ok: false, reason: 'unreachable' }
}

export type MoveSubtypeResult = { ok: true } | { ok: false; reason: 'not_found' | 'invalid_target' | 'duplicate_name' | 'has_history' | 'unreachable' }

/**
 * Moves a subtype into another activity, or out into a tile as an activity of its own (it keeps the
 * form it was logged with). Past logs stay where they were recorded. The other way round, an activity
 * into a parent, works only until it has been logged: it is how a move out is undone.
 */
export async function apiMoveSubtype(id: string, place: ActivityPlace): Promise<MoveSubtypeResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('move_subtype', {
    p_id: id,
    ...('tileId' in place ? { p_tile_id: place.tileId } : { p_parent_id: place.parentId }),
  })
  if (!error) return { ok: true }
  if (error.message.includes('activity_not_found_or_not_owned')) return { ok: false, reason: 'not_found' }
  if (error.message.includes('activity_has_history')) return { ok: false, reason: 'has_history' }
  if (error.message.includes('invalid_') || error.message.includes('only_subtypes')) return { ok: false, reason: 'invalid_target' }
  if (error.message.includes('duplicate_')) return { ok: false, reason: 'duplicate_name' }
  // eslint-disable-next-line no-console
  console.warn('[activityHierarchy] move_subtype failed', error.message)
  return { ok: false, reason: 'unreachable' }
}
