/**
 * The Settings draft: the change summary (`lib/draft-diff.ts`), the checks Save runs
 * (`lib/draft-validation.ts`) and the draft's life across saves and reloads (`lib/settings-draft.ts`).
 */

import { describe, expect, it } from 'vitest'
import { SUMMARY_MAX, changeSummary, changedAreas, isSameContent, lineDraftState } from '../lib/draft-diff'
import { findDraftProblems, isHttpUrl, problemKey, problemsByField, validateLine } from '../lib/draft-validation'
import { discardDraft, dropOrphan, editDraft, isDirty, reconcileDraft, restoreOrphan, startDraft, undoDiscard } from '../lib/settings-draft'
import { addLine, removeLine, setAliases, setDefaults, setRole, updateLine } from '../lib/settings-model'
import { emptySettings, newLine, normalizeSettings } from '../lib/settings-defaults'
import type { AppSettings, LineConfig } from '../types/config'
import { ADANI_CONFIG, JSW_CONFIG } from './lines'

const withLines = (...lines: LineConfig[]): AppSettings => ({ ...emptySettings(), lines })
const entry = (summary: string) => ({ at: '2026-11-20T08:00:00.000Z', by: 'master@x.com', summary })

describe('changeSummary', () => {
  const saved = withLines(JSW_CONFIG, ADANI_CONFIG)

  it('names each line and the areas that changed, added and deleted lines, and display defaults', () => {
    let next = updateLine(saved, 'kiln-line', (l) => setAliases(setRole(l, 'kilnRpm', l.roles.kilnFeed!), 'kilnCoal', 'Main burner'))
    next = updateLine(next, 'kiln-line', (l) => ({ ...l, specLimits: [] }))
    next = removeLine(next, 'line-1')
    next = addLine(next, 'Kiln 2').settings
    next = setDefaults(next, { refreshSeconds: 600 })
    expect(changeSummary(saved, next)).toBe('Kiln line: roles, limits; Added Kiln 2; Deleted Line 1; Display: refresh interval')
  })

  it('shows a rename, and says when nothing changed', () => {
    const next = updateLine(saved, 'line-1', (l) => ({ ...l, name: 'Line A' }))
    expect(changeSummary(saved, next)).toBe('Line 1 → Line A: general')
    expect(changeSummary(saved, updateLine(saved, 'line-1', (l) => ({ ...l, name: ' ' })))).toBe('Line 1 → no name: general')
    expect(changeSummary(saved, saved)).toBe('No changes')
  })

  it('counts a field no section owns as other, and cuts at 240 characters', () => {
    const next = updateLine(saved, 'kiln-line', (l) => ({ ...l, futureField: 1 }) as LineConfig)
    expect(changedAreas(JSW_CONFIG, next.lines[0])).toEqual(['other'])
    let many = saved
    for (let i = 0; i < 30; i++) many = addLine(many, `A rather long line name number ${i}`).settings
    const text = changeSummary(saved, many)
    expect(text.length).toBe(SUMMARY_MAX)
    expect(text.endsWith('…')).toBe(true)
  })

  it('marks lines as new, edited or unchanged', () => {
    const next = updateLine(saved, 'kiln-line', (l) => ({ ...l, plant: 'JSW' }))
    expect(lineDraftState(saved, next.lines[0])).toBe('edited')
    expect(lineDraftState(saved, next.lines[1])).toBe('unchanged')
    expect(lineDraftState(saved, newLine('X', new Set()))).toBe('new')
    expect(lineDraftState(null, JSW_CONFIG)).toBe('new')
  })
})

