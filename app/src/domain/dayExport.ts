/**
 * Pure assembly of "everything recorded for one calendar day" into a plain
 * data shape — the "download this day's data" feature. No React, no PDF
 * library import here (mirrors `domain/scheduling.ts`/`domain/notes.ts`
 * keeping this kind of logic component- and I/O-free); `lib/dayExportPdf.ts`
 * is the thin rendering layer that turns `DayExportData` into an actual file.
 *
 * Which calendar day an activity belongs to (rule 2): unlike a model that
 * stores every day's activities in one combined list keyed by an explicit
 * per-row calendar-day field, this client's `BoardContext` already loads and
 * persists `state.activities` ONE CALENDAR DAY AT A TIME — the whole board is
 * always scoped to whichever day is being viewed (see
 * `BoardContext.tsx`'s `loadActivitiesForDate`/`saveLocalActivities`, both
 * keyed by `viewedDate`). A midnight-crossing activity (rule 2) is stored
 * under the day it STARTED on and never appears in the next day's board, so
 * by the time `activities` reaches this module it is already exactly "this
 * calendar day's activities, in full, including the tail of anything that
 * plays out past midnight" — there is no further day-filtering for this
 * module to do. This is deliberately NOT keyed off any 6am-to-6am "window
 * day" some other rendering might use — it is a full-record export of one
 * real calendar day.
 */
import { formatDuration } from './quickLog'
import { formatActivityRange, formatMinutes } from './slots'
import {
  DISPLAY_BUTTONS,
  displayButtonQuickLogName,
  formatDisplayValue,
  formatValueForUnit,
  type DisplayButtonKey,
} from './displayButtons'
import { formatEntryTypes, formatNoteTimestamp, noteButtonLabel, type NoteEntry } from './notes'
import type { HeaderButtonConfig } from './headerButtons'
import { fullDayChecklist, type SupplementCompletion } from './supplements'
import { localDateISO } from '@/lib/localTime'
import { hasFieldValues, recordedFields, type ActivityField } from './activityFields'
import type { ActivityList, ScheduledActivity } from './types'

export interface ExportReflectionEntry {
  card: number
  title: string
  note: string
}

export interface ExportActivity {
  id: string
  /** The catalog card name, or "Marker" for a flag-only marker (no activity, just a protective response). */
  name: string
  /** True for a flag-only marker — a moment, not a span of time. */
  isMarker: boolean
  /** True once the activity has been marked done (the timeline's tick). */
  done: boolean
  /** Drill-down breadcrumb, already joined for display (e.g. "Oiling · Body"), or `null` for a flat card. */
  pathLabel: string | null
  timeRangeLabel: string
  durationLabel: string
  quality: string[]
  symptoms: string[]
  /** At most one (rule: "Protective response" is single-select) — `null` when none was recorded. */
  flag: string | null
  notes: string | null
  /**
   * The activity's own notes and multiple-select fields as recorded on this entry, in order — set when
   * the entry used them, in which case the fixed quality / symptoms / protective-response / notes above
   * are not printed. `null` keeps the original fixed layout (older entries, or fields not available).
   */
  customFields: ExportField[] | null
  /**
   * What was recorded through the activity's header-button fields — the second text note (Sleep's
   * "Dreams" by default) and every multiple-select field ("How was your sleep?") — under their own
   * titles. Empty when none were used.
   */
  buttonFields: ExportField[]
  reflections: ExportReflectionEntry[]
}

export interface ExportField {
  label: string
  /** A note's text, or a multiple-select field's choices joined for display ("—" when none). */
  value: string
}

export interface ExportNoteEntry {
  id: string
  buttonLabel: string
  /** Every picked type, already joined for display ("Dreamer, The Voice"); `null` when none. */
  entryType: string | null
  note: string
  timestampLabel: string
}

export interface ExportDisplayValue {
  label: string
  valueLabel: string
}

export interface ExportChecklistItem {
  label: string
  done: boolean
  note: string | null
}

/** One checklist button's state for the day — every configured item, ticked or not. */
export interface ExportChecklist {
  label: string
  doneCount: number
  total: number
  items: ExportChecklistItem[]
}

export interface DayExportData {
  /** e.g. "Friday, September 11, 2026" — device-locale, long form. */
  dateLabel: string
  /** `YYYY-MM-DD` — used for the downloaded file's name. */
  isoDate: string
  activities: ExportActivity[]
  noteEntries: ExportNoteEntry[]
  displayValues: ExportDisplayValue[]
  /** Checklists with at least one item ticked or noted that day. */
  checklists: ExportChecklist[]
  /** True when every section above is empty — the renderer shows a calm "nothing logged" page instead of blank sections. */
  isEmpty: boolean
}

