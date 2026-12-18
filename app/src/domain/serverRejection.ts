/**
 * Telling "the server said no" apart from "the server couldn't be reached", and wording the first
 * for the person using the app.
 *
 * A refusal carries a Postgres error code in the 22 (bad data), 23 (a constraint such as a duplicate
 * name), P0 (a rule raised by our own functions) or 42 (permission) family. Retrying the same change
 * can never succeed, so it is rolled back and the reason shown. A network failure has no such code
 * and stays queued to retry.
 */
export interface ServerError {
  code?: string | null
  message: string
}

export type RejectionSubject = 'button' | 'category' | 'state tile' | 'tile' | 'activity' | 'item'

export function isPermanentRejection(error: ServerError | null | undefined): boolean {
  if (!error) return false
  const code = error.code ?? ''
  return /^(22|23|P0|42)/.test(code)
}

/** The sentence to show for a refused change. */
export function rejectionMessage(error: ServerError, subject: RejectionSubject = 'item', name?: string): string {
  const message = error.message
  const named = name ? `“${name}”` : 'that name'
  if (
    message.includes('duplicate_state_tile_name') ||
    message.includes('header_buttons_label_per_frame_idx') ||
    message.includes('tiles_created_by_label_idx') ||
    message.includes('activities_top_level_name_per_user_idx') ||
    message.includes('activities_parent_id_name_key') ||
    error.code === '23505'
  ) {
    return `A ${subject} called ${named} already exists in this frame. Choose a different name.`
  }
  if (message.includes('name_too_long')) return 'That name is too long. Shorten it and try again.'
  if (message.includes('name_required')) return 'Give it a name.'
  if (message.includes('image_too_large')) return 'That picture is too large. Choose a smaller one.'
  if (message.includes('invalid_image_format')) return 'That picture format is not supported.'
  if (message.includes('activity_missing_in_frame')) return 'The activity this button logs does not exist in this frame.'
  const cleaned = message.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  return `The server refused this change${cleaned ? `: ${cleaned}` : ''}. Nothing was saved.`
}
