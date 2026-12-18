import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  apiCreateReflectionCustomCard,
  apiGetReflectionCardGroups,
  apiGetReflectionCardOrder,
  apiGetReflectionHiddenCards,
  apiListReflectionCustomCards,
  apiListReflectionCardOverrides,
  apiSetReflectionCardHidden,
  apiSetReflectionCardImage,
  apiSetReflectionCardLayout,
  apiSetReflectionCardName,
} from '@/api/reflectionCardOverrides'
import { REFLECTION_CARDS } from '@/data/reflectionCards'
import { resolveCardName, withCardName } from '@/domain/reflectionCardNames'
import {
  DEFAULT_CARD_ORDER,
  MAX_CUSTOM_CARDS,
  moveCardBy,
  nextCustomCardNumber,
  normalizeCardOrder,
  normalizeHiddenCards,
  visibleCards,
} from '@/domain/reflectionCardOrder'
import {
  addCardGroup,
  addCardToGroup,
  applyCardLayout,
  cardLayout,
  defaultCardGroups,
  DEFAULT_CARD_GROUP_ID,
  deleteCardGroup,
  flattenCardGroups,
  groupOfCard,
  isCardGroupsEqual,
  MAX_CARD_GROUPS,
  moveCardGroup,
  moveCardToGroup,
  normalizeCardGroups,
  renameCardGroup,
  type CardGroup,
} from '@/domain/reflectionCardGroups'
import type { HeaderButtonLayout } from '@/domain/headerButtons'
import { generateId } from '@/domain/scheduling'
import { loadCardCustomization, saveCardCustomization, type CardCustomization } from '@/lib/reflectionCardsStore'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { useAccountOwner } from '@/state/useAccountOwner'
import { serverWrite, type WriteOutcome } from '@/state/serverWrite'

/**
 * The signed-in account's own names and pictures for the State Tiles.
 * Shared by every consumer (grid, mapping popover, activity summary) so a
 * change shows everywhere at once. Account-specific: loaded from the server
 * for the current user, with a per-account device cache for instant paint.
 * With no backend configured it is a plain on-device store (rule 6).
 * A change shows immediately and is rolled back, with a message, if the
 * server refuses or can't be reached.
 */
interface Snapshot extends CardCustomization {
  owner: string | null
}

const EMPTY: Snapshot = { owner: null, names: {}, images: {}, order: DEFAULT_CARD_ORDER, custom: [], hidden: [], groups: defaultCardGroups(DEFAULT_CARD_ORDER) }
let snapshot: Snapshot = EMPTY
const listeners = new Set<() => void>()

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const current = () => snapshot

function publish(next: Snapshot) {
  snapshot = next
  // Signed in, the server is the only copy; only the no-backend preview keeps its tiles on the device.
  if (next.owner && !supabaseConfigured) saveCardCustomization(next.owner, { names: next.names, images: next.images, order: next.order, custom: next.custom, hidden: next.hidden, groups: next.groups })
  listeners.forEach((l) => l())
}

const defaultTitle = (card: number) => REFLECTION_CARDS.find((c) => c.number === card)?.title ?? `Card ${card}`
const defaultImage = (card: number) => REFLECTION_CARDS.find((c) => c.number === card)?.image ?? ''

/** The sentence for a name another tile of this frame already has (any tile, shown or hidden), else null. */
function nameTakenMessage(name: string, exceptCard: number | null): string | null {
  const wanted = name.trim().replace(/\s+/g, ' ').toLowerCase()
  if (wanted === '') return null
  const cards = [...REFLECTION_CARDS.map((c) => c.number), ...snapshot.custom]
  const clash = cards.some(
    (card) =>
      card !== exceptCard && resolveCardName(snapshot.names, card, defaultTitle(card)).trim().replace(/\s+/g, ' ').toLowerCase() === wanted,
  )
  return clash ? `A state tile called “${name.trim()}” already exists in this frame. Choose a different name.` : null
}

export type CardSaveResult = { ok: true } | { ok: false; message: string }

/** The server's answer as a write outcome: a refusal carries the sentence the user sees; anything else "didn't get through". */
function fromCardResult<R extends { ok: boolean }>(result: R, invalid: string): WriteOutcome<R> {
  if (result.ok) return { ok: true, result }
  const { reason, message } = result as { reason?: string; message?: string }
  if (reason === 'rejected' && message) return { ok: false, reason: message }
  if (reason === 'invalid') return { ok: false, reason: invalid }
  if (reason === 'limit') return { ok: false, reason: `You can add up to ${MAX_CUSTOM_CARDS} tiles.` }
  return { ok: false }
}

