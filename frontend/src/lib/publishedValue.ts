/**
 * Reading one field of an insight result exactly as the insight published it.
 *
 * A line's Settings may name the field of each result that the Recommendations panel shows
 * (`LineConfig.recommendationKey`): a dotted path into `result.rca`, such as
 * `rows.recommendations`, `brief.do` or `actions_detail`. The value is shown as published: a text
 * as its text, a list of sentences as a list, labelled sentences as label and text, row-format
 * rows as rows. Nothing is reworded, merged, reordered or computed here.
 *
 * Pure: no React, no fetching, so it is unit-tested on its own.
 */

/** What a published value is, for showing it as it is. */
export type PublishedValue<Row = unknown> =
  /** A sentence or a paragraph; line breaks are the insight's own. */
  | { kind: 'text'; text: string }
  /** A list of sentences (numbers are written as the insight wrote them). */
  | { kind: 'list'; items: string[] }
  /** Labelled sentences, `{ "Action 1": "…" }`, in the insight's key order. */
  | { kind: 'items'; items: Array<{ label: string; text: string }> }
  /** Row-format (v17) rows: objects with a label, read by the caller's row reader. */
  | { kind: 'rows'; rows: Row[] }
  /** A plain number or yes/no. */
  | { kind: 'value'; text: string }
  /** Any other object: its fields in the insight's order, each shown by its own kind. */
  | { kind: 'fields'; fields: Array<{ label: string; value: PublishedValue<Row> | null }> }
  /** Anything with no plainer form (deeper nesting, mixed lists): the JSON as published. */
  | { kind: 'json'; text: string }

/** The shape of a value, for listing keys: `PublishedValue['kind']`, or `empty` when it holds nothing. */
export type PublishedKind = PublishedValue['kind'] | 'empty'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** True for a path of non-empty parts joined by dots, none padded with spaces ("rows.recommendations"). */
export function isKeyPath(path: string): boolean {
  if (!path) return false
  return path.split('.').every((part) => part.length > 0 && part.trim() === part)
}

/**
 * A key as a person may type it, as a path into `result.rca`: spaces around the dots dropped and a
 * leading `result.rca.` (or `rca.`) removed, since every path starts there.
 */
export function normalizeKeyPath(input: string): string {
  const parts = input
    .split('.')
    .map((p) => p.trim())
    .filter((p, i, all) => p !== '' || (i > 0 && i < all.length - 1))
  let start = 0
  if (parts[start] === 'result') start++
  if (parts[start] === 'rca') start++
  return parts.slice(start).join('.')
}

/**
 * The value at `path` in `root`, or `undefined` when any part of the path is absent. A key that
 * itself contains a dot is found too: the longest key that matches wins at each level.
 */
export function readPath(root: unknown, path: string): unknown {
  const parts = path.split('.')
  let node: unknown = root
  let i = 0
  while (i < parts.length) {
    if (!isRecord(node)) return undefined
    let matched = false
    // Try the longest run of parts first, so a key "a.b" is found before a key "a".
    for (let j = parts.length; j > i; j--) {
      const key = parts.slice(i, j).join('.')
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        node = node[key]
        i = j
        matched = true
        break
      }
    }
    if (!matched) return undefined
  }
  return node
}

const scalarText = (v: unknown): string | null =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : null

/** True when the value holds nothing to show: absent, null, an empty text, list or object. */
export function isEmptyValue(v: unknown): boolean {
  if (v == null) return true
  if (typeof v === 'string') return v.trim() === ''
  if (Array.isArray(v)) return v.length === 0
  if (isRecord(v)) return Object.keys(v).length === 0
  return false
}

const looksLikeRow = (v: unknown): boolean => isRecord(v) && typeof v.label === 'string' && v.label.trim() !== ''

/**
 * How to show a published value. `toRows` reads row-format rows (an array of objects with a
 * label); it returns null when it cannot, and the value is then shown as JSON. Null for a value
 * that holds nothing.
 */
export function classify<Row>(value: unknown, toRows: (items: unknown[]) => Row[] | null, depth = 0): PublishedValue<Row> | null {
  if (isEmptyValue(value)) return null
  if (typeof value === 'string') return { kind: 'text', text: value }
  if (typeof value === 'number' || typeof value === 'boolean') {
    const text = scalarText(value)
    return text == null ? null : { kind: 'value', text }
  }
  if (Array.isArray(value)) {
    const texts = value.map(scalarText)
    if (texts.every((t): t is string => t != null)) {
      const items = texts.filter((t) => t.trim() !== '')
      return items.length ? { kind: 'list', items } : null
    }
    if (value.every(looksLikeRow)) {
      const rows = toRows(value)
      if (rows && rows.length) return { kind: 'rows', rows }
    }
    return { kind: 'json', text: JSON.stringify(value, null, 2) }
  }
  if (isRecord(value)) {
    const entries = Object.entries(value)
    if (entries.every(([, v]) => typeof v === 'string')) {
      const items = entries.flatMap(([label, v]) => ((v as string).trim() ? [{ label, text: v as string }] : []))
      return items.length ? { kind: 'items', items } : null
    }
    if (depth >= 2) return { kind: 'json', text: JSON.stringify(value, null, 2) }
    const fields = entries.flatMap(([label, v]) => {
      const shown = classify(v, toRows, depth + 1)
      return shown ? [{ label, value: shown }] : []
    })
    return fields.length ? { kind: 'fields', fields } : null
  }
  return null
}

/** The kind a value would be shown as, for the key list; rows are recognised without reading them. */
export function kindOf(value: unknown): PublishedKind {
  return classify(value, (items) => items)?.kind ?? 'empty'
}

export interface KeyPathInfo {
  /** Dotted path into `result.rca`. */
  path: string
  /** How many of the results looked at carry it with something in it. */
  count: number
  /** How it is shown, as most of those results carry it. */
  kind: PublishedKind
}

/**
 * Every key the given results carry, and the keys one level inside the objects among them
 * (`brief.do`, `rows.recommendations`), with how many results carry each with something in it.
 * In the order the first result that has them lists them.
 */
export function keyPaths(results: ReadonlyArray<Record<string, unknown>>): KeyPathInfo[] {
  const order: string[] = []
  const counts = new Map<string, number>()
  const kinds = new Map<string, Map<PublishedKind, number>>()
  const note = (path: string, value: unknown) => {
    if (!counts.has(path)) {
      counts.set(path, 0)
      kinds.set(path, new Map())
      order.push(path)
    }
    if (isEmptyValue(value)) return
    counts.set(path, (counts.get(path) ?? 0) + 1)
    const k = kindOf(value)
    const byKind = kinds.get(path)!
    byKind.set(k, (byKind.get(k) ?? 0) + 1)
  }
  for (const rca of results) {
    if (!isRecord(rca)) continue
    for (const [key, value] of Object.entries(rca)) {
      note(key, value)
      if (isRecord(value)) for (const [child, inner] of Object.entries(value)) note(`${key}.${child}`, inner)
    }
  }
  return order.map((path) => {
    const byKind = [...(kinds.get(path) ?? new Map<PublishedKind, number>()).entries()].sort((a, b) => b[1] - a[1])
    return { path, count: counts.get(path) ?? 0, kind: byKind[0]?.[0] ?? 'empty' }
  })
}
