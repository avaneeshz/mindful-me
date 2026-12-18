import { useCallback, useEffect, useRef, useState } from 'react'
import {
  apiCreateActivityField,
  apiCreateActivityFieldOption,
  apiListActivityFields,
  apiRenameActivityField,
  apiRenameActivityFieldOption,
  apiReorderActivityFieldOptions,
  apiReorderActivityFields,
  apiSetActivityFieldHidden,
  apiSetActivityFieldOptionHidden,
  type FieldWriteResult,
} from '@/api/activityFields'
import {
  isFieldLabelTaken,
  isOptionLabelTaken,
  validateFieldLabel,
  type ActivityField,
  type ActivityFieldKind,
  type StandardFieldKey,
} from '@/domain/activityFields'
import { displayButtonForActivityName } from '@/domain/displayButtons'
import { generateId } from '@/domain/scheduling'
import type { ActivityRow } from '@/domain/pickerHierarchy'
import { supabaseConfigured } from '@/lib/supabaseClient'
import { localOnlyVocabulary } from './parameterOptionsLocalOnly'
import { fromReasoned, serverWrite } from './serverWrite'

export type ActivityFieldsStatus = 'idle' | 'loading' | 'ready' | 'error'

/** `ok: false` carries a sentence for the screen — nothing was changed. */
export type FieldEditResult<T = undefined> = ({ ok: true } & (T extends undefined ? object : { value: T })) | { ok: false; message: string }

export interface UseActivityFieldsResult {
  /** Every field (hidden included) on every top-level activity, with options. Use `fieldsForActivity` to pick one activity's. */
  fields: ActivityField[]
  status: ActivityFieldsStatus
  error: string | null
  addField: (activityId: string, kind: ActivityFieldKind, label: string) => FieldEditResult<ActivityField>
  renameField: (id: string, label: string) => FieldEditResult
  setFieldHidden: (id: string, hidden: boolean) => void
  reorderFields: (activityId: string, orderedIds: string[]) => void
  addOption: (fieldId: string, label: string) => FieldEditResult
  renameOption: (fieldId: string, optionId: string, label: string) => FieldEditResult
  setOptionHidden: (fieldId: string, optionId: string, hidden: boolean) => void
  reorderOptions: (fieldId: string, orderedIds: string[]) => void
  /** Re-reads every field from the server (after a server-side copy created some). */
  reload: () => Promise<void>
}

const STANDARD_TITLES: Record<Exclude<StandardFieldKey, 'note_primary' | 'note_secondary'>, string> = {
  quality: 'Activity quality',
  symptom: 'Chronic symptoms',
  flag: 'Protective response',
}

/**
 * Zero-backend preview (rule 6): the same standard fields the database seeds
 * for every top-level activity (its note(s) plus quality / symptoms /
 * protective response, carrying the built-in default options), in memory
 * only. Nothing here persists; a reload starts from the defaults again.
 */
function localStandardFields(rows: readonly ActivityRow[]): ActivityField[] {
  const vocabulary = localOnlyVocabulary()
  const out: ActivityField[] = []
  for (const row of rows) {
    if (row.parentId !== null) continue
    const note = (key: StandardFieldKey, label: string, sortOrder: number): ActivityField => ({
      id: `local:${row.id}:${key}`,
      activityId: row.id,
      kind: 'text',
      label,
      sortOrder,
      hidden: false,
      legacyKey: key,
      options: [],
    })
    // A header button (Sleep's "Dreams", "How was your sleep?") can carry fields of its own; the
    // database copies them onto the activity, so the preview does too.
    const buttonFields = displayButtonForActivityName(row.name)?.noteFields ?? []
    const secondLabel = row.secondNoteLabel?.trim() || buttonFields.find((f) => f.fieldKind === 'text' && f.key === 'secondary')?.label
    out.push(note('note_primary', row.noteLabel?.trim() || 'Notes', 0))
    if (secondLabel) out.push(note('note_secondary', secondLabel, 1))
    ;(['quality', 'symptom', 'flag'] as const).forEach((type, index) => {
      out.push({
        id: `local:${row.id}:${type}`,
        activityId: row.id,
        kind: 'multiselect',
        label: STANDARD_TITLES[type],
        sortOrder: 2 + index,
        hidden: false,
        legacyKey: type,
        options: vocabulary[type].map((o, i) => ({ id: `${row.id}:${o.id}`, label: o.label, sortOrder: i, hidden: false })),
      })
    })
    buttonFields
      .filter((f) => f.fieldKind === 'multiselect')
      .forEach((f, index) => {
        out.push({
          id: `local:${row.id}:button:${f.id}`,
          activityId: row.id,
          kind: 'multiselect',
          label: f.label,
          sortOrder: 5 + index,
          hidden: false,
          legacyKey: null,
          options: f.options.map((label, i) => ({ id: `${row.id}:${f.id}:${label}`, label, sortOrder: i, hidden: false })),
        })
      })
  }
  return out
}


