/**
 * Row format v17 parsing (`result.rca.rows`), the card's hand-off, the published key a line
 * names for its Recommendations panel, and the result names that carry a version.
 *
 * The fixtures follow the insight's row-format note of 3 December 2026 (one cause with sub-rows,
 * one recommendation, the sections and the hand-off) and the shapes read live on 2026-12-08, so
 * the parser is tested against the documented schema rather than an invented one.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAllRcaFindings, fetchRcaFindings, isShiftResult, parseRowList, readPublished } from '../services/rcaService'

const INSIGHT = 'INS_TEST'

const CAUSE = {
  label: 'Fuel ash entering clinker',
  actual: 4.53,
  target: 5.03,
  unit: '% of clinker',
  ref: 'Golden',
  deviation: -0.49,
  level: 'bad',
  impact_c3s: 1.25,
  rank: 1,
  sub: [
    { label: 'Kiln-coal ash', actual: 1.96, target: 2.62, unit: '% of clinker', ref: 'Golden', deviation: -0.66, level: 'bad', impact_c3s: 1.1 },
    { label: 'AFR ash', actual: 0.03, target: 0.24, unit: '% of clinker', ref: 'Golden', deviation: -0.2, level: 'bad', impact_c3s: 0.15 },
  ],
  basis: 'historical fit per 1 % of clinker: kiln coal −1.7, PC coal −1.1, AFR −0.7 % C3S',
}

const RECOMMENDATION = {
  label: 'Kiln feed LSF target',
  actual: 104.7,
  target: 104.2,
  unit: '',
  ref: 'lower ash 4.53 vs 5.03 % of clinker',
  move: -0.5,
  level: 'action',
  impact_c3s: -0.18,
  rank: 1,
  sub: [
    { label: 'Adjustment', text: '−0.5 per shift', level: 'neutral' },
    { label: 'Expected', text: '-0.2 % C3S', level: 'good' },
  ],
}

const EVENT_CARD = {
  _id: 'v17-event',
  insightID: INSIGHT,
  resultName: 'C3S RCA Live v17',
  tags: ['lower_than_target', 'SHC_Optimizer', 'true'],
  invocationTime: '2026-10-31T09:45:00.000Z',
  result: {
    rca: {
      format: 'v17',
      zone: 'Under burnt',
      c3s: 41.2,
      fcao: 1.86,
      time: '2026-10-31 15:00:00',
      batch_end: '2026-10-31 15:15:00',
      event: { start: '2026-10-31 11:00:00', end: '2026-10-31 15:15:00', labs: 3, hours: 4.25 },
      brief: { what: 'Under burnt: C3S 41.2 % is low.', do: 'Lower kiln feed LSF from 104.7 to 104.2.\nCheck at the next lab.' },
      recommendations: { 'Action 1': 'Kiln feed LSF target: 104.7 → 104.2', 'Action 2': 'Proceed to the SHC optimizer.' },
      do: ['Lower kiln feed LSF from 104.7 to 104.2.', 'Check at the next lab.'],
      shc_optimizer: true,
      shc_optimizer_section: 'optimize_shc_and_reduce_ash',
      shc_optimizer_label: 'Optimise SHC and reduce ash in fuel mix',
      rows: {
        quality: [
          { label: 'C3S (lab mean)', actual: 41.2, target: 43, unit: '%', ref: 'quality team', deviation: -1.8, level: 'bad' },
          { label: 'Clinker LSF', actual: 96.4, target: 96, unit: '', ref: 'Good-clinker median', deviation: 0.4, level: 'neutral', monitor_only: true, band: [95, 97] },
        ],
        shc: [
          { label: 'Average SHC', actual: 747, target: 712, unit: 'kcal/kg', ref: 'Golden', deviation: 35, level: 'warn' },
          { label: 'Feed bin', text: '501 to 520 t/h', unit: '', ref: 'bin', level: 'neutral' },
        ],
        causes: [CAUSE],
        watch: [{ label: 'Hot meal SO3', actual: 1.4, target: 1.1, unit: '%', ref: 'Golden', deviation: 0.3, level: 'warn', note: 'below 0.1 % C3S' }],
        recommendations: [RECOMMENDATION],
        events: [],
        handoff: { show: true, section: 'optimize_shc_and_reduce_ash', label: 'Optimise SHC and reduce ash in fuel mix' },
      },
    },
    as_of: '2026-10-31T09:45:00.000Z',
  },
}

/** A pre-v17 result: the same insight, no `rows`, no `format`. */
const LEGACY_CARD = {
  _id: 'legacy',
  resultName: 'C3S RCA Live',
  result: {
    rca: {
      root_cause: { SHC: 'SHC high: 786 kcal/kg against target 773 kcal/kg (watch)' },
      recommendations: { Action: 'Today: reduce TSR from 10.8 to 7.8 %.' },
      time: '2026-08-27 15:01:00',
      direction: 'low',
      c3s: 37.69,
      shc_optimizer: true,
      shc_optimizer_section: 'increase_tsr',
      shc_optimizer_label: 'Reduce TSR',
    },
  },
}

