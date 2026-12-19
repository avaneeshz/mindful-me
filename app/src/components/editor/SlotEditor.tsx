import { useEffect } from 'react'
import {
  activitiesTouchingSlot,
  flagMarkerAt,
  formatSlotRange,
  minutesInSlot,
  visibleStartSlot,
  slotMinuteRange,
  SLOT_MINUTES,
} from '@/domain/slots'
import { isWindowFull, maxContiguousDuration } from '@/domain/scheduling'
import { nextMorningLabel } from '@/domain/windowAxis'
import { stagingBoundsFor } from '@/domain/stagingRange'
import type { ScheduledActivity } from '@/domain/types'
import { localDateISO } from '@/lib/localTime'
import { isStagingComplete, type BoardAction, type BoardState } from '@/state/boardReducer'
import { useDismissedActivities } from '@/state/dismissedActivities'
import { activitySyncState, type SyncQueue } from '@/state/syncQueue'
import { useCatalogActivityId } from '@/state/useCatalogActivityId'
import { useActivityNoteFields } from '@/state/useActivityNoteFields'
import { useCustomFieldsForActivity } from '@/state/useCustomFieldsForActivity'
import { useEffectiveParameterOptions } from '@/state/useEffectiveParameterOptions'
import { ActivitySummary } from './ActivitySummary'
import { CapacityMeter, type CapacityMeterSegment } from './CapacityMeter'
import { LogActivityModal } from './LogActivityModal'
import { SlotActivityList } from './SlotActivityList'
import { TileRow } from './TileRow'
import { EditLock } from '@/components/ui/EditLock'
import { EditModeToggle } from '@/components/HeaderButtonEditor'
import { useEditMode } from '@/state/EditModeContext'
import { EditSectionLabel } from '@/components/ui/EditSectionLabel'

/** How long the undo affordance stays available after a removal. */
const UNDO_WINDOW_MS = 4000

interface SlotEditorProps {
  state: BoardState
  dispatch: (action: BoardAction) => void
  nowSlot: number
  /**
   * Tap a reflection thumbnail in the selected activity's summary — opens
   * that pairing's note-entry popup (owned by `TodayPage`, same as the
   * Reflection-grid tap path).
   */
  onOpenReflectionNote: (card: number) => void
  /**
   * The calendar day currently being viewed — keys the manual "mark done"
   * state (Tile Redesign §5), which is scoped per day and reset at local
   * midnight (`state/dismissedActivities.ts`). Deliberately required, not a
   * `new Date()`-on-every-render default: that would hand
   * `useDismissedActivities` a new object identity on every re-render and
   * re-trigger its load effect continuously.
   */
  viewedDate: Date
  /** What is logged on the days around the page that it doesn't hold (see `useBoard().nearbyActivities`). */
  nearbyActivities?: () => ScheduledActivity[]
  /** Bug B — drives the selected activity's "not yet synced" / "sync failed" badge; see `ActivitySummary`. */
  syncQueue: SyncQueue
  /** The one Edit-mode toggle for the whole screen (owned by `AuthedApp`): while on, the tile row edits tiles and activities in place. */
  editMode: boolean
}

/**
 * The dominant surface on the screen, and the ONLY one using elevation-1.
 * The tile row + its expand panel sit inline here; everything else about
 * placing/logging an activity — duration, "how did it feel", flag — happens
 * in `LogActivityModal`, a floating overlay, not a persistent side column
 * (Modal Redesign §1/§B — `StagingPane` and the old side-by-side split are
 * retired; the header's whole-slot `FlagsRow` is retired too, since flags
 * now attach to the specific activity being logged, not the slot — see
 * `LogActivityModal`'s `FlagPicker`. `flagMarkerAt`/legacy marker rendering
 * on the timeline strip is untouched — read-compat for any pre-existing
 * marker rows, just nothing creates new ones any more.).
 *
 * Commit model is unchanged from the prototype: every Save and Remove
 * commits instantly. There is no batch save. "Cancel" clears the
 * staged-but-not-yet-saved pick only.
 */
