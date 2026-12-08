/**
 * The Settings document: everything about a plant that the dashboard needs.
 *
 * One IOsense userConfig document per account (`configType` = CONFIG_TYPE) holds the account's
 * kiln lines. Nothing plant-specific lives in code: devices, sensor names, which sensor is the
 * predicted C3S, the RCA insight, limits, the data cut-off and the SHC Optimizer link are all
 * here, set by the account's master user on the Settings page. What is the same for every plant
 * (the role list below, how the insight is read, the Bogue factor) stays in code.
 *
 * Stored documents are read through `lib/settings-defaults.ts` (`normalizeSettings`), which never
 * throws and fills every field, so the runtime never has to guess at a missing one.
 */

import type { ShiftDef } from '../lib/shifts'

export const CONFIG_TYPE = 'C3S_RCA'
export const CONFIG_TITLE = 'C3S RCA and Recommendation - Settings'
export const CONFIG_DESCRIPTION =
  'Kiln lines, devices, sensor roles, RCA insight and limits for the C3S RCA and Recommendation app. Edit it in the app, not by hand.'
export const CONFIG_VERSION = 1

/* ------------------------------------------------------------------ *
 * Sensors and devices
 * ------------------------------------------------------------------ */

/** A sensor on a device. Always the pair: D-tag numbers repeat across devices. */
export interface SensorRef {
  devID: string
  sensorId: string
}

/**
 * How a device is read.
 *   - `lab`: sparse (a sample every quarter hour to once a day). A window is one request per
 *     week, never shortened.
 *   - `process`: dense (a reading a minute). Fetched in parallel day-sized chunks, thinned to
 *     5-minute buckets past a day, and capped at the newest 7 days of a longer range.
 */
export type DeviceKind = 'lab' | 'process'

/** The tag map's assessment of a process signal, when the plant supplied one. */
export type SignalQuality = 'usable' | 'flag' | 'unreliable' | 'drop'

export interface SensorSpec {
  id: string
  /** Supplied name. Never invented: a tag with no name goes in `DeviceSpec.unnamed`. */
  name: string
  unit: string | null
  /** Display group: a lab material category or a process equipment section (see `groups`). */
  group: string
  /** What the parameter is, when the tag map says ("silica", "free lime - under-burning indicator"). */
  meaning?: string
  quality?: SignalQuality
}

export interface GroupSpec {
  id: string
  label: string
}

export interface DeviceSpec {
  devID: string
  kind: DeviceKind
  /** Human name for the device as a data source ("Laboratory", "Kiln DCS"). */
  label: string
  /** Display groups in order. A sensor whose group is not listed goes under "Other". */
  groups: GroupSpec[]
  sensors: SensorSpec[]
  /**
   * Tags the model writes whose meaning is not known yet. They are listed by group and position
   * and marked "alias not set" until someone names them.
   */
  unnamed: Array<{ id: string; group: string }>
}

/* ------------------------------------------------------------------ *
 * Roles: the quantities the dashboard reasons about, the same for every plant
 * ------------------------------------------------------------------ */

/**
 * The quantities the dashboard reasons about, independent of which tag measures them. The
 * first three are required; the rest unlock the features that use them.
 */
export type Role =
  // C3S and its lab check — required.
  | 'predictedC3S'
  | 'actualC3S'
  | 'freeLime'
  // The model's free lime, charted against the laboratory free lime — optional.
  | 'predictedFreeLime'
  // Kiln operation (process device).
  | 'kilnFeed'
  | 'kilnCoal'
  | 'pcCoal'
  | 'lowNoxCoal'
  | 'solidAfr'
  | 'kilnRpm'
  | 'burningZoneTemp'
  | 'secondaryAirTemp'
  | 'tertiaryAirTemp'
  | 'kilnInletO2'
  | 'kilnInletTemp'
  | 'pcOutletTemp'
  | 'coolerGrateSpeed'
  // Laboratory chemistry.
  | 'kilnFeedLsf'
  | 'kilnFeedSm'
  | 'kilnFeedAm'
  | 'rawMixLsf'
  | 'rawMixSm'
  | 'rawMixAm'
  | 'rawMealCaO'
  | 'rawMealSiO2'
  | 'rawMealAl2O3'
  | 'rawMealFe2O3'
  | 'rawMealLoi'
  | 'clinkerSO3'
  // Fuel quality.
  | 'coalAsh'
  | 'pcCoalAsh'
  | 'afrAsh'
  | 'coalNcv'
  | 'pcCoalNcv'
  | 'afrNcv'