function mockFetch(rows: unknown[]) {
  const body = {
    success: true,
    data: { data: rows, totalCount: rows.length, pagination: { page: 1, count: 50, totalPages: 1 } },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('v17 rows', () => {
  it('reads every section of an event card', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings).toHaveLength(1)
    const rows = findings[0].rows
    expect(findings[0].format).toBe('v17')
    expect(rows).not.toBeNull()
    expect(rows!.quality).toHaveLength(2)
    expect(rows!.shc).toHaveLength(2)
    expect(rows!.causes).toHaveLength(1)
    expect(rows!.watch).toHaveLength(1)
    expect(rows!.recommendations).toHaveLength(1)
  })

  it('reads a cause with its sub-rows and basis', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    const cause = findings[0].rows!.causes[0]
    expect(cause).toMatchObject({
      label: 'Fuel ash entering clinker',
      actual: 4.53,
      target: 5.03,
      unit: '% of clinker',
      ref: 'Golden',
      deviation: -0.49,
      level: 'bad',
      impactC3s: 1.25,
      rank: 1,
      move: null,
    })
    expect(cause.basis).toContain('historical fit per 1 % of clinker')
    expect(cause.sub.map((s) => s.label)).toEqual(['Kiln-coal ash', 'AFR ash'])
    expect(cause.sub[0]).toMatchObject({ actual: 1.96, target: 2.62, deviation: -0.66, impactC3s: 1.1, level: 'bad' })
  })

  it('reads a recommendation as a move, not a deviation, with the reason behind its target', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    const rec = findings[0].rows!.recommendations[0]
    expect(rec).toMatchObject({ label: 'Kiln feed LSF target', actual: 104.7, target: 104.2, move: -0.5, deviation: null, level: 'action' })
    expect(rec.ref).toBe('lower ash 4.53 vs 5.03 % of clinker')
    expect(rec.sub.map((s) => [s.label, s.text, s.level])).toEqual([
      ['Adjustment', '−0.5 per shift', 'neutral'],
      ['Expected', '-0.2 % C3S', 'good'],
    ])
  })

  it('keeps monitor-only, band and note as the insight wrote them', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    const rows = findings[0].rows!
    const lsf = rows.quality.find((r) => r.label === 'Clinker LSF')
    expect(lsf).toMatchObject({ monitorOnly: true, band: [95, 97], level: 'neutral' })
    expect(rows.quality[0].monitorOnly).toBe(false)
    expect(rows.watch[0].note).toBe('below 0.1 % C3S')
  })

  it('reads a text row with no numbers', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    const bin = findings[0].rows!.shc.find((r) => r.label === 'Feed bin')
    expect(bin).toMatchObject({ text: '501 to 520 t/h', actual: null, target: null })
  })

  it('reads the hand-off to the optimizer, and makes it the finding’s own', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    const handoff = { show: true, section: 'optimize_shc_and_reduce_ash', label: 'Optimise SHC and reduce ash in fuel mix' }
    expect(findings[0].rows!.handoff).toEqual(handoff)
    expect(findings[0].handoff).toEqual(handoff)
  })

  it('reads the window the card covers', async () => {
    mockFetch([EVENT_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].window).toMatchObject({ labs: 3, hours: 4.25 })
    expect(findings[0].window!.start).toBeTypeOf('number')
  })

  it('leaves a pre-v17 result without rows, still reads it, and takes its hand-off from the older keys', async () => {
    mockFetch([LEGACY_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings).toHaveLength(1)
    expect(findings[0].rows).toBeNull()
    expect(findings[0].format).toBeNull()
    expect(findings[0].rootCauses).toHaveLength(1)
    expect(findings[0].handoff).toEqual({ show: true, section: 'increase_tsr', label: 'Reduce TSR' })
  })

  it('has no hand-off when the result says nothing about the optimizer', async () => {
    const { shc_optimizer: _a, shc_optimizer_section: _b, shc_optimizer_label: _c, ...rest } = LEGACY_CARD.result.rca
    mockFetch([{ ...LEGACY_CARD, result: { rca: rest } }])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].handoff).toBeNull()
  })

  it('does not invent rows from an empty rows object', async () => {
    mockFetch([{ ...EVENT_CARD, result: { rca: { ...EVENT_CARD.result.rca, rows: {} } } }])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].rows).toBeNull()
  })

  it('keeps a card whose only content is its hand-off', async () => {
    mockFetch([{ ...EVENT_CARD, result: { rca: { ...EVENT_CARD.result.rca, rows: { handoff: { show: false, section: null, label: null } } } } }])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].rows).not.toBeNull()
    expect(findings[0].rows!.causes).toEqual([])
  })

  it('drops a row with no label rather than rendering it blank', async () => {
    const card = {
      ...EVENT_CARD,
      result: { rca: { ...EVENT_CARD.result.rca, rows: { causes: [CAUSE, { actual: 1, target: 2, level: 'bad' }] } } },
    }
    mockFetch([card])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].rows!.causes).toHaveLength(1)
  })

  it('treats an unknown level as neutral rather than guessing a colour', async () => {
    const card = {
      ...EVENT_CARD,
      result: { rca: { ...EVENT_CARD.result.rca, rows: { causes: [{ label: 'Something', actual: 1, target: 2, deviation: -1, level: 'critical' }] } } },
    }
    mockFetch([card])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings[0].rows!.causes[0].level).toBe('neutral')
  })
})

