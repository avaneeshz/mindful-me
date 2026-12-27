import type { Box } from '@/domain/dropTargets'

export function boxOf(el: Element, id = ''): Box {
  const { left, top, right, bottom } = el.getBoundingClientRect()
  return { id, left, top, right, bottom }
}

/** Where the items carrying `attribute` are on screen right now; each box's id is the attribute's value. */
export function boxesOf(root: ParentNode | null, attribute: string): Box[] {
  return [...(root?.querySelectorAll(`[${attribute}]`) ?? [])].map((el) => boxOf(el, el.getAttribute(attribute) ?? ''))
}
