import { useEffect, useRef, type RefObject } from 'react'

/**
 * Ctrl/Cmd + C and Ctrl/Cmd + V for one part of the screen. Each handler says whether it had
 * something to do; if not, the browser's own copy or paste goes ahead.
 *
 * Left alone: typing in a field, copying selected text, a held-down key repeating, and anything
 * behind an open window (`scope` is the part of the screen that is listening).
 */
export function useCopyPasteKeys({
  enabled,
  scope,
  onCopy,
  onPaste,
}: {
  enabled: boolean
  scope: RefObject<HTMLElement | null>
  onCopy: () => boolean
  onPaste: () => boolean
}): void {
  const handlers = useRef({ onCopy, onPaste })
  handlers.current = { onCopy, onPaste }

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.repeat) return
      // Lower-cased: with Caps Lock on the key arrives as "V".
      const key = event.key.toLowerCase()
      if (key !== 'c' && key !== 'v') return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      if (key === 'c' && window.getSelection()?.toString()) return
      const windows = document.querySelectorAll('[role="dialog"], [role="alertdialog"]')
      const top = windows[windows.length - 1]
      if (top && !(scope.current && top.contains(scope.current))) return
      const handled = key === 'c' ? handlers.current.onCopy() : handlers.current.onPaste()
      if (handled) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, scope])
}

/**
 * The item a shortcut means, among those carrying `attribute`: the one reached with the keyboard,
 * else the one under the pointer (or last tapped), else the focused one.
 */
export function pointedItem(root: ParentNode, attribute: string): string | null {
  for (const state of [':focus-visible', ':hover', ':focus']) {
    const el = root.querySelector(`[${attribute}]${state}, [${attribute}]:has(${state})`)
    if (el) return el.getAttribute(attribute)
  }
  return null
}
