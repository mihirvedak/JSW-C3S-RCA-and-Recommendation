/**
 * Settings: the normaliser on empty, broken and old documents and on both clients' real files,
 * the save pipeline against a fake store, the three import cards, line readiness and the
 * insight aliases.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REFRESH_SECONDS,
  canonical,
  emptySettings,
  makeId,
  newLine,
  normalizeSettings,
} from '../lib/settings-defaults'
import { SettingsConflictError, SettingsNotStoredError, withChange, writeSettings } from '../services/settings/save-settings'
import type { SettingsStore } from '../services/settings/save-settings'
import type { AppSettings, LineConfig, StoredSettings } from '../types/config'
import { CHANGE_LOG_LIMIT } from '../types/config'
import {
  applyBinLimits,
  applyTagMap,
  readBinLimitsFile,
  readLineFile,
  readTagMapFile,
  summarizeBinLimits,
  summarizeTagMap,
  writeBinLimitsFile,
  writeLineFile,
  writeTagMapFile,
} from '../lib/imports'
import { isLineReady, lineProblems } from '../lib/line-readiness'
import { buildLine } from '../config/lineModel'
import { relevantParameters } from '../config/rcaParameters'
import type { RcaFinding } from '../services/rcaService'
import { ADANI_CONFIG, JSW_CONFIG } from './lines'

describe('normalizeSettings', () => {
  it.each([undefined, null, 42, 'text', [], {}])('reads %j as empty settings without throwing', (raw) => {
    expect(normalizeSettings(raw)).toEqual(emptySettings())
  })

  it('drops entries that are not objects and fills every field of a bare line', () => {
    const s = normalizeSettings({ lines: [null, 'x', { name: 'Kiln 5' }] })
    expect(s.lines).toHaveLength(1)
    expect(s.lines[0]).toEqual(newLine('Kiln 5', new Set()))
  })

  it('makes line ids unique slugs', () => {
    const s = normalizeSettings({ lines: [{ name: 'Kiln line' }, { name: 'Kiln line' }, { id: 'kiln-line', name: 'Other' }] })
    expect(s.lines.map((l) => l.id)).toEqual(['kiln-line', 'kiln-line-2', 'kiln-line-3'])
    expect(makeId('Kiln line', new Set(['kiln-line', 'kiln-line-2']))).toBe('kiln-line-3')
  })

  it('falls back from an unsafe refresh interval and an unknown opening range', () => {
    expect(normalizeSettings({ defaults: { refreshSeconds: 0, openingRange: '9y' } }).defaults).toEqual({
      refreshSeconds: DEFAULT_REFRESH_SECONDS,
      openingRange: '7d',
    })
    expect(normalizeSettings({ defaults: { refreshSeconds: 120 } }).defaults.refreshSeconds).toBe(120)
  })

  it('turns a number that is not one into NaN, so validation asks for it', () => {
    const [line] = normalizeSettings({ lines: [{ name: 'L', c3sRange: { min: 'abc', max: 80 }, specLimits: [{ role: 'freeLime', lsl: 'x', usl: null }] }] }).lines
    expect(line.c3sRange.min).toBeNaN()
    expect(line.specLimits[0].lsl).toBeNaN()
    expect(line.specLimits[0].usl).toBeNull()
  })

  it('keeps fields it does not know, at every level it owns', () => {
    const s = normalizeSettings({ future: 1, lines: [{ name: 'L', extra: 'kept' }], defaults: { theme: 'x' } }) as unknown as Record<string, unknown>
    expect(s.future).toBe(1)
    expect((s.lines as Array<Record<string, unknown>>)[0].extra).toBe('kept')
    expect((s.defaults as Record<string, unknown>).theme).toBe('x')
  })

  it('reads the older flat insight id and a `sensor` key as the current shape', () => {
    const [line] = normalizeSettings({ lines: [{ name: 'L', insightId: 'INS_old', roles: { kilnFeed: { devID: 'DEV', sensor: 'D1' } } }] }).lines
    expect(line.insight).toEqual({ insightID: 'INS_old' })
    expect(line.roles.kilnFeed).toEqual({ devID: 'DEV', sensorId: 'D1' })
  })

  it('drops unknown roles, refs without a sensor, and duplicate devices and sensors', () => {
    const [line] = normalizeSettings({
      lines: [
        {
          name: 'L',
          roles: { notARole: { devID: 'A', sensorId: 'D1' }, freeLime: { devID: 'A' } },
          hidden: [{ devID: 'A', sensorId: 'D1' }, { devID: 'A', sensorId: 'D1' }],
          devices: [
            { devID: 'A', sensors: [{ id: 'D1', name: 'One' }, { id: 'D1', name: 'Dup' }] },
            { devID: 'A' },
            { label: 'no id' },
          ],
        },
      ],
    }).lines
    expect(line.roles).toEqual({})
    expect(line.hidden).toHaveLength(1)
    expect(line.devices).toHaveLength(1)
    expect(line.devices[0].sensors.map((s) => s.name)).toEqual(['One'])
  })

  it('reads a bin table stored as the file’s own [lsl, usl, target, status] tuples', () => {
    const [line] = normalizeSettings({
      lines: [{ name: 'L', binLimits: { bins: [{ id: 'b', min: 1, max: 2 }], parameters: [{ name: 'P', ref: { devID: 'A', sensorId: 'D1' } }], table: { b: { P: [1, 2, 1.5, 'drop'] } } } }],
    }).lines
    expect(line.binLimits?.table.b.P).toEqual({ lsl: 1, usl: 2, target: 1.5, status: 'DROP' })
    expect(line.binLimits?.thresholds).toEqual({ good: 68, attention: 50 })
  })

  it('caps the change log', () => {
    const changeLog = Array.from({ length: 60 }, (_, i) => ({ at: `2026-11-${i}`, by: 'm', summary: `c${i}` }))
    expect(normalizeSettings({ changeLog }).changeLog).toHaveLength(CHANGE_LOG_LIMIT)
  })

  it('reads both clients’ files unchanged: a stored document round-trips through the normaliser', () => {
    const settings: AppSettings = { ...emptySettings(), lines: [JSW_CONFIG, ADANI_CONFIG] }
    const stored = JSON.parse(JSON.stringify(settings))
    expect(canonical(normalizeSettings(stored))).toBe(canonical(settings))
  })
})

describe('client files', () => {
  it('carry the two lines as they were configured in code', () => {
    expect(JSW_CONFIG).toMatchObject({ id: 'kiln-line', name: 'Kiln line', plant: 'JSW Cement', insight: { insightID: 'INS_c3snandyalrca' }, dataEnd: null })
    expect(ADANI_CONFIG).toMatchObject({ id: 'line-1', name: 'Line 1', plant: 'Adani Cement', insight: { insightID: 'INS_df1b3c1a11de' } })
    expect(Date.parse(ADANI_CONFIG.dataEnd!)).toBe(Date.parse('2026-08-28T03:00:00+05:30'))
    expect(ADANI_CONFIG.predictedC3SMax).toBe(50)
    expect(JSW_CONFIG.predictedC3SMax).toBe(80)
    expect(isLineReady(JSW_CONFIG)).toBe(true)
    expect(isLineReady(ADANI_CONFIG)).toBe(true)
    expect(lineProblems(JSW_CONFIG)).toEqual([])
    expect(lineProblems(ADANI_CONFIG)).toEqual([])
  })
})

/* ------------------------------------------------------------------ *
 * Save pipeline
 * ------------------------------------------------------------------ */