/**
 * Every activity's custom fields: fetched from the server, optimistic local
 * updates on every change, each change written through the durable queue
 * (`pendingWrites`) so a failed send is retried rather than lost. Same shape as
 * `useTiles` / `useActivityHierarchy`. `activities` is only used to seed the
 * zero-backend preview.
 */
export function useActivityFields(activities: readonly ActivityRow[] = []): UseActivityFieldsResult {
  const [fields, setFields] = useState<ActivityField[]>([])
  const [status, setStatus] = useState<ActivityFieldsStatus>(supabaseConfigured ? 'idle' : 'ready')
  const [error, setError] = useState<string | null>(null)
  const hasFetchedRef = useRef(false)
  const fieldsRef = useRef(fields)
  fieldsRef.current = fields

  // Zero backend: seed the standard fields for each top-level activity as it appears.
  useEffect(() => {
    if (supabaseConfigured) return
    setFields((prev) => {
      const known = new Set(prev.map((f) => f.activityId))
      const fresh = localStandardFields(activities.filter((a) => !known.has(a.id)))
      return fresh.length === 0 ? prev : [...prev, ...fresh]
    })
  }, [activities])

  useEffect(() => {
    if (hasFetchedRef.current || !supabaseConfigured) return
    hasFetchedRef.current = true
    let cancelled = false
    setStatus('loading')
    void (async () => {
      const server = await apiListActivityFields()
      if (cancelled) return
      if (server === null) {
        setStatus('error')
        setError('Could not load your fields right now.')
        return
      }
      setFields(server)
      setStatus('ready')
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // A top-level activity made on this device gets its standard fields on the server the moment it
  // is stored there. Re-read a few times (the create may still be queued) until they arrive.
  const refetchAttempts = useRef(new Map<string, number>())
  useEffect(() => {
    if (!supabaseConfigured || status !== 'ready') return
    const have = new Set(fields.map((f) => f.activityId))
    const missing = activities.filter((a) => a.parentId === null && !a.id.startsWith('local:') && !have.has(a.id))
    const due = missing.filter((a) => (refetchAttempts.current.get(a.id) ?? 0) < 4)
    if (due.length === 0) return
    const attempt = Math.max(...due.map((a) => (refetchAttempts.current.get(a.id) ?? 0) + 1))
    const timer = setTimeout(() => {
      // Counted when it actually runs, so a re-render that cancels the timer doesn't use one up.
      for (const a of due) refetchAttempts.current.set(a.id, (refetchAttempts.current.get(a.id) ?? 0) + 1)
      void apiListActivityFields().then((server) => {
        if (!server) return
        setFields((prev) => {
          const known = new Set(prev.map((f) => f.id))
          const added = server.filter((f) => !known.has(f.id))
          return added.length === 0 ? prev : [...prev, ...added]
        })
      })
    }, 1500 * attempt)
    return () => clearTimeout(timer)
  }, [activities, fields, status])

  /**
   * Shows the change (`apply`), sends it, and undoes it (`rollback`) with an
   * on-screen notice if the server doesn't confirm. With no backend, only `apply` runs.
   */
  const send = useCallback(
    (spec: { failure: string; label: string; key: string; apply: () => void; rollback: () => void; run: () => Promise<FieldWriteResult> }): void => {
      if (!supabaseConfigured) {
        spec.apply()
        return
      }
      void serverWrite({
        ...spec,
        run: async () => fromReasoned(await spec.run(), (reason) => (reason === 'duplicate' ? 'That title is already in use here.' : undefined)),
      })
    },
    [],
  )

  const patchField = (id: string, patch: (f: ActivityField) => ActivityField) =>
    setFields((prev) => prev.map((f) => (f.id === id ? patch(f) : f)))

  const addField: UseActivityFieldsResult['addField'] = useCallback(
    (activityId, kind, label) => {
      const problem = validateFieldLabel(label, kind === 'text' ? 'note' : 'field')
      if (problem) return { ok: false, message: problem }
      if (isFieldLabelTaken(fieldsRef.current, activityId, label)) {
        return { ok: false, message: `You already have a note or field called “${label.trim()}” here. Pick a different title.` }
      }
      const id = generateId()
      const siblings = fieldsRef.current.filter((f) => f.activityId === activityId)
      const field: ActivityField = {
        id,
        activityId,
        kind,
        label: label.trim(),
        sortOrder: siblings.reduce((max, f) => Math.max(max, f.sortOrder), -1) + 1,
        hidden: false,
        legacyKey: null,
        options: [],
      }
      const what = kind === 'text' ? 'note' : 'field'
      send({
        failure: `Couldn’t add ${what} “${field.label}”.`,
        label: `Add ${what} “${field.label}”`,
        key: `activityField:${id}`,
        apply: () => setFields((prev) => (prev.some((f) => f.id === id) ? prev : [...prev, field])),
        rollback: () => setFields((prev) => prev.filter((f) => f.id !== id)),
        run: () => apiCreateActivityField(id, activityId, kind, field.label),
      })
      return { ok: true, value: field }
    },
    [send],
  )

  const renameField: UseActivityFieldsResult['renameField'] = useCallback(
    (id, label) => {
      const current = fieldsRef.current.find((f) => f.id === id)
      if (!current) return { ok: false, message: 'That field no longer exists.' }
      const problem = validateFieldLabel(label, current.kind === 'text' ? 'note' : 'field')
      if (problem) return { ok: false, message: problem }
      if (isFieldLabelTaken(fieldsRef.current, current.activityId, label, id)) {
        return { ok: false, message: `You already have a note or field called “${label.trim()}” here. Pick a different title.` }
      }
      const previous = current.label
      const next = label.trim()
      send({
        failure: `Couldn’t rename “${previous}” to “${next}”.`,
        label: `Rename “${previous}” to “${next}”`,
        key: `activityField:${id}`,
        apply: () => patchField(id, (f) => ({ ...f, label: next })),
        rollback: () => patchField(id, (f) => ({ ...f, label: previous })),
        run: () => apiRenameActivityField(id, next),
      })
      return { ok: true }
    },
    [send],
  )

  const setFieldHidden = useCallback(
    (id: string, hidden: boolean): void => {
      const name = fieldsRef.current.find((f) => f.id === id)?.label ?? 'this field'
      send({
        failure: `Couldn’t ${hidden ? 'hide' : 'restore'} “${name}”.`,
        label: `${hidden ? 'Hide' : 'Restore'} field “${name}”`,
        key: `activityField:${id}`,
        apply: () => patchField(id, (f) => ({ ...f, hidden })),
        rollback: () => patchField(id, (f) => ({ ...f, hidden: !hidden })),
        run: () => apiSetActivityFieldHidden(id, hidden),
      })
    },
    [send],
  )

  const reorderFields = useCallback(
    (activityId: string, orderedIds: string[]): void => {
      const index = new Map(orderedIds.map((id, i) => [id, i]))
      const before = new Map(fieldsRef.current.map((f) => [f.id, f.sortOrder]))
      send({
        failure: 'Couldn’t save the new field order.',
        label: 'Reorder fields',
        key: `activityField:order:${activityId}`,
        apply: () => setFields((prev) => prev.map((f) => (f.activityId === activityId && index.has(f.id) ? { ...f, sortOrder: index.get(f.id)! } : f))),
        rollback: () => setFields((prev) => prev.map((f) => (before.has(f.id) ? { ...f, sortOrder: before.get(f.id)! } : f))),
        run: () => apiReorderActivityFields(activityId, orderedIds),
      })
    },
    [send],
  )

  const patchOptions = (fieldId: string, patch: (o: ActivityField['options']) => ActivityField['options']) =>
    patchField(fieldId, (f) => ({ ...f, options: patch(f.options) }))

  const addOption: UseActivityFieldsResult['addOption'] = useCallback(
    (fieldId, label) => {
      const field = fieldsRef.current.find((f) => f.id === fieldId)
      if (!field || field.kind !== 'multiselect') return { ok: false, message: 'Options can only be added to a multiple-select field.' }
      const problem = validateFieldLabel(label, 'option')
      if (problem) return { ok: false, message: problem }
      if (isOptionLabelTaken(field, label)) return { ok: false, message: `“${label.trim()}” is already an option here.` }
      const id = generateId()
      const option = { id, label: label.trim(), sortOrder: field.options.reduce((max, o) => Math.max(max, o.sortOrder), -1) + 1, hidden: false }
      send({
        failure: `Couldn’t add option “${option.label}”.`,
        label: `Add option “${option.label}”`,
        key: `activityFieldOption:${id}`,
        apply: () => patchOptions(fieldId, (opts) => (opts.some((o) => o.id === id) ? opts : [...opts, option])),
        rollback: () => patchOptions(fieldId, (opts) => opts.filter((o) => o.id !== id)),
        run: () => apiCreateActivityFieldOption(id, fieldId, option.label),
      })
      return { ok: true }
    },
    [send],
  )

  const renameOption: UseActivityFieldsResult['renameOption'] = useCallback(
    (fieldId, optionId, label) => {
      const field = fieldsRef.current.find((f) => f.id === fieldId)
      const current = field?.options.find((o) => o.id === optionId)
      if (!field || !current) return { ok: false, message: 'That option no longer exists.' }
      const problem = validateFieldLabel(label, 'option')
      if (problem) return { ok: false, message: problem }
      if (isOptionLabelTaken(field, label, optionId)) return { ok: false, message: `“${label.trim()}” is already an option here.` }
      const previous = current.label
      const next = label.trim()
      send({
        failure: `Couldn’t rename option “${previous}” to “${next}”.`,
        label: `Rename option “${previous}”`,
        key: `activityFieldOption:${optionId}`,
        apply: () => patchOptions(fieldId, (opts) => opts.map((o) => (o.id === optionId ? { ...o, label: next } : o))),
        rollback: () => patchOptions(fieldId, (opts) => opts.map((o) => (o.id === optionId ? { ...o, label: previous } : o))),
        run: () => apiRenameActivityFieldOption(optionId, next),
      })
      return { ok: true }
    },
    [send],
  )

  const setOptionHidden = useCallback(
    (fieldId: string, optionId: string, hidden: boolean): void => {
      const name = fieldsRef.current.find((f) => f.id === fieldId)?.options.find((o) => o.id === optionId)?.label ?? 'this option'
      send({
        failure: `Couldn’t ${hidden ? 'hide' : 'restore'} option “${name}”.`,
        label: `${hidden ? 'Hide' : 'Restore'} option “${name}”`,
        key: `activityFieldOption:${optionId}`,
        apply: () => patchOptions(fieldId, (opts) => opts.map((o) => (o.id === optionId ? { ...o, hidden } : o))),
        rollback: () => patchOptions(fieldId, (opts) => opts.map((o) => (o.id === optionId ? { ...o, hidden: !hidden } : o))),
        run: () => apiSetActivityFieldOptionHidden(optionId, hidden),
      })
    },
    [send],
  )

  const reorderOptions = useCallback(
    (fieldId: string, orderedIds: string[]): void => {
      const index = new Map(orderedIds.map((id, i) => [id, i]))
      const before = new Map((fieldsRef.current.find((f) => f.id === fieldId)?.options ?? []).map((o) => [o.id, o.sortOrder]))
      send({
        failure: 'Couldn’t save the new option order.',
        label: 'Reorder options',
        key: `activityFieldOption:order:${fieldId}`,
        apply: () => patchOptions(fieldId, (opts) => opts.map((o) => (index.has(o.id) ? { ...o, sortOrder: index.get(o.id)! } : o))),
        rollback: () => patchOptions(fieldId, (opts) => opts.map((o) => (before.has(o.id) ? { ...o, sortOrder: before.get(o.id)! } : o))),
        run: () => apiReorderActivityFieldOptions(fieldId, orderedIds),
      })
    },
    [send],
  )

  const reload = useCallback(async (): Promise<void> => {
    const server = await apiListActivityFields()
    if (!server) return
    setFields(server)
  }, [])

  return { fields, status, error, reload, addField, renameField, setFieldHidden, reorderFields, addOption, renameOption, setOptionHidden, reorderOptions }
}
