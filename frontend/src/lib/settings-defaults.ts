/**
 * Reading a stored Settings document safely, and the shapes new things start from.
 *
 * `normalizeSettings` is the single way into stored config. It is called once when Settings load
 * and again when a save is read back. Its contract:
 *   1. It never throws: a document can be older, hand-edited or broken, and every page reads it.
 *   2. Every field comes out with the right type. Wrong-typed lists become []; entries that are
 *      not objects are dropped; a number that is not one becomes NaN (shown as "—" and flagged
 *      by validation, so it is fixed before the next save).
 *   3. Unsafe values fall back: a refresh interval below the minimum would poll IOsense in a
 *      tight loop, so it takes the default.
 *   4. Ids are made unique, so two lines never share a link.
 *   5. Unknown fields are kept, so a newer app version's fields survive an older one's save.
 *   6. Old shapes are read as the new shape here; stored documents are never migrated in place.
 */

import type {
  AppSettings,
  BinLimitRow,
  BinLimitsSpec,
  ChangeLogEntry,
  DeviceKind,
  DeviceSpec,
  DisplayDefaults,
  GroupSpec,
  InsightSource,
  KilnFillingSpec,
  LimitStatus,
  LineConfig,
  OpeningRange,
  ParameterGroup,
  RcaSectionsSpec,
  Role,
  RoleMap,
  SensorRef,
  SensorSpec,
  SignalQuality,
  SpecLimitSpec,
  TphBin,
} from '../types/config'
import { CHANGE_LOG_LIMIT, CONFIG_VERSION, MAX_GROUP_NAME, MIN_REFRESH_SECONDS, OPENING_RANGES } from '../types/config'
import type { ShiftDef } from './shifts'
import { normalizeKeyPath } from './publishedValue'

/* ------------------------------------------------------------------ *
 * Reference values
 * ------------------------------------------------------------------ */

/** Every role, in the order Settings lists them. */
export const ALL_ROLES: readonly Role[] = [
  'predictedC3S',
  'actualC3S',
  'freeLime',
  'predictedFreeLime',
  'kilnFeed',
  'kilnCoal',
  'pcCoal',
  'lowNoxCoal',
  'solidAfr',
  'kilnRpm',
  'burningZoneTemp',
  'secondaryAirTemp',
  'tertiaryAirTemp',
  'kilnInletO2',
  'kilnInletTemp',
  'pcOutletTemp',
  'coolerGrateSpeed',
  'kilnFeedLsf',
  'kilnFeedSm',
  'kilnFeedAm',
  'rawMixLsf',
  'rawMixSm',
  'rawMixAm',
  'rawMealCaO',
  'rawMealSiO2',
  'rawMealAl2O3',
  'rawMealFe2O3',
  'rawMealLoi',
  'clinkerSO3',
  'coalAsh',
  'pcCoalAsh',
  'afrAsh',
  'coalNcv',
  'pcCoalNcv',
  'afrNcv',
]

const ROLE_SET: ReadonlySet<string> = new Set(ALL_ROLES)
export const isRole = (v: unknown): v is Role => typeof v === 'string' && ROLE_SET.has(v)

/** Reload interval for live ranges: one reload every 5 minutes, the prediction cadence's third. */
export const DEFAULT_REFRESH_SECONDS = 300
export const DEFAULT_OPENING_RANGE: OpeningRange = '7d'

/** C3S is a share of the clinker: below 0 % or above 80 % is a fault in the reading, not a value. */
export const DEFAULT_C3S_RANGE = { min: 0, max: 80 } as const
/** A new line puts no cap on predictions beyond the C3S range. */
export const DEFAULT_PREDICTED_C3S_MAX = 80

/** Reference kiln filling constants: Adani Line 1's formula as the plant supplied it (2026-10-28). */
export const REFERENCE_KILN_FILLING: KilnFillingSpec = {
  anchor: { percent: 22.56, feed: 448, rpm: 3.31 },
  norm: { lo: 14, hi: 16 },
  flagAbove: 18,
  speedTarget: 19,
  minRpm: 0.5,
}

