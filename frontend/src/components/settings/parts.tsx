/**
 * Building blocks every Settings section is made of: the section and its panels, a number field
 * that keeps what is typed, and a muted line.
 */

import { useState } from 'react'
import type { ReactNode } from 'react'
import { TextField } from './ui'

/** A Settings section: its heading and lead line, then its panels. */
export function Section({ id, title, lead, hidden, children }: { id: string; title: string; lead?: string; hidden?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={`st-${id}-title`} className="st-section" hidden={hidden}>
      <div className="st-section__head">
        <h2 id={`st-${id}-title`} className="st-section__title">
          {title}
        </h2>
        {lead ? <p className="st-section__lead">{lead}</p> : null}
      </div>
      {children}
    </section>
  )
}

/** A group of settings: the dashboard's panel, with its title, a short line under it and an action. */
export function SettingsCard({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="panel st-panel">
      <div className="panel__head">
        <div className="st-panel__titles">
          <h3 className="panel__title">{title}</h3>
          {subtitle ? <span className="st-panel__subtitle">{subtitle}</span> : null}
        </div>
        {action ? <div className="panel__actions">{action}</div> : null}
      </div>
      <div className="panel__body">{children}</div>
    </div>
  )
}

/** A line of muted text inside a panel. */
export function Muted({ children }: { children: ReactNode }) {
  return <p className="st-muted">{children}</p>
}

const fmt = (n: number | null) => (n == null || Number.isNaN(n) ? '' : String(n))

function parse(text: string, allowEmpty: boolean): number | null {
  const t = text.trim()
  if (!t) return allowEmpty ? null : Number.NaN
  return Number(t)
}

/**
 * A number typed freely: the text stays as typed ("12.", "-") and the value passed on is the
 * number it reads as — NaN while it reads as none, so Save asks for it (or null when empty and
 * `allowEmpty`). A new value from outside (a reset) replaces the text.
 */
export function NumberField({
  label,
  value,
  onChange,
  allowEmpty = false,
  errorText,
  helpText,
  suffix,
  isReadOnly,
  isRequired,
}: {
  label: string
  value: number | null
  onChange: (n: number | null) => void
  allowEmpty?: boolean
  errorText?: string
  helpText?: string
  suffix?: string
  isReadOnly?: boolean
  isRequired?: boolean
}) {
  const [text, setText] = useState(() => fmt(value))
  const [seen, setSeen] = useState<number | null>(value)
  if (!Object.is(seen, value)) {
    // Adjusting state while rendering, for a value replaced from outside (React's documented way).
    setSeen(value)
    if (!Object.is(parse(text, allowEmpty), value)) setText(fmt(value))
  }
  return (
    <TextField
      label={label}
      type="number"
      value={text}
      suffix={suffix}
      helpText={helpText}
      isReadOnly={isReadOnly}
      isRequired={isRequired}
      errorText={errorText}
      onChange={(t) => {
        setText(t)
        const n = parse(t, allowEmpty)
        setSeen(n)
        onChange(n)
      }}
    />
  )
}
