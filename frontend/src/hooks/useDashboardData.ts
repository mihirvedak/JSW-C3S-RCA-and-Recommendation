/**
 * Loads everything the dashboard renders, and reports partial failure honestly.
 *
 * Four independent loads, each with its own abort and error, so one slow or failing
 * source never blanks another:
 *   - the newest-sample probe (anchors presets, drives the "feed is behind" notice),
 *   - the full RCA result set (filtered to the window here, not re-fetched per selection),
 *   - the laboratory range: every lab-type device of the line (the C3S trend, KPIs, lab grid),
 *   - the process range: every process device (heavy; chunked and thinned, never blocks the trend).
 * Rows are keyed by sensor key (`DEVICE:SENSOR`, see `lineDataService`).
 *
 * Every figure is derived from the selected window, so the global time picker drives the
 * whole dashboard rather than only the chart.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PROCESS_THIN_MS } from '../services/deviceDataService'
import type { LastReading } from '../services/deviceDataService'
import { fetchDevicesRangeChunked, fetchLatestByDevice, fetchNewestC3S } from '../services/lineDataService'
import type { DeviceOutcome } from '../services/lineDataService'
import { fetchAllRcaFindings } from '../services/rcaService'
import type { RcaFinding, ShiftSummary } from '../services/rcaService'
import { extractSeries, latestFromRows, matchSamples, unmatchedPredictions } from '../lib/series'
import type { Band, MatchedSample, Point, TimestampRow } from '../lib/series'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../lib/time'
import { AuthError } from '../services/apiClient'
import { afterCutoff, clampEnd, dataEndMs } from '../config/dataWindow'
import type { LineModel } from '../config/lineModel'

export const RANGE_OPTIONS = [
  { id: '1h', label: 'Last 1 Hour', spanMs: HOUR_MS },
  { id: '6h', label: 'Last 6 Hours', spanMs: 6 * HOUR_MS },
  { id: '12h', label: 'Last 12 Hours', spanMs: 12 * HOUR_MS },
  { id: '24h', label: 'Last 24 Hours', spanMs: 24 * HOUR_MS },
  { id: '48h', label: 'Last 48 Hours', spanMs: 48 * HOUR_MS },
  { id: '3d', label: 'Last 3 Days', spanMs: 72 * HOUR_MS },
  { id: '7d', label: 'Last 7 Days', spanMs: 168 * HOUR_MS },
] as const

export type RangeId = (typeof RANGE_OPTIONS)[number]['id']

/**
 * The global time selection.
 *
 * A preset is relative and anchors to the newest sample on the device rather than to
 * `now`, so a lagging feed still renders data. A custom selection is absolute: the two
 * instants are used exactly as given and nothing is re-anchored. An optional `label` names
 * a calendar range ("Today", "This Month") for display; it never affects what is fetched.
 */
export type TimeSelection =
  | { kind: 'preset'; rangeId: RangeId }
  | { kind: 'custom'; start: number; end: number; label?: string }

export function spanOf(rangeId: RangeId): number {
  return RANGE_OPTIONS.find((r) => r.id === rangeId)?.spanMs ?? 24 * HOUR_MS
}

export type LoadState = 'idle' | 'loading' | 'ready' | 'error'

export interface SectionError {
  message: string
  /** True when the failure is an expired/invalid session rather than a data problem. */
  isAuth: boolean
}

/** One device's standing, for the Data sources panel. */
export interface DeviceStatus {
  devID: string
  kind: 'lab' | 'process'
  label: string
  /** The platform's newest reading of any listed sensor, whatever the window. */
  newestEver: number | null
  /** Listed sensors with any reading on the platform. */
  sensorsReporting: number
  sensorsListed: number
  /** Why the newest-reading probe failed, if it did. */
  probeError: string | null
  /** The current range's load: null until it has run. */
  range: DeviceOutcome | null
}

export interface DashboardData {
  /** The production line everything below was loaded for. */
  line: LineModel
  state: LoadState
  /** Non-null when the whole load failed before anything could be read. */
  fatalError: SectionError | null

  /** Newest timestamp with data; presets are anchored here, not to `now`. */
  anchorMs: number | null
  windowStart: number | null
  windowEnd: number | null
  /** How far behind the newest sample must be before it is called stale. */
  staleAfterMs: number