export function SlotEditor({
  state,
  dispatch,
  nowSlot,
  viewedDate,
  nearbyActivities,
  onOpenReflectionNote,
  syncQueue,
  editMode,
}: SlotEditorProps) {
  const { activities, selectedSlot, staging, removal } = state
  const { editMode: globalEditMode, toggleActivityTilesEdit } = useEditMode()

  // The activity tiles' own Edit. Starting it drops anything half-logged and
  // deselects a selected activity — the tiles only show in slot mode — the
  // same clean slate the global Edit gives (`CancelLoggingOnEdit`).
  const tilesEditToggle = (
    <EditModeToggle
      subject="activity tiles"
      active={editMode && !globalEditMode}
      disabled={globalEditMode}
      onToggle={() => {
        if (!editMode) {
          dispatch({ type: 'cancelStaging' })
          dispatch({ type: 'selectScheduledActivity', id: null })
        }
        toggleActivityTilesEdit()
      }}
    />
  )

  // "Activity mode": an activity was selected on the timeline (or by clicking
  // a fully-covered slot). Its summary REPLACES the whole slot body below —
  // the two are mutually exclusive by construction (`selectSlot` always
  // clears `selectedActivityId`). A stale id (e.g. the activity was just
  // removed and the reducer cleared the selection) resolves to null and
  // falls back to slot mode.
  const selectedActivity = state.selectedActivityId
    ? activities.find((a) => a.id === state.selectedActivityId) ?? null
    : null
  const { start: slotStart } = slotMinuteRange(selectedSlot)
  const touching = activitiesTouchingSlot(activities, selectedSlot)
  const flags = flagMarkerAt(activities, selectedSlot)?.flags ?? []
  const { dismissed, toggleDismissed } = useDismissedActivities(viewedDate)

  const usedMinutes = touching.reduce((sum, a) => sum + minutesInSlot(a, selectedSlot), 0)
  const meterSegments: CapacityMeterSegment[] = touching
    .slice()
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .map((a) => ({ id: a.id, minutes: minutesInSlot(a, selectedSlot) }))

  const maxDuration = staging.cardName
    ? maxContiguousDuration(
        activities,
        staging.startMinutes,
        staging.editingId,
        stagingBoundsFor(staging.editingId ? activities.find((a) => a.id === staging.editingId) : null, staging.startMinutes, state.horizonCap),
      )
    : 0
  // A slot reads as "full" once nothing new could start anywhere within it —
  // never while merely configuring something already staged for it.
  const atCapacity = isWindowFull(activities, slotStart, SLOT_MINUTES) && staging.cardName === null
  const isNow = selectedSlot === nowSlot

  // The undo affordance expires on its own; nothing else clears it.
  useEffect(() => {
    if (!removal) return
    const id = window.setTimeout(
      () => dispatch({ type: 'dismissRemoval', id: removal.activity.id }),
      UNDO_WINDOW_MS,
    )
    return () => window.clearTimeout(id)
  }, [removal, dispatch])

  // Computed ONCE and passed to the modal. Used to derive its own enabled
  // state from `isStagingComplete(staging)` alone, which could leave it
  // enabled while `commit` clamped the duration to 0 and no-oped.
  const canCommit = isStagingComplete(staging) && maxDuration > 0

  // PICKER-CUSTOM-1 — the staged activity's own effective quality/symptom/
  // flag option lists (the LOGGING flow's "what can I pick from" read —
  // `useEffectiveParameterOptions`, not the editing dialog's own checklist
  // hooks; see that module's own doc comment for why they're split). `undefined`
  // (never `[]`) until genuinely `'ready'`, so a brief loading moment falls
  // back to each picker's own static default set instead of flashing zero
  // options.
  //
  // While `editMode` is on, the tile editor's activity view
  // (`ActivityEditView`) mounts its OWN separate `useActivityParameterSelections`/
  // `useParameterVocabulary` instances — unlike `tiles`/`activities`
  // (properly shared via `PickerDataContext`), none of these hooks share one
  // instance across the app. Two DIFFERENT concerns were found here in an
  // earlier round's self-review, one fixed, one accepted as-is: (1) a write
  // through the PANEL's instance used to be invisible to THIS instance, so
  // `LogActivityModal`'s pickers could keep offering an option the user had
  // just removed via the panel — fixed by `state/parameterOptionsInvalidation.ts`
  // (see that module's own doc comment): every successful, server-backed
  // edit now notifies every OTHER instance watching the same activity (or
  // the global vocabulary) to re-fetch, regardless of which component owns
  // it. (2) When the staged and the panel-selected activity are the same
  // node, each still fires its own independent fetch rather than sharing
  // one — a real, accepted inefficiency (no correctness impact), left as a
  // documented, lower-priority follow-up rather than building a full shared,
  // multi-key cache, which felt like more machinery than that round's scope
  // justified.
  const stagedActivityId = useCatalogActivityId(staging.cardName)
  const noteFields = useActivityNoteFields(staging.cardName)
  const customFields = useCustomFieldsForActivity(staging.cardName, staging.path)
  const parameterOptions = useEffectiveParameterOptions(stagedActivityId)
  const qualityOptions =
    parameterOptions.status === 'ready' ? parameterOptions.effective.quality.map((o) => o.label) : undefined
  const symptomOptions =
    parameterOptions.status === 'ready' ? parameterOptions.effective.symptom.map((o) => o.label) : undefined
  const flagOptions =
    parameterOptions.status === 'ready' ? parameterOptions.effective.flag.map((o) => o.label) : undefined

  // `ipad-land:p-lg` trims padding exactly as `mobile:p-lg` already does: a
  // vertical density adaptation for a short viewport, not a structural change.
  return (
    <>
    <section
      aria-labelledby={selectedActivity ? undefined : 'slot-editor-heading'}
      aria-label={selectedActivity ? 'Selected activity' : undefined}
      className="rounded-lg border border-line bg-surface p-2xl shadow-elevation-1 mobile:p-lg ipad-land:p-lg"
    >
      {selectedActivity ? (
        <>
        <div className="mb-md flex justify-end">{tilesEditToggle}</div>
        <EditLock>
        <ActivitySummary
          activity={selectedActivity}
          pageDate={viewedDate}
          onEdit={() => dispatch({ type: 'editActivity', id: selectedActivity.id })}
          onRemove={() => {
            // Drop back into slot mode ON the removed activity's own slot
            // first, so the 4-second undo affordance actually renders in the
            // "In this slot" list (it only shows for the selected slot).
            dispatch({ type: 'selectSlot', slot: visibleStartSlot(selectedActivity.startMinutes) })
            dispatch({ type: 'removeActivity', id: selectedActivity.id })
          }}
          onClose={() => dispatch({ type: 'selectScheduledActivity', id: null })}
          onOpenNote={onOpenReflectionNote}
          syncState={activitySyncState(syncQueue, selectedActivity.id)}
        />
        </EditLock>
        </>
      ) : (
        <>
          <header className="flex flex-wrap items-start justify-between gap-lg">
            <div className="flex flex-col gap-md">
              <div className="flex flex-wrap items-center gap-md">
                <h2
                  id="slot-editor-heading"
                  className="font-display text-slot-time font-semibold text-ink"
                >
                  {formatSlotRange(selectedSlot)}
                  {nextMorningLabel(localDateISO(viewedDate), selectedSlot) && (
                    // Cells 00:00-06:00 on this page are the NEXT calendar day's — say so, so a
                    // time like 02:00 is never ambiguous.
                    <span className="ml-sm text-caption font-normal text-ink-dim">
                      · {nextMorningLabel(localDateISO(viewedDate), selectedSlot)}
                    </span>
                  )}
                </h2>
                <span className="rounded-full border border-line bg-bg px-sm py-xs text-micro font-bold text-ink">
                  Selected slot
                </span>
                {isNow && (
                  <span className="rounded-full bg-ink/10 px-sm py-xs text-micro font-bold uppercase tracking-tag text-ink">
                    Now
                  </span>
                )}
                {/* Legacy whole-slot flag markers (pre-existing data only —
                    nothing creates these any more) still surface here,
                    read-only. No separate colour any more (Section A) —
                    distinguished from the other pills by content alone, same
                    monochrome treatment. */}
                {flags.length > 0 && (
                  <span className="rounded-full bg-ink/10 px-sm py-xs text-micro font-bold text-ink">
                    {flags.join(', ')}
                  </span>
                )}
              </div>
              <CapacityMeter segments={meterSegments} />
            </div>
            {tilesEditToggle}
          </header>

          <EditLock>
          <SlotActivityList
            touching={touching}
            selectedSlot={selectedSlot}
            removal={removal}
            editingId={staging.editingId}
            onEdit={(id) => dispatch({ type: 'editActivity', id })}
            onRemove={(id) => dispatch({ type: 'removeActivity', id })}
            onToggleComplete={(id) => dispatch({ type: 'toggleComplete', id })}
            onUndo={() => dispatch({ type: 'undoRemoval' })}
          />
          </EditLock>

          <div className="mt-2xl ipad-land:mt-md">
            <EditSectionLabel section="tileActivities" editMode={editMode} className="mb-md" />
            <TileRow
              atCapacity={atCapacity}
              activityCount={touching.length}
              usedMinutes={usedMinutes}
              activities={activities}
              dismissed={dismissed}
              onPickCard={(cardName) => dispatch({ type: 'pickCard', cardName })}
              onToggleDismiss={toggleDismissed}
              editMode={editMode}
            />
          </div>
        </>
      )}

      <LogActivityModal
        staging={staging}
        activities={activities}
        horizonCap={state.horizonCap}
        pageDateISO={localDateISO(viewedDate)}
        nearbyActivities={staging.cardName ? nearbyActivities?.() : undefined}
        onSetRange={(startMinutes, durationMinutes) => dispatch({ type: 'setStagingRange', startMinutes, durationMinutes })}
        maxDuration={maxDuration}
        canCommit={canCommit}
        onPickOption={(level, value) => dispatch({ type: 'pickOption', level, value })}
        onStep={(delta) => dispatch({ type: 'stepDuration', delta })}
        onSetDuration={(minutes) => dispatch({ type: 'setDuration', minutes })}
        onMove={(minutes) => dispatch({ type: 'setStagingStart', minutes })}
        onResizeStart={(minutes) => dispatch({ type: 'resizeStagingStart', minutes })}
        onSetFlag={(flag) => dispatch({ type: 'setStagingFlag', flag })}
        onToggleQuality={(quality) => dispatch({ type: 'toggleStagingQuality', quality })}
        onToggleSymptom={(symptom) => dispatch({ type: 'toggleStagingSymptom', symptom })}
        onSetNotes={(notes) => dispatch({ type: 'setStagingNotes', notes })}
        onToggleFieldSelection={(fieldId, value) => dispatch({ type: 'toggleStagingFieldSelection', fieldId, value })}
        onSetDreamsNote={(note) => dispatch({ type: 'setStagingDreamsNote', note })}
        customFields={customFields}
        onSetFieldText={(fieldId, text) => dispatch({ type: 'setStagingFieldText', fieldId, text })}
        onToggleFieldValue={(fieldId, label) => dispatch({ type: 'toggleStagingFieldValue', fieldId, label })}
        onCommit={() => dispatch({ type: 'commit' })}
        onCancel={() => dispatch({ type: 'cancelStaging' })}
        qualityOptions={qualityOptions}
        symptomOptions={symptomOptions}
        flagOptions={flagOptions}
        noteFields={noteFields}
      />
    </section>

    </>
  )
}