describe('row recursion', () => {
  it('stops at a cycle while still reading the real two-level nesting', () => {
    const parent: Record<string, unknown> = { label: 'Parent', sub: [] }
    const child: Record<string, unknown> = { label: 'Child', sub: [parent] }
    ;(parent.sub as unknown[]).push(child)
    const [row] = parseRowList([parent])
    expect(row.label).toBe('Parent')
    expect(row.sub.map((s) => s.label)).toEqual(['Child'])
    // The cycle back to the parent is not read again.
    expect(row.sub[0].sub).toEqual([])
  })

  it('cuts nesting deeper than any card uses', () => {
    let deep: Record<string, unknown> = { label: 'L6' }
    for (let i = 5; i >= 0; i--) deep = { label: `L${i}`, sub: [deep] }
    const [row] = parseRowList([deep])
    let depth = 0
    let cur = row
    while (cur.sub.length) {
      cur = cur.sub[0]
      depth++
    }
    expect(depth).toBe(4)
  })
})

describe('the published key a line names', () => {
  it('reads labelled sentences, a text and a list exactly as published', () => {
    const rca = EVENT_CARD.result.rca as unknown as Record<string, unknown>
    expect(readPublished(rca, 'recommendations')).toEqual({
      key: 'recommendations',
      present: true,
      value: {
        kind: 'items',
        items: [
          { label: 'Action 1', text: 'Kiln feed LSF target: 104.7 → 104.2' },
          { label: 'Action 2', text: 'Proceed to the SHC optimizer.' },
        ],
      },
    })
    expect(readPublished(rca, 'brief.do').value).toEqual({ kind: 'text', text: 'Lower kiln feed LSF from 104.7 to 104.2.\nCheck at the next lab.' })
    expect(readPublished(rca, 'do').value).toEqual({ kind: 'list', items: ['Lower kiln feed LSF from 104.7 to 104.2.', 'Check at the next lab.'] })
  })

  it('reads row-format rows under a key as rows', () => {
    const rca = EVENT_CARD.result.rca as unknown as Record<string, unknown>
    const pub = readPublished(rca, 'rows.recommendations')
    expect(pub.present).toBe(true)
    expect(pub.value?.kind).toBe('rows')
    if (pub.value?.kind === 'rows') expect(pub.value.rows[0]).toMatchObject({ label: 'Kiln feed LSF target', move: -0.5 })
  })

  it('says when a result does not carry the key, and when it carries it empty', () => {
    const rca = { recommendations: {}, do: [] }
    expect(readPublished(rca, 'rows.recommendations')).toEqual({ key: 'rows.recommendations', present: false, value: null })
    expect(readPublished(rca, 'do')).toEqual({ key: 'do', present: true, value: null })
  })

  it('is read for every result when the line names a key, and not otherwise', async () => {
    mockFetch([EVENT_CARD, LEGACY_CARD])
    const keyed = await fetchRcaFindings({ insightId: INSIGHT, publishedKey: 'rows.recommendations' })
    const byId = new Map(keyed.findings.map((f) => [f.id, f]))
    expect(byId.get('v17-event')!.published).toMatchObject({ key: 'rows.recommendations', present: true })
    expect(byId.get('legacy')!.published).toEqual({ key: 'rows.recommendations', present: false, value: null })
    mockFetch([EVENT_CARD])
    const plain = await fetchRcaFindings({ insightId: INSIGHT })
    expect(plain.findings[0].published).toBeNull()
  })

  it('lists the keys the event results carry, shift reports left out', async () => {
    mockFetch([EVENT_CARD, LEGACY_CARD, { _id: 's1', resultName: 'C3S RCA Shift v17', result: { rca: { kind: 'shift', only_on_shifts: 'x' } } }])
    const page = await fetchRcaFindings({ insightId: INSIGHT })
    const paths = page.keys.map((k) => k.path)
    expect(paths).toContain('rows.recommendations')
    expect(paths).toContain('brief.do')
    expect(paths).not.toContain('only_on_shifts')
    expect(page.keys.find((k) => k.path === 'recommendations')).toMatchObject({ count: 2, kind: 'items' })
    expect(page.keys.find((k) => k.path === 'rows.recommendations')).toMatchObject({ count: 1, kind: 'rows' })
  })
})

