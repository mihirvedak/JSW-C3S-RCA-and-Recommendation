/**
 * Edits to the Settings draft, as pure functions: each takes the settings or a line and returns a
 * new one. The Settings page's sections never change the draft any other way, so every edit is
 * unit-tested here and the page only wires fields to these functions.
 */

import type {
  AppSettings,
  DeviceKind,
  DeviceSpec,
  DisplayDefaults,
  GroupSpec,
  KilnFillingSpec,
  LineConfig,
  Role,
  SensorRef,
  SensorSpec,
  SpecLimitSpec,
} from '../types/config'
import type { ShiftDef } from './shifts'
import { DEFAULT_C3S_RANGE, DEFAULT_PREDICTED_C3S_MAX, REFERENCE_KILN_FILLING, cleanNames, newDevice, newLine } from './settings-defaults'
import { importedLine } from './imports'
import { ROLE_LABELS, isListed } from './line-readiness'
import { parseDataEnd } from '../config/dataWindow'
import { epochToWallClock, wallClockToEpoch } from './time'

/* ------------------------------------------------------------------ *
 * Refs
 * ------------------------------------------------------------------ */

export const sameRef = (a: SensorRef, b: SensorRef): boolean => a.devID === b.devID && a.sensorId === b.sensorId

export const refText = (r: SensorRef): string => `${r.devID} · ${r.sensorId}`

/** A list with `ref` added at the end, unless it is already there. */
export function addRef(list: readonly SensorRef[], ref: SensorRef): SensorRef[] {
  return list.some((r) => sameRef(r, ref)) ? [...list] : [...list, { devID: ref.devID, sensorId: ref.sensorId }]
}

export function removeRef(list: readonly SensorRef[], ref: SensorRef): SensorRef[] {
  return list.filter((r) => !sameRef(r, ref))
}

/** The list with the item at `index` moved by `delta` places (clamped to the ends). */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = Math.max(0, Math.min(list.length - 1, index + delta))
  if (index < 0 || index >= list.length || to === index) return [...list]
  const out = [...list]
  const [item] = out.splice(index, 1)
  out.splice(to, 0, item)
  return out
}

/* ------------------------------------------------------------------ *
 * Settings: lines and display defaults
 * ------------------------------------------------------------------ */

const takenIds = (settings: AppSettings) => new Set(settings.lines.map((l) => l.id))

/** The line with the same id replaced by `line`. */
export function replaceLine(settings: AppSettings, line: LineConfig): AppSettings {
  return { ...settings, lines: settings.lines.map((l) => (l.id === line.id ? line : l)) }
}

export function updateLine(settings: AppSettings, id: string, edit: (line: LineConfig) => LineConfig): AppSettings {
  return { ...settings, lines: settings.lines.map((l) => (l.id === id ? edit(l) : l)) }
}

/** A new, empty line at the end, its id a unique slug of its name. */
export function addLine(settings: AppSettings, name: string, plant = ''): { settings: AppSettings; id: string } {
  const line = { ...newLine(name.trim(), takenIds(settings)), plant: plant.trim() }
  return { settings: { ...settings, lines: [...settings.lines, line] }, id: line.id }
}

/**
 * A line from a `c3s-line` file: added at the end, or in place of `replacingId`, keeping that
 * line's id so links to it still work.
 */
export function placeImportedLine(settings: AppSettings, line: LineConfig, replacingId: string | null): { settings: AppSettings; id: string } {
  const placed = importedLine(replacingId ? { ...line, id: replacingId } : line, settings.lines, replacingId)
  const lines = replacingId ? settings.lines.map((l) => (l.id === replacingId ? placed : l)) : [...settings.lines, placed]
  return { settings: { ...settings, lines }, id: placed.id }
}

export function removeLine(settings: AppSettings, id: string): AppSettings {
  return { ...settings, lines: settings.lines.filter((l) => l.id !== id) }
}

export function setDefaults(settings: AppSettings, patch: Partial<DisplayDefaults>): AppSettings {
  return { ...settings, defaults: { ...settings.defaults, ...patch } }
}

