/**
 * The Settings editor's pure helpers: section ids from the address, how sensors and readings are
 * written, the sensor form's draft, and the data cut-off typed as wall-clock time.
 * Run in Asia/Kolkata (package.json pins TZ), so the viewer's offset is +05:30.
 */

import { describe, expect, it } from 'vitest'
import { cleanUnit, lineSensor, matchesWords, readingText, sectionFromTab, sensorDraft, sensorFromDraft, sensorText } from '../components/settings/helpers'
import { cutoffText, cutoffValue } from '../lib/settings-model'
import { parseDataEnd } from '../config/dataWindow'
import { ADANI_CONFIG, JSW_CONFIG } from './lines'

describe('sections in the address', () => {
  it('opens the section a tab names, an alias, or General', () => {
    expect(['roles', 'Display', 'appearance', 'changelog'].map(sectionFromTab)).toEqual(['roles', 'display', 'general', 'changelog'])
    expect(['mapping', 'golden-bins', 'bins', 'log', 'theme'].map(sectionFromTab)).toEqual(['roles', 'limits', 'limits', 'changelog', 'general'])
    expect([null, '', 'nope'].map(sectionFromTab)).toEqual(['general', 'general', 'general'])
  })
})

describe('sensors and readings', () => {
  it('names a sensor from the line, marks unnamed and unlisted ones', () => {
    expect(lineSensor(JSW_CONFIG, { devID: 'FLSCLINKER', sensorId: 'D18' })).toEqual({ name: 'Clinker C3S (XRD)', unit: '%', listed: true })
    expect(lineSensor(ADANI_CONFIG, { devID: 'ADANI_LAB', sensorId: 'D52' })).toEqual({ name: null, unit: null, listed: true })
    expect(lineSensor(JSW_CONFIG, { devID: 'NOPE', sensorId: 'D1' }).listed).toBe(false)
  })

  it('writes a sensor with its reading', () => {
    const at = Date.parse('2026-11-19T05:00:00Z')
    expect(sensorText(JSW_CONFIG, { devID: 'FLSCLINKER', sensorId: 'D18' }, { sensorId: 'D18', value: 48.04543, time: at })).toBe(
      'FLSCLINKER · D18 · Clinker C3S (XRD) — 48.05 % (19 Nov, 10:30)',
    )
    expect(sensorText(JSW_CONFIG, { devID: 'X', sensorId: 'D1' })).toBe('X · D1')
    expect(readingText({ sensorId: 'D1', value: null, time: null }, 't/h')).toBe('no data')
    expect(readingText({ sensorId: 'D1', value: 513.329, time: null }, 't/h')).toBe('513.3 t/h')
    expect(readingText(undefined, null)).toBeNull()
  })

  it('drops the units IOsense fills in when none was set', () => {
    expect(['.', '-', 'NA', ' ', null, ' t/h '].map(cleanUnit)).toEqual([null, null, null, null, null, 't/h'])
  })

  it('matches a sensor when every typed word appears', () => {
    expect(matchesWords('d63 kiln feed t/h preheater', 'kiln  t/h')).toBe(true)
    expect(matchesWords('d63 kiln feed t/h preheater', 'kiln coal')).toBe(false)
    expect(matchesWords('anything', '')).toBe(true)
  })
})

describe('the sensor form', () => {
  it('round-trips a sensor and leaves empty fields out', () => {
    const s = { id: 'D1', name: 'Kiln feed', unit: 't/h', group: 'kiln', meaning: 'rate', quality: 'usable' as const }
    expect(sensorFromDraft(sensorDraft(s))).toEqual(s)
    expect(sensorFromDraft({ ...sensorDraft({ id: 'D2', group: 'g' }), name: ' Ash ' })).toEqual({ id: 'D2', name: 'Ash', unit: null, group: 'g' })
  })
})

describe('the data cut-off', () => {
  it('stores typed wall-clock time as an instant with the viewer’s offset', () => {
    expect(cutoffValue('2026-08-28 03:00')).toBe('2026-08-28T03:00:00+05:30')
    expect(parseDataEnd(cutoffValue('2026-08-28 03:00'))).toBe(Date.parse('2026-08-28T03:00:00+05:30'))
    expect(cutoffValue('  ')).toBeNull()
    // Half typed: kept as typed, so Save can say it does not read.
    expect(cutoffValue('2026-08-28 03')).toBe('2026-08-28 03')
  })

  it('shows a stored cut-off in the viewer’s time', () => {
    expect(cutoffText('2026-08-28T03:00:00+05:30')).toBe('2026-08-28 03:00')
    expect(cutoffText('2026-08-27T21:30:00Z')).toBe('2026-08-28 03:00')
    expect(cutoffText(null)).toBe('')
    expect(cutoffText('garbage')).toBe('garbage')
  })
})
