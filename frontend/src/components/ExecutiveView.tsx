/**
 * Executive View — the management summary, as a 2 × 2 grid of charts over a row of two tables:
 *
 *   left column                          right column
 *   ─ C3S distribution (actual|pred)     ─ free lime distribution (live|pred)
 *   ─ actual vs predicted C3S trend      ─ predicted vs live free lime trend
 *   ─ last two completed shifts          ─ specification compliance table
 *
 * Each distribution has its own two-way toggle and sample count, binned with the shared
 * histogram helper at a width chosen per measure (C3S and free lime have very different ranges).
 * Charts in a row are one size, so the columns read as a pair; the compliance table is capped to
 * the shifts beside it and scrolls inside its panel.
 *
 * Everything but the shift cards is driven by the same global time selection and the same loaded
 * data as the analysis tab (`d`). Only the shift recommendations load their own data, for the shift
 * windows themselves.
 */

import { lazy, Suspense, useMemo, useState } from 'react'
import { Badge, EmptyState, LoadingState, Panel } from './primitives'
import { Dropdown } from './ui/Dropdown'
import { ComplianceTable } from './ComplianceTable'
import type { ComplianceRow } from '../lib/compliance'
import { binCompliance } from '../lib/binCompliance'
import type { BinStatus } from '../lib/binCompliance'
import { ShiftRecommendations } from './ShiftRecommendations'
import { specRows } from '../config/specLimits'
import { refKey } from '../config/lineModel'
import type { ClinkerTargets } from '../services/rcaService'
import { compliance, limitsAreOrdered } from '../lib/compliance'
import { binWidthFor, histogramSet, limeBinWidthFor } from '../lib/histogram'
import { extractSeries } from '../lib/series'
import { formatFull } from '../lib/time'
import { lastCompletedShifts, useShiftReports } from '../hooks/useShiftReports'
import { formatDay, rcaDays } from '../lib/rcaDays'
import { clampEnd } from '../config/dataWindow'
import { PROCESS_THIN_ABOVE_MS } from '../hooks/useDashboardData'
import type { DashboardData } from '../hooks/useDashboardData'
import { ROLE_LABELS } from '../lib/line-readiness'

// Highcharts is the largest dependency, so the charts load on demand.
const C3STimeline = lazy(() =>
  import('./C3STimeline').then((m) => ({ default: m.C3STimeline })),
)
const C3SHistogram = lazy(() =>
  import('./C3SHistogram').then((m) => ({ default: m.C3SHistogram })),
)
const FreeLimeTrend = lazy(() => import('./FreeLimeTrend').then((m) => ({ default: m.FreeLimeTrend })))

type Dataset = 'actual' | 'predicted'

const DATASETS: ReadonlyArray<{ id: Dataset; label: string; color: string }> = [
  { id: 'actual', label: 'Actual', color: '#1f6fd0' },
  { id: 'predicted', label: 'Predicted', color: '#0f9b74' },
]

/** The free lime pair, in the same two colours the trends use (--c-actual / --c-pred). */
type LimeDataset = 'live' | 'predicted'

const LIME_DATASETS: ReadonlyArray<{ id: LimeDataset; label: string; color: string }> = [
  { id: 'live', label: 'Live', color: '#1f6fd0' },
  { id: 'predicted', label: 'Predicted', color: '#0f9b74' },
]

const noop = () => {}