function fakeStore(initial: StoredSettings | null, opts: { dropWrites?: boolean } = {}) {
  let doc = initial
  let n = 0
  const writes: string[] = []
  const store: SettingsStore = {
    read: async () => (doc ? JSON.parse(JSON.stringify(doc)) : null),
    create: async (config) => {
      writes.push('create')
      if (!opts.dropWrites) doc = { _id: 'doc1', configType: 'C3S_RCA', config: JSON.parse(JSON.stringify(config)), updatedAt: `t${++n}` }
    },
    update: async (id, config) => {
      writes.push(`update ${id}`)
      if (!opts.dropWrites && doc) doc = { ...doc, config: JSON.parse(JSON.stringify(config)), updatedAt: `t${++n}` }
    },
  }
  return { store, writes, set: (d: StoredSettings | null) => (doc = d), get: () => doc }
}

const entry = (summary: string) => ({ at: '2026-11-20T08:00:00.000Z', by: 'master@x.com', summary })

describe('writeSettings', () => {
  const config = withChange({ ...emptySettings(), lines: [newLine('Kiln 1', new Set())] }, entry('Added Kiln 1'))

  it('creates the document on the first save and returns what is stored', async () => {
    const f = fakeStore(null)
    const stored = await writeSettings(f.store, null, config)
    expect(f.writes).toEqual(['create'])
    expect(stored._id).toBe('doc1')
    expect(normalizeSettings(stored.config).lines[0].name).toBe('Kiln 1')
  })

  it('updates the loaded document', async () => {
    const f = fakeStore({ _id: 'doc1', configType: 'C3S_RCA', config: emptySettings(), updatedAt: 't0' })
    const base = await f.store.read()
    await writeSettings(f.store, base, config)
    expect(f.writes).toEqual(['update doc1'])
  })

  it('refuses when the document changed since it was loaded', async () => {
    const f = fakeStore({ _id: 'doc1', configType: 'C3S_RCA', config: emptySettings(), updatedAt: 't0' })
    const base = await f.store.read()
    f.set({ ...base!, updatedAt: 't9' })
    await expect(writeSettings(f.store, base, config)).rejects.toBeInstanceOf(SettingsConflictError)
    expect(f.writes).toEqual([])
  })

  it('refuses when someone else changed it without touching updatedAt (newest change-log line differs)', async () => {
    const f = fakeStore({ _id: 'doc1', configType: 'C3S_RCA', config: emptySettings(), updatedAt: 't0' })
    const base = await f.store.read()
    f.set({ ...base!, config: withChange(emptySettings(), entry('Elsewhere')) })
    await expect(writeSettings(f.store, base, config)).rejects.toBeInstanceOf(SettingsConflictError)
  })

  it('refuses a first save when a document now exists', async () => {
    const f = fakeStore({ _id: 'doc1', configType: 'C3S_RCA', config: emptySettings() })
    await expect(writeSettings(f.store, null, config)).rejects.toBeInstanceOf(SettingsConflictError)
  })

  it('refuses when the read-back does not show what was sent', async () => {
    const f = fakeStore({ _id: 'doc1', configType: 'C3S_RCA', config: emptySettings(), updatedAt: 't0' }, { dropWrites: true })
    const base = await f.store.read()
    await expect(writeSettings(f.store, base, config)).rejects.toBeInstanceOf(SettingsNotStoredError)
  })

  it('adds change-log lines newest first, capped', () => {
    let s = emptySettings()
    for (let i = 0; i < 55; i++) s = withChange(s, entry(`c${i}`))
    expect(s.changeLog).toHaveLength(CHANGE_LOG_LIMIT)
    expect(s.changeLog[0].summary).toBe('c54')
  })
})

