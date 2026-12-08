/**
 * The address the SHC Optimizer hand-off opens: the line's optimizer link (Settings → General),
 * with the part of the optimizer a row-format card names appended as `section`.
 *
 * The separator is chosen by looking at the link itself: `&` when it already has a query string,
 * `?` when it has none, and always before a `#fragment`. The rest of the link is left exactly as
 * it was set (no re-encoding), so an optimizer that reads its own parameters still finds them; one
 * that does not read `section` ignores it and still opens.
 */

export const SECTION_PARAM = 'section'

export function optimizerHref(base: string, section: string | null | undefined): string {
  if (!section) return base
  const hashAt = base.indexOf('#')
  const head = hashAt < 0 ? base : base.slice(0, hashAt)
  const hash = hashAt < 0 ? '' : base.slice(hashAt)
  const sep = head.includes('?') ? (head.endsWith('?') || head.endsWith('&') ? '' : '&') : '?'
  return `${head}${sep}${SECTION_PARAM}=${encodeURIComponent(section)}${hash}`
}
