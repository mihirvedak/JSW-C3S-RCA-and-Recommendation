/**
 * Reading one field of an insight result exactly as published (lib/publishedValue.ts), and the
 * address the SHC Optimizer hand-off opens (lib/optimizerLink.ts).
 */

import { describe, expect, it } from 'vitest'
import { classify, isKeyPath, keyPaths, kindOf, normalizeKeyPath, readPath } from '../lib/publishedValue'
import { optimizerHref } from '../lib/optimizerLink'

const rows = (items: unknown[]) => items

describe('key paths', () => {
  it('accepts parts joined by dots and nothing else', () => {
    expect(isKeyPath('rows.recommendations')).toBe(true)
    expect(isKeyPath('actions_detail')).toBe(true)
    expect(isKeyPath('recommendations.Action 1')).toBe(true)
    expect(isKeyPath('')).toBe(false)
    expect(isKeyPath('rows.')).toBe(false)
    expect(isKeyPath('rows..recommendations')).toBe(false)
    expect(isKeyPath(' rows')).toBe(false)
  })

  it('reads a key as typed: spaces around dots and a leading result.rca dropped', () => {
    expect(normalizeKeyPath(' result.rca.brief . do ')).toBe('brief.do')
    expect(normalizeKeyPath('rca.rows.recommendations')).toBe('rows.recommendations')
    expect(normalizeKeyPath('do')).toBe('do')
    // An empty part in the middle stays, so validation can say so.
    expect(normalizeKeyPath('rows..x')).toBe('rows..x')
  })

  it('finds a value by its path, and nothing for a path that is not there', () => {
    const rca = { brief: { do: 'Reduce TSR' }, rows: { recommendations: [] }, 'a.b': 1 }
    expect(readPath(rca, 'brief.do')).toBe('Reduce TSR')
    expect(readPath(rca, 'rows.recommendations')).toEqual([])
    expect(readPath(rca, 'brief.what')).toBeUndefined()
    expect(readPath(rca, 'brief.do.more')).toBeUndefined()
    // A key with a dot in its own name is found too.
    expect(readPath(rca, 'a.b')).toBe(1)
  })
})

describe('classify', () => {
  it('shows a text as its text, line breaks and all', () => {
    expect(classify('What: …\nWhy: …', rows)).toEqual({ kind: 'text', text: 'What: …\nWhy: …' })
  })

  it('shows sentences as a list, labelled sentences as label and text, in the insight’s order', () => {
    expect(classify(['b', 'a'], rows)).toEqual({ kind: 'list', items: ['b', 'a'] })
    expect(classify({ Check: 'Next lab', Action: 'Reduce TSR' }, rows)).toEqual({
      kind: 'items',
      items: [
        { label: 'Check', text: 'Next lab' },
        { label: 'Action', text: 'Reduce TSR' },
      ],
    })
  })

  it('hands rows to the row reader', () => {
    const value = [{ label: 'TSR', actual: 8, target: 11 }]
    expect(classify(value, rows)).toEqual({ kind: 'rows', rows: value })
    // A reader that cannot read them leaves the published data as it is.
    expect(classify(value, () => null)).toEqual({ kind: 'json', text: JSON.stringify(value, null, 2) })
  })

  it('shows any other object field by field', () => {
    expect(classify({ show: true, section: 'increase_tsr', label: null }, rows)).toEqual({
      kind: 'fields',
      fields: [
        { label: 'show', value: { kind: 'value', text: 'yes' } },
        { label: 'section', value: { kind: 'text', text: 'increase_tsr' } },
      ],
    })
  })

  it('holds nothing for empty values', () => {
    for (const v of [null, undefined, '', '  ', [], {}]) expect(classify(v, rows)).toBeNull()
    expect(kindOf([])).toBe('empty')
  })
})

describe('keyPaths', () => {
  it('lists every key and the keys one level inside objects, with how many results carry each', () => {
    const results = [
      { brief: { do: 'Reduce TSR', what: 'High' }, do: ['Reduce TSR'], rows: { recommendations: [{ label: 'TSR' }] } },
      { brief: { do: '' }, do: ['x'], rows: { recommendations: [] } },
    ]
    const listed = keyPaths(results)
    expect(listed.map((k) => k.path)).toEqual(['brief', 'brief.do', 'brief.what', 'do', 'rows', 'rows.recommendations'])
    expect(listed.find((k) => k.path === 'brief.do')).toEqual({ path: 'brief.do', count: 1, kind: 'text' })
    expect(listed.find((k) => k.path === 'do')).toEqual({ path: 'do', count: 2, kind: 'list' })
    expect(listed.find((k) => k.path === 'rows.recommendations')).toEqual({ path: 'rows.recommendations', count: 1, kind: 'rows' })
  })
})

describe('optimizerHref', () => {
  const base = 'https://app.example.io/launchpad/view?id=abc&entityName=PLANT%20SHC&fromLink=true'

  it('appends the section with & when the link already has a query string', () => {
    expect(optimizerHref(base, 'increase_tsr')).toBe(`${base}&section=increase_tsr`)
  })

  it('appends the section with ? when it has none, and before a fragment', () => {
    expect(optimizerHref('https://opt.example.io/app', 'cooler_airflow')).toBe('https://opt.example.io/app?section=cooler_airflow')
    expect(optimizerHref('https://opt.example.io/app#top', 'x')).toBe('https://opt.example.io/app?section=x#top')
    expect(optimizerHref('https://opt.example.io/app?', 'x')).toBe('https://opt.example.io/app?section=x')
  })

  it('leaves the link exactly as set when the card names no section', () => {
    expect(optimizerHref(base, null)).toBe(base)
    expect(optimizerHref(base, '')).toBe(base)
  })

  it('encodes the section', () => {
    expect(optimizerHref('https://o.io/a', 'a b&c')).toBe('https://o.io/a?section=a%20b%26c')
  })
})