  labRows: TimestampRow[]
  labLoading: boolean
  processRows: TimestampRow[]
  processLoading: boolean
  processError: SectionError | null
  /** Set when the process window was shortened; says what is actually shown. */
  processNote: { fetchedStart: number } | null
  /** True when the window is short enough that its process rows are every reading (not thinned or shortened). */
  processFull: boolean
  labError: SectionError | null
  /** Latest value per sensor key *within the selected window*. */
  labLatest: Map<string, LastReading>
  /**
   * The newest reading each listed laboratory sensor has *ever* reported (the platform's lastDP),
   * regardless of the window. Lets a cell with no sample in range say when the feed was last seen,
   * so a laboratory that stopped reporting reads as "last seen 16 Oct", not as a bare dash.
   * Empty until the probe answers, or if it fails (never fatal).
   */
  labNewest: Map<string, LastReading>
  /**
   * Per device: what the platform holds (newest reading of any listed sensor, or its refusal) and
   * what the current range returned (rows, newest row, or the error). Empty until the probes answer.
   */
  sources: DeviceStatus[]
  processLatest: Map<string, LastReading>
  dataError: SectionError | null

  predicted: Point[]
  actual: Point[]
  matched: MatchedSample[]
  awaitingLab: Point[]

  /** The model's free lime in the range; empty when the line has not mapped it (optional role). */
  predictedFreeLime: Point[]
  /** Laboratory ("live") free lime in the range (the required free lime role). */
  liveFreeLime: Point[]
  /** Each laboratory free lime against the prediction nearest to it. */
  matchedFreeLime: MatchedSample[]

  /** RCA results whose event time falls inside the selected window, newest first. */
  rca: RcaFinding[]
  /** Every result the insight holds, newest first, regardless of the selected window. */
  rcaAll: RcaFinding[]
  /** Results the insight holds in total, regardless of window. */
  rcaTotal: number
  rcaMalformed: number
  /** The insight's shift summaries ("C3S RCA Shift"), every one it holds. */
  rcaShifts: ShiftSummary[]
  rcaLoading: boolean
  rcaError: SectionError | null

  /** Acceptable C3S band. The RCA insight does not supply one, so this is currently null. */
  band: Band | null

  refresh: () => void
  /** Changes only when the user asks for a refresh: the key other loads may refetch on. */
  refreshKey: number
  lastRefreshed: number | null
  /**
   * A reload of the same scope is out (Refresh, or the automatic reload of a live range). The data
   * on screen stays until the answer replaces it; `labLoading` and friends stay false.
   */
  refreshing: boolean
}

function toSectionError(err: unknown): SectionError {
  if (err instanceof AuthError) return { message: err.message, isAuth: true }
  if (err instanceof Error) return { message: err.message, isAuth: false }
  return { message: 'Unknown error', isAuth: false }
}

/** Beyond this, the newest reading is called out as stale in the header. */
export const STALE_AFTER_MS = 2 * HOUR_MS

/**
 * Laboratory requests cover at most a week each (about 700 rows: a prediction every 15 min plus the
 * lab results), so a range of months is many small requests rather than one very large one.
 */
export const LAB_CHUNK_MS = 7 * DAY_MS

/** The process device is dense; past this span only the most recent part is fetched. */
export const PROCESS_MAX_SPAN_MS = 7 * DAY_MS

/**
 * Windows longer than this are thinned to {@link PROCESS_THIN_MS} buckets on arrival. A minute of
 * slack: the "24 hours" preset is 24 h + 1 ms (its end is made inclusive) and must not be thinned.
 */
export const PROCESS_THIN_ABOVE_MS = DAY_MS + 60_000

/**
 * Chunk size for the process load: the window split into as many requests as run at once (4),
 * at least 6 h and at most a day each. A 24-hour window is four 6-hour requests side by side
 * instead of one 3 MB request; a week stays at day-sized chunks.
 */
export function processChunkMs(spanMs: number): number {
  return Math.min(DAY_MS, Math.max(6 * HOUR_MS, Math.ceil(spanMs / 4)))
}

/** Latest-in-window readings, by sensor key, as the `LastReading` map the panels consume. */
function toReadings(rows: readonly TimestampRow[]): Map<string, LastReading> {
  const out = new Map<string, LastReading>()
  for (const [key, hit] of latestFromRows(rows)) out.set(key, { sensorId: key, value: hit.value, time: hit.time })
  return out
}

