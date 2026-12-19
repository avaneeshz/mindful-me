import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { TimeRangeField } from '@/components/ui/TimeRangeField'
import { checkStagingRange, datedFromAxis, type DatedTime } from '@/domain/stagingRange'
import type { ActivityList } from '@/domain/types'

/**
 * The exact-time panel under the time strip: tap the start or end time above
 * the strip and set both ends by date and time — for example last night's
 * Sleep, started the day before. Nothing changes until Apply, and Apply only
 * takes a range that fits (it never overlaps something already logged).
 */
export function StagingTimeEditor({
  pageDateISO,
  startMinutes,
  durationMinutes,
  focus,
  activities,
  editingId,
  horizonCap,
  onApply,
  onClose,
}: {
  pageDateISO: string
  startMinutes: number
  durationMinutes: number
  /** Which side was tapped: its time field gets focus. */
  focus: 'start' | 'end'
  /** Everything already logged around the page, on the page's axis. */
  activities: ActivityList
  editingId: string | null
  horizonCap: number
  onApply: (startMinutes: number, durationMinutes: number) => void
  onClose: () => void
}) {
  const ids = useId()
  const startTimeId = `${ids}-start`
  const endTimeId = `${ids}-end`
  const [start, setStart] = useState<DatedTime>(() => datedFromAxis(pageDateISO, startMinutes))
  const [end, setEnd] = useState<DatedTime>(() => datedFromAxis(pageDateISO, startMinutes + durationMinutes))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    document.getElementById(focus === 'start' ? startTimeId : endTimeId)?.focus()
  }, [focus, startTimeId, endTimeId])

  function apply() {
    const result = checkStagingRange(pageDateISO, start, end, activities, editingId, horizonCap)
    if (!result.ok) {
      setError(result.message)
      return
    }
    onApply(result.startMinutes, result.durationMinutes)
    onClose()
  }

  return (
    <div
      role="group"
      aria-label="Set the start and end"
      data-escape-closes-panel=""
      className="flex flex-col gap-sm pt-xs"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <TimeRangeField
        startId={startTimeId}
        endId={endTimeId}
        startValue={start.time}
        onStartChange={(time) => {
          setStart((s) => ({ ...s, time }))
          setError(null)
        }}
        endValue={end.time}
        onEndChange={(time) => {
          setEnd((e) => ({ ...e, time }))
          setError(null)
        }}
        startDate={start.date}
        onStartDateChange={(date) => {
          setStart((s) => ({ ...s, date }))
          setError(null)
        }}
        endDate={end.date}
        onEndDateChange={(date) => {
          setEnd((e) => ({ ...e, date }))
          setError(null)
        }}
      />
      {error && (
        <p role="alert" className="text-note font-medium text-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-sm">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" onClick={apply}>
          Apply
        </Button>
      </div>
    </div>
  )
}
