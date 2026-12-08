/**
 * What changed between the stored settings and the draft, in words: the Save bar's summary and the
 * change-log line ("Kiln line: roles, limits; Added Kiln 2; Display: refresh interval"), and the
 * New / Edited marks beside each line.
 */

import type { AppSettings, DisplayDefaults, LineConfig } from '../types/config'
import type { SettingsTab } from './line-readiness'
import { canonical } from './settings-defaults'

/** Which Settings section owns each field of a line, in the order the summary names them. */
export const AREA_FIELDS: ReadonlyArray<{ tab: SettingsTab; label: string; fields: ReadonlyArray<keyof LineConfig> }> = [
  { tab: 'general', label: 'general', fields: ['name', 'plant', 'dataEnd', 'shcOptimizerUrl', 'shifts', 'c3sRange', 'predictedC3SMax'] },
  { tab: 'devices', label: 'devices', fields: ['devices', 'hidden'] },
  { tab: 'roles', label: 'roles', fields: ['roles', 'insightAliases'] },
  { tab: 'insight', label: 'insight', fields: ['insight', 'recommendationKey', 'rcaSections'] },
  { tab: 'limits', label: 'limits', fields: ['specLimits', 'binLimits', 'kilnFilling', 'coolerFanFlows'] },
  { tab: 'trends', label: 'trends', fields: ['processTrends', 'labTrends', 'trendExcluded'] },
  { tab: 'groups', label: 'parameter groups', fields: ['parameterGroups'] },
]

const DEFAULT_LABELS: Readonly<Record<keyof DisplayDefaults, string>> = {
  refreshSeconds: 'refresh interval',
  openingRange: 'opening range',
}

export const SUMMARY_MAX = 240

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** The areas of a line that differ, in Settings order; 'other' for fields no section owns. */
export function changedAreas(saved: LineConfig, next: LineConfig): string[] {
  const out: string[] = []
  const owned = new Set<string>()
  for (const area of AREA_FIELDS) {
    for (const f of area.fields) owned.add(f)
    if (area.fields.some((f) => !same(saved[f], next[f]))) out.push(area.label)
  }
  const keys = new Set([...Object.keys(saved), ...Object.keys(next)])
  for (const k of keys) {
    if (k === 'id' || owned.has(k)) continue
    if (!same((saved as unknown as Record<string, unknown>)[k], (next as unknown as Record<string, unknown>)[k])) {
      out.push('other')
      break
    }
  }
  return out
}

const lineName = (l: LineConfig) => l.name.trim() || l.id

/** One line of plain language, at most SUMMARY_MAX characters; "No changes" when there are none. */
export function changeSummary(saved: AppSettings, next: AppSettings): string {
  const parts: string[] = []
  const before = new Map(saved.lines.map((l) => [l.id, l]))
  const after = new Set(next.lines.map((l) => l.id))

  for (const line of next.lines) {
    const old = before.get(line.id)
    if (!old) {
      parts.push(`Added ${lineName(line)}`)
      continue
    }
    const areas = changedAreas(old, line)
    const renamed = old.name.trim() !== line.name.trim()
    if (areas.length) parts.push(`${renamed ? `${lineName(old)} → ${line.name.trim() || 'no name'}` : lineName(line)}: ${areas.join(', ')}`)
  }
  for (const line of saved.lines) if (!after.has(line.id)) parts.push(`Deleted ${lineName(line)}`)

  const defaults = (Object.keys(DEFAULT_LABELS) as Array<keyof DisplayDefaults>).filter((k) => !same(saved.defaults[k], next.defaults[k]))
  if (defaults.length) parts.push(`Display: ${defaults.map((k) => DEFAULT_LABELS[k]).join(', ')}`)

  const text = parts.join('; ') || 'No changes'
  return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…` : text
}

export type LineDraftState = 'new' | 'edited' | 'unchanged'

export function lineDraftState(saved: AppSettings | null, next: LineConfig): LineDraftState {
  const old = saved?.lines.find((l) => l.id === next.id)
  if (!old) return 'new'
  return same(old, next) ? 'unchanged' : 'edited'
}

/** Everything but the change log, which only a save writes. */
const content = (s: AppSettings) => canonical({ ...s, changeLog: [] })

export const isSameContent = (a: AppSettings, b: AppSettings): boolean => content(a) === content(b)