/** A name for a new line that no line has yet: "Kiln line", "Kiln line 2", … */
export function nextLineName(settings: AppSettings, base = 'Kiln line'): string {
  const names = new Set(settings.lines.map((l) => l.name.trim().toLowerCase()))
  if (!names.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

/* ------------------------------------------------------------------ *
 * A line's own fields
 * ------------------------------------------------------------------ */

export const patchLine = (line: LineConfig, patch: Partial<LineConfig>): LineConfig => ({ ...line, ...patch })

export function resetPlausibility(line: LineConfig): LineConfig {
  return { ...line, c3sRange: { ...DEFAULT_C3S_RANGE }, predictedC3SMax: DEFAULT_PREDICTED_C3S_MAX }
}

/* ------------------------------------------------------------------ *
 * The data cut-off, typed as wall-clock time in the viewer's zone
 * ------------------------------------------------------------------ */

/** "2026-08-28 03:00" in the viewer's zone for a stored cut-off; the stored text when it does not read. */
export function cutoffText(stored: string | null): string {
  if (!stored) return ''
  const ms = parseDataEnd(stored)
  return ms == null ? stored : epochToWallClock(ms).replace('T', ' ')
}

/** An ISO instant with the viewer's offset ("2026-08-28T03:00:00+05:30") for typed wall-clock text. */
export function cutoffValue(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  const ms = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(t) ? wallClockToEpoch(t) : null
  if (ms == null) return t // kept as typed: Save says it does not read as a date and time
  const offsetMin = -new Date(ms).getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMin)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${t.replace(' ', 'T')}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export const setShifts = (line: LineConfig, shifts: ShiftDef[] | null): LineConfig => ({ ...line, shifts })

export function updateShift(shifts: readonly ShiftDef[], index: number, patch: Partial<ShiftDef>): ShiftDef[] {
  return shifts.map((s, i) => (i === index ? { ...s, ...patch } : s))
}

/** Another shift row, named after the last letter used: A, B, C → D. */
export function addShift(shifts: readonly ShiftDef[]): ShiftDef[] {
  const used = new Set(shifts.map((s) => s.id))
  let id = ''
  for (let c = 65; c <= 90 && !id; c++) if (!used.has(String.fromCharCode(c))) id = String.fromCharCode(c)
  return [...shifts, { id, start: '', end: '' }]
}

/* ------------------------------------------------------------------ *
 * Roles and the insight's own names for them
 * ------------------------------------------------------------------ */

export function setRole(line: LineConfig, role: Role, ref: SensorRef | null): LineConfig {
  const roles = { ...line.roles }
  if (ref) roles[role] = { devID: ref.devID, sensorId: ref.sensorId }
  else delete roles[role]
  return { ...line, roles }
}

/** The role's extra insight names from comma-separated text, trimmed and de-duplicated. */
export function setAliases(line: LineConfig, role: Role, text: string): LineConfig {
  const names = cleanNames(text.split(','))
  const insightAliases = { ...line.insightAliases }
  if (names.length) insightAliases[role] = names
  else delete insightAliases[role]
  return { ...line, insightAliases }
}

/* ------------------------------------------------------------------ *
 * Devices and sensors
 * ------------------------------------------------------------------ */

/** A sensor picked from IOsense or from the line's own list. */
export interface PickedSensor {
  devID: string
  sensorId: string
  /** The best name known: the line's, else IOsense's; null when neither has one. */
  name: string | null
  unit: string | null
  /** For a device the line does not list yet. */
  deviceLabel?: string
  deviceKind?: DeviceKind
}

/**
 * The line with the picked sensor listed on its device: the device is added when the line does
 * not have it, and the sensor named from IOsense, or listed as unnamed when nothing names it.
 */
export function ensureListed(line: LineConfig, pick: PickedSensor): LineConfig {
  const ref = { devID: pick.devID, sensorId: pick.sensorId }
  if (isListed(line, ref)) return line
  const existing = line.devices.find((d) => d.devID === pick.devID)
  const device = existing ?? newDevice(pick.devID, pick.deviceKind ?? 'lab', pick.deviceLabel ?? pick.devID)
  const name = pick.name?.trim()
  const next: DeviceSpec = name
    ? { ...device, sensors: [...device.sensors, { id: pick.sensorId, name, unit: pick.unit ?? null, group: 'other' }] }
    : { ...device, unnamed: [...device.unnamed, { id: pick.sensorId, group: 'other' }] }
  return { ...line, devices: existing ? line.devices.map((d) => (d.devID === pick.devID ? next : d)) : [...line.devices, next] }
}

/** The role mapped to the picked sensor, which is listed first if it is not yet. */
export function pickSensorForRole(line: LineConfig, role: Role, pick: PickedSensor): LineConfig {
  return setRole(ensureListed(line, pick), role, pick)
}

export function addDevice(line: LineConfig, device: DeviceSpec): LineConfig {
  if (line.devices.some((d) => d.devID === device.devID)) return line
  return { ...line, devices: [...line.devices, device] }
}

export function updateDevice(line: LineConfig, devID: string, edit: (d: DeviceSpec) => DeviceSpec): LineConfig {
  return { ...line, devices: line.devices.map((d) => (d.devID === devID ? edit(d) : d)) }
}

export function removeDevice(line: LineConfig, devID: string): LineConfig {
  return {
    ...line,
    devices: line.devices.filter((d) => d.devID !== devID),
    // Hiding a sensor the line no longer lists means nothing; everything else that names the
    // device stays, so Settings can say what still points at it.
    hidden: line.hidden.filter((r) => r.devID !== devID),
  }
}

/** A sensor added or replaced on a device; a tag the device listed as unnamed becomes named. */
export function upsertSensor(device: DeviceSpec, sensor: SensorSpec): DeviceSpec {
  const has = device.sensors.some((s) => s.id === sensor.id)
  return {
    ...device,
    sensors: has ? device.sensors.map((s) => (s.id === sensor.id ? sensor : s)) : [...device.sensors, sensor],
    unnamed: device.unnamed.filter((u) => u.id !== sensor.id),
  }
}

export function removeSensor(device: DeviceSpec, sensorId: string): DeviceSpec {
  return { ...device, sensors: device.sensors.filter((s) => s.id !== sensorId), unnamed: device.unnamed.filter((u) => u.id !== sensorId) }
}

export function setGroups(device: DeviceSpec, groups: GroupSpec[]): DeviceSpec {
  return { ...device, groups }
}

/** A group id for a new group: "group-1", "group-2", … */
export function nextGroupId(device: DeviceSpec): string {
  const used = new Set(device.groups.map((g) => g.id))
  for (let n = 1; ; n++) if (!used.has(`group-${n}`)) return `group-${n}`
}

export function setHidden(line: LineConfig, ref: SensorRef, hidden: boolean): LineConfig {
  return { ...line, hidden: hidden ? addRef(line.hidden, ref) : removeRef(line.hidden, ref) }
}

/** Sensors IOsense names on a device, as the line would list them (named first, unnamed after). */
export function deviceFromIosense(
  devID: string,
  kind: DeviceKind,
  label: string,
  sensors: ReadonlyArray<{ sensorId: string; name: string | null; unit: string | null }>,
): DeviceSpec {
  const device = newDevice(devID, kind, label)
  for (const s of sensors) {
    if (s.name) device.sensors.push({ id: s.sensorId, name: s.name, unit: s.unit, group: 'other' })
    else device.unnamed.push({ id: s.sensorId, group: 'other' })
  }
  return device
}

/* ------------------------------------------------------------------ *
 * What points at a device or a sensor
 * ------------------------------------------------------------------ */

/** Plain-language list of what in the line names a sensor on `devID` (optionally one sensor). */
export function referencesTo(line: LineConfig, devID: string, sensorId?: string): string[] {
  const hit = (r: SensorRef) => r.devID === devID && (sensorId == null || r.sensorId === sensorId)
  const out: string[] = []
  for (const [role, ref] of Object.entries(line.roles) as Array<[Role, SensorRef | undefined]>) {
    if (ref && hit(ref)) out.push(`role: ${ROLE_LABELS[role]}`)
  }
  if (line.specLimits.some((s) => s.ref && hit(s.ref))) out.push('specification limits')
  if (line.binLimits?.parameters.some((p) => hit(p.ref))) out.push('bin limit table')
  if (line.coolerFanFlows.some(hit)) out.push('cooler fan flows')
  if (line.processTrends?.some(hit)) out.push('process trends')
  if (line.labTrends?.some(hit)) out.push('laboratory trends')
  if (line.trendExcluded.some(hit)) out.push('never-charted list')
  return out
}

/* ------------------------------------------------------------------ *
 * Limits
 * ------------------------------------------------------------------ */

export type LimitTarget = { role: Role } | { ref: SensorRef }

export function addSpecLimit(line: LineConfig, target: LimitTarget): LineConfig {
  const row: SpecLimitSpec = 'role' in target ? { role: target.role, lsl: null, usl: null, basis: null } : { ref: { ...target.ref }, lsl: null, usl: null, basis: null }
  return { ...line, specLimits: [...line.specLimits, row] }
}

export function updateSpecLimit(line: LineConfig, index: number, patch: Partial<Pick<SpecLimitSpec, 'lsl' | 'usl' | 'basis'>>): LineConfig {
  return { ...line, specLimits: line.specLimits.map((s, i) => (i === index ? { ...s, ...patch } : s)) }
}

export function removeSpecLimit(line: LineConfig, index: number): LineConfig {
  return { ...line, specLimits: line.specLimits.filter((_, i) => i !== index) }
}

export const setKilnFilling = (line: LineConfig, spec: KilnFillingSpec | null): LineConfig => ({ ...line, kilnFilling: spec })

export const referenceKilnFilling = (): KilnFillingSpec => ({
  anchor: { ...REFERENCE_KILN_FILLING.anchor },
  norm: { ...REFERENCE_KILN_FILLING.norm },
  flagAbove: REFERENCE_KILN_FILLING.flagAbove,
  speedTarget: REFERENCE_KILN_FILLING.speedTarget,
  minRpm: REFERENCE_KILN_FILLING.minRpm,
})

/* ------------------------------------------------------------------ *
 * Trends
 * ------------------------------------------------------------------ */

export type TrendList = 'processTrends' | 'labTrends'

/**
 * The roles a line charts when it has no list of its own — the same order LineModel uses
 * (`processTrendKeys`, `labTrendKeys`).
 */
export const DEFAULT_TREND_ROLES: Readonly<Record<TrendList, readonly Role[]>> = {
  processTrends: ['burningZoneTemp', 'secondaryAirTemp', 'tertiaryAirTemp', 'kilnInletO2', 'pcCoal', 'kilnCoal', 'kilnRpm'],
  labTrends: ['actualC3S', 'predictedC3S', 'freeLime', 'kilnFeedLsf', 'kilnFeedSm', 'kilnFeedAm', 'clinkerSO3', 'coalAsh', 'afrAsh'],
}

/** The sensors the defaults would chart now: the mapped roles of the list, in order. */
export function defaultTrendRefs(line: LineConfig, which: TrendList): SensorRef[] {
  const out: SensorRef[] = []
  for (const role of DEFAULT_TREND_ROLES[which]) {
    const ref = line.roles[role]
    if (ref && !out.some((r) => sameRef(r, ref))) out.push({ ...ref })
  }
  return out
}

export const setTrendList = (line: LineConfig, which: TrendList, refs: SensorRef[] | null): LineConfig => ({ ...line, [which]: refs })

/** Refs in a list that no device of the line lists any more. */
export function unlistedRefs(line: LineConfig, refs: readonly SensorRef[]): SensorRef[] {
  return refs.filter((r) => !isListed(line, r))
}
