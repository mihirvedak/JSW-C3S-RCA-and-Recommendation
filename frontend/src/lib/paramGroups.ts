/**
 * Parameter groups and the operator's current pick on Trend Analysis' Process Parameters.
 *
 * A group is a named set of process parameters always compared together ("Cooler fans", "Kiln
 * burning"). Groups belong to the line: the master user sets them up in Settings
 * (`LineConfig.parameterGroups`), every viewer applies them. The helpers below edit a line's list
 * without touching anything else, for the Settings page.
 *
 * The current pick and the chart mode are the viewer's own: kept in this browser's local storage,
 * one per line, so they survive a reload and another line keeps its own.
 *
 * Everything here is pure (storage is passed in), so it is tested without a browser. Every lookup
 * is by sensor key (`DEVICE:SENSOR`): tag numbers repeat across devices.
 */

import type { ParameterGroup, SensorRef } from '../types/config'
import { MAX_GROUP_NAME, MAX_GROUP_PARAMETERS } from '../types/config'
import { cleanGroupName, makeId } from './settings-defaults'

/** What the comparison is drawn as. */
export type CompareMode = 'overlay' | 'stacked'

export interface StoredPick {
  /** Sensor keys in pick order, at most MAX_GROUP_PARAMETERS. */
  keys: string[]
  mode: CompareMode
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

/** Where a line's pick is kept: per account and line (`LineModel.key`). */
export const pickStorageKey = (lineKey: string) => `c3s.processParams.pick.v1:${lineKey}`

/** Distinct keys in their first order, at most MAX_GROUP_PARAMETERS. */
export function cleanKeys(keys: readonly unknown[]): string[] {
  const out: string[] = []
  for (const k of keys) {
    if (typeof k === 'string' && k && !out.includes(k)) out.push(k)
    if (out.length === MAX_GROUP_PARAMETERS) break
  }
  return out
}

/** The same parameters, in any order. */
export function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k) => b.includes(k))
}

/** A stored pick, or null for anything missing or malformed: a corrupt entry never breaks the page. */
export function parsePick(raw: string | null): StoredPick | null {
  if (!raw) return null
  try {
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const { keys, mode } = data as Record<string, unknown>
    if (!Array.isArray(keys)) return null
    return { keys: cleanKeys(keys), mode: mode === 'stacked' ? 'stacked' : 'overlay' }
  } catch {
    return null
  }
}

/** The saved pick, or null when the viewer has never picked on this line (a default applies). */
export function loadPick(storage: StorageLike | null, lineKey: string): StoredPick | null {
  try {
    return parsePick(storage?.getItem(pickStorageKey(lineKey)) ?? null)
  } catch {
    return null
  }
}

export function savePick(storage: StorageLike | null, lineKey: string, pick: StoredPick): void {
  try {
    storage?.setItem(pickStorageKey(lineKey), JSON.stringify({ keys: cleanKeys(pick.keys), mode: pick.mode }))
  } catch {
    /* storage full or blocked: the pick still holds for this visit */
  }
}

/** The browser's local storage, or null where it is blocked. */
export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * The keys of a group that this line can compare (`known`: its process sensors), in the group's
 * order. A sensor the line no longer lists is left out rather than charted under a guessed name.
 */
export function applicableKeys(group: { keys: readonly string[] }, known: ReadonlySet<string>): string[] {
  return cleanKeys(group.keys.filter((k) => known.has(k)))
}

/* ------------------------------------------------------------------ *
 * Editing a line's groups (Settings)
 * ------------------------------------------------------------------ */

const sameRef = (a: SensorRef, b: SensorRef) => a.devID === b.devID && a.sensorId === b.sensorId

/** A new group at the end of the list, named `name` (or "Group n"), with no parameter yet. */
export function addGroup(groups: readonly ParameterGroup[], name = ''): ParameterGroup[] {
  const clean = cleanGroupName(name) || `Group ${groups.length + 1}`
  const id = makeId(clean, new Set(groups.map((g) => g.id)), 'group')
  return [...groups, { id, name: clean, sensors: [] }]
}

/** The group renamed; the name is cleaned (trimmed, single-spaced, capped) as it is typed. */
export function renameGroup(groups: readonly ParameterGroup[], id: string, name: string): ParameterGroup[] {
  // Trailing space is kept while typing ("Kiln "); reading the document back trims it.
  return groups.map((g) => (g.id === id ? { ...g, name: name.replace(/\s+/g, ' ').replace(/^\s+/, '').slice(0, MAX_GROUP_NAME) } : g))
}

/** The group with these parameters, each named once, in this order. */
export function setGroupSensors(groups: readonly ParameterGroup[], id: string, sensors: readonly SensorRef[]): ParameterGroup[] {
  const clean: SensorRef[] = []
  for (const s of sensors) if (!clean.some((c) => sameRef(c, s))) clean.push({ devID: s.devID, sensorId: s.sensorId })
  return groups.map((g) => (g.id === id ? { ...g, sensors: clean } : g))
}

export function removeGroup(groups: readonly ParameterGroup[], id: string): ParameterGroup[] {
  return groups.filter((g) => g.id !== id)
}

/** The group moved one place up (-1) or down (+1); unchanged at either end. */
export function moveGroup(groups: readonly ParameterGroup[], id: string, delta: -1 | 1): ParameterGroup[] {
  const i = groups.findIndex((g) => g.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= groups.length) return [...groups]
  const out = [...groups]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