export function ExecutiveView({ d, now, targets }: { d: DashboardData; now: number; targets: ClinkerTargets | null }) {
  const line = d.line
  const [dataset, setDataset] = useState<Dataset>('actual')
  const [limeDataset, setLimeDataset] = useState<LimeDataset>('live')

  /* ---------------- histogram ---------------- */

  const hist = useMemo(() => {
    const actual = d.actual.map((p) => p.v)
    const predicted = d.predicted.map((p) => p.v)
    return histogramSet({ actual, predicted }, binWidthFor([...actual, ...predicted]))
  }, [d.actual, d.predicted])

  const active = DATASETS.find((x) => x.id === dataset) as (typeof DATASETS)[number]
  const activeHist = hist[dataset]
  const seriesName = line.label(dataset === 'actual' ? line.actualC3S : line.predictedC3S)

  /* ---------------- free lime ---------------- */

  const limeHist = useMemo(() => {
    const live = d.liveFreeLime.map((p) => p.v)
    const predicted = d.predictedFreeLime.map((p) => p.v)
    return histogramSet({ live, predicted }, limeBinWidthFor([...live, ...predicted]))
  }, [d.liveFreeLime, d.predictedFreeLime])

  const limeActive = LIME_DATASETS.find((x) => x.id === limeDataset) as (typeof LIME_DATASETS)[number]
  const limeActiveHist = limeHist[limeDataset]
  const predictedLimeKey = line.predictedFreeLime
  const limeKey = limeDataset === 'live' ? line.freeLime : predictedLimeKey
  const limeSeriesName = limeKey ? line.label(limeKey) : ROLE_LABELS.predictedFreeLime
  // The insight's free lime band and target, as on the analysis tab; null when it gave none.
  const limeBand = targets ? { low: targets.freeLimeBand[0], high: targets.freeLimeBand[1] } : null

  /* ---------------- compliance ---------------- */

  // Process data is dense, so a long range is shortened and thinned; the table says which.
  const processNote = useMemo(() => {
    if (d.processNote) {
      return `Most recent 7 days of the range (from ${formatFull(d.processNote.fetchedStart)}), 5-minute readings`
    }
    if (d.windowStart != null && d.windowEnd != null && d.windowEnd - d.windowStart > PROCESS_THIN_ABOVE_MS) {
      return '5-minute readings'
    }
    return null
  }, [d.processNote, d.windowStart, d.windowEnd])

  const rows = useMemo<ComplianceRow[]>(() => {
    const fmt = (v: number | null) => (v == null ? '—' : String(v))

    // Laboratory parameters: one fixed LSL / USL each (config/specLimits.ts).
    const lab = specRows(line, targets).map((r): ComplianceRow => {
      const values = extractSeries(d.labRows, r.key).map((p) => p.v)
      const unit = line.unit(r.key)
      const ordered = limitsAreOrdered(r)
      // An LSL above the USL is a configuration mistake: classify nothing rather than guess.
      const c = compliance(values, ordered ? r : { lsl: null, usl: null })
      return {
        key: r.key,
        label: line.label(r.key),
        limitsText: `LSL ${fmt(r.lsl)} · USL ${fmt(r.usl)}${unit ? ` ${unit}` : ''}${r.basis ? ` · ${r.basis}` : ''}`,
        countText: `${c.n} sample${c.n === 1 ? '' : 's'}`,
        below: c.below,
        within: c.within,
        above: c.above,
        message: !ordered
          ? 'LSL is above USL — check the configuration'
          : c.status === 'no-limits'
            ? 'Limits not configured'
            : c.status === 'no-data'
              ? 'No samples in the selected range'
              : null,
        note: null,
      }
    })

    // Process parameters: each reading against the limits of its kiln-feed bin (the line's table).
    const bins = line.binLimits
    const binKey = bins ? line.role(bins.binRole) : null
    const edges = bins ? `${bins.bins[0].min}–${bins.bins[bins.bins.length - 1].max} t/h` : ''
    const MESSAGE: Partial<Record<BinStatus, string>> = {
      nolimits: 'No limits in the table',
      nodata: 'No readings in the selected range',
      unjudged: `No reading at a binned kiln feed (${edges})`,
      units: 'Units may not match the limit table',
    }
    const process = (bins && binKey ? bins.parameters : []).flatMap(({ name, ref }): ComplianceRow[] => {
      const key = refKey(ref)
      const unit = line.unit(key)
      const r = binCompliance(d.processRows, bins!, name, key, binKey!)
      const graded = r.grade && r.grade !== 'USABLE' ? ` · table: ${r.grade.toLowerCase()}` : ''
      return [
        {
          key,
          label: name,
          limitsText: `LSL – USL of the kiln-feed bin${unit ? ` (${unit})` : ''}${graded}`,
          countText: `${r.judged} reading${r.judged === 1 ? '' : 's'} judged${r.notJudged ? ` · ${r.notJudged} not judged` : ''}`,
          below: r.belowPct,
          within: r.pct,
          above: r.abovePct,
          message: d.processLoading
            ? 'Loading…'
            : d.processError
              ? 'Process data unavailable'
              : (MESSAGE[r.status] ?? null),
          note: processNote,
        },
      ]
    })
    return [...lab, ...process]
  }, [line, targets, d.labRows, d.processRows, processNote, d.processLoading, d.processError])

  /* ---------------- shifts ---------------- */

  // The dropdown offers the days on which the insight produced RCA events or shift summaries.
  const days = useMemo(() => rcaDays(line.shifts, d.rcaAll, d.rcaShifts), [line.shifts, d.rcaAll, d.rcaShifts])
  const [shiftDay, setShiftDay] = useState<string>('last')
  const picked = shiftDay === 'last' ? null : (days.find((x) => x.key === shiftDay) ?? null)
  const lastShifts = useMemo(() => lastCompletedShifts(line.shifts, d.windowEnd, now), [line.shifts, d.windowEnd, now])
  // A picked day shows its completed shifts that hold RCA content, in the order they ran.
  const dayShifts = useMemo(
    () => (picked ? [...picked.shifts.values()].filter((w) => w.end <= clampEnd(now)).sort((a, b) => a.start - b.start) : null),
    [picked, now],
  )
  const loaded = useMemo(
    () => ({
      start: d.windowStart,
      end: d.windowEnd,
      labRows: d.labRows,
      labLoading: d.labLoading,
      labError: d.labError,
      processRows: d.processRows,
      processLoading: d.processLoading,
      processFailed: d.processError != null,
      fullProcess: d.processFull,
    }),
    [d.windowStart, d.windowEnd, d.labRows, d.labLoading, d.labError, d.processRows, d.processLoading, d.processError, d.processFull],
  )
  const shifts = useShiftReports(dayShifts ?? lastShifts, d.rcaAll, d.refreshKey, d.line, loaded)

  // Without the insight's findings every shift would read "no deviation analysed", which would
  // be false. A failed or still-loading insight is reported as that, not as an empty result.
  const shiftError =
    shifts.error ??
    (d.rcaError
      ? { message: `RCA insight unavailable — ${d.rcaError.message}`, isAuth: d.rcaError.isAuth }
      : null)
  const shiftLoading = shifts.loading || d.rcaLoading

  return (
    <>
      <div className="exec exec--charts">
        <Panel
          title="C3S Distribution"
          actions={
            <>
              <Badge tone="info">n = {activeHist.total}</Badge>
              <div className="toggle" role="group" aria-label="C3S dataset">
                {DATASETS.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className={`toggle__btn ${dataset === x.id ? 'is-active' : ''}`}
                    aria-pressed={dataset === x.id}
                    onClick={() => setDataset(x.id)}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            </>
          }
        >
          {d.labLoading ? (
            <LoadingState message="Loading C3S history…" />
          ) : activeHist.total === 0 ? (
            <EmptyState
              message={`No ${active.label.toLowerCase()} C3S samples in the selected range.`}
              hint={`${seriesName} is ${dataset === 'actual' ? line.actualC3S : line.predictedC3S}. Pick a longer range, or one of the “Last …” ranges, which end at the newest data.`}
            />
          ) : (
            <Suspense fallback={<LoadingState message="Loading chart…" />}>
              <C3SHistogram histogram={activeHist} seriesName={seriesName} color={active.color} fill />
            </Suspense>
          )}
        </Panel>

        <Panel
          title="Free Lime Distribution"
          actions={
            <>
              <Badge tone="info">n = {limeActiveHist.total}</Badge>
              <div className="toggle" role="group" aria-label="Free lime dataset">
                {LIME_DATASETS.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className={`toggle__btn ${limeDataset === x.id ? 'is-active' : ''}`}
                    aria-pressed={limeDataset === x.id}
                    onClick={() => setLimeDataset(x.id)}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            </>
          }
        >
          {d.labLoading ? (
            <LoadingState message="Loading free lime history…" />
          ) : limeActiveHist.total === 0 ? (
            limeKey == null ? (
              <EmptyState
                message={`${ROLE_LABELS.predictedFreeLime} is not mapped for ${line.name}.`}
                hint="The account's master user maps it in Settings → Roles. Until then the live (laboratory) free lime is shown."
              />
            ) : (
              <EmptyState
                message={`No ${limeActive.label.toLowerCase()} free lime readings in the selected range.`}
                hint={`${limeSeriesName} is ${limeKey}. Pick a longer range, or one of the “Last …” ranges, which end at the newest data.`}
              />
            )
          ) : (
            <Suspense fallback={<LoadingState message="Loading chart…" />}>
              <C3SHistogram histogram={limeActiveHist} seriesName={limeSeriesName} color={limeActive.color} xTitle="Free lime (%)" fill />
            </Suspense>
          )}
        </Panel>

        <Panel title="Actual vs Predicted C3S">
          {d.labLoading ? (
            <LoadingState message="Loading C3S history…" />
          ) : (
            <Suspense fallback={<LoadingState message="Loading chart…" />}>
              <C3STimeline
                predicted={d.predicted}
                actual={d.actual}
                matched={d.matched}
                band={d.band}
                windowStart={d.windowStart}
                windowEnd={d.windowEnd}
                selectedTime={null}
                onSelect={noop}
                fill
              />
            </Suspense>
          )}
        </Panel>

        <Panel title="Predicted vs Live Free Lime">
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
                selectedTime={null}
                fill
              />
            </Suspense>
          )}
        </Panel>
      </div>

      <div className="exec exec--bottom">
        <div className="exec__col">
          <Panel
            title={picked ? `Shifts on ${formatDay(picked.day)}` : 'Last Two Completed Shifts'}
            actions={
              <Dropdown
                className="shift-day"
                ariaLabel="Show the shifts of a day with RCA results"
                value={picked ? picked.key : 'last'}
                onChange={setShiftDay}
                disabled={d.rcaLoading || days.length === 0}
                searchPlaceholder="Find a day…"
                options={[
                  { value: 'last', label: 'Last two completed' },
                  ...days.map((x) => ({
                    value: x.key,
                    label: `${formatDay(x.day)} · ${x.events} RCA event${x.events === 1 ? '' : 's'}${
                      x.summaries ? ` · ${x.summaries} shift summar${x.summaries === 1 ? 'y' : 'ies'}` : ''
                    }`,
                  })),
                ]}
              />
            }
          >
            <ShiftRecommendations
              reports={shifts.reports}
              loading={shiftLoading}
              error={shiftError}
              summaries={d.rcaShifts}
              dayMode={picked != null}
            />
          </Panel>
        </div>

        {/* Scrolls inside the panel so the table ends level with the shifts beside it. */}
        <div className="exec__col exec__cap">
          <Panel title="Specification Compliance" className="panel--scroll panel--table">
            {d.labLoading ? (
              <LoadingState message="Loading laboratory readings…" />
            ) : (
              <>
                <ComplianceTable rows={rows} thresholds={line.binLimits?.thresholds ?? null} />
                {line.binLimits == null ? (
                  <p className="muted small">
                    No kiln-feed bin limit table is configured for {line.plantName}, so no process parameter is
                    judged here. Laboratory rows without plant limits use the RCA insight&rsquo;s own target bands.
                  </p>
                ) : null}
              </>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
