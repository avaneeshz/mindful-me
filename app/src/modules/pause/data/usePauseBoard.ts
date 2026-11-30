import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_SETTINGS } from '../domain/labels'
import type { FieldKey, PauseBoardData, PauseTicket, TicketInput } from '../domain/types'
import { describeFailure } from './errors'
import * as api from './pauseApi'

export interface PauseNotice {
  id: number
  /** What was being attempted, e.g. "Couldn’t move PAUSE-4". */
  title: string
  message: string
  detail?: string
}

export type PauseLoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string; detail?: string }
  | { status: 'ready'; data: PauseBoardData }

const EMPTY: PauseBoardData = { categories: [], stages: [], workTypes: [], tickets: [], settings: EMPTY_SETTINGS }

/**
 * The Pause board's single source of state. Server-first by design: every
 * action calls the server, waits, and only then changes what's on screen from
 * the server's answer. A failure never changes the board — it raises a notice
 * the user has to dismiss, and the action resolves `false` so a dialog can stay
 * open with the user's input intact.
 */
export function usePauseBoard() {
  const [state, setState] = useState<PauseLoadState>({ status: 'loading' })
  const [notices, setNotices] = useState<PauseNotice[]>([])
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const noticeId = useRef(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const dismissNotice = useCallback((id: number) => setNotices((n) => n.filter((x) => x.id !== id)), [])

  const fail = useCallback((title: string, error: unknown) => {
    const { message, detail } = describeFailure(error)
    // eslint-disable-next-line no-console
    console.error(`[pause] ${title}`, error)
    setNotices((n) => [...n, { id: ++noticeId.current, title, message, detail }])
  }, [])

  const load = useCallback(async () => {
    setState({ status: 'loading' })
    try {
      const data = await api.loadBoard()
      if (alive.current) setState({ status: 'ready', data })
    } catch (error) {
      const { message, detail } = describeFailure(error)
      // eslint-disable-next-line no-console
      console.error('[pause] load failed', error)
      if (alive.current) setState({ status: 'error', message, detail })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Runs one server action; `key` marks what is busy. Resolves true only if it landed. */
  const run = useCallback(
    async (title: string, key: string, action: () => Promise<(d: PauseBoardData) => PauseBoardData>): Promise<boolean> => {
      setPending((p) => new Set(p).add(key))
      try {
        const apply = await action()
        if (alive.current) setState((s) => (s.status === 'ready' ? { status: 'ready', data: apply(s.data) } : s))
        return true
      } catch (error) {
        if (alive.current) fail(title, error)
        return false
      } finally {
        if (alive.current) {
          setPending((p) => {
            const next = new Set(p)
            next.delete(key)
            return next
          })
        }
      }
    },
    [fail],
  )

  const data = state.status === 'ready' ? state.data : EMPTY
  const keyOf = (t: PauseTicket) => `${data.settings.ticketPrefix}-${t.number}`
  const replaceTicket = (t: PauseTicket) => (d: PauseBoardData): PauseBoardData => ({
    ...d,
    tickets: d.tickets.map((x) => (x.id === t.id ? t : x)),
  })
  const reordered = <T extends { id: string; sortOrder: number }>(items: T[], ids: string[]): T[] =>
    items.map((item) => {
      const index = ids.indexOf(item.id)
      return index < 0 ? item : { ...item, sortOrder: index + 1 }
    })

  return {
    state,
    notices,
    dismissNotice,
    pending,
    reload: load,

    createStarterBoard: () =>
      run('Couldn’t create the starter board', 'starter', async () => {
        await api.createStarterBoard()
        const fresh = await api.loadBoard()
        return () => fresh
      }),

    addCategory: (name: string) =>
      run('Couldn’t add the category', 'category:new', async () => {
        const c = await api.createCategory(name)
        return (d) => ({ ...d, categories: [...d.categories, c] })
      }),
    renameCategory: (id: string, name: string) =>
      run('Couldn’t rename the category', `category:${id}`, async () => {
        const c = await api.renameCategory(id, name)
        return (d) => ({ ...d, categories: d.categories.map((x) => (x.id === id ? c : x)) })
      }),
    removeCategory: (id: string) =>
      run('Couldn’t delete the category', `category:${id}`, async () => {
        await api.deleteCategory(id)
        return (d) => ({
          ...d,
          categories: d.categories.filter((x) => x.id !== id),
          stages: d.stages.filter((x) => x.categoryId !== id),
        })
      }),
    reorderCategories: (ids: string[]) =>
      run('Couldn’t reorder the categories', 'category:order', async () => {
        await api.reorderCategories(ids)
        return (d) => ({ ...d, categories: reordered(d.categories, ids) })
      }),

    addStage: (categoryId: string, name: string) =>
      run('Couldn’t add the stage', `stage:new:${categoryId}`, async () => {
        const s = await api.createStage(categoryId, name)
        return (d) => ({ ...d, stages: [...d.stages, s] })
      }),
    renameStage: (id: string, name: string) =>
      run('Couldn’t rename the stage', `stage:${id}`, async () => {
        const s = await api.renameStage(id, name)
        return (d) => ({ ...d, stages: d.stages.map((x) => (x.id === id ? s : x)) })
      }),
    removeStage: (id: string) =>
      run('Couldn’t delete the stage', `stage:${id}`, async () => {
        await api.deleteStage(id)
        return (d) => ({ ...d, stages: d.stages.filter((x) => x.id !== id) })
      }),
    reorderStages: (categoryId: string, ids: string[]) =>
      run('Couldn’t reorder the stages', `stage:order:${categoryId}`, async () => {
        await api.reorderStages(categoryId, ids)
        return (d) => ({ ...d, stages: reordered(d.stages, ids) })
      }),

    addWorkType: (name: string) =>
      run('Couldn’t add the type of work', 'type:new', async () => {
        const w = await api.createWorkType(name)
        return (d) => ({ ...d, workTypes: [...d.workTypes, w] })
      }),
    renameWorkType: (id: string, name: string) =>
      run('Couldn’t rename the type of work', `type:${id}`, async () => {
        const w = await api.renameWorkType(id, name)
        return (d) => ({ ...d, workTypes: d.workTypes.map((x) => (x.id === id ? w : x)) })
      }),
    removeWorkType: (id: string) =>
      run('Couldn’t delete the type of work', `type:${id}`, async () => {
        await api.deleteWorkType(id)
        return (d) => ({ ...d, workTypes: d.workTypes.filter((x) => x.id !== id) })
      }),
    reorderWorkTypes: (ids: string[]) =>
      run('Couldn’t reorder the types of work', 'type:order', async () => {
        await api.reorderWorkTypes(ids)
        return (d) => ({ ...d, workTypes: reordered(d.workTypes, ids) })
      }),

    createTicket: (input: TicketInput) =>
      run('Couldn’t create the ticket', 'ticket:new', async () => {
        const t = await api.createTicket(input)
        return (d) => ({ ...d, tickets: [...d.tickets, t] })
      }),
    saveTicket: (ticket: PauseTicket, input: TicketInput) =>
      run(`Couldn’t save ${keyOf(ticket)}`, `ticket:${ticket.id}`, async () => replaceTicket(await api.updateTicket(ticket.id, input))),
    moveTicket: (ticket: PauseTicket, stageId: string) =>
      run(`Couldn’t move ${keyOf(ticket)}`, `ticket:${ticket.id}`, async () => replaceTicket(await api.moveTicket(ticket.id, stageId))),
    removeTicket: (ticket: PauseTicket) =>
      run(`Couldn’t delete ${keyOf(ticket)}`, `ticket:${ticket.id}`, async () => {
        await api.deleteTicket(ticket.id)
        return (d) => ({ ...d, tickets: d.tickets.filter((x) => x.id !== ticket.id) })
      }),

    saveSettings: (ticketPrefix: string, labels: Partial<Record<FieldKey, string>>) =>
      run('Couldn’t save the field names', 'settings', async () => {
        const s = await api.saveSettings(ticketPrefix, labels)
        return (d) => ({ ...d, settings: s })
      }),
  }
}

export type PauseBoardApi = ReturnType<typeof usePauseBoard>