/** Reference bin-status thresholds: Adani's golden-period table (mean ± 1 sd, so ~68 % inside). */
export const REFERENCE_BIN_THRESHOLDS = { good: 68, attention: 50 } as const

/**
 * A row-format RCA card's Quality and SHC sections are not shown as sections of their own unless a
 * line asks for them (the quality change is carried in the RCA panel's header instead), as the
 * plant asked of the app this layout was first built for (2026-12-03).
 */
export const DEFAULT_RCA_SECTIONS: Readonly<RcaSectionsSpec> = { quality: false, shc: false }

export function defaultDisplayDefaults(): DisplayDefaults {
  return { refreshSeconds: DEFAULT_REFRESH_SECONDS, openingRange: DEFAULT_OPENING_RANGE }
}

export function emptySettings(): AppSettings {
  return { version: CONFIG_VERSION, defaults: defaultDisplayDefaults(), lines: [], changeLog: [] }
}

/* ------------------------------------------------------------------ *
 * Ids
 * ------------------------------------------------------------------ */

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A slug from `name` that is not in `taken`: "kiln-line", then "kiln-line-2", "kiln-line-3"… */
export function makeId(name: string, taken: ReadonlySet<string>, fallback = 'line'): string {
  const base = slugify(name) || fallback
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`
    if (!taken.has(id)) return id
  }
}

/* ------------------------------------------------------------------ *
 * Factories
 * ------------------------------------------------------------------ */

/** A new line: valid and empty. Nothing is mapped; the dashboard says so until it is. */
export function newLine(name: string, taken: ReadonlySet<string>): LineConfig {
  return {
    id: makeId(name, taken),
    name,
    plant: '',
    insight: null,
    devices: [],
    roles: {},
    insightAliases: {},
    hidden: [],
    trendExcluded: [],
    processTrends: null,
    labTrends: null,
    coolerFanFlows: [],
    kilnFilling: null,
    specLimits: [],
    binLimits: null,
    shifts: null,
    c3sRange: { ...DEFAULT_C3S_RANGE },
    predictedC3SMax: DEFAULT_PREDICTED_C3S_MAX,
    dataEnd: null,
    shcOptimizerUrl: null,
    recommendationKey: null,
    rcaSections: { ...DEFAULT_RCA_SECTIONS },
    parameterGroups: [],
  }
}

export function newDevice(devID: string, kind: DeviceKind, label: string): DeviceSpec {
  return { devID, kind, label: label || devID, groups: [], sensors: [], unnamed: [] }
}

/* ------------------------------------------------------------------ *
 * Primitive readers
 * ------------------------------------------------------------------ */

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : fallback)

const textOrNull = (v: unknown): string | null => {
  const t = typeof v === 'string' ? v.trim() : ''
  return t ? t : null
}

/** A number, a numeric string, or NaN. */
function num(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim() !== '') return Number(v)
  return Number.NaN
}

/** Null stays null (an open limit); anything else must be a number. */
const numOrNull = (v: unknown): number | null => (v == null ? null : num(v))

function sensorRef(v: unknown): SensorRef | null {
  if (!isRecord(v)) return null
  const devID = text(v.devID)
  // Older hand-written documents may say `sensor`; the app writes `sensorId`.
  const sensorId = text(v.sensorId ?? v.sensor)
  return devID && sensorId ? { devID, sensorId } : null
}

function refList(v: unknown): SensorRef[] {
  const out: SensorRef[] = []
  const seen = new Set<string>()
  for (const item of list(v)) {
    const ref = sensorRef(item)
    if (!ref) continue
    const key = `${ref.devID}:${ref.sensorId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(ref)
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Parts of a line
 * ------------------------------------------------------------------ */

const QUALITIES: ReadonlySet<string> = new Set(['usable', 'flag', 'unreliable', 'drop'])
const STATUSES: ReadonlySet<string> = new Set(['USABLE', 'FLAG', 'DROP', 'UNRELIABLE'])

function normalizeDevice(raw: Record<string, unknown>): DeviceSpec | null {
  const devID = text(raw.devID)
  if (!devID) return null
  const kind: DeviceKind = raw.kind === 'process' ? 'process' : 'lab'

  const groups: GroupSpec[] = []
  const groupIds = new Set<string>()
  for (const g of list(raw.groups)) {
    if (!isRecord(g)) continue
    const id = text(g.id)
    if (!id || groupIds.has(id)) continue
    groupIds.add(id)
    groups.push({ ...g, id, label: text(g.label) || id })
  }

  const sensors: SensorSpec[] = []
  const sensorIds = new Set<string>()
  for (const s of list(raw.sensors)) {
    if (!isRecord(s)) continue
    const id = text(s.id)
    if (!id || sensorIds.has(id)) continue
    sensorIds.add(id)
    const meaning = textOrNull(s.meaning)
    const quality = typeof s.quality === 'string' && QUALITIES.has(s.quality.toLowerCase()) ? (s.quality.toLowerCase() as SignalQuality) : null
    const out: SensorSpec = { ...s, id, name: text(s.name), unit: textOrNull(s.unit), group: text(s.group) || 'other' }
    if (meaning) out.meaning = meaning
    else delete out.meaning
    if (quality) out.quality = quality
    else delete out.quality
    sensors.push(out)
  }

  const unnamed: Array<{ id: string; group: string }> = []
  for (const u of list(raw.unnamed)) {
    if (!isRecord(u)) continue
    const id = text(u.id)
    if (!id || sensorIds.has(id)) continue
    sensorIds.add(id)
    unnamed.push({ id, group: text(u.group) || 'other' })
  }

  return { ...raw, devID, kind, label: text(raw.label) || devID, groups, sensors, unnamed }
}

function normalizeRoles(v: unknown): RoleMap {
  const out: RoleMap = {}
  if (!isRecord(v)) return out
  for (const [role, ref] of Object.entries(v)) {
    if (!isRole(role)) continue
    const r = sensorRef(ref)
    if (r) out[role] = r
  }
  return out
}

/** Trimmed, without blanks, de-duplicated ignoring case. */
export function cleanNames(v: unknown): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list(v)) {
    const t = text(item)
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
  }
  return out
}

