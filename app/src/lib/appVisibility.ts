/**
 * Whether the app is in front of the person, behind one small adapter so the
 * rest of the code never touches `document` directly (a native app would swap
 * this for its AppState API).
 */
export function isAppVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

/** Calls `onChange(visible)` whenever the app is shown or hidden. Returns an unsubscribe. */
export function onAppVisibilityChange(onChange: (visible: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {}
  const handler = () => onChange(document.visibilityState !== 'hidden')
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}

/**
 * Asks the browser to confirm before the page is closed or reloaded while
 * `shouldWarn()` is true — used while a change is still on its way to the
 * server, so leaving can't cut it off unseen. Returns an unsubscribe.
 */
export function warnBeforeLeaving(shouldWarn: () => boolean): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: BeforeUnloadEvent) => {
    if (!shouldWarn()) return
    event.preventDefault()
    // Older browsers only show the prompt when a value is set.
    event.returnValue = ''
  }
  window.addEventListener('beforeunload', handler)
  return () => window.removeEventListener('beforeunload', handler)
}
