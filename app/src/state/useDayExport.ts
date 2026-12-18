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
import { supabaseConfigured } from '@/lib/supabaseClient'

/** One day's Steps/Protein for the export: the server's value when signed in, the no-backend preview's otherwise. Fails open to none. */
async function dayValue(metric: 'steps' | 'protein', dateKey: string, frame: number): Promise<number | null> {
  if (!supabaseConfigured) return loadDisplayValue(metric, dateKey, frame)
  const rows = await apiListDailyValues(metric, frame)
  return rows?.find((row) => row.localDate === dateKey)?.value ?? null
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
            const [noteEntries, setup, steps, protein] = await Promise.all([
              apiListNoteEntriesForDate(start, end, frame).then((entries) => entries ?? []),
              frameSetup(frame, picker),
              dayValue('steps', dateKey, frame),
              dayValue('protein', dateKey, frame),
            ])
            const data: DayExportData = assembleDayExport({
              viewedDate,
              activities,
              noteEntries,
              localDisplayValues: { steps, protein },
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
    [activities, names, pending, picker, viewedDate],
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
