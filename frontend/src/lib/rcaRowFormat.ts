/**
 * How a row-format (v17) RCA card prints its numbers.
 *
 * The insight has already rounded every value, so a row is printed at its own precision rather
 * than at one the panel chooses. A pair is printed to the longer precision of the two, so the eye
 * can compare them, and the deviation follows the pair, being its difference.
 *
 *   (4.53, 5.03) → "4.53 → 5.03"      (105.9, 105.3) → "105.9 → 105.3"
 *   (3.95, 3.7)  → "3.95 → 3.70"      (1118, 1230)   → "1118 → 1230"
 */

/** Decimals the insight wrote, from the number's own text. */
export function decimalsOf(v: number): number {
  if (Number.isInteger(v)) return 0
  const s = String(v)
  const dot = s.indexOf('.')
  if (dot < 0) return 0 // exponent form: nothing sensible to count
  return s.length - dot - 1
}

/** The precision a pair of values is printed at: the longer of the two. */
export const pairDecimals = (actual: number, target: number) =>
  Math.max(decimalsOf(actual), decimalsOf(target))

/** A signed number with a true minus sign, as the card prints it: "−0.66", "+1.1". */
export function signed(v: number, dp = decimalsOf(v)): string {
  return `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(dp)}`
}

/** The arrow the sign of a deviation or move gives; nothing at all for no change. */
export const arrow = (v: number) => (v < 0 ? '↓' : v > 0 ? '↑' : '')

/** `+1.1 % C3S`: the fitted effect never prints bare as "+0". */
export const impact = (v: number) => signed(v, Math.max(1, decimalsOf(v)))