export const REQUIRED_ROLES: readonly Role[] = ['predictedC3S', 'actualC3S', 'freeLime']

export type RoleMap = Partial<Record<Role, SensorRef>>

/* ------------------------------------------------------------------ *
 * Limits and formulas the plant supplies
 * ------------------------------------------------------------------ */

/** The plant's kiln filling degree formula, anchored on a worked example it supplied. */
export interface KilnFillingSpec {
  /** filling % = anchor.percent × (feed / anchor.feed) × (anchor.rpm / rpm) */
  anchor: { percent: number; feed: number; rpm: number }
  /** Normal band, shaded on the chart. */
  norm: { lo: number; hi: number }
  /** Readings above this are flagged. */
  flagAbove: number
  /** The filling the "speed that brings it to" figure aims at. */
  speedTarget: number
  /** Below this kiln speed the kiln is stopped and the row is skipped. */
  minRpm: number
}

/** A fixed LSL / USL for one sensor, as the plant supplied it. Exactly one of `role` and `ref` is set. */
export interface SpecLimitSpec {
  role?: Role
  ref?: SensorRef
  lsl: number | null
  usl: number | null
  /** Where the limits come from, in the plant's words ("Plant: 43 ± 1.5", "History p5–p95"). */
  basis: string | null
}

export type LimitStatus = 'USABLE' | 'FLAG' | 'DROP' | 'UNRELIABLE'

export interface BinLimitRow {
  lsl: number
  usl: number
  target: number
  status: LimitStatus
}

export interface TphBin {
  id: string
  min: number
  max: number
}

/**
 * Process limits by kiln-feed bin: the plant's "golden period" table. Each parameter is judged
 * against the limits of the bin the kiln feed was in at the same instant.
 */
export interface BinLimitsSpec {
  /** The role the bins are cut on (normally `kilnFeed`). */
  binRole: Role
  bins: TphBin[]
  /** Where the table came from and how it was made, for the table's caption. */
  source: string
  /** Status at or above these shares of judged time in range. */
  thresholds: { good: number; attention: number }
  /** The rows reported, in order: the table's own parameter name and the sensor it is about. */
  parameters: Array<{ name: string; ref: SensorRef }>
  /** bin id → parameter name → limits. A parameter absent from a bin has no limit there. */
  table: Record<string, Record<string, BinLimitRow>>
}

/* ------------------------------------------------------------------ *
 * The document
 * ------------------------------------------------------------------ */

/** The RCA and recommendation insight (Bruce) a line reads. */
export interface InsightSource {
  insightID: string
}

/**
 * The optional sections of a row-format (v17) RCA card that the RCA panel shows as sections of
 * their own. The ranked causes and the watch rows are always shown, and the quality change is
 * always carried in the panel's header.
 */
export interface RcaSectionsSpec {
  /** C3S, free lime, lime level and the other quality rows. */
  quality: boolean
  /** Average SHC, TSR and the other heat-consumption rows. */
  shc: boolean
}

/** Most parameters a group compares at once; past this the chart stops being readable. */
export const MAX_GROUP_PARAMETERS = 8
/** Most groups a line keeps. */
export const MAX_PARAMETER_GROUPS = 30
/** Longest group name. */
export const MAX_GROUP_NAME = 40

/**
 * A named set of process parameters that are always compared together on Trend Analysis
 * ("Cooler fans", "Kiln burning"). Set up by the master user in Settings; the dashboard applies it.
 */
