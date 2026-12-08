/** The Settings editor's edit functions (`lib/settings-model.ts`). */

import { describe, expect, it } from 'vitest'
import {
  addDevice,
  addLine,
  addRef,
  addShift,
  addSpecLimit,
  defaultTrendRefs,
  deviceFromIosense,
  ensureListed,
  moveItem,
  nextGroupId,
  nextLineName,
  pickSensorForRole,
  placeImportedLine,
  referenceKilnFilling,
  referencesTo,
  removeDevice,
  removeLine,
  removeRef,
  removeSensor,
  removeSpecLimit,
  resetPlausibility,
  setAliases,
  setDefaults,
  setHidden,
  setRole,
  unlistedRefs,
  updateShift,
  updateSpecLimit,
  upsertSensor,
} from '../lib/settings-model'
import { emptySettings, newLine, REFERENCE_KILN_FILLING } from '../lib/settings-defaults'
import type { AppSettings, LineConfig } from '../types/config'
import { ADANI_CONFIG, JSW_CONFIG } from './lines'

const withLines = (...lines: LineConfig[]): AppSettings => ({ ...emptySettings(), lines })

describe('lines', () => {
  it('adds a line with a unique slug id and the next free name', () => {
    const s = withLines(JSW_CONFIG)
    expect(nextLineName(s)).toBe('Kiln line 2')
    const { settings, id } = addLine(s, ' Kiln line 2 ', ' Nandyal ')
    expect(id).toBe('kiln-line-2')
    expect(settings.lines.at(-1)).toMatchObject({ id: 'kiln-line-2', name: 'Kiln line 2', plant: 'Nandyal', insight: null })
    expect(s.lines).toHaveLength(1) // the input is untouched
  })

  it('places an imported line at the end, or in place of a line keeping its id', () => {
    const s = withLines(JSW_CONFIG)
    const added = placeImportedLine(s, ADANI_CONFIG, null)
    expect(added.settings.lines.map((l) => l.id)).toEqual(['kiln-line', 'line-1'])
    const replaced = placeImportedLine(s, ADANI_CONFIG, 'kiln-line')
    expect(replaced.id).toBe('kiln-line')
    expect(replaced.settings.lines).toHaveLength(1)
    expect(replaced.settings.lines[0]).toMatchObject({ id: 'kiln-line', name: 'Line 1', plant: 'Adani Cement' })
    // An imported line whose id clashes is given another one.
    const clash = placeImportedLine(s, { ...ADANI_CONFIG, id: 'kiln-line' }, null)
    expect(clash.id).toBe('kiln-line-2')
  })

  it('removes a line and sets display defaults', () => {
    const s = withLines(JSW_CONFIG, ADANI_CONFIG)
    expect(removeLine(s, 'kiln-line').lines.map((l) => l.id)).toEqual(['line-1'])
    expect(setDefaults(s, { refreshSeconds: 120 }).defaults).toEqual({ refreshSeconds: 120, openingRange: '7d' })
  })
})

describe('general', () => {
  it('resets the plausibility limits to the reference values', () => {
    const line = resetPlausibility({ ...ADANI_CONFIG, c3sRange: { min: 5, max: 60 }, predictedC3SMax: 50 })
    expect(line.c3sRange).toEqual({ min: 0, max: 80 })
    expect(line.predictedC3SMax).toBe(80)
  })

  it('adds and edits shifts', () => {
    const shifts = addShift([{ id: 'A', start: '06:00', end: '14:00' }])
    expect(shifts.at(-1)).toEqual({ id: 'B', start: '', end: '' })
    expect(updateShift(shifts, 1, { start: '14:00' })[1].start).toBe('14:00')
  })
})

describe('roles', () => {
  it('maps and clears a role', () => {
    const line = setRole(JSW_CONFIG, 'kilnRpm', { devID: 'ABBKLN_A1', sensorId: 'D154' })
    expect(line.roles.kilnRpm).toEqual({ devID: 'ABBKLN_A1', sensorId: 'D154' })
    expect(setRole(line, 'kilnRpm', null).roles.kilnRpm).toBeUndefined()
  })

  it('reads extra insight names from comma-separated text, trimmed and de-duplicated', () => {
    const line = setAliases(JSW_CONFIG, 'kilnCoal', ' Main burner coal, main burner coal ,, Burner fuel ')
    expect(line.insightAliases.kilnCoal).toEqual(['Main burner coal', 'Burner fuel'])
    expect(setAliases(line, 'kilnCoal', ' , ').insightAliases.kilnCoal).toBeUndefined()
  })

  it('lists a picked sensor before mapping it: a new device, a named sensor, or an unnamed tag', () => {
    const empty = newLine('L', new Set())
    const named = pickSensorForRole(empty, 'kilnFeed', { devID: 'DCS', sensorId: 'D1', name: 'Kiln feed', unit: 't/h', deviceLabel: 'Kiln DCS', deviceKind: 'process' })
    expect(named.devices).toEqual([
      { devID: 'DCS', kind: 'process', label: 'Kiln DCS', groups: [], sensors: [{ id: 'D1', name: 'Kiln feed', unit: 't/h', group: 'other' }], unnamed: [] },
    ])
    expect(named.roles.kilnFeed).toEqual({ devID: 'DCS', sensorId: 'D1' })
    const unnamed = ensureListed(named, { devID: 'DCS', sensorId: 'D2', name: null, unit: null })
    expect(unnamed.devices[0].unnamed).toEqual([{ id: 'D2', group: 'other' }])
    // Already listed: nothing changes.
    expect(ensureListed(JSW_CONFIG, { devID: 'JSW_C3S', sensorId: 'D7', name: 'x', unit: null })).toBe(JSW_CONFIG)
  })
})

