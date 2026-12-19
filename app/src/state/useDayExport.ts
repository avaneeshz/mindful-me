import { useCallback, useRef, useState } from 'react'
import { REFLECTION_CARDS } from '@/data/reflectionCards'
import { apiListActivities } from '@/api/activityHierarchy'
import { apiListActivityFields } from '@/api/activityFields'
import { apiListNoteEntriesForDate } from '@/api/notes'
import { assembleDayExport, type DayExportData } from '@/domain/dayExport'
import { fieldsForEntry, type ActivityField } from '@/domain/activityFields'
import { rowForLoggedActivity } from '@/domain/colors'
import { frameDisplayName } from '@/domain/frameNames'
import { framesPdfFileName } from '@/domain/frameSelection'
import type { ActivityRow } from '@/domain/pickerHierarchy'
import type { ActivityList } from '@/domain/types'
import { downloadFramesExportPdf, type FrameDayExport } from '@/lib/dayExportPdf'
import { loadDisplayValue } from '@/lib/displayValuesLocalStore'
import { apiListDailyValues } from '@/api/dailyValues'
import { apiListHeaderButtons } from '@/api/headerButtons'
import { apiListSupplementCompletions } from '@/api/supplements'
import { DEFAULT_HEADER_BUTTONS, type HeaderButtonConfig } from '@/domain/headerButtons'
import type { SupplementCompletion } from '@/domain/supplements'
import { useOptionalSharedHeaderButtons } from '@/state/HeaderButtonsContext'
import { supabaseConfigured } from '@/lib/supabaseClient'

/** One day's Steps/Protein for the export: the server's value when signed in, the no-backend preview's otherwise. Fails open to none. */
async function dayValue(metricKey: string, previewKey: string, dateKey: string, frame: number): Promise<number | null> {
  if (!supabaseConfigured) return loadDisplayValue(previewKey, dateKey, frame)
  const rows = await apiListDailyValues(metricKey, frame)
  return rows?.find((row) => row.localDate === dateKey)?.value ?? null
}

/** Everything the frame's own buttons recorded for the day: each day-value button's number and each checklist's ticks. Fails open per button. */
async function buttonData(
  buttons: readonly HeaderButtonConfig[],
  dateKey: string,
  frame: number,
): Promise<{ dayValues: Record<string, number | null>; checklistCompletions: Record<string, SupplementCompletion[]> }> {
  const dayValues: Record<string, number | null> = {}
  const checklistCompletions: Record<string, SupplementCompletion[]> = {}
  await Promise.all(
    buttons.map(async (button) => {
      if (button.category === 'day_value') {
        const metricKey = button.key ?? button.id
        dayValues[metricKey] = await dayValue(metricKey, button.id, dateKey, frame)
      } else if (button.category === 'checklist' && supabaseConfigured) {
        checklistCompletions[button.id] = (await apiListSupplementCompletions(button.id, dateKey, frame)) ?? []
      }
    }),
  )
  return { dayValues, checklistCompletions }
}

/** The frame's buttons, hidden and State Tile ones included: the live list for the frame on screen, fetched for any other. `null` when they couldn't be read. */
async function frameButtons(
  frame: number,
  shared: ReturnType<typeof useOptionalSharedHeaderButtons>,
): Promise<readonly HeaderButtonConfig[] | null> {
  if (frame === getFrame() && shared && shared.status === 'ready') return shared.allButtons
  if (!supabaseConfigured) return frame === getFrame() ? (shared?.allButtons ?? DEFAULT_HEADER_BUTTONS) : null
  return apiListHeaderButtons(frame)
}
import { FRAME_COUNT, getFrame } from '@/lib/frame'
import { localDateISO, localDayRange } from '@/lib/localTime'
import { useFrameNames } from '@/state/useFrameNames'
import { useOptionalPickerData } from '@/state/PickerDataContext'

function reflectionCardTitle(card: number): string {
  return REFLECTION_CARDS.find((c) => c.number === card)?.title ?? `Card ${card}`
}

