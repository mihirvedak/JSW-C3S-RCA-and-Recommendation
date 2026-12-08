/**
 * RCA integration: reads a line's RCA and recommendation insight (set per line in Settings).
 *
 * The types below mirror the schema the insight actually returns. Nothing is synthesised:
 * if a field is absent from the response it stays absent here, and the UI renders an
 * explicit "not supplied" state rather than a plausible-looking value.
 *
 * Observed shape of one result (identical across all 579 results at the time of writing):
 *   result.rca — time, batch_end, c3s, direction, zone, c3s_gap, primary_cause,
 *                root_cause{label: text}, recommendations{label: text}, outcome{label: text},
 *                why[], do[], result[], notes[]
 *   result.as_of — when the insight was computed
 *
 * `c3s_gap` is C3S minus a single target (constant across results), not a distance to a
 * band edge. The insight supplies no band and no per-parameter targets.
 *
 * Row format v17 (seen from 2 Dec 2026; which insight writes it since when is in iosense.md) adds `result.rca.format` ("v17")
 * and `result.rca.rows`: the same content as structured rows, in the sections the card renders
 * (quality, shc, causes, watch, recommendations, events, handoff). The older keys are still
 * written, so a result is read both ways and the views driven by them (zones, the 48-hour
 * timeline, the shift cards) are unaffected. The version may be part of the result name
 * ("C3S RCA Live v17", "C3S RCA Shift v17"), and results of both kinds coexist.
 */

import { api } from './apiClient'
import { parsePlantTime, toEpochMs } from '../lib/time'
import { classifyClinker } from '../lib/clinkerZones'
import { classify, isEmptyValue, keyPaths, readPath } from '../lib/publishedValue'
import type { KeyPathInfo, PublishedValue } from '../lib/publishedValue'

/** A labelled sentence from the insight, e.g. `SHC` → "SHC low: 756 kcal/kg … (watch)". */
export interface RcaItem {
  label: string
  text: string
}

/** Severity the insight states in brackets at the end of a root-cause sentence. */
export type RcaSeverity = 'cause' | 'watch' | null

export interface RcaRootCause extends RcaItem {
  severity: RcaSeverity
}

/**
 * Quality targets the zone format carries (`rca.targets` and `rca.lime_level_definition`).
 * They define the clinker zones: see `lib/clinkerZones.ts`.
 */
export interface ClinkerTargets {
  c3s: number
  c3sBand: [number, number]
  freeLime: number
  freeLimeBand: [number, number]
  /** Lime level = C3S + k × (free lime − reference). */
  limeLevelK: number
  limeLevelFreeLimeRef: number
}

/**
 * What the insight's `c3s` is. An insight may say so (`source: "lab C3S"`: every result is run on a
 * laboratory sample, at the lab sample's time); one that says nothing runs on the prediction.
 */
export type TriggerSource = 'lab' | 'predicted'

/** The colour the insight asks for on a row. */
export type RcaLevel = 'bad' | 'warn' | 'good' | 'action' | 'neutral'

/**
 * One line of a row-format (v17) card: label on the left, numbers on the right.
 *
 * A row is numeric (`actual` → `target` in `unit`, with `deviation` = actual − target, or `move` =
 * target − actual on a recommendation) or text (`text` on the right). Every number is as the
 * insight rounded it; nothing here is computed.
 */
