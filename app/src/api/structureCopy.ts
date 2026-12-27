import { supabase } from '@/lib/supabaseClient'
import { generateId } from '@/domain/scheduling'
import { isPermanentRejection, rejectionMessage } from '@/domain/serverRejection'

/** `id` is the new button's id, or the new state tile's card number. */
export type CopyStructureResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'not_found' | 'missing_activity' | 'invalid_target' | 'limit' | 'unreachable' }
  | { ok: false; reason: 'rejected'; message: string }

function reasonFor(message: string): 'not_found' | 'missing_activity' | 'invalid_target' | 'limit' | 'unreachable' {
  if (message.includes('activity_missing_in_frame')) return 'missing_activity'
  if (message.includes('too_many_cards')) return 'limit'
  if (message.includes('not_found')) return 'not_found'
  if (message.includes('invalid_header_button_group') || message.includes('invalid_tile_card') || message.includes('invalid_frame')) return 'invalid_target'
  return 'unreachable'
}

/**
 * Copies one header button (any frame) into a category of the frame on screen — or of a state tile
 * when `tileCard` is given (`public.copy_header_button`). The copy is named "Name (n)" when the
 * category already has that name. `withLog` also copies the button's logged data.
 */
export async function apiCopyHeaderButton(
  sourceId: string,
  groupId: string | null,
  tileCard: number | null,
  withLog: boolean,
): Promise<CopyStructureResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const id = generateId()
  const { error } = await supabase.rpc('copy_header_button', {
    p_source_id: sourceId,
    p_group_id: groupId,
    p_tile_card: tileCard,
    p_with_log: withLog,
    p_new_id: id,
  })
  if (!error) return { ok: true, id }
  const reason = reasonFor(error.message)
  if (reason === 'unreachable') {
    if (isPermanentRejection(error)) return { ok: false, reason: 'rejected', message: rejectionMessage(error, 'button') }
    // eslint-disable-next-line no-console
    console.warn('[structureCopy] copy_header_button failed', error.message)
  }
  return { ok: false, reason }
}

/**
 * Copies a state tile (any frame) — with the header buttons inside it — into the frame on screen
 * (`public.copy_state_tile`). `groupId` is the category it joins; `withLog` also copies the logged data.
 */
export async function apiCopyStateTile(
  card: number,
  sourceFrame: number,
  groupId: string | null,
  withLog: boolean,
): Promise<CopyStructureResult> {
  if (!supabase) return { ok: false, reason: 'unreachable' }
  const { data, error } = await supabase.rpc('copy_state_tile', {
    p_source_card: card,
    p_source_frame: sourceFrame,
    p_group_id: groupId,
    p_with_log: withLog,
  })
  if (!error) return { ok: true, id: String(data) }
  const reason = reasonFor(error.message)
  if (reason === 'unreachable') {
    if (isPermanentRejection(error)) return { ok: false, reason: 'rejected', message: rejectionMessage(error, 'state tile') }
    // eslint-disable-next-line no-console
    console.warn('[structureCopy] copy_state_tile failed', error.message)
  }
  return { ok: false, reason }
}

export function copyFailureMessage(result: Extract<CopyStructureResult, { ok: false }>): string {
  if (result.reason === 'rejected') return result.message
  switch (result.reason) {
    case 'not_found':
      return 'That item no longer exists.'
    case 'missing_activity':
      return 'This button logs an activity that does not exist in this frame. Copy the activity here first.'
    case 'invalid_target':
      return 'It cannot be pasted there.'
    case 'limit':
      return 'You have reached the limit of state tiles.'
    default:
      return 'Could not copy right now. Check your connection and try again.'
  }
}
