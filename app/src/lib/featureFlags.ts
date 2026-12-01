/**
 * Code-level feature flags — a plain constant a developer flips and
 * rebuilds, never a user-facing setting or a `VITE_...` env var. There is no
 * UI anywhere to change these; they exist purely so the team can compare two
 * implementations without deleting either one.
 */

/**
 * Duration control fallback (Modal Redesign §C). The drag-block ruler is the
 * default and only visible duration control. Flipping this to `true` swaps
 * it OUT in favour of the old numeric +/- stepper and quick-add buttons
 * (`DurationStepperFallback`) for debugging/comparison — the two are
 * mutually exclusive, never shown together, and both still dispatch the
 * exact same `stepDuration`/`setDuration` reducer actions either way.
 */
export const SHOW_DURATION_STEPPER_FALLBACK = false

/**
 * Voice dictation (mic button on free-text fields). Turning it off hides every
 * mic button; nothing is recorded or sent anywhere. The per-person on/off
 * switch lives in Settings; this is the developer kill switch.
 */
export const VOICE_DICTATION_ENABLED = true

/**
 * Pause (the workflow board module, `modules/pause`). Off hides the sidebar entry
 * and the route; the tables stay untouched.
 */
export const PAUSE_ENABLED = true