describe('devices and sensors', () => {
  const dev = JSW_CONFIG.devices.find((d) => d.devID === 'JSW_C3S')!

  it('adds a device once, removes it with its hidden marks, and says what still names it', () => {
    expect(addDevice(JSW_CONFIG, dev)).toBe(JSW_CONFIG)
    const removed = removeDevice(JSW_CONFIG, 'JSW_C3S')
    expect(removed.devices.some((d) => d.devID === 'JSW_C3S')).toBe(false)
    expect(removed.hidden).toEqual([])
    expect(referencesTo(JSW_CONFIG, 'JSW_C3S')).toEqual(['role: Predicted C3S', 'laboratory trends'])
    expect(referencesTo(JSW_CONFIG, 'JSW_C3S', 'D0')).toEqual([])
  })

  it('names an unnamed tag, edits and removes sensors', () => {
    const adaniLab = ADANI_CONFIG.devices.find((d) => d.devID === 'ADANI_LAB')!
    const named = upsertSensor(adaniLab, { id: 'D52', name: 'Model input', unit: '%', group: 'model_output' })
    expect(named.unnamed.map((u) => u.id)).not.toContain('D52')
    expect(named.sensors.find((s) => s.id === 'D52')?.name).toBe('Model input')
    const renamed = upsertSensor(named, { id: 'D52', name: 'Renamed', unit: '%', group: 'model_output' })
    expect(renamed.sensors.filter((s) => s.id === 'D52')).toHaveLength(1)
    expect(removeSensor(renamed, 'D52').sensors.some((s) => s.id === 'D52')).toBe(false)
    expect(removeSensor(adaniLab, 'D53').unnamed.some((u) => u.id === 'D53')).toBe(false)
  })

  it('lists IOsense sensors as named or unnamed, never inventing a name', () => {
    const d = deviceFromIosense('X', 'lab', 'Lab', [
      { sensorId: 'D0', name: 'SiO2', unit: '%' },
      { sensorId: 'D1', name: null, unit: null },
    ])
    expect(d.sensors).toEqual([{ id: 'D0', name: 'SiO2', unit: '%', group: 'other' }])
    expect(d.unnamed).toEqual([{ id: 'D1', group: 'other' }])
    expect(nextGroupId({ ...d, groups: [{ id: 'group-1', label: 'G' }] })).toBe('group-2')
  })

  it('hides and shows a sensor', () => {
    const ref = { devID: 'JSW_C3S', sensorId: 'D0' }
    const hidden = setHidden(JSW_CONFIG, ref, true)
    expect(hidden.hidden).toContainEqual(ref)
    expect(setHidden(hidden, ref, false).hidden).not.toContainEqual(ref)
  })
})

describe('limits and trends', () => {
  it('adds, edits and removes specification limits', () => {
    let line = addSpecLimit(newLine('L', new Set()), { role: 'freeLime' })
    line = addSpecLimit(line, { ref: { devID: 'A', sensorId: 'D1' } })
    line = updateSpecLimit(line, 0, { usl: 1.5, basis: 'Plant' })
    expect(line.specLimits).toEqual([
      { role: 'freeLime', lsl: null, usl: 1.5, basis: 'Plant' },
      { ref: { devID: 'A', sensorId: 'D1' }, lsl: null, usl: null, basis: null },
    ])
    expect(removeSpecLimit(line, 0).specLimits).toHaveLength(1)
  })

  it('gives Adani Line 1’s kiln filling constants as the reference, as a copy', () => {
    const ref = referenceKilnFilling()
    expect(ref).toEqual(REFERENCE_KILN_FILLING)
    ref.anchor.feed = 1
    expect(REFERENCE_KILN_FILLING.anchor.feed).toBe(448)
  })

  it('seeds a custom trend list from the roles the defaults chart, and finds refs no device lists', () => {
    expect(defaultTrendRefs(ADANI_CONFIG, 'processTrends').map((r) => r.sensorId)).toEqual(['D0', 'D117', 'D122', 'D71', 'D75', 'D66', 'D73'])
    expect(defaultTrendRefs(JSW_CONFIG, 'processTrends').map((r) => r.sensorId)).toEqual(['D155', 'D154'])
    expect(unlistedRefs(JSW_CONFIG, [{ devID: 'JSW_C3S', sensorId: 'D7' }, { devID: 'GONE', sensorId: 'D1' }])).toEqual([{ devID: 'GONE', sensorId: 'D1' }])
  })

  it('adds, removes and moves refs in a list', () => {
    const a = { devID: 'A', sensorId: 'D1' }
    const b = { devID: 'A', sensorId: 'D2' }
    expect(addRef(addRef([], a), a)).toEqual([a])
    expect(removeRef([a, b], a)).toEqual([b])
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 2, 5)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([1, 3, 2])
  })
})