export interface RcaRow {
  label: string
  /** Measured value: the mean of the event's process window, or of the shift. */
  actual: number | null
  /** What `actual` is compared with. */
  target: number | null
  /** Unit of actual and target; the insight may give an empty string. */
  unit: string
  /** What the target is ("Golden", "reference", "target; last lab 19 Nov 10:30"), or why a recommended target is what it is. */
  ref: string | null
  /** actual − target, as the insight rounded it: what is wrong now. The sign gives the arrow. */
  deviation: number | null
  /** target − actual: the change to make. Recommendation rows carry this instead of a deviation. */
  move: number | null
  level: RcaLevel
  /** Fitted effect on C3S in percentage points; the sign is the direction of C3S. */
  impactC3s: number | null
  /** Shown on the right when the row has no numbers, e.g. "−0.5 per shift". */
  text: string | null
  /** Child rows, same shape, rendered indented under this one. */
  sub: RcaRow[]
  /** How the numbers were worked out ("ash from the coal-flow change at reference ash %, …"). Read, not shown (user, 2026-12-08). */
  basis: string | null
  /** Acceptable band around the target. */
  band: [number, number] | null
  /** Shown, but never styled as a cause (the kiln feed LSF the clinker does not yet confirm). */
  monitorOnly: boolean
  /** 1-based order inside its section. */
  rank: number | null
  /** Shift reports: how many events of the shift carried this row. */
  events: number | null
  /** Why a row reads the way it does ("pushes C3S the other way (not a cause of this event)"). Read, not shown (user, 2026-12-08). */
  note: string | null
  /** Shift reports, `events` section: `start|end` of the matching event card. */
  eventKey: string | null
}

/** The hand-off to the SHC optimizer under the recommendations: whether, where to and its wording. */
export interface RcaHandoff {
  show: boolean
  /** Which part of the optimizer to open: cooler_airflow, increase_tsr, … */
  section: string | null
  label: string | null
}

/**
 * The sections of a v17 card. A section the insight left empty stays empty; nothing is invented
 * to fill it.
 */
export interface RcaRows {
  /** C3S, free lime, lime level, kiln feed or clinker LSF (monitor only), the event. */
  quality: RcaRow[]
  /** Average SHC by firing point, TSR, the reference they are compared with. */
  shc: RcaRow[]
  /** Ranked root causes, each with its sub-rows. */
  causes: RcaRow[]
  /** What to keep an eye on: effects below the cause threshold, checks, constraints. */
  watch: RcaRow[]
  /** Ranked moves: current → recommended, with the step and the expected effect under each. */
  recommendations: RcaRow[]
  /** Shift reports only: one row per event of the shift. */
  events: RcaRow[]
  handoff: RcaHandoff | null
}

/** The run of samples a card covers (`result.rca.event`), when the result states it. */
export interface RcaEventWindow {
  start: number | null
  end: number | null
  labs: number | null
  hours: number | null
}

/**
 * The field of the result a line's Settings names for the Recommendations panel
 * (`recommendationKey`), as the insight published it.
 */
export interface PublishedField {
  /** The path into `result.rca`, as set. */
  key: string
  /** False when this result does not carry the key at all. */
  present: boolean
  /** How to show it; null when it is present but empty (or absent). */
  value: PublishedValue<RcaRow> | null
}

