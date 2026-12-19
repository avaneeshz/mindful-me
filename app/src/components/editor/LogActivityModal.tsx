import { X } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import { findCard } from '@/data/activities'
import { displayButtonForActivityName } from '@/domain/displayButtons'
import { resolveNoteFields, type NoteFields } from '@/domain/activityNoteFields'
import { SHOW_DURATION_STEPPER_FALLBACK } from '@/lib/featureFlags'
import { stagingOptions, type StagingState } from '@/state/boardReducer'
import type { ActivityList, ActivityQuality, FlagId, Symptom } from '@/domain/types'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { cn } from '@/lib/utils'
import { DurationDragBlock } from './DurationDragBlock'
import { WINDOW_END } from '@/domain/windowAxis'
import { DurationStepperFallback } from './DurationStepperFallback'
import { FlagPicker } from './FlagPicker'
import { MultiselectFieldPicker } from './MultiselectFieldPicker'
import { QualityPicker } from './QualityPicker'
import { SymptomsPicker } from './SymptomsPicker'
import { DictationField } from '@/components/ui/DictationButton'
import type { ActivityField } from '@/domain/activityFields'
import { ActivityFieldInputs } from './ActivityFieldInputs'

/**
 * The log-activity popup (Modal Redesign §B, refined further this round) —
 * the ONE place duration, sub-option drill-down, activity quality, chronic
 * symptoms, protective response, and freeform notes are all set, together in
 * one view, before Save commits everything through the exact same `commit`
 * reducer action the old side panel always used.
 *
 * `staging.cardName !== null` IS "is the modal open" — no separate open/
 * closed boolean anywhere. A timeline drop still opens this same modal,
 * pre-populated, via the unchanged `dropCard` -> `selectSlot` + `pickCard`
 * pipeline (`boardReducer.ts`).
 */
