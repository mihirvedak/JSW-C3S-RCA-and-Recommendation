/**
 * C3S and Free Lime Analysis tab (named "C3S Analysis" until 2026-12-08), in the whiteboard layout:
 *
 *   1. (scope bar) time range
 *   2. RCA classification over the last 48 hours, 15-minute intervals
 *   3. left: predicted vs actual C3S, then predicted vs live free lime; right: Root Cause
 *      Analysis over Recommendations, each scrolling inside its own box
 *   4. laboratory quality parameters (last against previous sample), full width; a click opens a
 *      parameter's history
 *
 * Process Monitoring used to be section 4. It moved to Trend Analysis as "Process Parameters",
 * the comparison workspace.
 *
 * The time picker drives the trends and lab quality; the 48-hour timeline is a fixed span
 * anchored to the newest data. An event is
 * selected from the timeline, a trend marker, or the Older / Newer steps on the RCA panel, and
 * selecting it anywhere selects it everywhere.
 */

import { lazy, Suspense, useMemo } from 'react'
import type { DashboardData, SectionError } from '../hooks/useDashboardData'
import type { Timeline48Data } from '../hooks/useTimeline48'
import type { ClinkerTargets, RcaFinding } from '../services/rcaService'
import { relevantParameters } from '../config/rcaParameters'
import { extractSeries, nearestWithin } from '../lib/series'
import type { Point, TimestampRow } from '../lib/series'
import { buildTimeline } from '../lib/timeline'
import { classifyClinker, pairPredicted } from '../lib/clinkerZones'
import { valueAt } from '../lib/eventTrends'
import { zoneOf, shownZone } from '../lib/zones'
import type { ZoneKey } from '../lib/zones'
import { formatAge, formatFull, HOUR_MS } from '../lib/time'
import { RcaPanel } from './RcaPanel'
import type { ObservedParameter } from './RcaPanel'
import { RecommendationsPanel } from './RecommendationsPanel'
import { RcaTimeline } from './RcaTimeline'
import { LabQuality } from './LabQuality'
import { Badge, EmptyState, ErrorState, LoadingState, Panel, ProvenanceTag } from './primitives'
import type { TrendEvent } from './C3STimeline'
import type { FreeLimeEvent } from './FreeLimeTrend'
import { ROLE_LABELS } from '../lib/line-readiness'

const C3STimeline = lazy(() => import('./C3STimeline').then((m) => ({ default: m.C3STimeline })))
const FreeLimeTrend = lazy(() => import('./FreeLimeTrend').then((m) => ({ default: m.FreeLimeTrend })))

/** A laboratory C3S further than this from the event is not "its" sample. */
const NEAREST_LAB_MS = 4 * HOUR_MS
/** The model writes a prediction every 15 min; one further than this from the event is not "its" prediction. */
const NEAREST_PREDICTION_MS = 30 * 60_000

function Stat({
  label,
  value,
  unit,
  time,
  previous,
  now,
  title,
}: {
  label: string
  value: number | null
  unit: string
  time: number | null
  previous?: Point | null
  now: number
  title?: string
}) {
  const delta = value != null && previous ? value - previous.v : null
  return (
    <div className="stat" title={title}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">
        {value == null ? '—' : value.toFixed(2)}
        {value != null ? <span className="stat__unit"> {unit}</span> : null}
        {delta != null && delta !== 0 ? (
          <span className={`stat__delta ${delta > 0 ? 'is-up' : 'is-down'}`} title={`Previous ${previous!.v.toFixed(2)} at ${formatFull(previous!.t)}`}>
            {delta > 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(2)}
          </span>
        ) : null}
      </span>
      <span className="stat__time" title={time ? formatFull(time) : undefined}>
        {time == null ? 'no sample' : formatAge(time, now)}
      </span>
    </div>
  )
}

const previousOf = (points: readonly Point[]) => (points.length > 1 ? points[points.length - 2] : null)