export interface RcaFinding {
  id: string
  /** Event time reported by the insight (plant-local string, normalised to epoch ms). */
  eventTime: number | null
  eventTimeRaw: string | null
  batchEnd: number | null
  /** C3S value the RCA was run against: the laboratory C3S or the prediction, as `source` says. */
  c3s: number | null
  /** Which C3S `c3s` is. Null when the insight does not say: read as the prediction. */
  source: TriggerSource | null
  direction: 'low' | 'high' | string | null
  /** Clinker zone the insight classified the event into, e.g. "Overlimed", "Unburnt". */
  zone: string | null
  /** C3S minus the insight's target. */
  c3sGap: number | null
  /** Null when the insight named no single primary cause — a real and common outcome. */
  primaryCause: string | null
  /** The insight's own statement of whether the cause is confirmed; null when it does not say. */
  confirmedCause: boolean | null
  /** Why C3S moved, one entry per contributing parameter. */
  rootCauses: RcaRootCause[]
  /** What to change, one entry per set point, with the insight's limits. */
  recommendations: RcaItem[]
  /** What the insight expects to happen if the recommendations are applied. */
  outcomes: RcaItem[]
  /** Short one-line forms of the above, as the insight emits them. */
  why: string[]
  actions: string[]
  expected: string[]
  /** Caveats attached to the recommendation. Empty for about half of the results. */
  notes: string[]
  asOf: string | null
  tags: string[]
  invocationTime: number | null
  /** Free lime the zone format reports with the C3S (`fcao`). */
  freeLime: number | null
  /** Null for results in the older format, which carry no targets. */
  targets: ClinkerTargets | null
  /** `result.rca.format`, e.g. "v17". Null on the older results. */
  format: string | null
  /** The v17 sections. Null when the result predates the row format. */
  rows: RcaRows | null
  /** The window the card covers, when the result states one. */
  window: RcaEventWindow | null
  /**
   * The card's own hand-off to the SHC optimizer: `rows.handoff` in row format, else the result's
   * `shc_optimizer` / `_section` / `_label` keys when it carries them. Null when it says nothing,
   * and the recommendations' own wording decides instead.
   */
  handoff: RcaHandoff | null
  /** The field the line's Settings names for the Recommendations panel; null when none is named. */
  published: PublishedField | null
}

interface RawResult {
  _id?: string
  insightID?: string
  resultName?: string
  result?: {
    rca?: Record<string, unknown>
    as_of?: string
  }
  tags?: unknown
  invocationTime?: unknown
}

interface PaginatedResponse {
  data?: RawResult[]
  totalCount?: number
  pagination?: { page?: number; count?: number; totalPages?: number }
}

export interface RcaPage {
  findings: RcaFinding[]
  /** Results the insight holds, of every kind (events and shift summaries). */
  totalCount: number
  totalPages: number
  page: number
  /** Results present in the response that could not be parsed into a finding. */
  malformedCount: number
  /** Shift summaries ("C3S RCA Shift") in the response: not events, so not findings. */
  shiftCount: number
  shifts: ShiftSummary[]
  /** The keys the event results on this page carry (`result.rca`), for choosing one in Settings. */
  keys: KeyPathInfo[]
}

/**
 * One shift summary as the insight wrote it.
 *
 * Only `kind` and `deviations` are known fields of this result. Everything else under
 * `result.rca` is carried as the insight wrote it, sorted by shape: `{label: text}` objects as
 * labelled sections, string lists as lists, plain values as label / value pairs. Nothing is
 * renamed into a meaning the insight did not give it. Times are read only from keys that name
 * a time (start / end / time), in plant-local wall clock like every other insight time.
 */
export interface ShiftSummary {
  id: string
  /** When the insight ran (a UTC instant). */
  invocationTime: number | null
  /** Shift window the summary states, when it states one. */
  start: number | null
  end: number | null
  /** A time the summary states without saying start or end. */
  time: number | null
  /** The shift's own name or id, when the summary gives one. */
  name: string | null
  deviations: number | null
  /** The insight's recommended actions for the shift, in its order. */
  recommendations: string[]
  /** Root causes the summary names itself, when it names any. */
  causes: RcaItem[]
  /** The insight's own flag that the shift needs the SHC optimizer. */
  shcOptimizer: boolean | null
  /** Everything else, kept as read (e.g. `event_report`, `note`); not shown on its own. */
  sections: Array<{ key: string; items: RcaItem[] }>
  lists: Array<{ key: string; items: string[] }>
  values: Array<{ key: string; value: string }>
  asOf: string | null
}

/**
 * The insight also writes one summary per shift (`resultName: "C3S RCA Shift"`, tag `shift`,
 * `result.rca.kind: "shift"`) beside its per-event results. Those are not deviation events and
 * must never be read as one.
 */
