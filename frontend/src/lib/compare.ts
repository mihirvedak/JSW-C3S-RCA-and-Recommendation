/**
 * Comparing process parameters: per-parameter figures over the time shown, how closely two
 * parameters move together, and the compared readings as CSV.
 *
 * Every figure is computed from the readings as received. Nothing is interpolated or filled: two
 * parameters are paired only at timestamps where both reported.
 */

import type { Point, TimestampRow } from './series'
import { MAX_GROUP_PARAMETERS } from '../types/config'

/** Most parameters charted at once; past this the chart stops being readable (and a group's size). */
export const MAX_COMPARED = MAX_GROUP_PARAMETERS

/**
 * One colour per compared parameter, in pick order. Neighbours differ in both hue (at least 60°)
 * and lightness (they alternate mid and dark, a contrast of at least 1.5 between neighbours), so
 * they stay apart for colour-blind readers too; every colour keeps a 3:1 contrast with the white
 * plot (WCAG 1.4.11). Checked in tests/compare.test.ts.
 */
export const COMPARE_PALETTE: readonly string[] = [
  '#2563eb', // blue
  '#78350f', // dark amber
  '#047857', // green
  '#581c87', // dark purple
  '#ea580c', // orange
  '#134e4a', // dark teal
  '#db2777', // pink
  '#475569', // slate
]

export interface SeriesStats {
  n: number
  min: number
  max: number
  mean: number
  /** Population standard deviation. */
  std: number
  latest: Point
}

/** Figures for one parameter's readings, or null when it has none. */
export function seriesStats(points: readonly Point[]): SeriesStats | null {
  if (points.length === 0) return null
  let min = Infinity
  let max = -Infinity
  let sum = 0
  let latest = points[0]
  for (const p of points) {
    if (p.v < min) min = p.v
    if (p.v > max) max = p.v
    sum += p.v
    if (p.t >= latest.t) latest = p
  }
  const mean = sum / points.length
  let sq = 0
  for (const p of points) sq += (p.v - mean) ** 2
  return { n: points.length, min, max, mean, std: Math.sqrt(sq / points.length), latest }
}

/** Fewest paired readings a correlation is given for. */
export const MIN_PAIRS = 3

/**
 * Pearson correlation of two parameters over the timestamps where both reported, with the number
 * of pairs it rests on. Null when there are fewer than MIN_PAIRS pairs or either one is flat.
 */
export function pearson(a: readonly Point[], b: readonly Point[]): { r: number; pairs: number } | null {
  const bAt = new Map(b.map((p) => [p.t, p.v]))
  const xs: number[] = []
  const ys: number[] = []
  for (const p of a) {
    const v = bAt.get(p.t)
    if (v != null) {
      xs.push(p.v)
      ys.push(v)
    }
  }
  const n = xs.length
  if (n < MIN_PAIRS) return null
  const mx = xs.reduce((s, v) => s + v, 0) / n
  const my = ys.reduce((s, v) => s + v, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx
    const dy = ys[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  if (sxx === 0 || syy === 0) return null
  return { r: sxy / Math.sqrt(sxx * syy), pairs: n }
}

/** "Strong", "moderate", … for a correlation, so the number is read the same way by everyone. */
export function correlationWord(r: number): string {
  const a = Math.abs(r)
  const strength = a >= 0.7 ? 'strong' : a >= 0.4 ? 'moderate' : a >= 0.2 ? 'weak' : 'none'
  if (strength === 'none') return 'no clear link'
  return `${strength} ${r > 0 ? 'positive' : 'negative'}`
}

export interface CsvColumn {
  /** Sensor key (`DEVICE:SENSOR`), as the rows are keyed. */
  key: string
  label: string
  unit: string | null
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/**
 * The compared parameters as CSV: one line per timestamp inside the window at which any of them
 * reported, a column each. A parameter that did not report at that timestamp is left blank.
 */
export function compareCsv(
  rows: readonly TimestampRow[],
  columns: readonly CsvColumn[],
  start: number,
  end: number,
  formatTime: (ms: number) => string,
  timeHeader = 'Time',
): string {
  const header = [timeHeader, ...columns.map((c) => (c.unit ? `${c.label} (${c.unit})` : c.label))]
  const lines = [header.map(csvCell).join(',')]
  for (const r of rows) {
    if (r.t < start || r.t > end) continue
    const values = columns.map((c) => r.values[c.key])
    if (values.every((v) => v == null)) continue
    lines.push([csvCell(formatTime(r.t)), ...values.map((v) => (v == null ? '' : String(v)))].join(','))
  }
  return lines.join('\n') + '\n'
}