/* ------------------------------------------------------------------ *
 * Import cards
 * ------------------------------------------------------------------ */

describe('line files', () => {
  it('round-trip through export and import', () => {
    const read = readLineFile(writeLineFile(JSW_CONFIG))
    expect(read.kind).toBe('ok')
    if (read.kind === 'ok') expect(canonical(read.value)).toBe(canonical(JSW_CONFIG))
  })

  it.each([
    ['', 'empty'],
    ['{', 'invalid'],
    ['[]', 'invalid'],
    ['{"format":"other","version":1}', 'invalid'],
    ['{"format":"c3s-line","version":2,"line":{}}', 'invalid'],
    ['{"format":"c3s-line","version":1}', 'invalid'],
  ])('reads %j as %s', (text, kind) => {
    expect(readLineFile(text).kind).toBe(kind)
  })
})

describe('tag maps', () => {
  const lab = ADANI_CONFIG.devices.find((d) => d.devID === 'ADANI_LAB')!

  it('round-trip through export and import', () => {
    const read = readTagMapFile(writeTagMapFile(lab))
    expect(read.kind === 'ok' && canonical(read.value)).toBe(canonical(lab))
  })

  it('add a device the line does not have', () => {
    const empty = newLine('L', new Set())
    expect(summarizeTagMap(empty, lab)).toMatchObject({ newDevice: true, added: lab.sensors.length + lab.unnamed.length })
    expect(applyTagMap(empty, lab, false).devices).toEqual([lab])
  })

  it('never overwrite a name already set unless Replace is chosen, and fill empty ones', () => {
    const line: LineConfig = {
      ...newLine('L', new Set()),
      devices: [{ ...lab, sensors: [{ id: 'D0', name: 'My own name', unit: null, group: 'raw_mix' }], unnamed: [] }],
    }
    const s = summarizeTagMap(line, lab)
    expect(s).toMatchObject({ newDevice: false, differing: 1, added: lab.sensors.length - 1 + lab.unnamed.length })
    const kept = applyTagMap(line, lab, false).devices[0]
    expect(kept.sensors.find((x) => x.id === 'D0')).toMatchObject({ name: 'My own name', unit: lab.sensors.find((x) => x.id === 'D0')!.unit })
    expect(kept.sensors).toHaveLength(lab.sensors.length)
    const replaced = applyTagMap(line, lab, true).devices[0]
    expect(replaced.sensors.find((x) => x.id === 'D0')?.name).toBe(lab.sensors.find((x) => x.id === 'D0')!.name)
  })

  it('move a tag from unnamed to named when the file names it', () => {
    const line: LineConfig = { ...newLine('L', new Set()), devices: [{ ...lab, unnamed: [{ id: 'D52', group: 'model_output' }] }] }
    const file = { ...lab, sensors: [...lab.sensors, { id: 'D52', name: 'Model input', unit: '%', group: 'model_output' }], unnamed: [] }
    const out = applyTagMap(line, file, false).devices[0]
    expect(out.unnamed.map((u) => u.id)).not.toContain('D52')
    expect(out.sensors.find((x) => x.id === 'D52')?.name).toBe('Model input')
  })

  it('refuse a file with no device or no sensors', () => {
    expect(readTagMapFile('{"format":"c3s-tag-map","version":1,"sensors":[{"id":"D1"}]}').kind).toBe('invalid')
    expect(readTagMapFile('{"format":"c3s-tag-map","version":1,"device":{"devID":"X"}}').kind).toBe('invalid')
  })
})

