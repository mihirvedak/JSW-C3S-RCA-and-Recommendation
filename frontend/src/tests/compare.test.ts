/**
 * Process Parameters: the comparison figures (lib/compare.ts) and the parameter groups and pick
 * (lib/paramGroups.ts). Everything is keyed by sensor key (`DEVICE:SENSOR`).
 */

import { describe, expect, it } from 'vitest'
import { COMPARE_PALETTE, MAX_COMPARED, compareCsv, correlationWord, pearson, seriesStats } from '../lib/compare'
import type { TimestampRow } from '../lib/series'
import {
  addGroup,
  applicableKeys,
  cleanKeys,
  loadPick,
  moveGroup,
  parsePick,
  pickStorageKey,
  removeGroup,
  renameGroup,
  sameSet,
  savePick,
  setGroupSensors,
} from '../lib/paramGroups'
import { normalizeSettings } from '../lib/settings-defaults'

const pts = (vals: Array<[number, number]>) => vals.map(([t, v]) => ({ t, v }))

describe('seriesStats', () => {
  it('gives min, max, mean, standard deviation (population), count and the newest reading', () => {
    const s = seriesStats(pts([[3, 4], [1, 2], [2, 6]]))!
    expect(s).toMatchObject({ n: 3, min: 2, max: 6, mean: 4 })
    expect(s.std).toBeCloseTo(Math.sqrt(8 / 3), 10)
    expect(s.latest).toEqual({ t: 3, v: 4 })
  })
  it('is null with no readings', () => {
    expect(seriesStats([])).toBeNull()
  })
})

describe('pearson', () => {
  it('is 1 for parameters that rise together, −1 for opposite ones', () => {
    const a = pts([[1, 1], [2, 2], [3, 3], [4, 5]])
    expect(pearson(a, pts([[1, 10], [2, 20], [3, 30], [4, 50]]))!.r).toBeCloseTo(1, 10)
    expect(pearson(a, pts([[1, -1], [2, -2], [3, -3], [4, -5]]))!.r).toBeCloseTo(-1, 10)
  })
  it('pairs only timestamps where both reported, and says how many', () => {
    const a = pts([[1, 1], [2, 2], [3, 3], [4, 4]])
    const b = pts([[1, 2], [3, 6], [4, 8], [9, 100]])
    expect(pearson(a, b)).toEqual({ r: expect.closeTo(1, 10), pairs: 3 })
  })
  it('gives nothing with fewer than three pairs', () => {
    expect(pearson(pts([[1, 1], [2, 2]]), pts([[1, 1], [2, 2]]))).toBeNull()
    // Four readings each, but only two shared timestamps: never interpolated into more pairs.
    expect(pearson(pts([[1, 1], [2, 2], [3, 3], [4, 4]]), pts([[1, 5], [2, 6], [5, 7], [6, 8]]))).toBeNull()
  })
  it('gives nothing for a flat parameter: r is undefined there, not 0', () => {
    expect(pearson(pts([[1, 1], [2, 2], [3, 3]]), pts([[1, 5], [2, 5], [3, 5]]))).toBeNull()
    expect(pearson(pts([[1, 7], [2, 7], [3, 7]]), pts([[1, 1], [2, 2], [3, 3]]))).toBeNull()
  })
  it('puts the number into words', () => {
    expect(correlationWord(0.85)).toBe('strong positive')
    expect(correlationWord(-0.5)).toBe('moderate negative')
    expect(correlationWord(0.25)).toBe('weak positive')
    expect(correlationWord(0.05)).toBe('no clear link')
  })
})

describe('compareCsv', () => {
  const rows: TimestampRow[] = [
    { t: 1, values: { 'RAW:D0': 1100, 'RAW:D1': 30 } },
    { t: 2, values: { 'RAW:D1': 31 } },
    { t: 3, values: { 'RAW:D9': 5 } }, // neither compared parameter: no line
    { t: 4, values: { 'RAW:D0': 1102.5, 'OTHER:D0': 1 } }, // the same tag number on another device is not this column
    { t: 9, values: { 'RAW:D0': 1 } }, // outside the window
  ]
  const csv = compareCsv(
    rows,
    [
      { key: 'RAW:D0', label: 'Burning Zone Temp', unit: '°C' },
      { key: 'RAW:D1', label: 'Kiln "Inlet", O2', unit: null },
    ],
    1,
    4,
    (t) => `T${t}`,
    'Time (Asia/Kolkata)',
  )
  it('writes a column per parameter and leaves a missing reading blank', () => {
    expect(csv.split('\n')).toEqual([
      'Time (Asia/Kolkata),Burning Zone Temp (°C),"Kiln ""Inlet"", O2"',
      'T1,1100,30',
      'T2,,31',
      'T4,1102.5,',
      '',
    ])
  })
})

describe('palette', () => {
  const channel = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    if (d === 0) return 0
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return (h * 60 + 360) % 360
  }

  it('has one colour per comparable parameter, all distinct', () => {
    expect(COMPARE_PALETTE).toHaveLength(MAX_COMPARED)
    expect(new Set(COMPARE_PALETTE).size).toBe(MAX_COMPARED)
  })

  it('keeps neighbours apart in both hue and lightness', () => {
    for (let i = 1; i < COMPARE_PALETTE.length; i++) {
      const a = COMPARE_PALETTE[i - 1]
      const b = COMPARE_PALETTE[i]
      const dh = Math.abs(hue(a) - hue(b))
      expect(Math.min(dh, 360 - dh), `${a} / ${b} hue`).toBeGreaterThanOrEqual(60)
      expect(contrast(luminance(a), luminance(b)), `${a} / ${b} lightness`).toBeGreaterThanOrEqual(1.5)
    }
  })

  it('stands out against the white plot', () => {
    for (const c of COMPARE_PALETTE) expect(contrast(luminance(c), 1), c).toBeGreaterThanOrEqual(3)
  })
})

