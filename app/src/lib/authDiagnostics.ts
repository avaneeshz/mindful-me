import { logActivity } from '@/lib/activityLogger'

/**
 * Why the app ever fell back to the sign-in screen, or could not keep the
 * session. The activity log records nothing while nobody is signed in, so
 * these are held here and written into the person's log right after they sign
 * in again — which is exactly when someone opens the log to ask what happened.
 */
interface Held {
  level: 'info' | 'error'
  summary: string
  detail?: unknown
  at: string
}

const MAX_HELD = 30
let held: Held[] = []

export function recordAuthEvent(summary: string, detail?: unknown, level: 'info' | 'error' = 'error'): void {
  held = [...held, { level, summary, detail, at: new Date().toISOString() }].slice(-MAX_HELD)
}

/** Writes what was held into the signed-in person's activity log. */
export function flushAuthDiagnostics(): void {
  const pending = held
  held = []
  for (const item of pending) {
    logActivity({ kind: 'sync', level: item.level, summary: `Sign-in: ${item.summary}`, detail: { at: item.at, ...(item.detail as object | undefined) } })
  }
}

/** How much room this device has left for the app, when the browser says. */
export async function describeStorageRoom(): Promise<{ usedMB: number; quotaMB: number; freeMB: number } | null> {
  try {
    const estimate = await navigator.storage?.estimate?.()
    if (!estimate || estimate.usage === undefined || estimate.quota === undefined) return null
    const mb = (bytes: number) => Math.round(bytes / 1024 / 1024)
    return { usedMB: mb(estimate.usage), quotaMB: mb(estimate.quota), freeMB: mb(estimate.quota - estimate.usage) }
  } catch {
    return null
  }
}

export function resetAuthDiagnosticsForTests(): void {
  held = []
}