export interface ParameterGroup {
  /** Unique within the line; made from the name. */
  id: string
  name: string
  /** In pick order, at most MAX_GROUP_PARAMETERS. Each names a sensor of one of the line's process devices. */
  sensors: SensorRef[]
}

/** One kiln line: the entity an account has one or more of. */
export interface LineConfig {
  /** Slug made from the name, unique in the document; used in URLs (`?line=`). */
  id: string
  name: string
  /** Plant name, shown in the header beside the line name. */
  plant: string
  insight: InsightSource | null
  devices: DeviceSpec[]
  roles: RoleMap
  /**
   * Extra names the RCA insight uses for a role, on top of the wording rules in code
   * (`config/rcaParameters.ts`), e.g. kilnCoal: ["Main burner coal"]. Whole-word, any case.
   */
  insightAliases: Partial<Record<Role, string[]>>
  /** Sensors kept in the registry but never shown (e.g. a third derivation of C3S). */
  hidden: SensorRef[]
  /** Tags never charted on Trend Analysis even when an RCA names them. */
  trendExcluded: SensorRef[]
  /** Process tags Trend Analysis charts, in order. Null: the mapped kiln-operation roles. */
  processTrends: SensorRef[] | null
  /** Laboratory parameters Trend Analysis charts, in order. Null: the mapped lab roles. */
  labTrends: SensorRef[] | null
  /** Cooler fan flow tags, summed into one "cooler fan flow" trend. Fans graded "drop" are skipped. */
  coolerFanFlows: SensorRef[]
  kilnFilling: KilnFillingSpec | null
  specLimits: SpecLimitSpec[]
  binLimits: BinLimitsSpec | null
  /** Shift pattern. Null: A 06–14, B 14–22, C 22–06. */
  shifts: ShiftDef[] | null
  /** C3S readings (laboratory and predicted) outside this range (%) are treated as missing. */
  c3sRange: { min: number; max: number }
  /** Predicted C3S above this (%) is treated as missing, on top of `c3sRange`. */
  predictedC3SMax: number
  /** Latest moment loaded, as an ISO 8601 instant with its offset; null loads everything. */
  dataEnd: string | null
  /** The plant's SHC Optimizer, opened from a recommendation that calls for it; null shows no link. */
  shcOptimizerUrl: string | null
  /**
   * Which field of each insight result the Recommendations panel shows, exactly as the insight
   * published it: a dotted path into `result.rca` ("rows.recommendations", "brief.do",
   * "actions_detail"). Null: automatic (the row-format recommendations when a result has them,
   * else the recommendations read from its sentences).
   */
  recommendationKey: string | null
  /** The optional sections of a row-format RCA card the RCA panel shows. */
  rcaSections: RcaSectionsSpec
  /** Named sets of process parameters compared together on Trend Analysis, in order. */
  parameterGroups: ParameterGroup[]
}

/** Range presets the dashboard can open on. */
export const OPENING_RANGES = ['1h', '6h', '12h', '24h', '48h', '3d', '7d'] as const
export type OpeningRange = (typeof OPENING_RANGES)[number]

export interface DisplayDefaults {
  /** How often a live range reloads, in seconds (at least MIN_REFRESH_SECONDS). */
  refreshSeconds: number
  /** The preset the dashboard opens on. */
  openingRange: OpeningRange
}

export interface ChangeLogEntry {
  at: string
  by: string
  summary: string
}

export interface AppSettings {
  version: typeof CONFIG_VERSION
  defaults: DisplayDefaults
  lines: LineConfig[]
  /** Newest first, capped at CHANGE_LOG_LIMIT. */
  changeLog: ChangeLogEntry[]
}

/** The userConfig document as IOsense stores it. */
export interface StoredSettings {
  _id: string
  configType: string
  title?: string
  description?: string
  config: unknown
  updatedAt?: string
  createdAt?: string
}

export const MIN_REFRESH_SECONDS = 60
export const CHANGE_LOG_LIMIT = 50
