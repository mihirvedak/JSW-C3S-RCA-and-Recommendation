/**
 * The Settings fields added on 2026-12-08: the recommendation key, the RCA sections, the
 * parameter groups and the predicted free lime role. Read safely from any stored document,
 * validated before a save, named in the change summary, and handed to the dashboard.
 */

import { describe, expect, it } from 'vitest'
import { ALL_ROLES, DEFAULT_RCA_SECTIONS, newLine, normalizeSettings } from '../lib/settings-defaults'
import { validateLine } from '../lib/draft-validation'
import { changedAreas } from '../lib/draft-diff'
import { ROLE_LABELS } from '../lib/line-readiness'
import { buildLine } from '../config/lineModel'
import type { LineConfig } from '../types/config'
import { MAX_GROUP_PARAMETERS, MAX_PARAMETER_GROUPS } from '../types/config'
import { JSW_CONFIG } from './lines'

const ref = (devID: string, sensorId: string) => ({ devID, sensorId })

/** A line with one laboratory and one process device, ready to validate. */
function line(over: Partial<LineConfig> = {}): LineConfig {
  return {
    ...newLine('Kiln', new Set()),
    devices: [
      { devID: 'LAB', kind: 'lab', label: 'Laboratory', groups: [], sensors: [{ id: 'D1', name: 'Free lime', unit: '%', group: 'clinker' }], unnamed: [] },
      {
        devID: 'RAW',
        kind: 'process',
        label: 'DCS',
        groups: [],
        sensors: Array.from({ length: 10 }, (_, i) => ({ id: `D${i}`, name: `Tag ${i}`, unit: null, group: 'kiln' })),
        unnamed: [],
      },
    ],
    ...over,
  }
}

const problems = (l: LineConfig) => validateLine(l, [l]).map((p) => `${p.tab}|${p.field}|${p.message}`)

describe('reading the new fields', () => {
  it('gives a new line and an old document the same defaults', () => {
    const fresh = newLine('Kiln 5', new Set())
    expect(fresh).toMatchObject({ recommendationKey: null, rcaSections: { quality: false, shc: false }, parameterGroups: [] })
    expect(normalizeSettings({ lines: [{ name: 'Kiln 5' }] }).lines[0]).toEqual(fresh)
    expect(DEFAULT_RCA_SECTIONS).toEqual({ quality: false, shc: false })
  })

  it('reads a key as the path it names', () => {
    const [l] = normalizeSettings({ lines: [{ name: 'K', recommendationKey: ' result.rca.brief . do ' }] }).lines
    expect(l.recommendationKey).toBe('brief.do')
    expect(normalizeSettings({ lines: [{ name: 'K', recommendationKey: '   ' }] }).lines[0].recommendationKey).toBeNull()
    expect(normalizeSettings({ lines: [{ name: 'K', recommendationKey: 42 }] }).lines[0].recommendationKey).toBeNull()
  })

  it('reads the RCA sections, keeping what it does not know', () => {
    const [l] = normalizeSettings({ lines: [{ name: 'K', rcaSections: { quality: true, shc: 'yes', later: 1 } }] }).lines
    expect(l.rcaSections).toEqual({ quality: true, shc: false, later: 1 })
    expect(normalizeSettings({ lines: [{ name: 'K', rcaSections: 'all' }] }).lines[0].rcaSections).toEqual({ quality: false, shc: false })
  })

  it('lists the predicted free lime role, optional, with its own name', () => {
    expect(ALL_ROLES).toContain('predictedFreeLime')
    expect(ALL_ROLES.indexOf('predictedFreeLime')).toBe(ALL_ROLES.indexOf('freeLime') + 1)
    expect(ROLE_LABELS.predictedFreeLime).toBe('Predicted free lime')
    const [l] = normalizeSettings({ lines: [{ name: 'K', roles: { predictedFreeLime: ref('LAB', 'D60') } }] }).lines
    expect(l.roles.predictedFreeLime).toEqual(ref('LAB', 'D60'))
  })
})