export interface DayExportInput {
  viewedDate: Date
  /**
   * The board for the viewed day — `state.activities`, already scoped to
   * `viewedDate` by `BoardContext` (see this module's own doc comment for
   * why no further day-filtering happens here).
   */
  activities: ActivityList
  /**
   * Every note entry already scoped to this calendar day (e.g.
   * `apiListNoteEntriesForDate`'s result) — or `[]` when local-only mode has
   * no backend, or the scoped fetch failed. Never filtered further here.
   */
  noteEntries: NoteEntry[]
  /**
   * Raw values for display buttons that are NOT derivable from `activities`
   * (Steps — a plain per-day counter; synced to `public.daily_values` but
   * still read from its local-first cache here, see
   * `lib/displayValuesLocalStore.ts`, since this export's assembly is pure
   * and synchronous). A quick-log button (Vipassana) is always computed from
   * `activities` instead, so it never needs an entry here. `null`/omitted
   * means "not set" — the button is left out of the export entirely, per "if
   * set".
   */
  localDisplayValues?: Partial<Record<DisplayButtonKey, number | null>>
  /**
   * Every header and State Tile button this frame has, hidden ones included. When given, the
   * numbers section covers EVERY 'day_value' and 'activity' button (not only the built-in
   * defaults), note entries are labelled with the frame's own button names, and checklists are
   * exported. Omitted, the built-in default buttons are used.
   */
  headerButtons?: readonly HeaderButtonConfig[]
  /** Each 'day_value' button's value for the day, keyed by its `daily_values.metric_key` (`HeaderButtonConfig.key`). */
  dayValues?: Readonly<Record<string, number | null>>
  /** Each 'checklist' button's touched items for the day, keyed by `HeaderButtonConfig.id`. */
  checklistCompletions?: Readonly<Record<string, readonly SupplementCompletion[]>>
  /** Resolves a reflection card number to its display title (`data/reflectionCards.ts`, kept out of this pure module). */
  reflectionCardTitle: (card: number) => string
  /** The activity's own fields (hidden included) for an entry, or undefined when unavailable — see `ExportActivity.customFields`. */
  fieldsForActivity?: (activity: ScheduledActivity) => readonly ActivityField[] | undefined
}

function formatDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

function customFieldsFor(
  activity: ScheduledActivity,
  fieldsFor: DayExportInput['fieldsForActivity'],
): ExportField[] | null {
  const fields = fieldsFor?.(activity)
  if (!fields || !activity.fieldValues || !hasFieldValues(activity.fieldValues)) return null
  return recordedFields(fields, activity.fieldValues).map((f) => ({
    label: f.label,
    value: f.kind === 'text' ? (f.text ?? '') : f.labels.length > 0 ? f.labels.join(', ') : '—',
  }))
}

/** The header-button fields an activity used that the fixed layout doesn't print — see `ExportActivity.buttonFields`. */
function buttonFieldsFor(activity: ScheduledActivity, buttons: readonly HeaderButtonConfig[]): ExportField[] {
  const own = buttons.find((b) => b.category === 'activity' && b.activityName !== null && b.activityName === activity.name)
  const out: ExportField[] = []
  if (activity.dreamsNote && activity.dreamsNote.trim()) {
    const label = own?.noteFields.find((f) => f.fieldKind === 'text' && f.key === 'secondary')?.label ?? 'Dreams'
    out.push({ label, value: activity.dreamsNote })
  }
  const fieldLabels = new Map<string, string>()
  for (const button of buttons) for (const field of button.noteFields) fieldLabels.set(field.id, field.label)
  for (const [fieldId, values] of Object.entries(activity.fieldSelections ?? {})) {
    if (values.length === 0) continue
    out.push({ label: fieldLabels.get(fieldId) ?? 'Selection', value: values.join(', ') })
  }
  return out
}

function isExportedActivity(a: ScheduledActivity): boolean {
  if (a.name !== null) return a.durationMinutes > 0
  // A flag-only marker is a logged protective response; an empty placeholder (no flag) is not.
  return a.flags.length > 0
}