export function isShiftResult(raw: RawResult): boolean {
  const tags = Array.isArray(raw?.tags) ? raw.tags : []
  const name = typeof raw?.resultName === 'string' ? raw.resultName : ''
  return (
    raw?.result?.rca?.kind === 'shift' ||
    // "C3S RCA Shift" through "C3S RCA Shift v17": the version is part of the name.
    /\bRCA Shift\b/i.test(name) ||
    tags.some((t) => typeof t === 'string' && t.toLowerCase() === 'shift')
  )
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []
}

/** `{label: text}` → ordered items. Keeps the insight's key order; skips non-text values. */
function parseItems(raw: unknown): RcaItem[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return Object.entries(raw as Record<string, unknown>).flatMap(([label, value]) => {
    const text = asString(value)
    return text ? [{ label, text }] : []
  })
}

/**
 * Labels the current insight format numbers instead of naming ("Problem", "Cause 1",
 * "Watch 2", "Set point 1", "Result 1"). The parameter is then named in the text.
 */
export const GENERIC_LABEL = /^(problem|cause|watch|set point|result|note)\s*\d*$/i

/** A "cause" that says no cause was found is not graded as one. */
const NOT_CONFIRMED = /\bnot confirmed\b|\bno (root )?cause\b/i

/**
 * How the insight grades a root cause: by its label in the current format ("Cause 1",
 * "Watch 1"), or by "(cause)" / "(watch)" closing the sentence in the older ones (the zone
 * format adds a full stop after it).
 */
function severityOf(label: string, text: string): RcaSeverity {
  // Only a numbered label grades: "Cause not confirmed" is a statement, not a cause.
  const byLabel = /^(cause|watch)\s*\d*$/i.exec(label.trim())
  if (byLabel) {
    const sev = byLabel[1].toLowerCase() as 'cause' | 'watch'
    return sev === 'cause' && NOT_CONFIRMED.test(text) ? null : sev
  }
  const m = /\((cause|watch)\)\.?\s*$/i.exec(text)
  return m ? (m[1].toLowerCase() as 'cause' | 'watch') : null
}

/** The insight's `c3s` is the laboratory C3S, by its own statement. */
export const triggerIsLab = (f: Pick<RcaFinding, 'source'>): boolean => f.source === 'lab'

function parseSource(v: unknown): TriggerSource | null {
  const s = asString(v)
  if (!s) return null
  if (/\blab/i.test(s)) return 'lab'
  if (/pred|model/i.test(s)) return 'predicted'
  return null
}

/**
 * The Bogue factor of CaO in C3S: free lime left in the clinker is lime that did not become C3S, so the
 * C3S the clinker would have at the reference free lime is C3S + 4.071 × (free lime − reference).
 */
export const BOGUE_CAO_FACTOR = 4.071

/** How far the insight's own lime level may sit from that form and still be taken as using it. */
const LIME_LEVEL_TOLERANCE = 0.06

function asBand(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const [lo, hi] = v.map(asNumber)
  return lo != null && hi != null && lo < hi ? [lo, hi] : null
}

/**
 * Targets plus the lime-level formula, read from the insight's own definition
 * ("lime level = C3S + 4.071 x (free lime - 1.5), …"). An insight that writes no definition is
 * taken as using the standard form, C3S + 4.071 × (free lime − target free lime), only when its
 * own output for this result confirms it: its lime level (`level`) is reproduced (it was on all 584
 * results of the one insight seen doing this, to 0.03), or, where `level` is not a lime level, the
 * zone the form gives is the insight's own `zone` (all 1,641 results of that insight after it was
 * regenerated on 2026-11-20; see iosense.md). Otherwise the zones cannot be drawn, and the result
 * has no targets.
 */
