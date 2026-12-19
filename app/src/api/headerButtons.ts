import { supabase, supabaseForFrame } from '@/lib/supabaseClient'
import { isPermanentRejection, rejectionMessage, type RejectionSubject } from '@/domain/serverRejection'
import { dedupeHeaderButtonInput } from '@/domain/headerButtonForm'
import {
  headerButtonConfigFromDto,
  headerButtonGroupFromDto,
  withServerFieldIds,
  type HeaderButtonConfig,
  type HeaderButtonDto,
  type HeaderButtonGroup,
  type HeaderButtonGroupDto,
  type HeaderButtonLayout,
} from '@/domain/headerButtons'

/** The server refused a change for good (a duplicate name, bad data…): `rejected` is the sentence to show. */
export interface WriteRejection {
  rejected: string
}

export function isWriteRejection(value: unknown): value is WriteRejection {
  return typeof value === 'object' && value !== null && typeof (value as WriteRejection).rejected === 'string'
}

function refusal(
  error: { code?: string | null; message: string },
  subject: RejectionSubject,
  name: string,
): WriteRejection | null {
  return isPermanentRejection(error) ? { rejected: rejectionMessage(error, subject, name) } : null
}

/**
 * The effective per-user button list — `public.list_header_buttons()`.
 * Returns `null` (never `[]`) on any failure to reach/read the server, so a
 * caller can tell "genuinely nothing configured" from "couldn't check" and
 * knows not to overwrite local state in the latter case — mirrors every
 * other `api/*` list function in this project.
 */
export async function apiListHeaderButtons(
  /** Read another frame's buttons instead of the frame on screen. */
  frame?: number,
): Promise<HeaderButtonConfig[] | null> {
  const client = frame === undefined ? supabase : supabaseForFrame(frame)
  if (!client) return null
  const { data, error } = await client.rpc('list_header_buttons')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] list_header_buttons failed — staying on local data', error.message)
    return null
  }
  return ((data ?? []) as HeaderButtonDto[]).map(headerButtonConfigFromDto)
}

/**
 * Gives a user with zero `header_buttons` rows their own copy of the
 * default set (`public.provision_default_header_buttons()` — see
 * `20260920080000_header_buttons_per_user_ownership.sql`'s own doc comment
 * for why this is a client-side bootstrap rather than a DB trigger on
 * `auth.users`). Idempotent server-side — safe to call speculatively.
 * Returns `true` once the request has succeeded (the caller should re-fetch
 * the list after); `false` on any failure to reach the server, mirroring
 * every other `api/*` write's fail-open contract.
 */
export async function apiProvisionDefaultHeaderButtons(): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('provision_default_header_buttons')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] provision_default_header_buttons failed', error.message)
    return false
  }
  return true
}

/**
 * One configured note field, as sent to `create_header_button`/
 * `update_header_button` — mirrors `header_button_note_fields`'s own shape
 * (`20260921060000_dynamic_note_fields.sql`). `id` is present when editing
 * an EXISTING field (so the server preserves it — see
 * `domain/headerButtons.ts`'s `HeaderButtonNoteField` doc comment for why
 * that id must survive an edit) and absent for a brand-new field. `key` is
 * `'text'`-kind only; `options` is `'multiselect'`-kind only.
 */
export interface HeaderButtonNoteFieldInput {
  id?: string
  fieldKind: 'text' | 'multiselect'
  key?: 'primary' | 'secondary' | null
  label: string
  options?: string[]
}

export interface CreateHeaderButtonInput {
  id: string
  category: HeaderButtonConfig['category']
  label: string
  key?: string | null
  activityId?: string | null
  entryMode?: 'duration' | 'songCount'
  quickLogType?: boolean
  quickLogTypeLabel?: string | null
  dayValueUnit?: 'min' | 'int' | 'target' | null
  dayValueTarget?: number | null
  noteFields?: HeaderButtonNoteFieldInput[]
  noteTypes?: string[]
  checklistItems?: { key?: string; label: string }[]
  /** The State Tile the button is made for; absent for a header button. */
  tileCard?: number | null
}

/**
 * Creates a user-owned button. `input.id` is client-supplied (same
 * idempotent-retry convention `apiCreateScheduledActivity` already uses) so
 * a dropped-connection retry never creates a duplicate. Returns `null` on
 * failure to reach/read the server — the caller already holds the
 * local-first copy (rule 6).
 */
export async function apiCreateHeaderButton(rawInput: CreateHeaderButtonInput): Promise<string | null | WriteRejection> {
  if (!supabase) return null
  const { input } = dedupeHeaderButtonInput(rawInput)
  const { data, error } = await supabase.rpc('create_header_button', {
    p_category: input.category,
    p_label: input.label,
    p_id: input.id,
    p_key: input.key ?? null,
    p_activity_id: input.activityId ?? null,
    p_entry_mode: input.entryMode === 'songCount' ? 'song_count' : 'duration',
    p_quick_log_type: input.quickLogType ?? false,
    p_quick_log_type_label: input.quickLogTypeLabel ?? null,
    p_day_value_unit: input.dayValueUnit ?? null,
    p_day_value_target: input.dayValueTarget ?? null,
    p_note_fields: withServerFieldIds(input.noteFields ?? []),
    p_note_types: input.noteTypes ?? [],
    p_checklist_items: input.checklistItems ?? [],
    // Sent only for a tile, so a header button's call is exactly what it was before tiles had buttons.
    ...(input.tileCard != null ? { p_tile_card: input.tileCard } : {}),
  })
  if (error) {
    const refused = refusal(error, 'button', input.label)
    if (refused) return refused
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] create_header_button failed — kept locally, will retry on next load', error.message)
    return null
  }
  return data as string
}

