import { useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { ActionMenu, openMenuFromEvent } from '@/components/ui/ActionMenu'
import { boxOf, boxesOf } from '@/components/ui/boxes'
import { DragStack } from '@/components/ui/DragStack'
import { InsertMarker } from '@/components/ui/InsertMarker'
import { DestinationChooser, PromptWindow } from '@/components/ui/PromptWindow'
import { SpaceMenu, TransferMenu, pasteIcon } from '@/components/ui/TransferMenu'
import { useCopyPasteKeys } from '@/components/ui/useCopyPasteKeys'
import { pasteTargetClass, usePasteTarget } from '@/components/ui/usePasteTarget'
import { useSelectableReorder } from '@/components/ui/useSelectableReorder'
import { spaceClass, useSpaceMenu } from '@/components/ui/useSpaceMenu'
import { laneDropAt, type TransferMode } from '@/domain/dropTargets'
import { categoryChangedTo, layoutAfterInsert, layoutAfterMoveMany, layoutsEqual, type HeaderButtonLayout } from '@/domain/headerButtons'
import { countOf, describeItems, describeTransfer } from '@/domain/transferWords'
import { showNotice } from '@/state/actionNotice'
import type { CategoryRef, UseStructureTransferResult } from '@/state/useStructureTransfer'
import { cn } from '@/lib/utils'

/** Marks a category; its value is the category's id. */
const LANE_ATTR = 'data-lane'

type LaneDrop = { laneId: string; index: number; copy: boolean }

/**
 * Selecting, dragging, copying, pasting and moving items that live in named categories: the header's
 * buttons, a state tile's buttons, and the state tiles themselves. One behaviour for all three:
 *
 * - tap selects; dragging moves straight away, or copies with Ctrl (Option on a Mac) held;
 * - right-click or hold an item for its menu, or empty space to paste there;
 * - Ctrl/Cmd + C copies the selection, Ctrl/Cmd + V pastes into the category last clicked, which is
 *   highlighted while something is copied;
 * - each outcome is one message with Undo.
 */
export function useCategoryTransfer({
  noun,
  rootRef,
  itemAttr,
  editMode,
  layout,
  categories,
  nameOf,
  onArrange,
  transfer,
}: {
  noun: 'button' | 'state tile'
  /** The part of the screen that holds every category. */
  rootRef: RefObject<HTMLElement | null>
  /** The attribute each item carries, with its id as value. */
  itemAttr: string
  editMode: boolean
  layout: HeaderButtonLayout
  categories: readonly CategoryRef[]
  nameOf: (id: string) => string
  /** Saves a new arrangement; resolves with whether it was kept. */
  onArrange: (layout: HeaderButtonLayout) => Promise<boolean>
  transfer: UseStructureTransferResult
}) {
  const active = editMode && transfer.enabled
  const canPaste = active && transfer.copiedCount > 0 && !transfer.busy
  const pasting = countOf(transfer.copiedCount, noun)
  const [drop, setDrop] = useState<LaneDrop | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [chooser, setChooser] = useState<{ mode: TransferMode; ids: string[] } | null>(null)
  const target = usePasteTarget(layout.map((lane) => lane.groupId))
  const space = useSpaceMenu(active)

  const category = (id: string): CategoryRef => categories.find((c) => c.id === id) ?? { id, label: 'that category' }
  const itemsOf = (ids: readonly string[]) => ids.map((id) => ({ id, name: nameOf(id) }))
  const paste = (groupId: string, withLog: boolean) => void transfer.paste(category(groupId), withLog)
  const pasteWithLog = (groupId: string) => (canPaste ? [{ label: 'Paste with log data', icon: pasteIcon, onSelect: () => paste(groupId, true) }] : [])

  async function arrange(next: HeaderButtonLayout, ids: readonly string[]): Promise<void> {
    if (layoutsEqual(next, layout)) return
    const before = layout
    const into = categoryChangedTo(before, next, ids)
    const saved = onArrange(next)
    // The move may have taken it out of view; bring it back into view.
    requestAnimationFrame(() => {
      rootRef.current?.querySelector(`[${itemAttr}="${ids[0]}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
    if (!(await saved)) return
    showNotice(describeTransfer('Moved', ids.map(nameOf), noun, into && category(into).label), async () =>
      (await onArrange(before)) ? null : 'That couldn’t be undone. Check your connection.',
    )
  }

  const reorder = useSelectableReorder<LaneDrop>({
    lanes: layout,
    enabled: editMode,
    onCommit: () => {},
    canCopy: active,
    onHold: active ? setMenuId : undefined,
    resolveDrop: (_ids, point, copy) => {
      const lanes = [...(rootRef.current?.querySelectorAll(`[${LANE_ATTR}]`) ?? [])].map((el) => ({
        id: el.getAttribute(LANE_ATTR) ?? '',
        area: boxOf(el),
        items: boxesOf(el, itemAttr),
      }))
      const found = laneDropAt(point, lanes)
      const next = found && { ...found, copy }
      setDrop(next)
      return next
    },
    onDropAt: (ids, dropped) => {
      setDrop(null)
      if (!dropped) return
      if (dropped.copy) void transfer.copyTo(itemsOf(ids), category(dropped.laneId))
      else void arrange(layoutAfterInsert(layout, ids, dropped.laneId, dropped.index), ids)
    },
  })
  const { selectedIds, ghost } = reorder

  useCopyPasteKeys({
    enabled: active,
    scope: rootRef,
    onCopy: () => {
      if (selectedIds.length === 0) return false
      transfer.copy(itemsOf(selectedIds))
      return true
    },
    onPaste: () => {
      if (!canPaste) return false
      if (target.targetId) paste(target.targetId, false)
      else showNotice('Click a category first, then paste.')
      return true
    },
  })

  /** Spread on each category's section, with `sectionClass` among its classes. */
  const sectionProps = (groupId: string) =>
    editMode
      ? {
          [LANE_ATTR]: groupId,
          ...target.targetProps(groupId),
          ...space.spaceProps(groupId),
          ...(canPaste && target.targetId === groupId ? { 'data-paste-target': '' } : null),
        }
      : {}
  const sectionClass = (groupId: string) => {
    const empty = layout.find((lane) => lane.groupId === groupId)?.buttonIds.length === 0
    // A copy goes to the end of the category, and an empty one has no gap to mark: the whole category lights up.
    const dropHere = drop?.laneId === groupId && (drop.copy || empty)
    return cn(editMode && spaceClass, (dropHere || (canPaste && !drop && target.targetId === groupId)) && pasteTargetClass)
  }

  const marker = (groupId: string, index: number, count: number, gap?: number) => (
    <InsertMarker at={drop?.laneId === groupId && !drop.copy ? drop.index : null} index={index} count={count} gap={gap} />
  )

  const onContextMenu = (id: string) => (active ? (event: MouseEvent) => openMenuFromEvent(event, () => setMenuId(id)) : undefined)

  /** The item's own menu; put it inside the item's positioned wrapper. */
  function itemMenu(id: string, groupId: string): ReactNode {
    if (!active) return null
    const ids = selectedIds.includes(id) ? selectedIds : [id]
    return (
      <ActionMenu open={menuId === id} onOpenChange={(open) => setMenuId(open ? id : null)} label={`${nameOf(id)} actions`}>
        <TransferMenu
          selection={ids.length > 1 ? countOf(ids.length, noun) : null}
          pasting={pasting}
          onCopy={() => transfer.copy(itemsOf(ids))}
          onPaste={canPaste ? () => paste(groupId, false) : undefined}
          onMoveTo={layout.length > 1 ? () => setChooser({ mode: 'move', ids }) : undefined}
          onCopyTo={() => setChooser({ mode: 'copy', ids })}
          extra={pasteWithLog(groupId)}
          onDone={() => setMenuId(null)}
        />
      </ActionMenu>
    )
  }

  const home = chooser && layout.find((lane) => lane.buttonIds.includes(chooser.ids[0]!))?.groupId
  /** The dragged card, the empty-space menu and the "where to?" window. Render once. */
  const overlays = (
    <>
      <DragStack ghost={ghost} label={ghost ? nameOf(ghost.primaryId) : ''} />
      {space.menu && (
        <ActionMenu open at={space.menu.at} onOpenChange={(open) => !open && space.closeMenu()} label={`${category(space.menu.id).label} actions`}>
          <SpaceMenu
            pasting={pasting}
            onPaste={canPaste ? () => paste(space.menu!.id, false) : undefined}
            extra={pasteWithLog(space.menu.id)}
            onDone={space.closeMenu}
          />
        </ActionMenu>
      )}
      <PromptWindow open={chooser !== null} onCancel={() => setChooser(null)}>
        {chooser && (
          <DestinationChooser
            title={`${chooser.mode === 'move' ? 'Move' : 'Copy'} ${describeItems(chooser.ids.map(nameOf), noun)} to…`}
            destinations={categories.filter((c) => chooser.mode === 'copy' || c.id !== home)}
            onChoose={(groupId) => {
              setChooser(null)
              if (chooser.mode === 'copy') void transfer.copyTo(itemsOf(chooser.ids), category(groupId))
              else void arrange(layoutAfterMoveMany(layout, chooser.ids, groupId), chooser.ids)
            }}
            onCancel={() => setChooser(null)}
          />
        )}
      </PromptWindow>
    </>
  )

  return { ...reorder, sectionProps, sectionClass, marker, onContextMenu, itemMenu, overlays }
}