function parseTargets(rca: Record<string, unknown>): ClinkerTargets | null {
  const t = rca.targets
  if (!t || typeof t !== 'object') return null
  const raw = t as Record<string, unknown>
  const c3s = asNumber(raw.c3s)
  const freeLime = asNumber(raw.free_lime)
  const c3sBand = asBand(raw.c3s_band)
  const freeLimeBand = asBand(raw.free_lime_band)
  const def = asString(rca.lime_level_definition)
  const m = def
    ? /c3s\s*\+\s*(\d+(?:\.\d+)?)\s*[x×*]\s*\(\s*free lime\s*[-−]\s*(\d+(?:\.\d+)?)\s*\)/i.exec(def)
    : null
  if (c3s == null || freeLime == null || !c3sBand || !freeLimeBand) return null
  if (m) {
    return { c3s, c3sBand, freeLime, freeLimeBand, limeLevelK: Number(m[1]), limeLevelFreeLimeRef: Number(m[2]) }
  }
  const level = asNumber(rca.level)
  const eventC3s = asNumber(rca.c3s)
  const eventFl = asNumber(rca.fcao)
  if (
    level != null &&
    eventC3s != null &&
    eventFl != null &&
    Math.abs(eventC3s + BOGUE_CAO_FACTOR * (eventFl - freeLime) - level) <= LIME_LEVEL_TOLERANCE
  ) {
    return { c3s, c3sBand, freeLime, freeLimeBand, limeLevelK: BOGUE_CAO_FACTOR, limeLevelFreeLimeRef: freeLime }
  }
  const zone = asString(rca.zone)
  if (zone && eventC3s != null && eventFl != null) {
    const standard: ClinkerTargets = { c3s, c3sBand, freeLime, freeLimeBand, limeLevelK: BOGUE_CAO_FACTOR, limeLevelFreeLimeRef: freeLime }
    if (sameZone(classifyClinker(eventC3s, eventFl, standard), zone)) return standard
  }
  return null
}

/** "Under burnt", "under-burnt" and "UnderBurnt" name the same zone. */
const sameZone = (a: string, b: string) => a.toLowerCase().replace(/[\s_-]/g, '') === b.toLowerCase().replace(/[\s_-]/g, '')

const LEVELS: ReadonlySet<string> = new Set<RcaLevel>(['bad', 'warn', 'good', 'action', 'neutral'])

function asLevel(v: unknown): RcaLevel {
  return typeof v === 'string' && LEVELS.has(v) ? (v as RcaLevel) : 'neutral'
}

/** A card nests two levels (cause → sub-rows); deeper is cut so a cycle can never recurse for ever. */
const MAX_ROW_DEPTH = 4

/**
 * One row of a v17 card. A row with no label carries nothing to put on the left, so it is dropped
 * rather than rendered blank.
 */
function parseRow(raw: unknown, depth: number, seen: Set<object>): RcaRow | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  // The same object twice on one path is a cycle, not data.
  if (seen.has(raw)) return null
  const r = raw as Record<string, unknown>
  const label = asString(r.label)
  if (!label) return null
  seen.add(raw)
  const sub = depth < MAX_ROW_DEPTH && Array.isArray(r.sub)
    ? r.sub.flatMap((x) => {
        const row = parseRow(x, depth + 1, seen)
        return row ? [row] : []
      })
    : []
  seen.delete(raw)
  return {
    label,
    actual: asNumber(r.actual),
    target: asNumber(r.target),
    unit: typeof r.unit === 'string' ? r.unit : '',
    ref: asString(r.ref),
    deviation: asNumber(r.deviation),
    move: asNumber(r.move),
    level: asLevel(r.level),
    impactC3s: asNumber(r.impact_c3s),
    text: asString(r.text),
    sub,
    basis: asString(r.basis),
    band: asBand(r.band),
    monitorOnly: r.monitor_only === true,
    rank: asNumber(r.rank),
    events: asNumber(r.events),
    note: asString(r.note),
    eventKey: asString(r.event_key),
  }
}

/** A list of v17 rows; anything that is not a labelled row is left out. */
export function parseRowList(raw: unknown): RcaRow[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((x) => {
    const row = parseRow(x, 0, new Set())
    return row ? [row] : []
  })
}

