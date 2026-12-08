/**
 * The checks Save runs on the whole draft. Each problem names its line, the Settings section that
 * fixes it and the field, so the page can jump there and the field can say what is wrong.
 *
 * Only values that are wrong block a save. A line that is half set up (no insight yet, a required
 * role still unmapped) saves: the dashboard says what is missing (`lib/line-readiness.ts`).
 */

import type { AppSettings, BinLimitsSpec, KilnFillingSpec, LineConfig, Role, SensorRef } from '../types/config'
import { MAX_GROUP_PARAMETERS, MAX_PARAMETER_GROUPS, MIN_REFRESH_SECONDS, OPENING_RANGES } from '../types/config'
import { isKeyPath, normalizeKeyPath } from './publishedValue'
import { parseDataEnd } from '../config/dataWindow'
import { ROLE_LABELS, isListed } from './line-readiness'
import type { SettingsTab } from './line-readiness'

export interface DraftProblem {
  /** The line it is on; null for the account-wide display settings. */
  lineId: string | null
  tab: SettingsTab
  /** The field, as the section names it ("name", "specLimits.2.lsl", "roles.kilnFeed"). */
  field: string
  message: string
}

const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n)

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export function isHttpUrl(text: string): boolean {
  try {
    const u = new URL(text)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

function checkKilnFilling(spec: KilnFillingSpec, add: (field: string, message: string) => void) {
  const fields: Array<[string, number, string]> = [
    ['kilnFilling.anchor.percent', spec.anchor.percent, 'Anchor filling'],
    ['kilnFilling.anchor.feed', spec.anchor.feed, 'Anchor kiln feed'],
    ['kilnFilling.anchor.rpm', spec.anchor.rpm, 'Anchor kiln speed'],
    ['kilnFilling.norm.lo', spec.norm.lo, 'Normal band from'],
    ['kilnFilling.norm.hi', spec.norm.hi, 'Normal band to'],
    ['kilnFilling.flagAbove', spec.flagAbove, 'Flag above'],
    ['kilnFilling.speedTarget', spec.speedTarget, 'Speed target'],
    ['kilnFilling.minRpm', spec.minRpm, 'Stopped below'],
  ]
  for (const [field, value, label] of fields) {
    if (!finite(value) || value <= 0) add(field, `${label} must be a number above 0.`)
  }
  if (finite(spec.norm.lo) && finite(spec.norm.hi) && spec.norm.lo >= spec.norm.hi) add('kilnFilling.norm.hi', 'The normal band must end above where it starts.')
}

function checkBinLimits(spec: BinLimitsSpec, add: (field: string, message: string) => void) {
  if (spec.bins.length === 0) add('binLimits', 'The bin table has no bins. Import it again or remove it.')
  for (const b of spec.bins) {
    if (!finite(b.min) || !finite(b.max) || b.min >= b.max) add('binLimits', `Bin ${b.id} must end above where it starts.`)
  }
  const sorted = [...spec.bins].filter((b) => finite(b.min) && finite(b.max)).sort((a, b) => a.min - b.min)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min < sorted[i - 1].max) add('binLimits', `Bins ${sorted[i - 1].id} and ${sorted[i].id} overlap.`)
  }
  const { good, attention } = spec.thresholds
  if (!finite(good) || !finite(attention) || good < 0 || good > 100 || attention < 0 || attention > 100 || attention > good) {
    add('binLimits', 'The status thresholds must be shares from 0 to 100, attention at or below good.')
  }
  for (const [binId, rows] of Object.entries(spec.table)) {
    for (const [name, row] of Object.entries(rows)) {
      if (!finite(row.lsl) || !finite(row.usl) || !finite(row.target) || row.lsl > row.usl) {
        add('binLimits', `${name} in bin ${binId} needs numbers with LSL at or below USL.`)
      }
    }
  }
}

