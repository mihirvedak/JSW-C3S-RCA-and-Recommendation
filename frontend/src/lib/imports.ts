/**
 * Client files in through the UI: readers, previews and appliers for the three import cards.
 *
 *   - `c3s-line`: a whole line (devices, roles, insight, limits, everything). Adds a line or
 *     replaces one. The files under `clients/` at the repo root are of this kind.
 *   - `c3s-tag-map`: one device and its sensors (names, units, groups, quality). Merges into a
 *     line and never overwrites a value already set unless "Replace" is chosen.
 *   - `c3s-bin-limits`: the kiln-feed bin limit table. Replaces the line's table.
 *
 * Every reader returns `{ kind: 'empty' | 'invalid' | 'ok' }` and never throws; every applier is
 * pure and returns a new line, which goes into the Settings draft only.
 */

import type { BinLimitsSpec, DeviceSpec, LineConfig, SensorSpec } from '../types/config'
import { isRecord, normalizeLine, normalizeSettings } from './settings-defaults'
import { isListed } from './line-readiness'

export type ReadResult<T> = { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'ok'; value: T }

/** Files larger than this are refused before parsing. */
export const IMPORT_MAX_BYTES = 2_000_000

function readJson(text: string, format: string): ReadResult<Record<string, unknown>> {
  if (!text.trim()) return { kind: 'empty' }
  if (text.length > IMPORT_MAX_BYTES) return { kind: 'invalid', message: `The file is larger than ${IMPORT_MAX_BYTES / 1_000_000} MB.` }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    return { kind: 'invalid', message: `Not valid JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (!isRecord(raw)) return { kind: 'invalid', message: 'The file must hold one JSON object.' }
  if (raw.format !== format) {
    return { kind: 'invalid', message: `This is not a "${format}" file (its format is ${JSON.stringify(raw.format ?? null)}).` }
  }
  if (raw.version !== 1) return { kind: 'invalid', message: `Version ${JSON.stringify(raw.version ?? null)} of "${format}" is not supported; this app reads version 1.` }
  return { kind: 'ok', value: raw }
}

/* ------------------------------------------------------------------ *
 * c3s-line
 * ------------------------------------------------------------------ */

export function readLineFile(text: string): ReadResult<LineConfig> {
  const r = readJson(text, 'c3s-line')
  if (r.kind !== 'ok') return r
  if (!isRecord(r.value.line)) return { kind: 'invalid', message: 'The file has no "line" object.' }
  // Through the same normaliser as a stored document, so an import cannot bring in a shape the
  // stored settings could not hold.
  const [line] = normalizeSettings({ lines: [r.value.line] }).lines
  return { kind: 'ok', value: line }
}

/** The line file for a line, as the "Export" button writes it. */
export function writeLineFile(line: LineConfig): string {
  return JSON.stringify({ format: 'c3s-line', version: 1, line }, null, 2) + '\n'
}

/** A line imported next to `existing`: its id is made unique among them. */
export function importedLine(line: LineConfig, existing: readonly LineConfig[], replacing: string | null): LineConfig {
  const taken = new Set(existing.filter((l) => l.id !== replacing).map((l) => l.id))
  return normalizeLine({ ...line }, taken)
}

export interface LineImportSummary {
  devices: number
  sensors: number
  roles: number
  specLimits: number
  bins: number
  insight: string | null
}

export function summarizeLine(line: LineConfig): LineImportSummary {
  return {
    devices: line.devices.length,
    sensors: line.devices.reduce((n, d) => n + d.sensors.length + d.unnamed.length, 0),
    roles: Object.keys(line.roles).length,
    specLimits: line.specLimits.length,
    bins: line.binLimits?.bins.length ?? 0,
    insight: line.insight?.insightID ?? null,
  }
}

/* ------------------------------------------------------------------ *
 * c3s-tag-map
 * ------------------------------------------------------------------ */

export function readTagMapFile(text: string): ReadResult<DeviceSpec> {
  const r = readJson(text, 'c3s-tag-map')
  if (r.kind !== 'ok') return r
  const device = isRecord(r.value.device) ? r.value.device : {}
  const [line] = normalizeSettings({
    lines: [{ devices: [{ ...device, groups: r.value.groups, sensors: r.value.sensors, unnamed: r.value.unnamed }] }],
  }).lines
  const dev = line.devices[0]
  if (!dev) return { kind: 'invalid', message: 'The file names no device ("device.devID").' }
  if (dev.sensors.length + dev.unnamed.length === 0) return { kind: 'invalid', message: `The file lists no sensors for ${dev.devID}.` }
  return { kind: 'ok', value: dev }
}

/** The tag map for one device of a line, as the "Export" button writes it. */
export function writeTagMapFile(device: DeviceSpec): string {
  const { devID, kind, label, groups, sensors, unnamed } = device
  return JSON.stringify({ format: 'c3s-tag-map', version: 1, device: { devID, kind, label }, groups, sensors, unnamed }, null, 2) + '\n'
}

export interface TagMapSummary {
  devID: string
  newDevice: boolean
  /** Sensors the line does not list yet. */
  added: number
  /** Listed sensors with an empty field the file fills. */
  filled: number
  /** Listed sensors whose name, unit, group, meaning or grading differs from the file. */
  differing: number
  unchanged: number
  groupsAdded: number
}

const FIELDS = ['name', 'unit', 'group', 'meaning', 'quality'] as const

const emptyField = (v: unknown) => v == null || v === ''

export function summarizeTagMap(line: LineConfig, file: DeviceSpec): TagMapSummary {
  const cur = line.devices.find((d) => d.devID === file.devID)
  const out: TagMapSummary = { devID: file.devID, newDevice: !cur, added: 0, filled: 0, differing: 0, unchanged: 0, groupsAdded: 0 }
  if (!cur) {
    out.added = file.sensors.length + file.unnamed.length
    out.groupsAdded = file.groups.length
    return out
  }
  out.groupsAdded = file.groups.filter((g) => !cur.groups.some((c) => c.id === g.id)).length
  for (const s of file.sensors) {
    const have = cur.sensors.find((c) => c.id === s.id)
    if (!have) {
      out.added++
      continue
    }
    let fills = false
    let differs = false
    for (const f of FIELDS) {
      const a = have[f]
      const b = s[f]
      if (emptyField(b)) continue
      if (emptyField(a)) fills = true
      else if (a !== b) differs = true
    }
    if (differs) out.differing++
    else if (fills) out.filled++
    else out.unchanged++
  }
  for (const u of file.unnamed) if (!cur.sensors.some((c) => c.id === u.id) && !cur.unnamed.some((c) => c.id === u.id)) out.added++
  return out
}

/**
 * Merge a tag map into a line. New sensors and groups are added; for a sensor already listed, an
 * empty field is filled and a set one is kept, unless `replace` is true, in which case the file's
 * value wins wherever it has one. A tag the file names is no longer listed as unnamed.
 */
export function applyTagMap(line: LineConfig, file: DeviceSpec, replace: boolean): LineConfig {
  const cur = line.devices.find((d) => d.devID === file.devID)
  if (!cur) return { ...line, devices: [...line.devices, file] }

  const groups = [...cur.groups]
  for (const g of file.groups) {
    const i = groups.findIndex((c) => c.id === g.id)
    if (i < 0) groups.push(g)
    else if (replace) groups[i] = g
  }

  const sensors: SensorSpec[] = cur.sensors.map((have) => {
    const s = file.sensors.find((f) => f.id === have.id)
    if (!s) return have
    const next: SensorSpec = { ...have }
    for (const f of FIELDS) {
      const v = s[f]
      if (emptyField(v)) continue
      if (replace || emptyField(next[f])) (next as unknown as Record<string, unknown>)[f] = v
    }
    return next
  })
  for (const s of file.sensors) if (!sensors.some((c) => c.id === s.id)) sensors.push(s)

  const named = new Set(sensors.map((s) => s.id))
  const unnamed = cur.unnamed.filter((u) => !named.has(u.id))
  for (const u of file.unnamed) if (!named.has(u.id) && !unnamed.some((c) => c.id === u.id)) unnamed.push(u)

  const device: DeviceSpec = {
    ...cur,
    kind: replace ? file.kind : cur.kind,
    label: replace || !cur.label || cur.label === cur.devID ? file.label : cur.label,
    groups,
    sensors,
    unnamed,
  }
  return { ...line, devices: line.devices.map((d) => (d.devID === file.devID ? device : d)) }
}

/* ------------------------------------------------------------------ *
 * c3s-bin-limits
 * ------------------------------------------------------------------ */

export function readBinLimitsFile(text: string): ReadResult<BinLimitsSpec> {
  const r = readJson(text, 'c3s-bin-limits')
  if (r.kind !== 'ok') return r
  const [line] = normalizeSettings({ lines: [{ binLimits: r.value }] }).lines
  const spec = line.binLimits
  if (!spec || spec.bins.length === 0) return { kind: 'invalid', message: 'The file has no bins.' }
  if (spec.parameters.length === 0) return { kind: 'invalid', message: 'The file names no parameters ("parameters": [{ "name", "ref" }]).' }
  return { kind: 'ok', value: spec }
}

export function writeBinLimitsFile(spec: BinLimitsSpec): string {
  return JSON.stringify({ format: 'c3s-bin-limits', version: 1, ...spec }, null, 2) + '\n'
}

export interface BinLimitsSummary {
  bins: number
  parameters: number
  /** Parameters whose sensor no device of the line lists. */
  unlisted: string[]
  /** The line already has a table, which this one replaces. */
  replaces: { bins: number; parameters: number } | null
}

export function summarizeBinLimits(line: LineConfig, spec: BinLimitsSpec): BinLimitsSummary {
  return {
    bins: spec.bins.length,
    parameters: spec.parameters.length,
    unlisted: spec.parameters.filter((p) => !isListed(line, p.ref)).map((p) => p.name),
    replaces: line.binLimits ? { bins: line.binLimits.bins.length, parameters: line.binLimits.parameters.length } : null,
  }
}

export const applyBinLimits = (line: LineConfig, spec: BinLimitsSpec): LineConfig => ({ ...line, binLimits: spec })