function parseHandoff(raw: unknown): RcaHandoff | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const h = raw as Record<string, unknown>
  return { show: h.show === true, section: asString(h.section), label: asString(h.label) }
}

/**
 * `result.rca.rows`: the v17 sections. Null on the older results (the UI then reads their own
 * keys), and null when every section is empty and there is no hand-off: a set of empty panels
 * says nothing.
 */
export function parseRows(rca: Record<string, unknown>): RcaRows | null {
  const raw = rca.rows
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const rows: RcaRows = {
    quality: parseRowList(r.quality),
    shc: parseRowList(r.shc),
    causes: parseRowList(r.causes),
    watch: parseRowList(r.watch),
    recommendations: parseRowList(r.recommendations),
    events: parseRowList(r.events),
    handoff: parseHandoff(r.handoff),
  }
  const empty =
    rows.quality.length === 0 &&
    rows.shc.length === 0 &&
    rows.causes.length === 0 &&
    rows.watch.length === 0 &&
    rows.recommendations.length === 0 &&
    rows.events.length === 0
  return empty && rows.handoff == null ? null : rows
}

/** `result.rca.event`, when it states the run of samples the card covers (the other form only says how long it lasted). */
function parseWindow(rca: Record<string, unknown>): RcaEventWindow | null {
  const raw = rca.event
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const e = raw as Record<string, unknown>
  const win = {
    start: parsePlantTime(e.start),
    end: parsePlantTime(e.end),
    labs: asNumber(e.labs),
    hours: asNumber(e.hours),
  }
  return win.start == null && win.end == null && win.labs == null && win.hours == null ? null : win
}

/** The hand-off the older keys state (`shc_optimizer: true`, `shc_optimizer_section`, `shc_optimizer_label`). */
function legacyHandoff(rca: Record<string, unknown>): RcaHandoff | null {
  if (typeof rca.shc_optimizer !== 'boolean') return null
  return { show: rca.shc_optimizer, section: asString(rca.shc_optimizer_section), label: asString(rca.shc_optimizer_label) }
}

/** Rows found under a published key are read the way the card's own rows are. */
const toRows = (items: unknown[]): RcaRow[] | null => {
  const rows = parseRowList(items)
  return rows.length ? rows : null
}

/** The field a line names for its Recommendations panel, read from one result as published. */
export function readPublished(rca: Record<string, unknown>, key: string): PublishedField {
  const raw = readPath(rca, key)
  return { key, present: raw !== undefined, value: isEmptyValue(raw) ? null : classify(raw, toRows) }
}

const SHIFT_START = /^(shift_)?(start|from|window_start|start_time)$/i
const SHIFT_END = /^(shift_)?(end|to|window_end|end_time|batch_end)$/i
const SHIFT_TIME = /^(time|shift_time)$/i
const SHIFT_NAME = /^(shift|shift_id|shift_name|name)$/i
const SHIFT_RECOMMENDATIONS = /^(recommended_actions|recommendations?|actions?|do)$/i
const SHIFT_CAUSES = /^(root_causes?|causes?|why|drivers?)$/i
const SHIFT_SHC = /^shc_?optimi[sz](er|ation)$/i

/** The shift object the insight nests: `{ code, name, start, end, label }`. */
function readShift(out: ShiftSummary, value: Record<string, unknown>) {
  const code = value.code ?? value.id ?? value.name
  if (typeof code === 'string' || typeof code === 'number') out.name = String(code)
  if (typeof value.start === 'string') out.start = parsePlantTime(value.start)
  if (typeof value.end === 'string') out.end = parsePlantTime(value.end)
}