describe('bin limit files', () => {
  const spec = ADANI_CONFIG.binLimits!

  it('round-trip through export and import', () => {
    const read = readBinLimitsFile(writeBinLimitsFile(spec))
    expect(read.kind === 'ok' && canonical(read.value)).toBe(canonical(spec))
  })

  it('say what they replace and which parameters name an unlisted sensor', () => {
    const empty = newLine('L', new Set())
    expect(summarizeBinLimits(empty, spec)).toMatchObject({ bins: spec.bins.length, replaces: null })
    expect(summarizeBinLimits(empty, spec).unlisted).toHaveLength(spec.parameters.length)
    expect(summarizeBinLimits(ADANI_CONFIG, spec)).toMatchObject({ unlisted: [], replaces: { bins: spec.bins.length } })
    expect(applyBinLimits(empty, spec).binLimits).toBe(spec)
  })
})

/* ------------------------------------------------------------------ *
 * Readiness and aliases
 * ------------------------------------------------------------------ */

describe('line readiness', () => {
  it('blocks a new line until it has an insight and the three required roles', () => {
    const line = newLine('L', new Set())
    expect(isLineReady(line)).toBe(false)
    expect(lineProblems(line).map((p) => p.tab)).toEqual(['insight', 'roles', 'roles', 'roles'])
  })

  it('warns, without blocking, about a role naming a sensor no device lists', () => {
    const line: LineConfig = { ...JSW_CONFIG, roles: { ...JSW_CONFIG.roles, kilnRpm: { devID: 'ABBKLN_A1', sensorId: 'D999' } } }
    expect(isLineReady(line)).toBe(true)
    expect(lineProblems(line)).toEqual([expect.objectContaining({ tab: 'roles', blocking: false })])
  })
})

describe('insight aliases', () => {
  const finding = (label: string): RcaFinding =>
    ({
      id: 'x',
      zone: null,
      primaryCause: null,
      rootCauses: [{ label, text: `${label} high (cause)`, severity: 'cause' }],
      recommendations: [],
    }) as unknown as RcaFinding

  it('maps a plant’s own wording to its role, before the general rules', () => {
    const plain = buildLine(JSW_CONFIG, 'test')
    expect(relevantParameters(finding('Main burner fuel'), plain).process).toEqual([])
    const aliased = buildLine({ ...JSW_CONFIG, insightAliases: { kilnCoal: ['Main burner fuel'] } }, 'test')
    expect(relevantParameters(finding('Main burner fuel'), aliased).process.map((p) => p.key)).toEqual(['ABBKLN_A1:D154'])
  })
})
