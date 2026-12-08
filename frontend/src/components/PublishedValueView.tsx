/**
 * A field of an insight result shown exactly as the insight published it (see
 * `lib/publishedValue.ts`): a text as its text with its own line breaks, a list as a list,
 * labelled sentences as label and text, row-format rows as rows, anything else as its JSON.
 * Nothing is reworded, merged or reordered.
 */

import type { PublishedValue } from '../lib/publishedValue'
import type { RcaRow } from '../services/rcaService'
import { RcaRows } from './RcaRows'

export function PublishedValueView({ value }: { value: PublishedValue<RcaRow> }) {
  switch (value.kind) {
    case 'text':
      return <p className="pub__text">{value.text}</p>
    case 'value':
      return <p className="pub__text">{value.text}</p>
    case 'list':
      return (
        <ul className="pub__list">
          {value.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )
    case 'items':
      return (
        <ul className="rca__items">
          {value.items.map((item, i) => (
            <li key={`${item.label}|${i}`}>
              <span className="rca__item-label">{item.label}</span>
              <span className="rca__item-text pub__text">{item.text}</span>
            </li>
          ))}
        </ul>
      )
    case 'rows':
      return <RcaRows rows={value.rows} className="rrows--recs" />
    case 'fields':
      return (
        <dl className="pub__fields">
          {value.fields.map((f, i) => (
            <div key={`${f.label}|${i}`} className="pub__field">
              <dt>{f.label}</dt>
              <dd>{f.value ? <PublishedValueView value={f.value} /> : <span className="muted">—</span>}</dd>
            </div>
          ))}
        </dl>
      )
    case 'json':
      return <pre className="pub__json">{value.text}</pre>
  }
}