export interface UpdateHeaderButtonInput {
  id: string
  label: string
  quickLogTypeLabel?: string | null
  dayValueTarget?: number | null
  noteFields?: HeaderButtonNoteFieldInput[] | null
  noteTypes?: string[] | null
  checklistItems?: { key?: string; label: string }[] | null
}

export async function apiUpdateHeaderButton(rawInput: UpdateHeaderButtonInput): Promise<boolean | WriteRejection> {
  if (!supabase) return false
  const { input } = dedupeHeaderButtonInput(rawInput)
  const { error } = await supabase.rpc('update_header_button', {
    p_id: input.id,
    p_label: input.label,
    p_quick_log_type_label: input.quickLogTypeLabel ?? null,
    p_day_value_target: input.dayValueTarget ?? null,
    p_note_fields: input.noteFields ? withServerFieldIds(input.noteFields) : null,
    p_note_types: input.noteTypes ?? null,
    p_checklist_items: input.checklistItems ?? null,
  })
  if (error) {
    const refused = refusal(error, 'button', input.label)
    if (refused) return refused
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] update_header_button failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

export async function apiSetHeaderButtonHidden(headerButtonId: string, hidden: boolean): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('set_header_button_hidden', {
    p_header_button_id: headerButtonId,
    p_hidden: hidden,
  })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] set_header_button_hidden failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

/**
 * Permanently deletes a header button. `'has_history'` is server-enforced:
 * the button still has logged notes, values or checklist ticks, so it stays
 * hidden instead. `'unreachable'` means the request itself failed.
 */
export async function apiDeleteHeaderButton(
  headerButtonId: string,
): Promise<{ ok: true } | { ok: false; reason: 'has_history' | 'unreachable' }> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { error } = await supabase.rpc('delete_header_button', { p_id: headerButtonId })
  if (error) {
    if (error.message.includes('header_button_has_history_use_hide')) return { ok: false, reason: 'has_history' }
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] delete_header_button failed', error.message)
    return { ok: false, reason: 'unreachable' }
  }
  return { ok: true }
}

export async function apiReorderHeaderButtons(orderedIds: string[]): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('reorder_header_buttons', { p_ordered_ids: orderedIds })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] reorder_header_buttons failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}

/**
 * The user's own categories — `public.list_header_button_groups()`. `null`
 * (never `[]`) on any failure to reach the server, same contract as
 * `apiListHeaderButtons`.
 */
export async function apiListHeaderButtonGroups(): Promise<HeaderButtonGroup[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('list_header_button_groups')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] list_header_button_groups failed — staying on local data', error.message)
    return null
  }
  return ((data ?? []) as HeaderButtonGroupDto[]).map(headerButtonGroupFromDto)
}

/**
 * Every State Tile's own categories — `public.list_tile_header_button_groups()`.
 * `null` on any failure to reach the server (also while that function does not
 * exist yet), so the device's own copy is kept.
 */
export async function apiListTileHeaderButtonGroups(): Promise<HeaderButtonGroup[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('list_tile_header_button_groups')
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] list_tile_header_button_groups failed — staying on local data', error.message)
    return null
  }
  return ((data ?? []) as HeaderButtonGroupDto[]).map(headerButtonGroupFromDto)
}

/** `id` is client-supplied, so a dropped-connection retry never creates a second category. `tileCard` makes it a State Tile's. */
export async function apiCreateHeaderButtonGroup(id: string, name: string, tileCard?: number | null): Promise<string | null | WriteRejection> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('create_header_button_group', {
    p_name: name,
    p_id: id,
    ...(tileCard != null ? { p_tile_card: tileCard } : {}),
  })
  if (error) {
    const refused = refusal(error, 'category', name)
    if (refused) return refused
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] create_header_button_group failed — kept locally, will retry', error.message)
    return null
  }
  return data as string
}

export async function apiRenameHeaderButtonGroup(id: string, name: string): Promise<boolean | WriteRejection> {
  if (!supabase) return false
  const { error } = await supabase.rpc('rename_header_button_group', { p_id: id, p_name: name })
  if (error) {
    const refused = refusal(error, 'category', name)
    if (refused) return refused
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] rename_header_button_group failed — kept locally, will retry', error.message)
    return false
  }
  return true
}

/** Its buttons move to `moveToId` — deleting a category never deletes buttons. */
export async function apiDeleteHeaderButtonGroup(id: string, moveToId: string): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('delete_header_button_group', { p_id: id, p_move_to: moveToId })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] delete_header_button_group failed — kept locally, will retry', error.message)
    return false
  }
  return true
}

export async function apiReorderHeaderButtonGroups(orderedIds: string[]): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('reorder_header_button_groups', { p_ordered_ids: orderedIds })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] reorder_header_button_groups failed — kept locally, will retry', error.message)
    return false
  }
  return true
}

/** One atomic write for a drag or a move: each visible button's category and order. */
export async function apiArrangeHeaderButtons(layout: HeaderButtonLayout): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.rpc('arrange_header_buttons', { p_layout: layout })
  if (error) {
    // eslint-disable-next-line no-console
    console.warn('[headerButtons] arrange_header_buttons failed — kept locally, will retry on next load', error.message)
    return false
  }
  return true
}