function normalizeAliases(v: unknown): Partial<Record<Role, string[]>> {
  const out: Partial<Record<Role, string[]>> = {}
  if (!isRecord(v)) return out
  for (const [role, names] of Object.entries(v)) {
    if (!isRole(role)) continue
    const clean = cleanNames(names)
    if (clean.length) out[role] = clean
  }
  return out
}

function normalizeInsight(v: unknown): InsightSource | null {
  if (typeof v === 'string') return textOrNull(v) ? { insightID: v.trim() } : null
  if (!isRecord(v)) return null
  const insightID = text(v.insightID)
  return insightID ? { ...v, insightID } : null
}

function normalizeKilnFilling(v: unknown): KilnFillingSpec | null {
  if (!isRecord(v)) return null
  const anchor = isRecord(v.anchor) ? v.anchor : {}
  const norm = isRecord(v.norm) ? v.norm : {}
  return {
    anchor: { percent: num(anchor.percent), feed: num(anchor.feed), rpm: num(anchor.rpm) },
    norm: { lo: num(norm.lo), hi: num(norm.hi) },
    flagAbove: num(v.flagAbove),
    speedTarget: num(v.speedTarget),
    minRpm: num(v.minRpm),
  }
}

function normalizeSpecLimits(v: unknown): SpecLimitSpec[] {
  const out: SpecLimitSpec[] = []
  for (const item of list(v)) {
    if (!isRecord(item)) continue
    const role = isRole(item.role) ? item.role : undefined
    const ref = role ? null : sensorRef(item.ref)
    if (!role && !ref) continue
    const row: SpecLimitSpec = { lsl: numOrNull(item.lsl), usl: numOrNull(item.usl), basis: textOrNull(item.basis) }
    if (role) row.role = role
    else if (ref) row.ref = ref
    out.push(row)
  }
  return out
}

