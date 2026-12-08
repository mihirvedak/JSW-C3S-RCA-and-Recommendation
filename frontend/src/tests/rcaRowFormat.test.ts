/**
 * How a v17 row prints its numbers.
 *
 * Every case below is a line the insight's row-format note (v17, 3 December 2026) prints, so the
 * panel is held to the wording of the specification rather than to a rounding rule of its own.
 */

import { describe, expect, it } from 'vitest'
import { arrow, decimalsOf, impact, pairDecimals, signed } from '../lib/rcaRowFormat'

/** `actual → target`, as the row prints the pair. */
const pair = (actual: number, target: number) => {
  const dp = pairDecimals(actual, target)
  return `${actual.toFixed(dp)} → ${target.toFixed(dp)}`
}

describe('row numbers', () => {
  it('prints a pair at the precision the insight wrote', () => {
    expect(pair(4.53, 5.03)).toBe('4.53 → 5.03')
    expect(pair(1118, 1230)).toBe('1118 → 1230')
    expect(pair(105.9, 105.3)).toBe('105.9 → 105.3')
    expect(pair(104.7, 104.2)).toBe('104.7 → 104.2')
  })

  it('lines a pair up on the longer precision of the two', () => {
    // The note prints "3.95 → 3.70", not "3.95 → 3.7".
    expect(pair(3.95, 3.7)).toBe('3.95 → 3.70')
    expect(pair(1.62, 1.5)).toBe('1.62 → 1.50')
    expect(pair(96.4, 96)).toBe('96.4 → 96.0')
  })

  it('never pads a value the insight gave whole', () => {
    expect(pair(747, 712)).toBe('747 → 712')
    expect(decimalsOf(1118)).toBe(0)
  })

  it('signs a deviation with a true minus sign, at the pair precision', () => {
    expect(signed(-0.34, pairDecimals(4.69, 5.03))).toBe('−0.34')
    expect(signed(-112, pairDecimals(1118, 1230))).toBe('−112')
    expect(signed(0.6, pairDecimals(105.9, 105.3))).toBe('+0.6')
    expect(signed(-0.25, pairDecimals(3.95, 3.7))).toBe('−0.25')
    expect(signed(-0.5, pairDecimals(104.7, 104.2))).toBe('−0.5')
  })

  it('takes the arrow from the sign the insight gave', () => {
    expect(arrow(-0.34)).toBe('↓')
    expect(arrow(0.6)).toBe('↑')
    expect(arrow(0)).toBe('')
  })

  it('prints the C3S effect with at least one decimal', () => {
    expect(impact(1.25)).toBe('+1.25')
    expect(impact(1.1)).toBe('+1.1')
    expect(impact(0.4)).toBe('+0.4')
    // "→ +0.0 % C3S", never "+0".
    expect(impact(0)).toBe('+0.0')
    expect(impact(-0.18)).toBe('−0.18')
    expect(impact(-0.3)).toBe('−0.3')
  })

  it('does not break on a value in exponent form', () => {
    expect(decimalsOf(1e-7)).toBe(0)
    expect(signed(1e-7)).toBe('+0')
  })
})