export function assembleDayExport(input: DayExportInput): DayExportData {
  const buttons = input.headerButtons ?? null
  const exported = input.activities
    .filter(isExportedActivity)
    .slice()
    .sort((a, b) => a.startMinutes - b.startMinutes)
  const dayActivities = exported.filter((a) => a.name !== null)

  const activities: ExportActivity[] = exported.map((a) => {
    const isMarker = a.name === null
    const customFields = customFieldsFor(a, input.fieldsForActivity)
    return {
      id: a.id,
      name: a.name ?? 'Marker',
      isMarker,
      done: !isMarker && a.status === 'completed',
      pathLabel: a.path.length > 0 ? a.path.join(' · ') : null,
      timeRangeLabel: isMarker ? formatMinutes(a.startMinutes) : formatActivityRange(a.startMinutes, a.durationMinutes),
      durationLabel: isMarker ? '' : formatDuration(a.durationMinutes),
      quality: [...a.quality],
      symptoms: [...a.symptoms],
      flag: a.flags[0] ?? null,
      // The activity's own note is always kept: printed in the fixed layout, or alongside the custom
      // fields when none of them already holds the same text.
      notes:
        customFields && a.notes && customFields.some((f) => f.value === a.notes) ? null : a.notes,
      customFields,
      buttonFields: buttonFieldsFor(a, buttons ?? []),
      reflections: a.reflections.map((r) => ({
        card: r.card,
        title: input.reflectionCardTitle(r.card),
        note: r.note,
      })),
    }
  })

  const noteLabel = (key: string): string =>
    buttons?.find((b) => b.category === 'notes' && b.key === key)?.label ?? noteButtonLabel(key)
  const noteEntries: ExportNoteEntry[] = input.noteEntries
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((entry) => ({
      id: entry.id,
      buttonLabel: noteLabel(entry.buttonKey),
      entryType: entry.entryTypes.length > 0 ? formatEntryTypes(entry.entryTypes) : null,
      note: entry.note,
      timestampLabel: formatNoteTimestamp(new Date(entry.createdAt)),
    }))

  const quickLogTotal = (name: string): number | null => {
    // Computed from the SAME set the activities section shows above — not
    // some separately-fetched total — so the number here always reconciles
    // with what's listed in the Activities section.
    const total = dayActivities.filter((a) => a.name === name).reduce((sum, a) => sum + a.durationMinutes, 0)
    return total > 0 ? total : null
  }

  const displayValues: ExportDisplayValue[] = []
  if (buttons) {
    for (const button of buttons) {
      if (button.category === 'activity') {
        const raw = button.activityName ? quickLogTotal(button.activityName) : null
        if (raw !== null) displayValues.push({ label: button.label, valueLabel: formatValueForUnit('min', null, raw) })
      } else if (button.category === 'day_value') {
        const raw = input.dayValues?.[button.key ?? button.id] ?? null
        if (raw !== null) {
          displayValues.push({
            label: button.label,
            valueLabel: formatValueForUnit(button.dayValueUnit ?? 'int', button.dayValueTarget, raw),
          })
        }
      }
    }
  } else {
    const localDisplayValues = input.localDisplayValues ?? {}
    for (const button of DISPLAY_BUTTONS) {
      const quickLogName = displayButtonQuickLogName(button.key)
      const raw = quickLogName ? quickLogTotal(quickLogName) : (localDisplayValues[button.key] ?? null)
      if (raw !== null) {
        displayValues.push({ label: button.label, valueLabel: formatDisplayValue(button.key, raw) })
      }
    }
  }

  const checklists: ExportChecklist[] = []
  for (const button of buttons ?? []) {
    if (button.category !== 'checklist') continue
    const touched = input.checklistCompletions?.[button.id] ?? []
    const day = fullDayChecklist(button.checklistItems, localDateISO(input.viewedDate), touched)
    if (!day.some((entry) => entry.done || entry.note.trim() !== '')) continue
    checklists.push({
      label: button.label,
      doneCount: day.filter((entry) => entry.done).length,
      total: day.length,
      items: day.map((entry) => ({
        label: button.checklistItems.find((item) => item.key === entry.itemKey)?.label ?? entry.itemKey,
        done: entry.done,
        note: entry.note.trim() ? entry.note : null,
      })),
    })
  }

  return {
    dateLabel: formatDateLabel(input.viewedDate),
    isoDate: localDateISO(input.viewedDate),
    activities,
    noteEntries,
    displayValues,
    checklists,
    isEmpty: activities.length === 0 && noteEntries.length === 0 && displayValues.length === 0 && checklists.length === 0,
  }
}
