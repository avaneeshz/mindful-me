import { useMemo, useState, type ReactNode } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { fieldClass, labelClass } from '@/components/ui/formField'
import { localDateISO } from '@/lib/localTime'
import { sortedCategories, sortedWorkTypes, stagesOf } from '../domain/board'
import { effortVariance, reconcileEstimate, realDays, validateTicket, type EstimateField } from '../domain/dates'
import { labelFor, ticketKey } from '../domain/labels'
import type { FieldKey, PauseBoardData, PauseTicket, TicketInput } from '../domain/types'
import { Modal } from './Modal'

export type TicketDialogTarget =
  | { kind: 'create'; categoryId: string }
  | { kind: 'edit'; ticket: PauseTicket }

interface Draft extends Omit<TicketInput, 'estimatedDays'> {
  /** Kept as text so a half-typed number isn't fought with. */
  estimatedText: string
}

function initialDraft(target: TicketDialogTarget, data: PauseBoardData): Draft {
  if (target.kind === 'edit') {
    const t = target.ticket
    return {
      categoryId: t.categoryId, stageId: t.stageId, workTypeId: t.workTypeId, title: t.title, summary: t.summary,
      assignedBy: t.assignedBy, assignedTo: t.assignedTo, loggedOn: t.loggedOn, expectedStart: t.expectedStart,
      estimatedText: t.estimatedDays === null ? '' : String(t.estimatedDays), expectedEnd: t.expectedEnd,
      actualStart: t.actualStart, actualEnd: t.actualEnd,
    }
  }
  return {
    categoryId: target.categoryId,
    stageId: stagesOf(data.stages, target.categoryId)[0]?.id ?? '',
    workTypeId: '',
    title: '', summary: '', assignedBy: null, assignedTo: null,
    loggedOn: localDateISO(new Date()),
    expectedStart: null, estimatedText: '', expectedEnd: null, actualStart: null, actualEnd: null,
  }
}

const parseDays = (text: string): number | null => (text.trim() === '' ? null : Number(text))

function toInput(d: Draft): TicketInput {
  const { estimatedText, ...rest } = d
  return { ...rest, estimatedDays: parseDays(estimatedText) }
}