describe('the pick', () => {
  const memory = () => {
    const mem = new Map<string, string>()
    return { mem, storage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } }
  }

  it('round-trips through storage, per line', () => {
    const { storage } = memory()
    expect(loadPick(storage, 'acct/kiln-1')).toBeNull()
    savePick(storage, 'acct/kiln-1', { keys: ['RAW:D0', 'RAW:D1'], mode: 'stacked' })
    expect(loadPick(storage, 'acct/kiln-1')).toEqual({ keys: ['RAW:D0', 'RAW:D1'], mode: 'stacked' })
    expect(loadPick(storage, 'acct/kiln-2')).toBeNull()
    expect(loadPick(null, 'acct/kiln-1')).toBeNull()
  })

  it('drops a malformed entry rather than throwing', () => {
    const { mem, storage } = memory()
    mem.set(pickStorageKey('acct/kiln-1'), '{not json')
    expect(loadPick(storage, 'acct/kiln-1')).toBeNull()
    expect(parsePick('"a string"')).toBeNull()
    expect(parsePick('{"keys": "RAW:D0"}')).toBeNull()
    expect(parsePick('{"keys": ["RAW:D0", 7, "", "RAW:D0"], "mode": "sideways"}')).toEqual({ keys: ['RAW:D0'], mode: 'overlay' })
  })

  it('survives storage that refuses to be used', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    }
    expect(loadPick(broken, 'acct/kiln-1')).toBeNull()
    expect(() => savePick(broken, 'acct/kiln-1', { keys: ['RAW:D0'], mode: 'overlay' })).not.toThrow()
  })

  it('keeps keys distinct, in first order, at most MAX_COMPARED', () => {
    const many = Array.from({ length: 12 }, (_, i) => `RAW:D${i}`)
    expect(cleanKeys([...many, 'RAW:D0'])).toEqual(many.slice(0, MAX_COMPARED))
    expect(cleanKeys(['RAW:D2', 'RAW:D1', 'RAW:D2'])).toEqual(['RAW:D2', 'RAW:D1'])
  })

  it('compares picks as sets', () => {
    expect(sameSet(['RAW:D1', 'RAW:D2'], ['RAW:D2', 'RAW:D1'])).toBe(true)
    expect(sameSet(['RAW:D1'], ['RAW:D1', 'RAW:D2'])).toBe(false)
  })
})

describe('parameter groups', () => {
  const ref = (devID: string, sensorId: string) => ({ devID, sensorId })

  it('adds a group with a unique id and a name to start from', () => {
    const one = addGroup([])
    expect(one).toEqual([{ id: 'group-1', name: 'Group 1', sensors: [] }])
    const two = addGroup(one, '  Kiln   burning ')
    expect(two[1]).toEqual({ id: 'kiln-burning', name: 'Kiln burning', sensors: [] })
    expect(addGroup(two, 'Kiln burning')[2].id).toBe('kiln-burning-2')
  })

  it('renames, sets parameters once each and in order, moves and removes', () => {
    let groups = addGroup(addGroup([], 'A'), 'B')
    groups = renameGroup(groups, 'a', '  Cooler   fans')
    expect(groups[0].name).toBe('Cooler fans')
    groups = setGroupSensors(groups, 'a', [ref('RAW', 'D12'), ref('RAW', 'D13'), ref('RAW', 'D12'), ref('LAB', 'D12')])
    // The same tag number on another device is another parameter.
    expect(groups[0].sensors).toEqual([ref('RAW', 'D12'), ref('RAW', 'D13'), ref('LAB', 'D12')])
    expect(moveGroup(groups, 'b', -1).map((g) => g.id)).toEqual(['b', 'a'])
    expect(moveGroup(groups, 'a', -1).map((g) => g.id)).toEqual(['a', 'b'])
    expect(removeGroup(groups, 'a').map((g) => g.id)).toEqual(['b'])
  })

  it('applies only the parameters the line still lists, in the group’s order', () => {
    const known = new Set(['RAW:D1', 'RAW:D3'])
    expect(applicableKeys({ keys: ['RAW:D3', 'RAW:D2', 'RAW:D1'] }, known)).toEqual(['RAW:D3', 'RAW:D1'])
  })

  it('reads stored groups without failing on broken entries', () => {
    const s = normalizeSettings({
      lines: [
        {
          name: 'Kiln',
          parameterGroups: [
            { id: 'kiln', name: '  Kiln  burning ', sensors: [ref('RAW', 'D0'), ref('RAW', 'D0'), { devID: 'RAW' }] },
            'junk',
            { id: 'kiln', name: 'Second', sensors: 'nope' },
            { name: '', sensors: [] },
          ],
        },
      ],
    })
    const groups = s.lines[0].parameterGroups
    // A repeated id is made unique the way line ids are: from the id it wanted.
    expect(groups.map((g) => g.id)).toEqual(['kiln', 'kiln-2', 'group'])
    expect(groups[0]).toMatchObject({ name: 'Kiln burning', sensors: [ref('RAW', 'D0')] })
    expect(groups[1].sensors).toEqual([])
    expect(groups[2].name).toBe('')
  })
})