/** With a data cut-off in the past, presets can hang from it before the newest-sample probe answers. */
const initialAnchor = () => {
  const end = dataEndMs()
  return end != null && end <= Date.now() ? end : null
}

export function useDashboardData(selection: TimeSelection, line: LineModel): DashboardData {
  // The line's identity and device lists, as primitives, so a re-render never refetches.
  const lineKey = line.key
  const { insightId, recommendationKey } = line
  const labDevices = line.labDevices.join(',')
  const processDevices = line.processDevices.join(',')
  const [anchorMs, setAnchorMs] = useState<number | null>(initialAnchor)
  const [anchorError, setAnchorError] = useState<SectionError | null>(null)

  const [labRows, setLabRows] = useState<TimestampRow[]>([])
  const [labNewest, setLabNewest] = useState<Map<string, LastReading>>(() => new Map())
  const [probe, setProbe] = useState<DeviceOutcome[]>([])
  const [labOutcomes, setLabOutcomes] = useState<DeviceOutcome[]>([])
  const [processOutcomes, setProcessOutcomes] = useState<DeviceOutcome[]>([])
  const [labLoading, setLabLoading] = useState(true)
  const [dataError, setDataError] = useState<SectionError | null>(null)

  const [processRows, setProcessRows] = useState<TimestampRow[]>([])
  const [processLoading, setProcessLoading] = useState(true)
  const [processError, setProcessError] = useState<SectionError | null>(null)
  const [processNote, setProcessNote] = useState<{ fetchedStart: number } | null>(null)

  const [rcaAll, setRcaAll] = useState<RcaFinding[]>([])
  const [rcaTotal, setRcaTotal] = useState(0)
  const [rcaMalformed, setRcaMalformed] = useState(0)
  const [rcaShifts, setRcaShifts] = useState<ShiftSummary[]>([])
  const [rcaLoading, setRcaLoading] = useState(true)
  const [rcaError, setRcaError] = useState<SectionError | null>(null)

  const [lastRefreshed, setLastRefreshed] = useState<number | null>(null)
  const [nonce, setNonce] = useState(0)
  const [inFlight, setInFlight] = useState(0)
  const begin = useCallback(() => setInFlight((n) => n + 1), [])
  const end = useCallback(() => setInFlight((n) => Math.max(0, n - 1)), [])
  // What each load last showed. A new scope (line, insight, range size, custom bounds) clears the
  // panel and shows it loading; a reload of the same scope keeps the data on screen.
  const labScope = useRef<string | null>(null)
  const processScope = useRef<string | null>(null)
  const rcaScope = useRef<string | null>(null)

  const refresh = useCallback(() => setNonce((n) => n + 1), [])

  // Primitives, so a new selection object of the same value does not retrigger a fetch.
  const isCustom = selection.kind === 'custom'
  const spanMs = selection.kind === 'preset' ? spanOf(selection.rangeId) : 0
  const customStart = selection.kind === 'custom' ? selection.start : 0
  const customEnd = selection.kind === 'custom' ? selection.end : 0

  // The window is derived, not fetched: a custom selection is absolute and known at once;
  // a preset hangs off the newest sample so a lagging feed still shows data.
  const { windowStart, windowEnd } = useMemo(() => {
    if (isCustom) return { windowStart: customStart, windowEnd: customEnd }
    if (anchorMs == null) return { windowStart: null, windowEnd: null }
    return { windowStart: anchorMs - spanMs, windowEnd: anchorMs + 1 } // inclusive of the anchor
  }, [isCustom, customStart, customEnd, anchorMs, spanMs])

  // A new line starts from its own cut-off (or none) until its probe answers.
  useEffect(() => {
    setAnchorMs(initialAnchor())
  }, [lineKey])

  // 1. Newest-sample probe. Once per refresh, not per selection.
  useEffect(() => {
    const controller = new AbortController()
    fetchNewestC3S(line, controller.signal)
      .then((t) => {
        // Presets hang from the newest sample, never past the data cut-off.
        setAnchorMs(clampEnd(t ?? Date.now()))
        setAnchorError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        // Without an anchor a preset cannot resolve; fall back to "now" so the dashboard
        // still renders, and surface the failure.
        setAnchorMs(clampEnd(Date.now()))
        setAnchorError(toSectionError(err))
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `line` is identified by lineKey
  }, [nonce, lineKey])

  // 1b. Newest-ever reading per listed sensor (one lastDP per device). Informational: the lab cells
  //     say when a parameter was last seen, and the Data sources panel says what each device holds.
  useEffect(() => {
    const controller = new AbortController()
    setLabNewest(new Map())
    setProbe([])
    fetchLatestByDevice(line, controller.signal)
      .then(({ byKey, outcomes }) => {
        if (controller.signal.aborted) return
        setLabNewest(byKey)
        setProbe(outcomes)
      })
      .catch(() => {
        // Aborted: a newer line replaced this one.
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `line` is identified by lineKey
  }, [nonce, lineKey])

  // 2. RCA — the whole set, once per refresh. Filtering to the window is a memo below. The line's
  //    recommendation key is read from each result as it arrives, so a new key is a new load.
  useEffect(() => {
    const controller = new AbortController()
    const scope = `${insightId}|${recommendationKey ?? ''}`
    const fresh = rcaScope.current !== scope
    rcaScope.current = scope
    if (fresh) setRcaLoading(true)
    else begin()
    fetchAllRcaFindings(controller.signal, insightId, recommendationKey)
      .then((page) => {
        if (controller.signal.aborted) return
        // Events and shift summaries after the data cut-off are left out.
        setRcaAll(page.findings.filter((f) => !afterCutoff(f.eventTime)))
        // Events only: the insight also holds one summary per shift.
        setRcaTotal(Math.max(0, page.totalCount - page.shiftCount))
        setRcaMalformed(page.malformedCount)
        setRcaShifts(page.shifts.filter((s) => !afterCutoff(s.end ?? s.time ?? s.start ?? s.invocationTime)))
        setRcaError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setRcaAll([])
        setRcaShifts([])
        setRcaTotal(0)
        setRcaError(toSectionError(err))
      })
      .finally(() => {
        if (!fresh) end()
        if (!controller.signal.aborted) setRcaLoading(false)
      })
    return () => controller.abort()
  }, [nonce, insightId, recommendationKey, begin, end])

  // 3. Laboratory range — the C3S trend and everything derived from it.
  useEffect(() => {
    if (windowStart == null || windowEnd == null) return
    const controller = new AbortController()
    const scope = `${lineKey}|${isCustom ? `${windowStart}-${windowEnd}` : windowEnd - windowStart}`
    const fresh = labScope.current !== scope
    labScope.current = scope
    if (fresh) {
      setLabLoading(true)
      setLabRows([]) // never leave another scope's points under the new axis
    } else begin()
    // Every sample of the range, however long: a long range is split into week-sized requests run
    // side by side, never shortened, so the C3S trend and zone plots see the whole range.
    fetchDevicesRangeChunked(line, line.labDevices, windowStart, windowEnd, {
      // Up to a week (with a minute's slack for the inclusive "7 days" preset) is one request.
      chunkMs: windowEnd - windowStart <= LAB_CHUNK_MS + MINUTE_MS ? Math.max(1, windowEnd - windowStart) : LAB_CHUNK_MS,
      maxSpanMs: Number.POSITIVE_INFINITY,
      signal: controller.signal,
    })
      .then(({ rows, outcomes }) => {
        if (controller.signal.aborted) return
        setLabRows(rows)
        setLabOutcomes(outcomes)
        setDataError(null)
        setLastRefreshed(Date.now())
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setLabOutcomes(err?.outcomes ?? [])
        setDataError(toSectionError(err))
      })
      .finally(() => {
        if (!fresh) end()
        if (!controller.signal.aborted) setLabLoading(false)
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `line` is identified by labDevices
  }, [windowStart, windowEnd, nonce, lineKey, labDevices, isCustom, begin, end])

  // 4. Process range — heavy, so chunked, thinned and independent of the above.
  useEffect(() => {
    if (windowStart == null || windowEnd == null) return
    const controller = new AbortController()
    const scope = `${lineKey}|${isCustom ? `${windowStart}-${windowEnd}` : windowEnd - windowStart}`
    const fresh = processScope.current !== scope
    processScope.current = scope
    if (fresh) {
      setProcessLoading(true)
      setProcessRows([])
    } else begin()
    fetchDevicesRangeChunked(line, line.processDevices, windowStart, windowEnd, {
      chunkMs: processChunkMs(windowEnd - windowStart),
      maxSpanMs: PROCESS_MAX_SPAN_MS,
      thinMs: windowEnd - windowStart > PROCESS_THIN_ABOVE_MS ? PROCESS_THIN_MS : 0,
      signal: controller.signal,
    })
      .then((r) => {
        if (controller.signal.aborted) return
        setProcessRows(r.rows)
        setProcessOutcomes(r.outcomes)
        setProcessNote(r.capped ? { fetchedStart: r.fetchedStart } : null)
        setProcessError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setProcessOutcomes(err?.outcomes ?? [])
        setProcessError(toSectionError(err))
      })
      .finally(() => {
        if (!fresh) end()
        if (!controller.signal.aborted) setProcessLoading(false)
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `line` is identified by processDevices
  }, [windowStart, windowEnd, nonce, lineKey, processDevices, isCustom, begin, end])

  const rca = useMemo(() => {
    if (windowStart == null || windowEnd == null) return []
    return rcaAll.filter(
      (f) => f.eventTime != null && f.eventTime >= windowStart && f.eventTime <= windowEnd,
    )
  }, [rcaAll, windowStart, windowEnd])

  const predicted = useMemo(() => extractSeries(labRows, line.predictedC3S), [labRows, line])
  const actual = useMemo(() => extractSeries(labRows, line.actualC3S), [labRows, line])
  const matched = useMemo(() => matchSamples(predicted, actual), [predicted, actual])
  const awaitingLab = useMemo(() => unmatchedPredictions(predicted, actual), [predicted, actual])

  // Free lime from the same laboratory load: no extra request. The prediction is optional.
  const predictedFreeLimeKey = line.predictedFreeLime
  const predictedFreeLime = useMemo(
    () => (predictedFreeLimeKey ? extractSeries(labRows, predictedFreeLimeKey) : []),
    [labRows, predictedFreeLimeKey],
  )
  const liveFreeLime = useMemo(() => extractSeries(labRows, line.freeLime), [labRows, line])
  const matchedFreeLime = useMemo(() => matchSamples(predictedFreeLime, liveFreeLime), [predictedFreeLime, liveFreeLime])

  const sources = useMemo<DeviceStatus[]>(() => {
    const probed = new Map(probe.map((o) => [o.devID, o]))
    const ranged = new Map([...labOutcomes, ...processOutcomes].map((o) => [o.devID, o]))
    return line.devices.map((d) => {
      const p = probed.get(d.devID)
      return {
        devID: d.devID,
        kind: d.kind,
        label: d.label,
        newestEver: p?.newest ?? null,
        sensorsReporting: p?.rows ?? 0,
        sensorsListed: d.sensors.length,
        probeError: p?.error ?? null,
        range: ranged.get(d.devID) ?? null,
      }
    })
  }, [line, probe, labOutcomes, processOutcomes])

  const labLatest = useMemo(() => toReadings(labRows), [labRows])
  const processLatest = useMemo(() => toReadings(processRows), [processRows])

  // The insight no longer supplies an acceptable band (only a gap to a single target), so
  // none is drawn. Kept on the return type so the chart and KPI cards stay band-aware.
  const band: Band | null = null

  const waitingForWindow = windowStart == null
  const state: LoadState = waitingForWindow || labLoading || rcaLoading ? 'loading' : 'ready'

  return {
    line,
    state,
    fatalError: null,
    anchorMs,
    windowStart,
    windowEnd,
    staleAfterMs: STALE_AFTER_MS,
    labRows,
    labLoading,
    processRows,
    processLoading,
    processError,
    processNote,
    processFull: windowStart != null && windowEnd != null && windowEnd - windowStart <= PROCESS_THIN_ABOVE_MS,
    labError: dataError,
    labLatest,
    labNewest,
    sources,
    processLatest,
    dataError: dataError ?? anchorError,
    predicted,
    actual,
    matched,
    awaitingLab,
    predictedFreeLime,
    liveFreeLime,
    matchedFreeLime,
    rca,
    rcaAll,
    rcaTotal,
    rcaMalformed,
    rcaShifts,
    rcaLoading,
    rcaError,
    band,
    refresh,
    refreshKey: nonce,
    lastRefreshed,
    refreshing: inFlight > 0,
  }
}