interface FrameSetup {
  rows: readonly ActivityRow[] | null
  fields: readonly ActivityField[] | null
}

export interface UseDayExportResult {
  pending: boolean
  error: string | null
  /** Builds one PDF holding `frames` (frame numbers, any order) and downloads it. */
  /** Resolves true once the file has been handed to the browser; false if it could not be built. */
  download: (frames: readonly number[]) => Promise<boolean>
}

/**
 * Downloads the viewed day as one PDF covering the chosen frames. The timeline (the day's logged
 * activities) is shared by every frame; each frame adds its own notes, daily numbers and — for the
 * labels of an activity's own fields — its own setup. A frame other than the one on screen is READ
 * with that frame's header; nothing is switched or written.
 */
export function useDayExport(viewedDate: Date, activities: ActivityList): UseDayExportResult {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const picker = useOptionalPickerData()
  const { names } = useFrameNames()
  const sharedButtons = useOptionalSharedHeaderButtons()

  const download = useCallback(
    async (frames: readonly number[]) => {
      if (pending || frames.length === 0) return false
      setPending(true)
      setError(null)
      if (errorTimeout.current) clearTimeout(errorTimeout.current)

      try {
        const dateKey = localDateISO(viewedDate)
        const { start, end } = localDayRange(viewedDate)
        const ordered = [...frames].sort((a, b) => a - b)

        const exports: FrameDayExport[] = await Promise.all(
          ordered.map(async (frame) => {
            // Fails open per frame: an unreachable server just leaves that frame's notes empty.
            const [noteEntries, setup, buttons] = await Promise.all([
              apiListNoteEntriesForDate(start, end, frame).then((entries) => entries ?? []),
              frameSetup(frame, picker),
              frameButtons(frame, sharedButtons),
            ])
            // With the frame's buttons, every one of them is covered; without (server unreachable),
            // fall back to the built-in Steps/Protein so the export still holds what it can.
            const recorded = buttons
              ? await buttonData(buttons, dateKey, frame)
              : {
                  dayValues: {
                    steps: await dayValue('steps', 'steps', dateKey, frame),
                    protein: await dayValue('protein', 'protein', dateKey, frame),
                  },
                  checklistCompletions: {},
                }
            const data: DayExportData = assembleDayExport({
              viewedDate,
              activities,
              noteEntries,
              headerButtons: buttons ?? undefined,
              dayValues: recorded.dayValues,
              checklistCompletions: recorded.checklistCompletions,
              localDisplayValues: buttons ? undefined : recorded.dayValues,
              reflectionCardTitle,
              fieldsForActivity: (activity) => {
                const row = setup.rows ? rowForLoggedActivity(setup.rows, activity.name, activity.path) : null
                return setup.rows && setup.fields && row ? fieldsForEntry(setup.fields, setup.rows, row.id) : undefined
              },
            })
            return { frame, frameName: frameDisplayName(frame, names), data }
          }),
        )

        downloadFramesExportPdf(exports, framesPdfFileName(dateKey, ordered, FRAME_COUNT))
        return true
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[export] failed to build the day export PDF', err)
        setError('Could not build the file — try again.')
        errorTimeout.current = setTimeout(() => setError(null), 4000)
        return false
      } finally {
        setPending(false)
      }
    },
    [activities, names, pending, picker, sharedButtons, viewedDate],
  )

  return { pending, error, download }
}

/** The frame's activity tree and fields: from the live picker for the frame on screen, fetched for any other. */
async function frameSetup(frame: number, picker: ReturnType<typeof useOptionalPickerData>): Promise<FrameSetup> {
  if (frame === getFrame()) {
    return { rows: picker?.activities.activities ?? null, fields: picker?.activityFields.fields ?? null }
  }
  const [rows, fields] = await Promise.all([apiListActivities(frame), apiListActivityFields(frame)])
  return { rows, fields }
}