export function LogActivityModal({
  staging,
  activities,
  horizonCap = WINDOW_END,
  pageDateISO,
  nearbyActivities,
  onSetRange,
  maxDuration,
  canCommit,
  onPickOption,
  onStep,
  onSetDuration,
  onMove,
  onResizeStart,
  onSetFlag,
  onToggleQuality,
  onToggleSymptom,
  onSetNotes,
  onToggleFieldSelection,
  onSetDreamsNote,
  customFields,
  onSetFieldText,
  onToggleFieldValue,
  onCommit,
  onCancel,
  qualityOptions,
  symptomOptions,
  flagOptions,
  noteFields,
}: {
  staging: StagingState
  activities: ActivityList
  /** How far past the page's window a stretch may reach — see `BoardState.horizonCap`. */
  horizonCap?: number
  /** The page's own day, `YYYY-MM-DD` — what the time strip's times are relative to. */
  pageDateISO: string
  /** Activities on the days around the page kept on this device, for the exact-time panel's overlap check. */
  nearbyActivities?: ActivityList
  /** An exact start and length typed in the time strip's date-and-time panel. */
  onSetRange: (startMinutes: number, durationMinutes: number) => void
  maxDuration: number
  canCommit: boolean
  onPickOption: (level: number, value: string) => void
  onStep: (delta: number) => void
  onSetDuration: (minutes: number) => void
  onMove: (minutes: number) => void
  onResizeStart: (minutes: number) => void
  onSetFlag: (flag: FlagId | null) => void
  onToggleQuality: (quality: ActivityQuality) => void
  onToggleSymptom: (symptom: Symptom) => void
  onSetNotes: (notes: string) => void
  /** One multiselect-kind note field's toggle, keyed by that field's own id — see the section below, gated on whichever activity-category button (if any) is configured for `staging.cardName`. */
  onToggleFieldSelection: (fieldId: string, value: string) => void
  onSetDreamsNote: (note: string) => void
  /**
   * This activity's own notes and multiple-select fields (`ActivityFieldsPanel` is where they are
   * made). When given, they REPLACE the fixed quality / symptoms / protective-response pickers and
   * the note boxes below; omitted (not loaded yet, no backend, or none exist), the original fixed
   * set is shown, so this form never blocks on the network.
   */
  customFields?: readonly ActivityField[]
  onSetFieldText?: (fieldId: string, text: string) => void
  onToggleFieldValue?: (fieldId: string, label: string) => void
  onCommit: () => void
  onCancel: () => void
  /**
   * The staged activity's own EFFECTIVE quality/symptom/flag option lists
   * (PICKER-CUSTOM-1 — inherited from an ancestor or this user's fallback
   * default, per `internal.effective_parameter_options`). Omitted entirely
   * (rather than defaulted here) whenever the caller has no live catalog
   * loaded yet (zero-backend local-only mode, or before the first fetch
   * resolves) — each picker then falls back to its own original static
   * default list, so this modal never blocks on the network (rule 6) and
   * every existing caller that doesn't pass these keeps behaving exactly as
   * it always has.
   */
  qualityOptions?: readonly string[]
  symptomOptions?: readonly string[]
  flagOptions?: readonly string[]
  /** This activity's note titles (its own, else its header button's). Omitted → derived from the header button alone. */
  noteFields?: NoteFields
}) {
  const isOpen = staging.cardName !== null
  const card = staging.cardName ? findCard(staging.cardName) : undefined
  const options = stagingOptions(staging)
  // The activity-category button (if any) configured for this activity —
  // same lookup DisplayValueButton's own quick-log popover uses, so both
  // entry paths (this modal via the tile row, or the header button) render
  // the identical set of configured note fields for the same activity.
  const configuredButton = staging.cardName ? displayButtonForActivityName(staging.cardName) : undefined
  const resolvedNotes = noteFields ?? resolveNoteFields(null, configuredButton?.noteFields)
  const primaryNoteLabel = resolvedNotes.primaryLabel ?? 'Add notes'
  const secondaryNoteLabel = resolvedNotes.secondaryLabel
  const multiselectFields = (configuredButton?.noteFields ?? []).filter((field) => field.fieldKind === 'multiselect')

  return (
    // Deliberately NO `<Dialog.Portal>`: this whole app's test suite is
    // SSR-string assertions (`renderToStaticMarkup`), and a portal's content
    // renders into a real DOM node that plain server rendering never
    // produces — it would silently vanish from every test (and from a
    // static-render preview) despite `open` being true. Radix's Portal is
    // optional; Content works identically without it, just inline in the
    // document instead of teleported to <body> — `position: fixed` still
    // positions against the viewport either way.
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      {/* A fixed, theme-independent scrim — deliberately not `ink`-based:
          this dims the page behind the modal in both themes identically,
          the same reasoning the reference implementation's own overlay
          uses (a plain black wash, regardless of light/dark). */}
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45" />
      <Dialog.Content
        // Escape inside a nested panel (the time strip's date-and-time panel) closes only that panel.
        onEscapeKeyDown={(event) => {
          if ((event.target as Element | null)?.closest?.('[data-escape-closes-panel]')) event.preventDefault()
        }}
        // Wide, not tall (mockup reference: 760px) — a short sheet on
        // iPad-landscape/desktop, height driven by content, not the other
        // way around. Full-screen on mobile, same as before.
        //
        // Deliberately no `ipad-land:` override: that breakpoint's usual
        // `inset-y-1/2` pattern (used elsewhere to tighten vertical spacing)
        // pins BOTH `top` and `bottom` to 50%, which zeroes this box's height
        // outright since it relies on content-driven `height: auto`
        // (`ipad-land:` is emitted after `md:` in Tailwind's stylesheet, so
        // it would win the cascade whenever both match — any landscape
        // window down to 900px tall, real iPad-landscape included). `md:`
        // alone already centers it with a content-driven height, which is
        // exactly the "short sheet" this needs. `md:max-h-[85vh]` bounds it
        // on genuinely short screens, so the `overflow-y-auto` above has a
        // constrained box to actually scroll within.
        className={cn(
          'fixed z-50 flex flex-col gap-lg overflow-y-auto bg-surface p-lg shadow-elevation-2 focus:outline-none',
          'inset-0 mobile:inset-0',
          'md:inset-auto md:left-1/2 md:top-1/2 md:w-[min(760px,92vw)] md:max-h-[85vh] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-lg',
        )}
      >
        {!card && <Dialog.Title className="sr-only">Log activity</Dialog.Title>}
        <Dialog.Description className="sr-only">
          Set the duration, activity quality, any chronic symptoms, protective response, and notes for this
          activity, then save.
        </Dialog.Description>

        {card && (
          <div className="flex items-start justify-between gap-md">
            {/* The tile-name subtitle under the activity name is gone this
                round — the name alone is the header now. */}
            <Dialog.Title className="min-w-0 text-h1-sm font-semibold text-ink">
              {staging.cardName}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex size-[32px] shrink-0 items-center justify-center rounded-full text-ink-dim transition-colors hover:bg-bg hover:text-ink"
              >
                <X aria-hidden="true" className="size-[18px]" />
              </button>
            </Dialog.Close>
          </div>
        )}

        {/* Sub/third-level drill-down chips — the SAME staging/path
            mechanism as before, just relocated from a separate screen into
            the modal. Shown TOGETHER with duration/quality/symptoms/flag
            below, not as a sequential either/or step. */}
        {options && (
          <div className="flex flex-wrap gap-sm">
            {options.options.map((option) => {
              const isSelected = staging.path[options.level] === option
              return (
                <Chip
                  key={option}
                  as="button"
                  size="md"
                  tone={isSelected ? 'active' : 'surface'}
                  interactive
                  aria-pressed={isSelected}
                  onClick={() => onPickOption(options.level, option)}
                >
                  {option}
                </Chip>
              )
            })}
          </div>
        )}

        {staging.cardName && (
          <>
            {/* No "Duration" section label above the ruler any more — it
                shows directly, unlabeled (still named for assistive tech;
                see `DurationDragBlock`'s own `sr-only` label). The dividers
                that used to sit immediately before/after this block are
                already gone — nothing to remove here. */}
            {SHOW_DURATION_STEPPER_FALLBACK ? (
              <DurationStepperFallback
                duration={staging.durationMinutes}
                maxDuration={maxDuration}
                onStep={onStep}
                onSetDuration={onSetDuration}
              />
            ) : (
              <DurationDragBlock
                activities={activities}
                horizonCap={horizonCap}
                cardName={staging.cardName}
                pageDateISO={pageDateISO}
                nearbyActivities={nearbyActivities}
                onSetRange={onSetRange}
                startMinutes={staging.startMinutes}
                durationMinutes={staging.durationMinutes}
                editingId={staging.editingId}
                onMove={onMove}
                onResizeStart={onResizeStart}
                onSetDuration={onSetDuration}
              />
            )}

            {customFields && onSetFieldText && onToggleFieldValue ? (
              <ActivityFieldInputs
                fields={customFields}
                values={staging.fieldValues}
                onSetText={onSetFieldText}
                onToggleLabel={onToggleFieldValue}
              />
            ) : (
              <>
                <QualityPicker selected={staging.quality} onToggle={onToggleQuality} options={qualityOptions} />
                <SymptomsPicker selected={staging.symptoms} onToggle={onToggleSymptom} options={symptomOptions} />
                <FlagPicker selected={staging.flag} onSelect={onSetFlag} options={flagOptions} />

                {/* Notes — a real, always-visible field now (was the inert
                    "Deep log" stub). No expand/collapse, no separate heading —
                    the textarea's own placeholder carries the label. Persisted
                    like quality/flags/symptoms, encrypted at rest (rule 10). */}
                <DictationField>
                  <textarea
                    value={staging.notes}
                    onChange={(event) => onSetNotes(event.target.value)}
                    aria-label={primaryNoteLabel}
                    placeholder={primaryNoteLabel}
                    rows={3}
                    className="pr-5xl w-full resize-y rounded-md border border-line bg-bg px-md py-sm text-note text-ink placeholder:text-ink-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  />
                </DictationField>

                {/* Extra fields — generic, never hardcoded to Sleep: a second text
                    note, titled on the activity itself or on its header button
                    (e.g. Sleep's "Dreams"), from the plain notes textarea
                    above, plus any multiselect-kind fields (e.g. Sleep's "How
                    was your sleep?"), each rendered with its own configured
                    label/options. Gated on `configuredButton`, not a card-name
                    check, exactly like the sub/third drill-down chips above are
                    gated on `options`. */}
                {secondaryNoteLabel && (
                  <div>
                    <label htmlFor="secondary-note" className="sr-only">
                      {secondaryNoteLabel}
                    </label>
                    <DictationField>
                      <textarea
                        id="secondary-note"
                        value={staging.dreamsNote}
                        onChange={(event) => onSetDreamsNote(event.target.value)}
                        placeholder={secondaryNoteLabel}
                        rows={3}
                        className="pr-5xl w-full resize-y rounded-md border border-line bg-bg px-md py-sm text-note text-ink placeholder:text-ink-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      />
                    </DictationField>
                  </div>
                )}
                {multiselectFields.map((field) => (
                  <MultiselectFieldPicker
                    key={field.id}
                    label={field.label}
                    options={field.options}
                    selected={staging.fieldSelections[field.id] ?? []}
                    onToggle={(value) => onToggleFieldSelection(field.id, value)}
                  />
                ))}
              </>
            )}


            {/* Save: a small centered pill, not a full-width bar. Cancel is
                gone — the X close icon above is the only way to dismiss
                without saving. */}
            <div className="mt-auto flex justify-center pt-md">
              <Button disabled={!canCommit} onClick={onCommit} className="rounded-full px-2xl">
                {staging.editingId !== null ? 'Save changes' : 'Save entry'}
              </Button>
            </div>
          </>
        )}
      </Dialog.Content>
    </Dialog.Root>
  )
}
