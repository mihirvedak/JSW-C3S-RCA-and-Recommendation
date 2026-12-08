/**
 * Device data for a time range of a view's own, separate from the page's range.
 *
 * Used where a view has its own date and time picker (Trend Analysis' Process Parameters, a
 * laboratory parameter's full view). Pass null while the view simply follows the page: nothing is
 * fetched and the page's own rows are used instead, so following the page stays instant.
 *
 * Process data loads the same way as the page: day-sized parallel requests, thinned to 5-minute
 * buckets above a day, and at most the newest 7 days of a longer range (said through `capped`).
 * Laboratory data is sampled hours apart, so `LAB_RANGE_RULES` fetches a range whole, unthinned.
 */

import { useEffect, useState } from 'react'
import type { LineModel } from '../config/lineModel'
import type { TimestampRow } from '../lib/series'
import { HOUR_MS, MINUTE_MS } from '../lib/time'
import { PROCESS_THIN_MS } from '../services/deviceDataService'
import { fetchDevicesRangeChunked } from '../services/lineDataService'
import { clampEnd } from '../config/dataWindow'
import { LAB_CHUNK_MS, PROCESS_MAX_SPAN_MS, PROCESS_THIN_ABOVE_MS, processChunkMs, spanOf } from './useDashboardData'
import type { TimeSelection } from './useDashboardData'

export interface TimeWindow {
  start: number
  end: number
}

/**
 * The window a picker selection stands for, the way the page resolves its own: a custom range as
 * picked, a "Last …" preset hanging from the newest sample (`fallback` while that is unknown).
 */
export function resolveSelection(selection: TimeSelection, anchorMs: number | null, fallback: TimeWindow): TimeWindow {
  if (selection.kind === 'custom') return { start: selection.start, end: clampEnd(selection.end) }
  if (anchorMs == null) return fallback
  return { start: anchorMs - spanOf(selection.rangeId), end: anchorMs + 1 } // inclusive of the anchor
}

/** How a device's range is fetched: see the two sets below. */
export interface RangeRules {
  /** One request covers this much of the range; the chunks run side by side. */
  chunkMs: (span: number) => number
  /** The most that is fetched at once; a longer range keeps its newest `maxSpanMs`. */
  maxSpanMs: number
  /** Above this span, readings come back as 5-minute buckets. Infinity: never thinned. */
  thinAboveMs: number
  /** A silence longer than this breaks the line, thinned and unthinned. */
  gapMs: (thinned: boolean) => number
}

/** Process tags: minute data, so a long range is shortened and thinned (as on the page). */
export const PROCESS_RANGE_RULES: RangeRules = {
  chunkMs: (span) => processChunkMs(span),
  maxSpanMs: PROCESS_MAX_SPAN_MS,
  thinAboveMs: PROCESS_THIN_ABOVE_MS,
  gapMs: (thinned) => (thinned ? 15 * MINUTE_MS : 5 * MINUTE_MS),
}

/**
 * Laboratory tags: samples hours apart (some parameters daily), so every range is fetched whole and
 * unthinned, a week to a request. A line breaks across a silence longer than 8 h rather than
 * drawing straight through a day without samples.
 */
export const LAB_RANGE_RULES: RangeRules = {
  chunkMs: (span) => (span <= LAB_CHUNK_MS + MINUTE_MS ? Math.max(1, span) : LAB_CHUNK_MS),
  maxSpanMs: Number.POSITIVE_INFINITY,
  thinAboveMs: Number.POSITIVE_INFINITY,
  gapMs: () => 8 * HOUR_MS,
}

/** A silence longer than this breaks a laboratory line. */
export const LAB_GAP_MS = LAB_RANGE_RULES.gapMs(false)

export interface ViewRange {
  rows: readonly TimestampRow[]
  loading: boolean
  error: string | null
  /** The window the rows cover: the requested one, or its newest 7 days when it was capped. */
  shown: TimeWindow | null
  capped: boolean
  /** Rows are 5-minute buckets, not every minute. */
  thinned: boolean
  /** A silence longer than this breaks a line. */
  maxGapMs: number
  /** Fetch the same window again (after a failure). */
  reload: () => void
}

interface Loaded {
  key: string
  rows: TimestampRow[]
  fetchedStart: number
  capped: boolean
}

const NO_ROWS: readonly TimestampRow[] = []

/**
 * Rows of `devIDs` (all of one kind) over a window of the view's own, or nothing while `win` is
 * null (the view follows the page). The rows are keyed by sensor key, like the page's.
 */
export function useProcessRange(
  line: LineModel,
  devIDs: readonly string[],
  win: TimeWindow | null,
  rules: RangeRules = PROCESS_RANGE_RULES,
): ViewRange {
  const [nonce, setNonce] = useState(0)
  const devices = devIDs.join(',')
  const key = win ? `${line.key}|${devices}|${win.start}-${win.end}#${nonce}` : null
  const start = win?.start ?? null
  const end = win?.end ?? null
  const thinned = win != null && win.end - win.start > rules.thinAboveMs

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)

  useEffect(() => {
    if (key == null || start == null || end == null) return
    const controller = new AbortController()
    fetchDevicesRangeChunked(line, devices ? devices.split(',') : [], start, end, {
      chunkMs: rules.chunkMs(end - start),
      maxSpanMs: rules.maxSpanMs,
      thinMs: end - start > rules.thinAboveMs ? PROCESS_THIN_MS : 0,
      signal: controller.signal,
    })
      .then((r) => {
        if (controller.signal.aborted) return
        setLoaded({ key, rows: r.rows, fetchedStart: r.fetchedStart, capped: r.capped })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError({ key, message: err instanceof Error ? err.message : 'Device data unavailable' })
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `line` is identified by its key, in `key`
  }, [key, devices, start, end, rules])

  const current = key != null && loaded?.key === key ? loaded : null
  const failed = key != null && error?.key === key ? error.message : null
  return {
    rows: current?.rows ?? NO_ROWS,
    loading: key != null && current == null && failed == null,
    error: failed,
    shown: win == null ? null : current?.capped ? { start: current.fetchedStart, end: win.end } : win,
    capped: current?.capped ?? false,
    thinned,
    maxGapMs: rules.gapMs(thinned),
    reload: () => setNonce((n) => n + 1),
  }
}