export function C3SAnalysisView({
  d,
  now,
  selected,
  onSelectId,
  targets,
  timeline,
  eventProcess,
  eventLab,
  onOpenTrends,
}: {
  d: DashboardData
  now: number
  selected: RcaFinding | null
  onSelectId: (id: string) => void
  targets: ClinkerTargets | null
  timeline: Timeline48Data
  /** Minute process data around the selected event (1 h before to 30 min after). */
  eventProcess: { rows: readonly TimestampRow[]; loading: boolean; error: SectionError | null }
  /** Laboratory data over the 96 h up to the selected event, which may lie outside the range. */
  eventLab: { rows: readonly TimestampRow[]; loading: boolean }
  onOpenTrends: () => void
}) {
  const line = d.line
  const PREDICTED_C3S = line.predictedC3S
  const ACTUAL_C3S = line.actualC3S
  const CLINKER_FREE_LIME = line.freeLime

  const intervals = useMemo(() => {
    if (timeline.end == null) return []
    return buildTimeline({
      end: timeline.end,
      predictions: extractSeries(timeline.rows, PREDICTED_C3S),
      freeLime: extractSeries(timeline.rows, CLINKER_FREE_LIME),
      findings: d.rcaAll,
      targets,
    })
  }, [timeline.end, timeline.rows, d.rcaAll, targets, PREDICTED_C3S, CLINKER_FREE_LIME])

  // Each prediction's class in the selected range, for the trend tooltip.
  const predictionZones = useMemo(() => {
    const out = new Map<number, ZoneKey>()
    if (!targets) return out
    for (const p of pairPredicted(d.labRows, PREDICTED_C3S, CLINKER_FREE_LIME)) {
      out.set(p.t, classifyClinker(p.c3s, p.freeLime, targets))
    }
    return out
  }, [d.labRows, targets, PREDICTED_C3S, CLINKER_FREE_LIME])

  const trendEvents = useMemo<TrendEvent[]>(
    () =>
      d.rca.flatMap((f) =>
        f.eventTime != null && f.c3s != null ? [{ id: f.id, t: f.eventTime, c3s: f.c3s, zone: shownZone(zoneOf(f)), source: f.source }] : [],
      ),
    [d.rca],
  )

  // The laboratory C3S nearest the event: from the range when it holds one, else from the event's own
  // laboratory look-back (an event picked from an older range or the insight may lie outside it).
  const labCheck = useMemo(() => {
    if (selected?.eventTime == null) return null
    const near =
      nearestWithin(d.actual, selected.eventTime, NEAREST_LAB_MS) ??
      nearestWithin(extractSeries(eventLab.rows, ACTUAL_C3S), selected.eventTime, NEAREST_LAB_MS)
    return near ? { value: near.v, time: near.t } : null
  }, [selected, d.actual, eventLab.rows, ACTUAL_C3S])

  // The model's prediction at the event, for an insight that runs on the laboratory C3S: from
  // the range, else from the event's own look-back (the model device is read with the laboratory).
  const modelCheck = useMemo(() => {
    if (selected?.eventTime == null) return null
    const near =
      nearestWithin(d.predicted, selected.eventTime, NEAREST_PREDICTION_MS) ??
      nearestWithin(extractSeries(eventLab.rows, PREDICTED_C3S), selected.eventTime, NEAREST_PREDICTION_MS)
    return near ? { value: near.v, time: near.t } : null
  }, [selected, d.predicted, eventLab.rows, PREDICTED_C3S])

  // The process tags the RCA names, with their reading at the event. Read from minute data
  // fetched for the event itself, not from the selected range's process data: the range may not
  // contain the event (timeline picks, Older / Newer), and over 24 h it is thinned to 5 minutes.
  const observed = useMemo<ObservedParameter[]>(() => {
    if (!selected) return []
    const at = selected.eventTime
    return relevantParameters(selected, line).process.map((p) => {
      const def = line.describe(p.key)
      const point = at == null ? null : valueAt(extractSeries(eventProcess.rows, p.key), at)
      return { key: p.key, label: def.label, unit: def.unit, value: point?.v ?? null, sources: p.sources }
    })
  }, [selected, eventProcess.rows, line])


  const latestPredicted = d.predicted[d.predicted.length - 1] ?? null
  const latestActual = d.actual[d.actual.length - 1] ?? null
  const lastError = d.matched.filter((m) => m.error != null).slice(-1)[0] ?? null
  const band = targets ? { low: targets.c3sBand[0], high: targets.c3sBand[1] } : d.band

  // Free lime: the RCA events at the free lime the insight reported for them, in zone colour.
  const freeLimeEvents = useMemo<FreeLimeEvent[]>(
    () =>
      d.rca.flatMap((f) =>
        f.eventTime != null && f.freeLime != null ? [{ id: f.id, t: f.eventTime, freeLime: f.freeLime, zone: shownZone(zoneOf(f)) }] : [],
      ),
    [d.rca],
  )
  const PREDICTED_FREE_LIME = line.predictedFreeLime
  const latestPredictedLime = d.predictedFreeLime[d.predictedFreeLime.length - 1] ?? null
  const latestLiveLime = d.liveFreeLime[d.liveFreeLime.length - 1] ?? null
  const lastLimeError = d.matchedFreeLime.filter((m) => m.error != null).slice(-1)[0] ?? null
  const limeBand = targets ? { low: targets.freeLimeBand[0], high: targets.freeLimeBand[1] } : null


  // Events in range are newest first; "older" steps down the list.
  const idx = selected ? d.rca.findIndex((f) => f.id === selected.id) : -1
  const eventNav = (
    <div className="event-nav">
      <Badge tone="info">{d.rca.length} in range</Badge>
      <button
        type="button"
        className="btn btn--sm"
        disabled={idx < 0 || idx >= d.rca.length - 1}
        onClick={() => onSelectId(d.rca[idx + 1].id)}
        aria-label="Older RCA event"
      >
        ← Older
      </button>
      <span className="event-nav__pos" aria-live="polite">
        {idx >= 0 ? `${idx + 1} of ${d.rca.length}` : selected ? 'outside range' : '—'}
      </span>
      <button
        type="button"
        className="btn btn--sm"
        disabled={idx <= 0}
        onClick={() => onSelectId(d.rca[idx - 1].id)}
        aria-label="Newer RCA event"
      >
        Newer →
      </button>
      <ProvenanceTag kind="retrieved" />
    </div>
  )

  return (
    <div className="analysis">
      {/* 2 — last 48 hours */}
      <Panel
        title="RCA Classification — Last 48 Hours"
        className="panel--tight"
        actions={<span className="muted small">Predicted C3S, 15-minute intervals</span>}
      >
        {timeline.error ? (
          <ErrorState message="Timeline data unavailable" detail={timeline.error.message} onRetry={d.refresh} />
        ) : timeline.loading || d.rcaLoading ? (
          <LoadingState message="Loading the last 48 hours…" />
        ) : (
          <RcaTimeline
            intervals={intervals}
            selectedEventId={selected?.id ?? null}
            onSelectEvent={(f) => onSelectId(f.id)}
          />
        )}
      </Panel>

      {/* 3 — two columns */}
      <div className="analysis__main">
        {/* The two chart panels are one fixed box each; each chart fills its box. */}
        <div className="analysis__col analysis__col--charts">
          <Panel title="Predicted vs Actual C3S">
            <div className="stats">
              <Stat
                label={line.label(PREDICTED_C3S)}
                value={latestPredicted?.v ?? null}
                unit="%"
                time={latestPredicted?.t ?? null}
                previous={previousOf(d.predicted)}
                now={now}
                title={`${PREDICTED_C3S} · latest in range`}
              />
              <Stat
                label={line.label(ACTUAL_C3S)}
                value={latestActual?.v ?? null}
                unit="%"
                time={latestActual?.t ?? null}
                previous={previousOf(d.actual)}
                now={now}
                title={`${ACTUAL_C3S} · latest in range`}
              />
              <Stat
                label="Prediction error"
                value={lastError?.error ?? null}
                unit="pp"
                time={lastError?.labTime ?? null}
                now={now}
                title="Actual − predicted, latest matched sample"
              />
            </div>
            {d.labLoading ? (
              <LoadingState message="Loading C3S history…" />
            ) : (
              <Suspense fallback={<LoadingState message="Loading chart…" />}>
                <C3STimeline
                  predicted={d.predicted}
                  actual={d.actual}
                  matched={d.matched}
                  band={band}
                  target={targets?.c3s ?? null}
                  windowStart={d.windowStart}
                  windowEnd={d.windowEnd}
                  selectedTime={selected?.eventTime ?? null}
                  events={trendEvents}
                  onSelectEvent={onSelectId}
                  predictionZones={predictionZones}
                  fill
                  onSelect={(labTime) => {
                    // A lab point selects the nearest RCA event within ±4 h, if there is one.
                    let best: RcaFinding | null = null
                    let bestDist = Infinity
                    for (const f of d.rca) {
                      if (f.eventTime == null) continue
                      const dist = Math.abs(f.eventTime - labTime)
                      if (dist < bestDist) {
                        bestDist = dist
                        best = f
                      }
                    }
                    if (best && bestDist <= NEAREST_LAB_MS) onSelectId(best.id)
                  }}
                />
              </Suspense>
            )}
          </Panel>

          <Panel title="Predicted vs Live Free Lime">
            <div className="stats">
              <Stat
                label={PREDICTED_FREE_LIME ? line.label(PREDICTED_FREE_LIME) : ROLE_LABELS.predictedFreeLime}
                value={latestPredictedLime?.v ?? null}
                unit="%"
                time={latestPredictedLime?.t ?? null}
                previous={previousOf(d.predictedFreeLime)}
                now={now}
                title={PREDICTED_FREE_LIME ? `${PREDICTED_FREE_LIME} · latest in range` : 'Not mapped for this line (Settings → Roles)'}
              />
              <Stat
                label={line.label(CLINKER_FREE_LIME)}
                value={latestLiveLime?.v ?? null}
                unit="%"
                time={latestLiveLime?.t ?? null}
                previous={previousOf(d.liveFreeLime)}
                now={now}
                title={`${CLINKER_FREE_LIME} · latest in range`}
              />
              <Stat
                label="Prediction error"
                value={lastLimeError?.error ?? null}
                unit="pp"
                time={lastLimeError?.labTime ?? null}
                now={now}
                title="Live − predicted, latest matched sample"
              />
            </div>
            {d.labLoading ? (
              <LoadingState message="Loading free lime history…" />
            ) : (
              <Suspense fallback={<LoadingState message="Loading chart…" />}>
                <FreeLimeTrend
                  predicted={d.predictedFreeLime}
                  live={d.liveFreeLime}
                  matched={d.matchedFreeLime}
                  band={limeBand}
                  target={targets?.freeLime ?? null}
                  windowStart={d.windowStart}
                  windowEnd={d.windowEnd}
                  selectedTime={selected?.eventTime ?? null}
                  events={freeLimeEvents}
                  onSelectEvent={onSelectId}
                  fill
                />
              </Suspense>
            )}
          </Panel>
        </div>

        {/* Two thirds to one, each scrolling inside its own box (App.css). */}
        <div className="analysis__col analysis__col--rca">
          <Panel title="Root Cause Analysis" actions={eventNav}>
            <RcaPanel
              finding={selected}
              labCheck={labCheck}
              modelCheck={modelCheck}
              observed={observed}
              observedStatus={eventProcess.loading ? 'loading' : eventProcess.error ? 'error' : 'ready'}
              error={d.rcaError}
              loading={d.rcaLoading}
              onRetry={d.refresh}
              onOpenTrends={onOpenTrends}
              emptyHint={
                d.rcaTotal > 0
                  ? `The insight holds ${d.rcaTotal} analysed deviations in total. Widen the range, or pick one in the 48-hour timeline.`
                  : 'The insight has returned no results.'
              }
            />
            {d.rcaMalformed > 0 ? (
              <p className="muted small">{d.rcaMalformed} result(s) could not be parsed and were skipped.</p>
            ) : null}
          </Panel>
          <Panel title="Recommendations" actions={<ProvenanceTag kind="retrieved" />}>
            {d.rcaError || d.rcaLoading ? (
              <EmptyState message={d.rcaError ? 'Recommendations unavailable: the RCA insight could not be read.' : 'Loading…'} />
            ) : (
              <RecommendationsPanel finding={selected} />
            )}
          </Panel>
        </div>
      </div>

      {/* 4 — laboratory quality parameters, full width (Process Monitoring's former place) */}
      <Panel title="Laboratory Quality Parameters">
        {d.labLoading ? (
          <LoadingState message="Loading laboratory readings…" />
        ) : (
          <>
            {d.labRows.length === 0 ? (
              <p className="notice notice--warn" role="status">
                <strong>No laboratory readings in the selected range.</strong> Each parameter below says when the
                platform last saw it.
              </p>
            ) : null}
            <LabQuality
              latest={d.labLatest}
              newest={d.labNewest}
              rows={d.labRows}
              now={now}
              windowStart={d.windowStart}
              windowEnd={d.windowEnd}
              anchorMs={d.anchorMs}
            />
          </>
        )}
      </Panel>
    </div>
  )
}