export function TicketDialog({
  target,
  data,
  saving,
  deleting,
  onClose,
  onSave,
  onDelete,
  onCustomize,
}: {
  target: TicketDialogTarget
  data: PauseBoardData
  saving: boolean
  deleting: boolean
  onClose: () => void
  /** Resolves true when the server accepted it; on false the dialog stays open with the input intact. */
  onSave: (input: TicketInput) => Promise<boolean>
  onDelete?: () => Promise<boolean>
  onCustomize: () => void
}) {
  const initial = useMemo(() => initialDraft(target, data), [target, data])
  const [draft, setDraft] = useState<Draft>(initial)
  const [submitted, setSubmitted] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { settings } = data
  const L = (key: FieldKey) => labelFor(settings, key)
  const input = toInput(draft)
  const errors = validateTicket(input)
  const shownErrors = submitted ? errors : {}
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const busy = saving || deleting
  const types = sortedWorkTypes(data.workTypes)
  const categoryStages = stagesOf(data.stages, draft.categoryId)
  const real = realDays(draft.actualStart, draft.actualEnd)
  const variance = effortVariance(input.estimatedDays, real)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  function setEstimate(field: EstimateField, value: string) {
    setDraft((d) => {
      const raw = { ...d, ...(field === 'estimatedDays' ? { estimatedText: value } : { [field]: value || null }) } as Draft
      const days = parseDays(raw.estimatedText)
      if (field === 'estimatedDays' && days !== null && !Number.isInteger(days)) return raw
      const next = reconcileEstimate({ expectedStart: raw.expectedStart, estimatedDays: days, expectedEnd: raw.expectedEnd }, field)
      return { ...raw, expectedEnd: next.expectedEnd, estimatedText: next.estimatedDays === null ? raw.estimatedText : String(next.estimatedDays) }
    })
  }

  function changeCategory(categoryId: string) {
    setDraft((d) => ({ ...d, categoryId, stageId: stagesOf(data.stages, categoryId)[0]?.id ?? '' }))
  }

  async function submit() {
    setSubmitted(true)
    if (Object.keys(errors).length > 0 || busy) return
    if (await onSave(input)) onClose()
  }

  function requestClose() {
    if (busy) return
    if (dirty) setConfirmDiscard(true)
    else onClose()
  }

  const title = target.kind === 'edit' ? target.ticket.title : 'New ticket'
  const eyebrow = target.kind === 'edit' ? ticketKey(settings.ticketPrefix, target.ticket.number) : undefined

  return (
    <>
      <Modal
        open
        wide
        onClose={requestClose}
        eyebrow={eyebrow}
        title={title}
        description={target.kind === 'create' ? 'Only a title and a type of work are required.' : undefined}
        footer={
          <>
            {onDelete ? (
              <Button variant="destructive" size="control" onClick={() => setConfirmDelete(true)} disabled={busy}>
                <Trash2 aria-hidden="true" className="size-[14px]" />
                Delete
              </Button>
            ) : null}
            <span className="flex-1" />
            <Button variant="ghost" onClick={requestClose} disabled={busy}>Cancel</Button>
            <Button onClick={submit} disabled={busy || (submitted && Object.keys(errors).length > 0)}>
              {saving ? <Loader2 aria-hidden="true" className="size-[16px] animate-spin" /> : null}
              {saving ? 'Saving…' : target.kind === 'create' ? 'Create ticket' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
          className="grid grid-cols-2 gap-lg mobile:grid-cols-1"
        >
          <Field label="Title" required error={shownErrors.title} wide>
            {(id, aria) => (
              <input id={id} {...aria} autoFocus value={draft.title} maxLength={200} onChange={(e) => set('title', e.target.value)} className={fieldClass} />
            )}
          </Field>
          <Field label="Summary" wide>
            {(id) => (
              <textarea id={id} rows={4} value={draft.summary} maxLength={10000} onChange={(e) => set('summary', e.target.value)} className={fieldClass} />
            )}
          </Field>

          <Field label={L('category')}>
            {(id) => (
              <select id={id} value={draft.categoryId} onChange={(e) => changeCategory(e.target.value)} className={fieldClass}>
                {sortedCategories(data.categories).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <Field label={L('stage')} required error={shownErrors.stageId}>
            {(id, aria) => (
              <select id={id} {...aria} value={draft.stageId} onChange={(e) => set('stageId', e.target.value)} className={fieldClass}>
                {categoryStages.length === 0 ? <option value="">No stages in this category</option> : null}
                {categoryStages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
          </Field>

          <Field label={L('workType')} required error={shownErrors.workTypeId} hint={types.length === 0 ? 'Add a type of work first.' : undefined}>
            {(id, aria) => (
              <select id={id} {...aria} value={draft.workTypeId} onChange={(e) => set('workTypeId', e.target.value)} className={fieldClass}>
                <option value="">Choose…</option>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
          </Field>
          <div className="flex items-end">
            <Button variant="accent" size="inline" onClick={onCustomize}>Rename fields or manage types</Button>
          </div>

          <Field label={L('assignedBy')} error={shownErrors.assignedBy}>
            {(id, aria) => <input id={id} {...aria} value={draft.assignedBy ?? ''} maxLength={100} onChange={(e) => set('assignedBy', e.target.value)} className={fieldClass} />}
          </Field>
          <Field label={L('assignedTo')} error={shownErrors.assignedTo}>
            {(id, aria) => <input id={id} {...aria} value={draft.assignedTo ?? ''} maxLength={100} onChange={(e) => set('assignedTo', e.target.value)} className={fieldClass} />}
          </Field>

          <Field label={L('loggedOn')}>
            {(id) => <input id={id} type="date" value={draft.loggedOn} onChange={(e) => e.target.value && set('loggedOn', e.target.value)} className={fieldClass} />}
          </Field>
          <span className="mobile:hidden" aria-hidden="true" />

          <Field label={L('expectedStart')}>
            {(id) => <input id={id} type="date" value={draft.expectedStart ?? ''} onChange={(e) => setEstimate('expectedStart', e.target.value)} className={fieldClass} />}
          </Field>
          <Field label={L('estimatedDays')} error={shownErrors.estimatedDays}>
            {(id, aria) => <input id={id} {...aria} type="number" inputMode="numeric" min={0} max={3650} step={1} value={draft.estimatedText} onChange={(e) => setEstimate('estimatedDays', e.target.value)} className={fieldClass} />}
          </Field>
          <Field label={L('expectedEnd')} error={shownErrors.expectedEnd} hint="Filled in from the start and estimated days.">
            {(id, aria) => <input id={id} {...aria} type="date" value={draft.expectedEnd ?? ''} onChange={(e) => setEstimate('expectedEnd', e.target.value)} className={fieldClass} />}
          </Field>
          <span className="mobile:hidden" aria-hidden="true" />

          <Field label={L('actualStart')}>
            {(id) => <input id={id} type="date" value={draft.actualStart ?? ''} onChange={(e) => set('actualStart', e.target.value || null)} className={fieldClass} />}
          </Field>
          <Field label={L('actualEnd')} error={shownErrors.actualEnd}>
            {(id, aria) => <input id={id} {...aria} type="date" value={draft.actualEnd ?? ''} onChange={(e) => set('actualEnd', e.target.value || null)} className={fieldClass} />}
          </Field>
          <div className="col-span-2 rounded-md border border-line-soft bg-bg/60 px-md py-sm mobile:col-span-1" aria-live="polite">
            <p className={labelClass}>{L('realDays')}</p>
            <p className="text-body text-ink">
              {real === null ? 'Calculated once both dates are set.' : `${real} ${real === 1 ? 'day' : 'days'}`}
              {variance !== null && variance !== 0 ? (
                <span className="text-ink-dim"> · {Math.abs(variance)} {Math.abs(variance) === 1 ? 'day' : 'days'} {variance > 0 ? 'over' : 'under'} the estimate</span>
              ) : variance === 0 ? (
                <span className="text-ink-dim"> · on the estimate</span>
              ) : null}
            </p>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard your changes?"
        description="What you've typed hasn't been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false)
          onClose()
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this ticket?"
        description="It will be removed permanently."
        confirmLabel="Delete ticket"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false)
          if (onDelete && (await onDelete())) onClose()
        }}
      />
    </>
  )
}

function Field({
  label,
  required,
  error,
  hint,
  wide,
  children,
}: {
  label: string
  required?: boolean
  error?: string
  hint?: string
  wide?: boolean
  children: (id: string, aria: { 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode
}) {
  const id = `pause-f-${label.replace(/\W+/g, '-').toLowerCase()}`
  const noteId = `${id}-note`
  const note = error ?? hint
  return (
    <div className={wide ? 'col-span-2 mobile:col-span-1' : undefined}>
      <label htmlFor={id} className={`${labelClass} mb-xs block`}>
        {label}
        {required ? <span className="text-ink"> *</span> : null}
      </label>
      {children(id, { 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined })}
      {note ? (
        <p id={noteId} role={error ? 'alert' : undefined} className={`mt-xs text-caption ${error ? 'font-semibold text-ink' : 'text-ink-dim'}`}>
          {note}
        </p>
      ) : null}
    </div>
  )
}
