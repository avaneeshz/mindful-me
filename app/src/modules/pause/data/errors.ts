/**
 * Every failure on the Pause board is shown to the user — nothing is swallowed
 * and nothing is kept "for later" on the device. This turns whatever went wrong
 * (a database rule, a lost connection, an expired sign-in, a bug) into a plain
 * sentence plus the technical detail for anyone who wants it.
 */
export class PauseError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'PauseError'
  }
}

interface PostgrestLike {
  message?: string
  code?: string
  details?: string | null
  hint?: string | null
  status?: number
}

function isPostgrestLike(value: unknown): value is PostgrestLike {
  return typeof value === 'object' && value !== null && ('message' in value || 'code' in value)
}

function technical(e: PostgrestLike): string {
  return [e.code && `code ${e.code}`, e.message, e.details, e.hint].filter(Boolean).join(' · ')
}

/** Friendly sentence for a database / network error. */
export function describeFailure(error: unknown): { message: string; detail?: string; code?: string } {
  if (error instanceof PauseError) return { message: error.message, detail: error.detail, code: error.code }

  if (error instanceof TypeError || (error instanceof Error && /failed to fetch|networkerror|load failed|network request failed/i.test(error.message))) {
    return {
      message: 'Couldn’t reach the server. Check your internet connection and try again.',
      detail: error instanceof Error ? error.message : undefined,
    }
  }

  if (isPostgrestLike(error)) {
    const detail = technical(error)
    const code = error.code
    const text = error.message ?? ''
    switch (code) {
      case '23505':
        return { message: /name_uniq/.test(`${error.details} ${text}`) ? 'That name is already taken here. Pick a different one.' : 'That already exists.', detail, code }
      case '23503':
        return { message: 'This is still in use by tickets or stages. Move or delete those first.', detail, code }
      case '23502':
        return { message: 'A required field is missing.', detail, code }
      case '23514':
        // Our own triggers raise readable sentences with this code; a plain CHECK carries a constraint name.
        return { message: /^[A-Z].*[.]$/.test(text) && !/violates check constraint/.test(text) ? text : 'One of the values isn’t allowed. Check the dates, lengths and numbers.', detail, code }
      case '42501':
        return { message: 'You don’t have permission to do that. Try signing out and back in.', detail, code }
      case 'PGRST301':
      case 'PGRST303':
        return { message: 'Your session has expired. Sign out and back in, then try again.', detail, code }
      case 'PGRST116':
        return { message: 'That item no longer exists. Reload the board.', detail, code }
      case '42P01':
      case 'PGRST205':
        return { message: 'The Pause tables aren’t set up on this server yet.', detail, code }
      default:
        if (error.status === 401 || /jwt/i.test(text)) {
          return { message: 'Your session has expired. Sign out and back in, then try again.', detail, code }
        }
        if (error.status && error.status >= 500) {
          return { message: 'The server had a problem. Try again in a moment.', detail, code }
        }
        return { message: text || 'Something went wrong.', detail: detail === text ? undefined : detail, code }
    }
  }

  return { message: 'Something unexpected went wrong.', detail: error instanceof Error ? error.message : String(error) }
}

export function notConfiguredError(): PauseError {
  return new PauseError(
    'Pause saves straight to the server, and this app isn’t connected to one.',
    'VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are not set.',
  )
}