function parseShiftSummary(raw: RawResult, index: number): ShiftSummary {
  const rca = (raw?.result?.rca ?? {}) as Record<string, unknown>
  const out: ShiftSummary = {
    id: raw._id ?? `shift-${index}`,
    invocationTime: toEpochMs(raw.invocationTime),
    start: null,
    end: null,
    time: null,
    name: null,
    deviations: asNumber(rca.deviations),
    recommendations: [],
    causes: [],
    shcOptimizer: null,
    sections: [],
    lists: [],
    values: [],
    asOf: asString(raw.result?.as_of),
  }
  for (const [key, value] of Object.entries(rca)) {
    if (key === 'kind' || key === 'deviations') continue
    if (SHIFT_SHC.test(key)) {
      out.shcOptimizer = value === true || String(value).toLowerCase() === 'true'
      continue
    }
    if (SHIFT_NAME.test(key) && value && typeof value === 'object' && !Array.isArray(value)) {
      readShift(out, value as Record<string, unknown>)
      continue
    }
    if (SHIFT_RECOMMENDATIONS.test(key)) {
      // A list of sentences, or `{label: text}` as the events write them.
      out.recommendations.push(
        ...(Array.isArray(value) ? asStringArray(value) : parseItems(value).map((i) => (GENERIC_LABEL.test(i.label) ? i.text : `${i.label}: ${i.text}`))),
      )
      continue
    }
    if (SHIFT_CAUSES.test(key)) {
      out.causes.push(...(Array.isArray(value) ? asStringArray(value).map((text, i) => ({ label: `Cause ${i + 1}`, text })) : parseItems(value)))
      continue
    }
    if (typeof value === 'string' && SHIFT_START.test(key)) out.start = parsePlantTime(value)
    else if (typeof value === 'string' && SHIFT_END.test(key)) out.end = parsePlantTime(value)
    else if (typeof value === 'string' && SHIFT_TIME.test(key)) out.time = parsePlantTime(value)
    else if ((typeof value === 'string' || typeof value === 'number') && SHIFT_NAME.test(key)) out.name = String(value)
    else if (Array.isArray(value)) {
      const items = asStringArray(value)
      if (items.length) out.lists.push({ key, items })
    } else if (value && typeof value === 'object') {
      const items = parseItems(value)
      if (items.length) out.sections.push({ key, items })
    } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      if (String(value).trim()) out.values.push({ key, value: String(value) })
    }
  }
  return out
}

function parseFinding(raw: RawResult, index: number, publishedKey: string | null): RcaFinding | null {
  const rca = raw?.result?.rca
  if (!rca || typeof rca !== 'object') return null

  const direction = asString(rca.direction)
  const zone = asString(rca.zone)
  const c3s = asNumber(rca.c3s)
  // A finding with no value, direction or zone carries nothing renderable.
  if (c3s == null && !direction && !zone) return null
  const rows = parseRows(rca)

  return {
    id: raw._id ?? `rca-${index}`,
    eventTime: parsePlantTime(rca.time),
    eventTimeRaw: asString(rca.time),
    batchEnd: parsePlantTime(rca.batch_end),
    c3s,
    source: parseSource(rca.source),
    direction,
    zone,
    c3sGap: asNumber(rca.c3s_gap),
    primaryCause: asString(rca.primary_cause),
    rootCauses: parseItems(rca.root_cause).map((i) => ({ ...i, severity: severityOf(i.label, i.text) })),
    confirmedCause: typeof rca.confirmed_cause === 'boolean' ? rca.confirmed_cause : null,
    recommendations: parseItems(rca.recommendations),
    outcomes: parseItems(rca.outcome),
    why: asStringArray(rca.why),
    actions: asStringArray(rca.do),
    expected: asStringArray(rca.result),
    notes: asStringArray(rca.notes),
    asOf: asString(raw.result?.as_of),
    tags: asStringArray(raw.tags),
    invocationTime: toEpochMs(raw.invocationTime),
    freeLime: asNumber(rca.fcao),
    targets: parseTargets(rca),
    format: asString(rca.format),
    rows,
    window: parseWindow(rca),
    handoff: rows?.handoff ?? legacyHandoff(rca),
    published: publishedKey ? readPublished(rca, publishedKey) : null,
  }
}