export function validateLine(line: LineConfig, all: readonly LineConfig[]): DraftProblem[] {
  const out: DraftProblem[] = []
  const add = (tab: SettingsTab) => (field: string, message: string) => out.push({ lineId: line.id, tab, field, message })
  const general = add('general')

  // General
  const name = line.name.trim()
  if (!name) general('name', 'Give the line a name.')
  else if (all.some((l) => l.id !== line.id && l.name.trim().toLowerCase() === name.toLowerCase())) {
    general('name', `Another line is already called ${name}.`)
  }
  if (line.dataEnd != null && parseDataEnd(line.dataEnd) == null) general('dataEnd', 'Enter the cut-off as a date and time, or leave it empty.')
  if (line.shcOptimizerUrl != null && !isHttpUrl(line.shcOptimizerUrl)) general('shcOptimizerUrl', 'Enter a web address starting with https://.')
  if (line.shifts) {
    if (line.shifts.length === 0) general('shifts', 'Add a shift, or use the default pattern.')
    const ids = new Set<string>()
    line.shifts.forEach((s, i) => {
      if (!s.id.trim()) general(`shifts.${i}.id`, 'Name the shift.')
      else if (ids.has(s.id.trim().toLowerCase())) general(`shifts.${i}.id`, `Another shift is already called ${s.id}.`)
      ids.add(s.id.trim().toLowerCase())
      if (!HHMM.test(s.start)) general(`shifts.${i}.start`, 'Enter the start as HH:mm, such as 06:00.')
      if (!HHMM.test(s.end)) general(`shifts.${i}.end`, 'Enter the end as HH:mm, such as 14:00.')
    })
  }
  if (!finite(line.c3sRange.min)) general('c3sRange.min', 'Enter the lowest plausible C3S.')
  if (!finite(line.c3sRange.max)) general('c3sRange.max', 'Enter the highest plausible C3S.')
  if (finite(line.c3sRange.min) && finite(line.c3sRange.max) && line.c3sRange.min >= line.c3sRange.max) {
    general('c3sRange.max', 'The highest plausible C3S must be above the lowest.')
  }
  if (!finite(line.predictedC3SMax)) general('predictedC3SMax', 'Enter the prediction cap.')

  // Devices
  const devices = add('devices')
  const devIDs = new Set<string>()
  for (const d of line.devices) {
    if (devIDs.has(d.devID)) devices(`devices.${d.devID}`, `${d.devID} is listed twice.`)
    devIDs.add(d.devID)
    const groupIds = new Set<string>()
    for (const g of d.groups) {
      if (!g.id.trim() || groupIds.has(g.id)) devices(`devices.${d.devID}.groups`, `${d.devID}: every group needs its own id.`)
      if (!g.label.trim()) devices(`devices.${d.devID}.groups`, `${d.devID}: every group needs a name.`)
      groupIds.add(g.id)
    }
    const sensorIds = new Set<string>()
    for (const s of d.sensors) {
      if (sensorIds.has(s.id)) devices(`devices.${d.devID}.${s.id}`, `${d.devID} · ${s.id} is listed twice.`)
      sensorIds.add(s.id)
      if (!s.name.trim()) devices(`devices.${d.devID}.${s.id}`, `${d.devID} · ${s.id} has no name. Name it, or list it as unnamed.`)
    }
  }

  // Roles: a role must name a sensor the line lists, or its label and unit would be guessed.
  for (const [role, ref] of Object.entries(line.roles) as Array<[Role, SensorRef | undefined]>) {
    if (ref && !isListed(line, ref)) {
      out.push({
        lineId: line.id,
        tab: 'roles',
        field: `roles.${role}`,
        message: `${ROLE_LABELS[role]} names ${ref.devID} · ${ref.sensorId}, which no device on this line lists. Choose the sensor again or add it under Devices.`,
      })
    }
  }

  // Insight
  if (line.insight && !line.insight.insightID.trim()) out.push({ lineId: line.id, tab: 'insight', field: 'insight', message: 'Enter the insight ID, or clear the source.' })
  if (line.recommendationKey != null && !isKeyPath(normalizeKeyPath(line.recommendationKey))) {
    out.push({
      lineId: line.id,
      tab: 'insight',
      field: 'recommendationKey',
      message: 'Enter the key as the insight names it, parts joined by dots (rows.recommendations), or choose Automatic.',
    })
  }

  // Parameter groups: what Trend Analysis' comparison applies. Process sensors only, a few at a time.
  const groups = add('groups')
  if (line.parameterGroups.length > MAX_PARAMETER_GROUPS) {
    groups('parameterGroups', `A line keeps at most ${MAX_PARAMETER_GROUPS} groups; remove ${line.parameterGroups.length - MAX_PARAMETER_GROUPS}.`)
  }
  const groupNames = new Set<string>()
  line.parameterGroups.forEach((g, i) => {
    const gname = g.name.trim()
    if (!gname) groups(`parameterGroups.${i}.name`, 'Give the group a name.')
    else if (groupNames.has(gname.toLowerCase())) groups(`parameterGroups.${i}.name`, `Another group is already called ${gname}.`)
    groupNames.add(gname.toLowerCase())
    if (g.sensors.length === 0) groups(`parameterGroups.${i}.sensors`, 'Add at least one process parameter to the group.')
    if (g.sensors.length > MAX_GROUP_PARAMETERS) {
      groups(`parameterGroups.${i}.sensors`, `A group compares at most ${MAX_GROUP_PARAMETERS} parameters; remove ${g.sensors.length - MAX_GROUP_PARAMETERS}.`)
    }
    for (const ref of g.sensors) {
      const device = line.devices.find((d) => d.devID === ref.devID)
      if (!isListed(line, ref)) {
        groups(`parameterGroups.${i}.sensors`, `${ref.devID} · ${ref.sensorId} is not listed on any device of this line. Remove it or add it under Devices.`)
      } else if (device && device.kind !== 'process') {
        groups(`parameterGroups.${i}.sensors`, `${ref.devID} · ${ref.sensorId} is a laboratory sensor; groups compare process parameters.`)
      }
    }
  })

  // Limits
  const limits = add('limits')
  line.specLimits.forEach((s, i) => {
    if (s.lsl != null && !finite(s.lsl)) limits(`specLimits.${i}.lsl`, 'Enter a number, or leave LSL empty.')
    if (s.usl != null && !finite(s.usl)) limits(`specLimits.${i}.usl`, 'Enter a number, or leave USL empty.')
    if (s.lsl == null && s.usl == null) limits(`specLimits.${i}.lsl`, 'Give an LSL, a USL or both, or remove the row.')
    if (finite(s.lsl) && finite(s.usl) && s.lsl > s.usl) limits(`specLimits.${i}.usl`, 'USL must be at or above LSL.')
  })
  if (line.binLimits) checkBinLimits(line.binLimits, limits)
  if (line.kilnFilling) checkKilnFilling(line.kilnFilling, limits)

  return out
}

export function findDraftProblems(settings: AppSettings): DraftProblem[] {
  const out: DraftProblem[] = []
  const { refreshSeconds, openingRange } = settings.defaults
  if (!finite(refreshSeconds) || !Number.isInteger(refreshSeconds) || refreshSeconds < MIN_REFRESH_SECONDS) {
    out.push({ lineId: null, tab: 'display', field: 'refreshSeconds', message: `Enter a whole number of seconds, ${MIN_REFRESH_SECONDS} or more.` })
  }
  if (!OPENING_RANGES.includes(openingRange)) out.push({ lineId: null, tab: 'display', field: 'openingRange', message: 'Choose the range the dashboard opens on.' })
  for (const line of settings.lines) out.push(...validateLine(line, settings.lines))
  return out
}

/** The problems on one line (or the account, for null), by field, the first message each. */
export function problemsByField(problems: readonly DraftProblem[], lineId: string | null): Map<string, string> {
  const out = new Map<string, string>()
  for (const p of problems) if (p.lineId === lineId && !out.has(p.field)) out.set(p.field, p.message)
  return out
}

export const problemKey = (p: DraftProblem): string => `${p.lineId ?? ''}|${p.field}|${p.message}`