function normalizeBinLimits(v: unknown): BinLimitsSpec | null {
  if (!isRecord(v)) return null
  const bins: TphBin[] = []
  const binIds = new Set<string>()
  for (const b of list(v.bins)) {
    if (!isRecord(b)) continue
    const id = text(b.id)
    if (!id || binIds.has(id)) continue
    binIds.add(id)
    bins.push({ id, min: num(b.min), max: num(b.max) })
  }
  const parameters: Array<{ name: string; ref: SensorRef }> = []
  const names = new Set<string>()
  for (const p of list(v.parameters)) {
    if (!isRecord(p)) continue
    const name = text(p.name)
    const ref = sensorRef(p.ref)
    if (!name || !ref || names.has(name)) continue
    names.add(name)
    parameters.push({ name, ref })
  }
  const table: Record<string, Record<string, BinLimitRow>> = {}
  if (isRecord(v.table)) {
    for (const [binId, rows] of Object.entries(v.table)) {
      if (!isRecord(rows)) continue
      const out: Record<string, BinLimitRow> = {}
      for (const [name, row] of Object.entries(rows)) {
        // A row may be stored as an object or as the file's own [lsl, usl, target, status] tuple.
        const r = Array.isArray(row) ? { lsl: row[0], usl: row[1], target: row[2], status: row[3] } : row
        if (!isRecord(r)) continue
        const status = typeof r.status === 'string' && STATUSES.has(r.status.toUpperCase()) ? (r.status.toUpperCase() as LimitStatus) : 'USABLE'
        out[name] = { lsl: num(r.lsl), usl: num(r.usl), target: num(r.target), status }
      }
      table[binId] = out
    }
  }
  const thresholds = isRecord(v.thresholds) ? v.thresholds : {}
  return {
    binRole: isRole(v.binRole) ? v.binRole : 'kilnFeed',
    bins,
    source: text(v.source),
    thresholds: {
      good: thresholds.good == null ? REFERENCE_BIN_THRESHOLDS.good : num(thresholds.good),
      attention: thresholds.attention == null ? REFERENCE_BIN_THRESHOLDS.attention : num(thresholds.attention),
    },
    parameters,
    table,
  }
}

/** A key into `result.rca` as typed ("result.rca.brief . do") read as the path it names ("brief.do"). */
function keyPathOrNull(v: unknown): string | null {
  const t = textOrNull(v)
  return t ? normalizeKeyPath(t) || null : null
}

/** Trimmed, single-spaced, at most MAX_GROUP_NAME characters. */
export function cleanGroupName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_GROUP_NAME)
}

/**
 * Parameter groups: entries that are not objects are dropped, ids are made unique and every
 * sensor is a (device, sensor) pair named once. A group with no name or no sensor is kept as it
 * is, so the master user sees it and fixes it (validation will not save it).
 */
function normalizeParameterGroups(v: unknown): ParameterGroup[] {
  const out: ParameterGroup[] = []
  const taken = new Set<string>()
  for (const g of list(v)) {
    if (!isRecord(g)) continue
    const name = cleanGroupName(text(g.name))
    const wanted = slugify(text(g.id))
    const id = wanted && !taken.has(wanted) ? wanted : makeId(wanted || name, taken, 'group')
    taken.add(id)
    out.push({ ...g, id, name, sensors: refList(g.sensors) })
  }
  return out
}

function normalizeRcaSections(v: unknown): RcaSectionsSpec {
  const raw = isRecord(v) ? v : {}
  return {
    ...raw,
    quality: typeof raw.quality === 'boolean' ? raw.quality : DEFAULT_RCA_SECTIONS.quality,
    shc: typeof raw.shc === 'boolean' ? raw.shc : DEFAULT_RCA_SECTIONS.shc,
  }
}

function normalizeShifts(v: unknown): ShiftDef[] | null {
  if (!Array.isArray(v)) return null
  const out: ShiftDef[] = []
  for (const s of v) {
    if (!isRecord(s)) continue
    out.push({ id: text(s.id), start: text(s.start), end: text(s.end) })
  }
  return out
}

function normalizeRange(v: unknown): { min: number; max: number } {
  if (!isRecord(v)) return { ...DEFAULT_C3S_RANGE }
  return { min: v.min == null ? DEFAULT_C3S_RANGE.min : num(v.min), max: v.max == null ? DEFAULT_C3S_RANGE.max : num(v.max) }
}

