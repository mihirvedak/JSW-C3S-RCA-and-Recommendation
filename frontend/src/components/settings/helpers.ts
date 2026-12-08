/**
 * Pure helpers the Settings editor's components share: section ids and titles, the role groups,
 * how a sensor and its reading are written, the sensor form's draft, and saving a file.
 * Kept apart from the components so a component file exports components only.
 */

import type { ComponentType } from 'react'
import { ChartLine, Cpu, Gauge, History, Layers, Lightbulb, Link2, Monitor, SlidersHorizontal } from 'lucide-react'
import type { LineConfig, Role, SensorRef, SensorSpec, SignalQuality } from '../../types/config'
import type { SettingsTab } from '../../lib/line-readiness'
import type { LastReading } from '../../services/deviceDataService'
import { formatDateTime } from '../../lib/time'
import type { ComboOption } from './ui'

/* ------------------------------ sections ------------------------------ */

export type SectionId = SettingsTab

type Icon = ComponentType<{ size?: number | string }>

export const LINE_SECTIONS: ReadonlyArray<{ id: SectionId; title: string; icon: Icon }> = [
  { id: 'general', title: 'General', icon: SlidersHorizontal },
  { id: 'devices', title: 'Devices', icon: Cpu },
  { id: 'roles', title: 'Roles', icon: Link2 },
  { id: 'insight', title: 'Insight', icon: Lightbulb },
  { id: 'limits', title: 'Limits', icon: Gauge },
  { id: 'trends', title: 'Trends', icon: ChartLine },
  { id: 'groups', title: 'Parameter groups', icon: Layers },
]

export const ACCOUNT_SECTIONS: ReadonlyArray<{ id: SectionId; title: string; icon: Icon }> = [
  { id: 'display', title: 'Display', icon: Monitor },
  { id: 'changelog', title: 'Change log', icon: History },
]

export const ALL_SECTIONS = [...LINE_SECTIONS, ...ACCOUNT_SECTIONS]

/** The section a `?tab=` names; an alias or an unknown one opens General. */
export function sectionFromTab(tab: string | null): SectionId {
  const t = (tab ?? '').toLowerCase()
  const alias: Record<string, SectionId> = { mapping: 'roles', bins: 'limits', 'golden-bins': 'limits', log: 'changelog', 'parameter-groups': 'groups' }
  return ALL_SECTIONS.find((s) => s.id === t)?.id ?? alias[t] ?? 'general'
}


/* ------------------------------ roles ------------------------------ */

export const ROLE_GROUPS: ReadonlyArray<{ title: string; subtitle: string; roles: readonly Role[] }> = [
  { title: 'C3S and its laboratory check', subtitle: 'Needed before the dashboard shows the line.', roles: ['predictedC3S', 'actualC3S', 'freeLime'] },
  {
    title: 'Free lime prediction',
    subtitle: "Optional. The model's free lime, charted against the laboratory free lime. Until it is mapped, the free lime charts show the laboratory free lime alone and say so.",
    roles: ['predictedFreeLime'],
  },
  {
    title: 'Kiln operation',
    subtitle: 'Process readings: trends, kiln filling degree, bin compliance and the parameters an RCA names.',
    roles: ['kilnFeed', 'kilnCoal', 'pcCoal', 'lowNoxCoal', 'solidAfr', 'kilnRpm', 'burningZoneTemp', 'secondaryAirTemp', 'tertiaryAirTemp', 'kilnInletO2', 'kilnInletTemp', 'pcOutletTemp', 'coolerGrateSpeed'],
  },
  {
    title: 'Laboratory chemistry',
    subtitle: 'Kiln feed and raw mix moduli, the raw meal oxides and the clinker SO3.',
    roles: ['kilnFeedLsf', 'kilnFeedSm', 'kilnFeedAm', 'rawMixLsf', 'rawMixSm', 'rawMixAm', 'rawMealCaO', 'rawMealSiO2', 'rawMealAl2O3', 'rawMealFe2O3', 'rawMealLoi', 'clinkerSO3'],
  },
  { title: 'Fuel quality', subtitle: 'Ash and calorific value of each fuel.', roles: ['coalAsh', 'pcCoalAsh', 'afrAsh', 'coalNcv', 'pcCoalNcv', 'afrNcv'] },
]


/* ------------------------------ sensors and readings ------------------------------ */

/** Saves `text` as a file in the browser's downloads. */
export function downloadText(fileName: string, text: string): void {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  } catch {
    // A browser that refuses downloads leaves nothing to clean up.
  }
}

/** Units IOsense fills in when none was set. */
const JUNK_UNITS = new Set(['', '.', '-', 'na', 'n/a', 'none'])
export const cleanUnit = (u: string | null | undefined): string | null => (u && !JUNK_UNITS.has(u.trim().toLowerCase()) ? u.trim() : null)

/** "28.2 t/h (20 Nov, 10:05)", "no data", or null while unknown. */
export function readingText(r: LastReading | undefined, unit: string | null): string | null {
  if (!r) return null
  if (r.value == null) return 'no data'
  const v = Number.isInteger(r.value) ? String(r.value) : r.value.toFixed(Math.abs(r.value) >= 100 ? 1 : 2)
  return `${v}${unit ? ` ${unit}` : ''}${r.time ? ` (${formatDateTime(r.time)})` : ''}`
}

/** How the line names a sensor, if it lists it. */
export function lineSensor(line: LineConfig, ref: SensorRef): { name: string | null; unit: string | null; listed: boolean } {
  const d = line.devices.find((x) => x.devID === ref.devID)
  const s = d?.sensors.find((x) => x.id === ref.sensorId)
  if (s) return { name: s.name || null, unit: s.unit, listed: true }
  return { name: null, unit: null, listed: !!d?.unnamed.some((u) => u.id === ref.sensorId) }
}

/** "LAB01 · D18 · Clinker C3S — 48.05 % (19 Nov, 10:30)" */
export function sensorText(line: LineConfig, ref: SensorRef, live?: LastReading): string {
  const s = lineSensor(line, ref)
  const reading = readingText(live, s.unit)
  return `${ref.devID} · ${ref.sensorId}${s.name ? ` · ${s.name}` : ''}${reading ? ` — ${reading}` : ''}`
}

/** Every word typed must appear somewhere in the row. */
export function matchesWords(haystack: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return words.every((w) => haystack.includes(w))
}


/* ------------------------------ the sensor form ------------------------------ */

export interface SensorDraft {
  id: string
  name: string
  unit: string
  group: string
  meaning: string
  quality: SignalQuality | 'none'
}

export const sensorDraft = (s: SensorSpec | { id: string; group: string }): SensorDraft =>
  'name' in s
    ? { id: s.id, name: s.name, unit: s.unit ?? '', group: s.group, meaning: s.meaning ?? '', quality: s.quality ?? 'none' }
    : { id: s.id, name: '', unit: '', group: s.group, meaning: '', quality: 'none' }

export function sensorFromDraft(d: SensorDraft): SensorSpec {
  const out: SensorSpec = { id: d.id, name: d.name.trim(), unit: d.unit.trim() || null, group: d.group || 'other' }
  if (d.meaning.trim()) out.meaning = d.meaning.trim()
  if (d.quality !== 'none') out.quality = d.quality
  return out
}

/* ------------------------------ options ------------------------------ */

/** Every word typed must appear in the option's title or description. */
export function filterOptions(options: readonly ComboOption[], query: string): ComboOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...options]
  return options.filter((o) => {
    const hay = `${o.title} ${o.description ?? ''} ${o.value}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}