describe('v17 result names', () => {
  it('reads a shift report of any version as a shift, not an event', () => {
    expect(isShiftResult({ resultName: 'C3S RCA Shift v17' })).toBe(true)
    expect(isShiftResult({ resultName: 'C3S RCA Shift' })).toBe(true)
    expect(isShiftResult({ resultName: 'C3S RCA Live v17' })).toBe(false)
  })

  it('keeps a v17 shift report out of the findings', async () => {
    mockFetch([{ _id: 's1', resultName: 'C3S RCA Shift v17', tags: ['shift', 'Shift B'], result: { rca: { kind: 'shift', deviations: 2 } } }])
    const page = await fetchRcaFindings({ insightId: INSIGHT })
    expect(page.findings).toHaveLength(0)
    expect(page.shifts).toHaveLength(1)
  })

  it('reads results of both kinds side by side', async () => {
    mockFetch([EVENT_CARD, LEGACY_CARD])
    const { findings } = await fetchRcaFindings({ insightId: INSIGHT })
    expect(findings.map((f) => [f.id, f.format])).toEqual([
      ['v17-event', 'v17'],
      ['legacy', null],
    ])
  })
})

describe('paging', () => {
  it('keeps one copy of a result the insight returned on two pages', async () => {
    const page = (n: number) => ({
      success: true,
      data: { data: n === 1 ? [EVENT_CARD, LEGACY_CARD] : [EVENT_CARD], totalCount: 3, pagination: { page: n, count: 200, totalPages: 2 } },
    })
    let call = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(page(++call)), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    )
    const all = await fetchAllRcaFindings(undefined, INSIGHT)
    expect(all.findings.map((f) => f.id).sort()).toEqual(['legacy', 'v17-event'])
  })
})