/** Puts back one part of the tiles as it was, unless the account changed meanwhile. */
function restore(owner: string | null, part: Partial<Snapshot>) {
  if (snapshot.owner === owner) publish({ ...snapshot, ...part })
}

const LAYOUT_KEY = 'stateTile:layout'
const asCardResult = (out: { ok: boolean; message?: string }): CardSaveResult =>
  out.ok ? { ok: true } : { ok: false, message: out.message ?? '' }

export function useReflectionCards() {
  const owner = useAccountOwner()
  const snap = useSyncExternalStore(subscribe, current, () => EMPTY)
  const [reloadTick, setReloadTick] = useState(0)
  const forceReload = useRef(false)
  /** Reads the tiles from the server again (after a paste, which happens server-side). */
  const reload = useCallback(() => {
    forceReload.current = true
    setReloadTick((n) => n + 1)
  }, [])

  useEffect(() => {
    if (snapshot.owner === owner && !forceReload.current) return
    forceReload.current = false
    if (!owner) {
      publish(EMPTY)
      return
    }
    if (!supabaseConfigured) {
      publish({ owner, ...loadCardCustomization(owner) })
      return
    }
    // The built-in tiles show until the account's own names, pictures and order arrive.
    publish({ ...EMPTY, owner })
    let cancelled = false
    void apiListReflectionCardOverrides().then((rows) => {
      if (cancelled || rows === null || snapshot.owner !== owner) return
      const names: Record<number, string> = {}
      const images: Record<number, string> = {}
      for (const r of rows) {
        if (r.name) names[r.card] = r.name
        if (r.imageData) images[r.card] = r.imageData
      }
      publish({ ...snapshot, owner, names, images })
    })
    // The account's own tiles first: the saved order is only meaningful together with them.
    void (async () => {
      const custom = await apiListReflectionCustomCards()
      if (cancelled || snapshot.owner !== owner) return
      if (custom !== null) publish({ ...snapshot, custom, order: normalizeCardOrder(snapshot.order, custom) })
      const stored = await apiGetReflectionCardOrder()
      if (cancelled || snapshot.owner !== owner) return
      if (stored !== null) publish({ ...snapshot, order: normalizeCardOrder(stored, snapshot.custom) })
      const hidden = await apiGetReflectionHiddenCards()
      if (cancelled || snapshot.owner !== owner) return
      if (hidden !== null) publish({ ...snapshot, hidden: normalizeHiddenCards(hidden, snapshot.custom) })
      // The categories last: they decide where each tile sits, so they need the tiles and the order first.
      const storedGroups = await apiGetReflectionCardGroups()
      if (cancelled || storedGroups === null || snapshot.owner !== owner) return
      // Nothing saved on the server, but a layout made on this device is kept rather than reset.
      const keepLocal = storedGroups === undefined && snapshot.groups.some((g) => g.id !== DEFAULT_CARD_GROUP_ID)
      const groups = normalizeCardGroups(keepLocal ? snapshot.groups : storedGroups, snapshot.order, snapshot.custom)
      publish({ ...snapshot, groups, order: flattenCardGroups(groups) })
    })()
    return () => {
      cancelled = true
    }
  }, [owner, reloadTick])

  const nameFor = useCallback((card: number) => resolveCardName(snap.names, card, defaultTitle(card)), [snap])
  const imageFor = useCallback((card: number) => snap.images[card] ?? defaultImage(card), [snap])

  const rename = useCallback(async (card: number, name: string): Promise<CardSaveResult> => {
    const before = snapshot
    const taken = nameTakenMessage(name, card)
    if (taken) return { ok: false, message: taken }
    const names = withCardName(before.names, card, name, defaultTitle(card))
    if (!supabaseConfigured) {
      publish({ ...before, names })
      return { ok: true }
    }
    const label = resolveCardName(before.names, card, defaultTitle(card))
    const out = await serverWrite({
      failure: `Couldn’t rename the state tile “${label}”.`,
      label: `Rename state tile “${label}”`,
      key: `stateTile:${card}`,
      apply: () => publish({ ...snapshot, names: { ...snapshot.names, ...names } }),
      rollback: () => restore(before.owner, { names: before.names }),
      run: async () => fromCardResult(await apiSetReflectionCardName(card, names[card] ?? null), 'That name can’t be saved.'),
    })
    return asCardResult(out)
  }, [])

  /** `imageData` null restores the built-in picture. */
  const setImage = useCallback(async (card: number, imageData: string | null): Promise<CardSaveResult> => {
    const before = snapshot
    const images = { ...before.images }
    if (imageData === null) delete images[card]
    else images[card] = imageData
    if (!supabaseConfigured) {
      publish({ ...before, images })
      return { ok: true }
    }
    const label = resolveCardName(before.names, card, defaultTitle(card))
    const out = await serverWrite({
      failure: `Couldn’t change the picture on “${label}”.`,
      label: `Change the picture on state tile “${label}”`,
      key: `stateTile:${card}`,
      apply: () => publish({ ...snapshot, images }),
      rollback: () => restore(before.owner, { images: before.images }),
      run: async () =>
        fromCardResult(await apiSetReflectionCardImage(card, imageData), 'This picture can’t be saved. Try a different one.'),
    })
    return asCardResult(out)
  }, [])

  /**
   * Saves a new set of categories (which also decides the order). Shown at
   * once; rolled back, with a message, if the server refuses or can't be reached.
   */
  const commitGroups = useCallback(async (next: readonly CardGroup[]): Promise<CardSaveResult> => {
    const before = snapshot
    if (isCardGroupsEqual(next, before.groups)) return { ok: true }
    const groups = normalizeCardGroups(next, flattenCardGroups(next), before.custom)
    if (!supabaseConfigured) {
      publish({ ...before, groups, order: flattenCardGroups(groups) })
      return { ok: true }
    }
    const out = await serverWrite({
      failure: 'Couldn’t save the arrangement of your state tiles.',
      label: 'Arrange state tiles and categories',
      key: LAYOUT_KEY,
      apply: () => publish({ ...snapshot, groups, order: flattenCardGroups(groups) }),
      rollback: () => restore(before.owner, { groups: before.groups, order: before.order }),
      run: async () => fromCardResult(await apiSetReflectionCardLayout(groups), 'That arrangement can’t be saved.'),
    })
    return asCardResult(out)
  }, [])

  /** A drag (or the tap equivalent): which category each shown tile is now in, and their order. */
  const arrange = useCallback(
    (layout: HeaderButtonLayout) => commitGroups(applyCardLayout(snapshot.groups, snapshot.hidden, layout)),
    [commitGroups],
  )

  /** The tap alternative to dragging: one step earlier or later within its own category. */
  const moveBy = useCallback(
    (card: number, delta: -1 | 1) => {
      const group = groupOfCard(snapshot.groups, card)
      if (!group) return Promise.resolve<CardSaveResult>({ ok: true })
      const shown = cardLayout([group], snapshot.hidden)[0]!.buttonIds.map(Number)
      const moved = moveCardBy(shown, card, delta)
      return commitGroups(applyCardLayout(snapshot.groups, snapshot.hidden, [{ groupId: group.id, buttonIds: moved.map(String) }]))
    },
    [commitGroups],
  )

  /** The tap alternative to dragging a tile into another category: it goes to the end of it. */
  const moveToGroup = useCallback(
    (card: number, groupId: string) => commitGroups(moveCardToGroup(snapshot.groups, card, groupId)),
    [commitGroups],
  )

  /** Makes a new category (empty); returns it so the caller can use it at once. */
  const addGroup = useCallback(
    async (name: string): Promise<CardSaveResult & { group?: CardGroup }> => {
      if (snapshot.groups.length >= MAX_CARD_GROUPS) return { ok: false, message: `You can have up to ${MAX_CARD_GROUPS} categories.` }
      const id = generateId()
      const result = await commitGroups(addCardGroup(snapshot.groups, id, name))
      return result.ok ? { ...result, group: snapshot.groups.find((g) => g.id === id) } : result
    },
    [commitGroups],
  )
  const renameGroup = useCallback((id: string, name: string) => commitGroups(renameCardGroup(snapshot.groups, id, name)), [commitGroups])
  /** Its tiles move to the end of the next category (or `moveToId`) — a category's delete never deletes tiles. */
  const deleteGroup = useCallback(
    (id: string, moveToId?: string) => commitGroups(deleteCardGroup(snapshot.groups, id, moveToId)),
    [commitGroups],
  )
  const moveGroup = useCallback((id: string, delta: -1 | 1) => commitGroups(moveCardGroup(snapshot.groups, id, delta)), [commitGroups])

  /**
   * Adds a tile of the account's own, with a name and an optional picture
   * (`imageData`, the cropped JPEG). Waits for the server, which allocates the
   * tile's number; with no backend the number is allocated on this device.
   * The new tile goes last.
   */
  const addCard = useCallback(async (name: string, imageData: string | null, groupId?: string): Promise<CardSaveResult & { card?: number }> => {
    const before = snapshot
    const trimmed = name.trim().replace(/\s+/g, ' ')
    const taken = nameTakenMessage(trimmed, null)
    if (taken) return { ok: false, message: taken }
    if (before.custom.length >= MAX_CUSTOM_CARDS) return { ok: false, message: `You can add up to ${MAX_CUSTOM_CARDS} tiles.` }
    let card: number
    if (supabaseConfigured) {
      // Waits for the server: it allocates the tile's number.
      const out = await serverWrite({
        failure: `Couldn’t add the state tile “${trimmed}”.`,
        label: `Add state tile “${trimmed}”`,
        run: async () => fromCardResult(await apiCreateReflectionCustomCard(trimmed, imageData), 'That name or picture can’t be saved.'),
      })
      if (!out.ok) return { ok: false, message: out.message }
      const created = out.result
      if (!created.ok) return { ok: false, message: '' }
      card = created.card
    } else {
      card = nextCustomCardNumber(before.custom)
    }
    const latest = snapshot
    if (latest.owner !== before.owner) return { ok: true, card }
    const custom = [...latest.custom, card].sort((a, b) => a - b)
    const groups = addCardToGroup(latest.groups, card, groupId)
    publish({
      ...latest,
      custom,
      names: { ...latest.names, [card]: trimmed },
      images: imageData ? { ...latest.images, [card]: imageData } : latest.images,
      groups,
      order: flattenCardGroups(groups),
    })
    // The server files a new tile with the others; one that went into a particular category is saved there next.
    // If that fails the tile stays, but in the first category, and the notice says so.
    if (supabaseConfigured && groupId && groupId !== latest.groups[0]?.id) {
      // Where the server filed it: the first category.
      const filed = addCardToGroup(latest.groups, card)
      await serverWrite({
        failure: `“${trimmed}” was added, but couldn’t be moved into its category.`,
        label: `Place state tile “${trimmed}” in its category`,
        key: LAYOUT_KEY,
        rollback: () => restore(latest.owner, { groups: filed, order: flattenCardGroups(filed) }),
        run: async () => fromCardResult(await apiSetReflectionCardLayout(groups), 'That arrangement can’t be saved.'),
      })
    }
    return { ok: true, card }
  }, [])

  /** Deleting a tile hides it: its notes, name, picture and place are kept, and Settings → Hidden items brings it back. */
  const setHidden = useCallback(async (card: number, hidden: boolean): Promise<CardSaveResult> => {
    const before = snapshot
    if (before.hidden.includes(card) === hidden) return { ok: true }
    const next = normalizeHiddenCards(hidden ? [...before.hidden, card] : before.hidden.filter((c) => c !== card), before.custom)
    if (!supabaseConfigured) {
      publish({ ...before, hidden: next })
      return { ok: true }
    }
    const label = resolveCardName(before.names, card, defaultTitle(card))
    const out = await serverWrite({
      failure: hidden ? `Couldn’t delete the state tile “${label}”.` : `Couldn’t restore the state tile “${label}”.`,
      label: `${hidden ? 'Hide' : 'Restore'} state tile “${label}”`,
      key: `stateTile:${card}`,
      apply: () => publish({ ...snapshot, hidden: next }),
      rollback: () => restore(before.owner, { hidden: before.hidden }),
      run: async () => fromCardResult(await apiSetReflectionCardHidden(card, hidden), 'That tile can’t be changed.'),
    })
    return asCardResult(out)
  }, [])
  const hideCard = useCallback((card: number) => setHidden(card, true), [setHidden])
  const restoreCard = useCallback((card: number) => setHidden(card, false), [setHidden])

  return {
    nameFor,
    imageFor,
    rename,
    setImage,
    /** Every tile in the account's order, hidden ones included (they keep their slot). */
    order: snap.order,
    /** What the grid shows: the order without the hidden tiles. */
    visibleOrder: visibleCards(snap.order, snap.hidden),
    hiddenCards: snap.hidden,
    /** The categories, in order, each with every tile it holds (hidden ones included). */
    groups: snap.groups,
    /** What the grid shows: each category with only its shown tiles. */
    rows: snap.groups.map((group) => ({ group, cards: group.cards.filter((c) => !snap.hidden.includes(c)) })),
    arrange,
    moveBy,
    moveToGroup,
    addGroup,
    renameGroup,
    deleteGroup,
    moveGroup,
    hideCard,
    restoreCard,
    addCard, canAddCard: snap.custom.length < MAX_CUSTOM_CARDS,
    reload,
  }
}
