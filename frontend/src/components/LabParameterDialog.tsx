/**
 * Full view of one laboratory parameter, in a dialog.
 *
 * Opened by clicking the parameter under Laboratory Quality Parameters. It opens on the page's
 * own range, charted from the rows the page already loaded, so it is instant. The dialog then has
 * its own picker — the same one as the scope bar — and a new range fetches that parameter's
 * device for the dialog alone, leaving the page's range alone.
 *
 * Laboratory samples are hours apart (oxides about every 2 h, hot meal twice a day, some
 * parameters once a day), so the range is fetched whole and unthinned, and the line breaks across
 * a silence longer than 8 h rather than drawing through a day with no sample.
 *
 * Rendered through a portal; focus is kept inside it, Esc and a press on the backdrop close it,
 * and focus returns to the parameter that opened it.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useLine } from '../config/LineContext'
import type { SensorDef } from '../config/lineModel'
import type { TimestampRow } from '../lib/series'
import { extractSeries } from '../lib/series'
import { seriesStats } from '../lib/compare'
import { formatFull } from '../lib/time'
import type { TimeSelection } from '../hooks/useDashboardData'
import { LAB_GAP_MS, LAB_RANGE_RULES, resolveSelection, useProcessRange } from '../hooks/useProcessRange'
import type { TimeWindow } from '../hooks/useProcessRange'
import { EventTrendChart } from './EventTrendChart'
import { TimeRangePicker } from './TimeRangePicker'
import { LoadingState, UnverifiedName } from './primitives'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

const fmt = (v: number) => v.toFixed(Math.abs(v) >= 100 ? 1 : 2)

export function LabParameterDialog({
  sensor,
  initialWindow,
  initialRows,
  anchorMs,
  onClose,
}: {
  sensor: SensorDef
  /** The page's range; the dialog opens on it. */
  initialWindow: TimeWindow
  /** Laboratory rows the page already loaded for that range. */
  initialRows: readonly TimestampRow[]
  /** Newest sample on the line; the picker's "Last …" presets end here. */
  anchorMs: number | null
  onClose: () => void
}) {
  const line = useLine()
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  const [selection, setSelection] = useState<TimeSelection>({ kind: 'custom', start: initialWindow.start, end: initialWindow.end })

  // The window the selection resolves to, the way the page resolves its own. The page's own range
  // uses the rows already loaded; any other is fetched for the dialog alone (this sensor's device).
  const win: TimeWindow = resolveSelection(selection, anchorMs, initialWindow)
  const usesInitial = win.start === initialWindow.start && win.end === initialWindow.end
  const devices = useMemo(() => [sensor.devID], [sensor.devID])
  const own = useProcessRange(line, devices, usesInitial ? null : win, LAB_RANGE_RULES)

  const rows = usesInitial ? initialRows : own.rows
  const shown: TimeWindow = usesInitial ? win : (own.shown ?? win)
  const points = useMemo(
    () => extractSeries(rows, sensor.key).filter((p) => p.t >= shown.start && p.t <= shown.end),
    [rows, sensor.key, shown.start, shown.end],
  )
  const stats = useMemo(() => seriesStats(points), [points])
  const maxGapMs = usesInitial ? LAB_GAP_MS : own.maxGapMs

  // As tall as the screen allows, leaving room for the header and the figures under it.
  const [chartHeight] = useState(() => Math.max(280, Math.min(520, window.innerHeight - 300)))

  // Focus the close button on open, return focus to the opener on close, and keep the page behind
  // from scrolling.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      opener?.focus?.()
    }
  }, [])

  // Escape closes from anywhere (the time picker's own panel closes first); focus that falls out
  // of the dialog is brought back into it.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (dialogRef.current?.querySelector('.trp__pop') != null) return
      onCloseRef.current()
    }
    const onFocusIn = (e: FocusEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) closeRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [])

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // Keep Tab inside the dialog.
    if (e.key !== 'Tab' || !dialogRef.current) return
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="tdialog__backdrop"
      // Only a press that starts on the backdrop closes, so a drag that ends there does not.
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
    >
      <div ref={dialogRef} className="tdialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown} data-sensor={sensor.key}>
        <header className="tdialog__head">
          <div className="tdialog__titles">
            <h2 id={titleId}>
              {sensor.label}
              {sensor.name == null ? <UnverifiedName compact /> : null}
            </h2>
            <p>
              {sensor.key}
              {sensor.unit ? ` · ${sensor.unit}` : ''} · laboratory sample · {line.deviceLabel(sensor.devID)}
            </p>
          </div>
          <div className="tdialog__tools">
            <TimeRangePicker selection={selection} onChange={setSelection} windowStart={win.start} windowEnd={win.end} anchorMs={anchorMs} />
            <button ref={closeRef} type="button" className="tdialog__close" onClick={onClose} aria-label="Close full view" title="Close (Esc)">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </header>

        <div className="tdialog__body" style={{ minHeight: chartHeight }}>
          {own.loading ? (
            <LoadingState message="Loading laboratory samples for this range…" />
          ) : own.error ? (
            <div className="notice notice--error" role="alert">
              <strong>Laboratory data unavailable.</strong> {own.error}{' '}
              <button type="button" className="btn btn--sm" onClick={own.reload}>
                Try again
              </button>
            </div>
          ) : points.length === 0 ? (
            <p className="trend__empty">
              No laboratory sample for {sensor.label} ({sensor.key}) in this range. Pick a longer range, or one of the “Last …” ranges,
              which end at the newest data.
            </p>
          ) : (
            <EventTrendChart
              key={`${shown.start}-${shown.end}`}
              name={sensor.label}
              unit={sensor.unit}
              points={points}
              eventMs={null}
              atEvent={null}
              windowStart={shown.start}
              windowEnd={shown.end}
              maxGapMs={maxGapMs}
              height={chartHeight}
              markers
            />
          )}
        </div>

        {!own.loading && !own.error && stats ? (
          <dl className="tdialog__stats" aria-label="Over this range">
            <div>
              <dt>Samples</dt>
              <dd>{stats.n.toLocaleString('en-IN')}</dd>
            </div>
            <div>
              <dt>Latest</dt>
              <dd title={formatFull(stats.latest.t)}>
                {fmt(stats.latest.v)}
                {sensor.unit ? ` ${sensor.unit}` : ''}
              </dd>
            </div>
            <div>
              <dt>Min</dt>
              <dd>{fmt(stats.min)}</dd>
            </div>
            <div>
              <dt>Mean</dt>
              <dd>{fmt(stats.mean)}</dd>
            </div>
            <div>
              <dt>Max</dt>
              <dd>{fmt(stats.max)}</dd>
            </div>
            <div className="tdialog__stats-note">
              <dt className="visually-hidden">Note</dt>
              <dd className="muted small">Over this range · drag across the chart to zoom</dd>
            </div>
          </dl>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