/** One line. `taken` holds the ids of the lines before it, and gets this one's. */
export function normalizeLine(raw: Record<string, unknown>, taken: Set<string>): LineConfig {
  const name = text(raw.name)
  const wanted = slugify(text(raw.id))
  const id = wanted && !taken.has(wanted) ? wanted : makeId(wanted || name, taken)
  taken.add(id)

  const devices: DeviceSpec[] = []
  const devIDs = new Set<string>()
  for (const d of list(raw.devices)) {
    if (!isRecord(d)) continue
    const dev = normalizeDevice(d)
    if (!dev || devIDs.has(dev.devID)) continue
    devIDs.add(dev.devID)
    devices.push(dev)
  }

  return {
    ...raw,
    id,
    name,
    plant: text(raw.plant),
    // Hand-written documents may carry the insight id flat, as the code-defined specs did.
    insight: normalizeInsight(raw.insight ?? raw.insightId),
    devices,
    roles: normalizeRoles(raw.roles),
    insightAliases: normalizeAliases(raw.insightAliases),
    hidden: refList(raw.hidden),
    trendExcluded: refList(raw.trendExcluded),
    processTrends: Array.isArray(raw.processTrends) ? refList(raw.processTrends) : null,
    labTrends: Array.isArray(raw.labTrends) ? refList(raw.labTrends) : null,
    coolerFanFlows: refList(raw.coolerFanFlows),
    kilnFilling: normalizeKilnFilling(raw.kilnFilling),
    specLimits: normalizeSpecLimits(raw.specLimits),
    binLimits: normalizeBinLimits(raw.binLimits),
    shifts: normalizeShifts(raw.shifts),
    c3sRange: normalizeRange(raw.c3sRange),
    predictedC3SMax: raw.predictedC3SMax == null ? DEFAULT_PREDICTED_C3S_MAX : num(raw.predictedC3SMax),
    dataEnd: textOrNull(raw.dataEnd),
    shcOptimizerUrl: textOrNull(raw.shcOptimizerUrl),
    recommendationKey: keyPathOrNull(raw.recommendationKey),
    rcaSections: normalizeRcaSections(raw.rcaSections),
    parameterGroups: normalizeParameterGroups(raw.parameterGroups),
  }
}

function normalizeDefaults(v: unknown): DisplayDefaults {
  const raw = isRecord(v) ? v : {}
  const refresh = num(raw.refreshSeconds)
  const range = OPENING_RANGES.find((r) => r === raw.openingRange)
  return {
    ...raw,
    // Below the minimum (or not a number) would reload in a tight loop: fall back.
    refreshSeconds: Number.isFinite(refresh) && refresh >= MIN_REFRESH_SECONDS ? Math.round(refresh) : DEFAULT_REFRESH_SECONDS,
    openingRange: range ?? DEFAULT_OPENING_RANGE,
  }
}

function normalizeChangeLog(v: unknown): ChangeLogEntry[] {
  const out: ChangeLogEntry[] = []
  for (const e of list(v)) {
    if (!isRecord(e)) continue
    const at = text(e.at)
    const summary = text(e.summary)
    if (!at || !summary) continue
    out.push({ at, by: text(e.by), summary })
  }
  return out.slice(0, CHANGE_LOG_LIMIT)
}

/** Any stored value in, a complete AppSettings out. Never throws. */
export function normalizeSettings(raw: unknown): AppSettings {
  const value = isRecord(raw) ? raw : {}
  const taken = new Set<string>()
  const lines: LineConfig[] = []
  for (const l of list(value.lines)) if (isRecord(l)) lines.push(normalizeLine(l, taken))
  return {
    ...value,
    version: CONFIG_VERSION,
    defaults: normalizeDefaults(value.defaults),
    lines,
    changeLog: normalizeChangeLog(value.changeLog),
  }
}

/** JSON with sorted keys: two documents that mean the same compare equal. */
export function canonical(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort)
    if (isRecord(v)) {
      const out: Record<string, unknown> = {}
      for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = sort(v[k])
      return out
    }
    // NaN does not survive JSON; mark it so a NaN sent and a null stored still differ.
    if (typeof v === 'number' && !Number.isFinite(v)) return `__${String(v)}__`
    return v
  }
  return JSON.stringify(sort(value))
}