describe('validating the new fields', () => {
  it('passes a line with nothing set', () => {
    expect(problems(line())).toEqual([])
  })

  it('refuses a key that is not a path', () => {
    expect(problems(line({ recommendationKey: 'rows..x' }))).toEqual([
      'insight|recommendationKey|Enter the key as the insight names it, parts joined by dots (rows.recommendations), or choose Automatic.',
    ])
    expect(problems(line({ recommendationKey: 'result.rca.rows.recommendations' }))).toEqual([])
  })

  it('needs each group to have a name of its own and one to eight process parameters', () => {
    const groups = [
      { id: 'a', name: 'Kiln', sensors: [ref('RAW', 'D0')] },
      { id: 'b', name: 'kiln', sensors: [] },
      { id: 'c', name: '', sensors: Array.from({ length: MAX_GROUP_PARAMETERS + 1 }, (_, i) => ref('RAW', `D${i}`)) },
      { id: 'd', name: 'Mixed', sensors: [ref('LAB', 'D1'), ref('RAW', 'D99')] },
    ]
    expect(problems(line({ parameterGroups: groups }))).toEqual([
      'groups|parameterGroups.1.name|Another group is already called kiln.',
      'groups|parameterGroups.1.sensors|Add at least one process parameter to the group.',
      'groups|parameterGroups.2.name|Give the group a name.',
      'groups|parameterGroups.2.sensors|A group compares at most 8 parameters; remove 1.',
      'groups|parameterGroups.3.sensors|LAB · D1 is a laboratory sensor; groups compare process parameters.',
      'groups|parameterGroups.3.sensors|RAW · D99 is not listed on any device of this line. Remove it or add it under Devices.',
    ])
  })

  it('caps the number of groups', () => {
    const many = Array.from({ length: MAX_PARAMETER_GROUPS + 1 }, (_, i) => ({ id: `g${i}`, name: `G${i}`, sensors: [ref('RAW', 'D0')] }))
    expect(problems(line({ parameterGroups: many }))).toEqual([`groups|parameterGroups|A line keeps at most ${MAX_PARAMETER_GROUPS} groups; remove 1.`])
  })
})

describe('the change summary', () => {
  it('names the insight area for the key and sections, and its own area for the groups', () => {
    const before = line()
    expect(changedAreas(before, { ...before, recommendationKey: 'brief.do' })).toEqual(['insight'])
    expect(changedAreas(before, { ...before, rcaSections: { quality: true, shc: false } })).toEqual(['insight'])
    expect(changedAreas(before, { ...before, parameterGroups: [{ id: 'a', name: 'A', sensors: [] }] })).toEqual(['parameter groups'])
  })
})

describe('the line model', () => {
  it('hands the dashboard the key, the sections, the groups as sensor keys and the optional role', () => {
    const spec: LineConfig = {
      ...JSW_CONFIG,
      recommendationKey: 'rows.recommendations',
      rcaSections: { quality: true, shc: false },
      parameterGroups: [{ id: 'kiln', name: 'Kiln', sensors: [ref('RAW', 'D1'), ref('RAW', 'D2')] }],
    }
    const model = buildLine(spec, 'test')
    expect(model.recommendationKey).toBe('rows.recommendations')
    expect(model.rcaSections).toEqual({ quality: true, shc: false })
    expect(model.parameterGroups).toEqual([{ id: 'kiln', name: 'Kiln', keys: ['RAW:D1', 'RAW:D2'] }])
    expect(model.predictedFreeLime).toBeNull()
    const mapped = buildLine({ ...spec, roles: { ...spec.roles, predictedFreeLime: ref('JSW_C3S', 'D9') } }, 'test')
    expect(mapped.predictedFreeLime).toBe('JSW_C3S:D9')
  })
})