/**
 * Fetch a page of RCA findings.
 *
 * `PUT /api/account/bruce/insightResult/fetch/paginated/:insightID`
 *
 * Unlike most routes this family forwards the real downstream HTTP status, so a 404
 * genuinely means the insight does not exist.
 */
export async function fetchRcaFindings(
  {
    page = 1,
    count = 50,
    insightId,
    publishedKey = null,
  }: {
    page?: number
    count?: number
    insightId: string
    /** The field of each result to keep as published (`LineConfig.recommendationKey`). */
    publishedKey?: string | null
  },
  signal?: AbortSignal,
): Promise<RcaPage> {
  const res = await api.put<PaginatedResponse>(
    `/api/account/bruce/insightResult/fetch/paginated/${encodeURIComponent(insightId)}`,
    { pagination: { page, count } },
    signal,
  )

  const rows = Array.isArray(res?.data) ? res.data : []
  const findings: RcaFinding[] = []
  let malformedCount = 0
  const shifts: ShiftSummary[] = []

  const events: Array<Record<string, unknown>> = []
  rows.forEach((row, i) => {
    if (isShiftResult(row)) {
      shifts.push(parseShiftSummary(row, i + (page - 1) * count))
      return
    }
    const parsed = parseFinding(row, i + (page - 1) * count, publishedKey)
    if (parsed) {
      findings.push(parsed)
      events.push(row.result!.rca as Record<string, unknown>)
    } else malformedCount++
  })

  // Newest event first.
  findings.sort((a, b) => (b.eventTime ?? 0) - (a.eventTime ?? 0))

  return {
    findings,
    totalCount: res?.totalCount ?? findings.length,
    totalPages: res?.pagination?.totalPages ?? 1,
    page: res?.pagination?.page ?? page,
    malformedCount,
    shiftCount: shifts.length,
    shifts,
    keys: keyPaths(events),
  }
}

/** The first record of each id, in order: the same result fetched twice is kept once. */
function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

/**
 * Every result the insight holds, fetched page by page.
 *
 * The insight has no server-side time filter (verified: start/end parameters are ignored),
 * so the dashboard loads the full set once and filters it to the selected window itself.
 * The set is a few hundred small records, so this is cheap.
 */
export async function fetchAllRcaFindings(
  signal: AbortSignal | undefined,
  insightId: string,
  /** The field of each result to keep as published (`LineConfig.recommendationKey`). */
  publishedKey: string | null = null,
): Promise<RcaPage> {
  const PAGE = 200
  const MAX_PAGES = 25 // safety stop: 5,000 results

  const first = await fetchRcaFindings({ page: 1, count: PAGE, insightId, publishedKey }, signal)
  const findings = [...first.findings]
  let malformedCount = first.malformedCount
  const shifts = [...first.shifts]

  const pages = Math.min(first.totalPages, MAX_PAGES)
  if (pages > 1) {
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, i) =>
        fetchRcaFindings({ page: i + 2, count: PAGE, insightId, publishedKey }, signal),
      ),
    )
    for (const r of rest) {
      findings.push(...r.findings)
      malformedCount += r.malformedCount
      shifts.push(...r.shifts)
    }
  }

  findings.sort((a, b) => (b.eventTime ?? 0) - (a.eventTime ?? 0))
  // The insight pages without an explicit order, so one result can come back on two pages. A
  // repeated result would show twice in every event list and, sharing its id with its twin, would
  // make the event picker mark two rows as the selected one. Keep the first of each id.
  const unique = dedupeById(findings)
  const uniqueShifts = dedupeById(shifts)
  return {
    findings: unique,
    totalCount: first.totalCount,
    totalPages: first.totalPages,
    page: 1,
    malformedCount,
    shiftCount: uniqueShifts.length,
    shifts: uniqueShifts,
    keys: first.keys,
  }
}