describe('findDraftProblems', () => {
  it('passes both clients’ files and an empty account', () => {
    expect(findDraftProblems(withLines(JSW_CONFIG, ADANI_CONFIG))).toEqual([])
    expect(findDraftProblems(emptySettings())).toEqual([])
  })

  it('lets a half-set-up line save: no insight and no roles are not problems', () => {
    expect(findDraftProblems(withLines(newLine('Kiln 2', new Set())))).toEqual([])
  })

  it('blocks values that are wrong, each on its line, section and field', () => {
    const bad: LineConfig = {
      ...JSW_CONFIG,
      name: ' ',
      dataEnd: 'not a date',
      shcOptimizerUrl: 'ftp://x',
      shifts: [{ id: 'A', start: '6:00', end: '14:00' }, { id: 'a', start: '14:00', end: '25:00' }],
      c3sRange: { min: 80, max: 0 },
      predictedC3SMax: Number.NaN,
      specLimits: [
        { role: 'freeLime', lsl: 2, usl: 1, basis: null },
        { role: 'clinkerSO3', lsl: null, usl: null, basis: null },
        { role: 'actualC3S', lsl: Number.NaN, usl: 5, basis: null },
      ],
      roles: { ...JSW_CONFIG.roles, kilnRpm: { devID: 'NOPE', sensorId: 'D1' } },
      kilnFilling: { anchor: { percent: 22, feed: 0, rpm: 3 }, norm: { lo: 16, hi: 14 }, flagAbove: 18, speedTarget: 19, minRpm: 0.5 },
    }
    const problems = findDraftProblems(withLines(bad))
    const fields = problems.map((p) => `${p.tab}:${p.field}`)
    expect(fields).toEqual([
      'general:name',
      'general:dataEnd',
      'general:shcOptimizerUrl',
      'general:shifts.0.start',
      'general:shifts.1.id',
      'general:shifts.1.end',
      'general:c3sRange.max',
      'general:predictedC3SMax',
      'roles:roles.kilnRpm',
      'limits:specLimits.0.usl',
      'limits:specLimits.1.lsl',
      'limits:specLimits.2.lsl',
      'limits:kilnFilling.anchor.feed',
      'limits:kilnFilling.norm.hi',
    ])
    expect(problems.every((p) => p.lineId === 'kiln-line')).toBe(true)
    expect(problemsByField(problems, 'kiln-line').get('name')).toBe('Give the line a name.')
  })

  it('finds duplicate line names ignoring case, overlapping bins and bad display defaults', () => {
    const two = withLines({ ...JSW_CONFIG }, { ...ADANI_CONFIG, name: 'KILN LINE' })
    expect(findDraftProblems(two).map((p) => p.message)).toEqual(['Another line is already called Kiln line.', 'Another line is already called KILN LINE.'])
    const bins = ADANI_CONFIG.binLimits!
    const overlapping = { ...ADANI_CONFIG, binLimits: { ...bins, bins: [...bins.bins, { id: 'x', min: 445, max: 455 }] } }
    expect(validateLine(overlapping, [overlapping]).map((p) => p.message)).toContain('Bins 440460 and x overlap.')
    const s = setDefaults(emptySettings(), { refreshSeconds: 30 })
    expect(findDraftProblems(s)).toEqual([{ lineId: null, tab: 'display', field: 'refreshSeconds', message: 'Enter a whole number of seconds, 60 or more.' }])
  })

  it('accepts only http and https links', () => {
    expect([isHttpUrl('https://iosense.io/x'), isHttpUrl('http://a'), isHttpUrl('javascript:alert(1)'), isHttpUrl('iosense.io')]).toEqual([true, true, false, false])
  })

  it('keys a problem by line, field and message', () => {
    expect(problemKey({ lineId: null, tab: 'display', field: 'f', message: 'm' })).toBe('|f|m')
  })
})

describe('the draft', () => {
  const saved = withLines(JSW_CONFIG)

  it('starts clean, becomes dirty on an edit and clean again when the edit is undone', () => {
    const d = startDraft(saved)
    expect(isDirty(d)).toBe(false)
    const edited = editDraft(d, setDefaults(saved, { refreshSeconds: 120 }))
    expect(isDirty(edited)).toBe(true)
    expect(isDirty(editDraft(edited, setDefaults(saved, { refreshSeconds: 300 })))).toBe(false)
  })

  it('restarts on new stored settings when it had no edits, or when the save it held just landed', () => {
    const d = startDraft(saved)
    const reloaded = normalizeSettings(JSON.parse(JSON.stringify(saved)))
    expect(reconcileDraft(d, reloaded)).toEqual({ base: reloaded, value: reloaded, epoch: 1, orphan: null })
    const edited = editDraft(d, setDefaults(saved, { refreshSeconds: 120 }))
    const stored = { ...setDefaults(saved, { refreshSeconds: 120 }), changeLog: [entry('Display: refresh interval')] }
    const after = reconcileDraft(edited, stored)
    expect(after.orphan).toBeNull()
    expect(after.value).toBe(stored)
    expect(reconcileDraft(after, stored)).toBe(after)
  })

  it('sets edits aside when the stored settings change under them, and restores them with the stored log', () => {
    const edited = editDraft(startDraft(saved), setDefaults(saved, { refreshSeconds: 120 }))
    const elsewhere = { ...setDefaults(saved, { openingRange: '24h' as const }), changeLog: [entry('Elsewhere')] }
    const set = reconcileDraft(edited, elsewhere)
    expect(set.value).toBe(elsewhere)
    expect(set.orphan?.value.defaults.refreshSeconds).toBe(120)
    const restored = restoreOrphan(set)
    expect(restored.value.defaults.refreshSeconds).toBe(120)
    expect(restored.value.changeLog).toEqual([entry('Elsewhere')])
    expect(restored.orphan).toBeNull()
    expect(restored.epoch).toBe(set.epoch + 1)
    expect(dropOrphan(set).orphan).toBeNull()
  })

  it('discards, and undoes the discard only while the stored settings are unchanged', () => {
    const edited = editDraft(startDraft(saved), setDefaults(saved, { refreshSeconds: 120 }))
    const discarded = discardDraft(edited)
    expect(isDirty(discarded)).toBe(false)
    const undone = undoDiscard(discarded, { value: edited.value, base: edited.base })
    expect(undone?.value.defaults.refreshSeconds).toBe(120)
    const moved = reconcileDraft(discarded, normalizeSettings(JSON.parse(JSON.stringify(saved))))
    expect(undoDiscard(moved, { value: edited.value, base: edited.base })).toBeNull()
  })

  it('compares content without the change log', () => {
    expect(isSameContent(saved, { ...saved, changeLog: [entry('x')] })).toBe(true)
    expect(isSameContent(saved, removeLine(saved, 'kiln-line'))).toBe(false)
  })
})
