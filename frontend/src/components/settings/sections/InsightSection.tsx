/**
 * Insight: the RCA and recommendation insight the line reads, picked from the account's own
 * insights or typed as an ID (an insight shared from another account is not in the list), and its
 * latest result read through the dashboard's own parser, so what shows here is what the dashboard
 * will show. The preview reads only while the section is open, and again every five minutes.
 *
 * Also here: which field of each result the Recommendations panel shows (automatic, or one key
 * exactly as the insight published it, chosen from the keys its latest results carry or typed),
 * and which optional sections of a row-format (v17) card the RCA panel shows.
 */

import { useEffect, useState } from 'react'
import type { LineConfig } from '../../../types/config'
import { patchLine } from '../../../lib/settings-model'
import { fetchRcaFindings } from '../../../services/rcaService'
import type { RcaPage } from '../../../services/rcaService'
import { normalizeKeyPath } from '../../../lib/publishedValue'
import type { KeyPathInfo, PublishedKind } from '../../../lib/publishedValue'
import { formatAge, formatFull } from '../../../lib/time'
import { useInsights } from '../insights-context'
import { Muted, Section, SettingsCard } from '../parts'
import { Badge, Button, Checkbox, Combobox, Loading, Notice, RadioGroup, SelectField, TextField } from '../ui'
import { filterOptions } from '../helpers'
import { PublishedValueView } from '../../PublishedValueView'

const PREVIEW_EVERY_MS = 5 * 60_000
/** The newest result is the newest event among the first page: the route does not sort by time. */
const PREVIEW_COUNT = 50

type Preview = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; page: RcaPage; at: number }

function usePreview(insightId: string | null, publishedKey: string | null, isActive: boolean, nonce: number): Preview | null {
  const [state, setState] = useState<{ key: string; preview: Preview } | null>(null)
  const key = `${insightId}|${publishedKey ?? ''}|${nonce}`
  useEffect(() => {
    if (!insightId || !isActive) return
    const controller = new AbortController()
    let timer = 0
    const load = () => {
      setState((s) => (s && s.key === key && s.preview.status === 'ready' ? s : { key, preview: { status: 'loading' } }))
      fetchRcaFindings({ insightId, page: 1, count: PREVIEW_COUNT, publishedKey }, controller.signal)
        .then((page) => {
          if (!controller.signal.aborted) setState({ key, preview: { status: 'ready', page, at: Date.now() } })
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) setState({ key, preview: { status: 'error', message: err instanceof Error ? err.message : String(err) } })
        })
        .finally(() => {
          if (!controller.signal.aborted) timer = window.setTimeout(load, PREVIEW_EVERY_MS)
        })
    }
    load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [insightId, publishedKey, isActive, key])
  return insightId && state?.key === key ? state.preview : null
}

/** The value once it has stopped changing for `ms`: a key typed letter by letter is read once, not per letter. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** How a key's value is shown, in words, for the key list. */
const KIND_WORDS: Readonly<Record<PublishedKind, string>> = {
  rows: 'rows',
  items: 'labelled sentences',
  list: 'list',
  text: 'text',
  value: 'value',
  fields: 'fields',
  json: 'data',
  empty: 'empty',
}

/** The keys worth offering first: where an insight writes its recommendations. */
const RECOMMENDATION_KEY = /(^|\.)(recommendations?|do|actions?(_detail)?|brief|statement|detail|raw(_rows)?)(\.|$)/i

function keyOptions(keys: readonly KeyPathInfo[], current: string | null, seen: number) {
  const usable = keys.filter((k) => k.count > 0 && k.kind !== 'empty')
  const first = usable.filter((k) => RECOMMENDATION_KEY.test(k.path))
  const rest = usable.filter((k) => !RECOMMENDATION_KEY.test(k.path))
  const options = [...first, ...rest].map((k) => ({
    value: k.path,
    label: `${k.path} — ${KIND_WORDS[k.kind]}, in ${k.count} of the latest ${seen}`,
  }))
  if (current && !options.some((o) => o.value === current)) options.unshift({ value: current, label: `${current} — not in the latest results` })
  return options
}

export function InsightSection({
  line,
  onChange,
  readOnly,
  errors,
  hidden,
  isActive,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
  isActive: boolean
}) {
  const { state: insights, reload } = useInsights()
  const [nonce, setNonce] = useState(0)
  const id = line.insight?.insightID ?? null
  // As typed (the document is read as the path it names, `normalizeKeyPath`); read with the path.
  const recKey = line.recommendationKey
  const readKey = recKey ? normalizeKeyPath(recKey) || null : null
  const previewKey = useSettled(readKey, 600)
  const preview = usePreview(id, previewKey, isActive, nonce)
  const seen = preview?.status === 'ready' ? preview.page.findings.length : 0
  const keys = preview?.status === 'ready' ? preview.page.keys : []
  const setRecKey = (next: string | null) => onChange(patchLine(line, { recommendationKey: next }))
  // "Key" is chosen with nothing typed yet: the panel stays automatic until a key is set.
  const [wantsKey, setWantsKey] = useState(recKey != null)
  const keyMode = recKey != null || wantsKey ? 'key' : 'auto'
  const list = insights.status === 'ready' ? insights.insights : []
  const inList = id ? list.find((i) => i.insightID === id) : undefined
  const setId = (next: string | null) => onChange(patchLine(line, { insight: next ? { insightID: next } : null }))
  const [query, setQuery] = useState('')
  const options = filterOptions(
    list.map((i) => ({ value: i.insightID, title: i.insightName, description: i.insightID })),
    query,
  )

  return (
    <Section id="insight" title="Insight" lead="The RCA and recommendation insight whose results the dashboard reads for this line." hidden={hidden}>
      {!id ? (
        <Notice tone="warn">The dashboard cannot show this line until an RCA insight is chosen.</Notice>
      ) : null}
      <SettingsCard title="RCA insight">
        <div className="st-fields">
          {readOnly ? null : (
            <Combobox
              label="Find an insight of this account"
              listLabel="Insights of this account"
              placeholder={inList ? inList.insightName : 'Search by insight name'}
              inputValue={query}
              onInputChange={setQuery}
              options={options}
              isLoading={insights.status === 'loading'}
              onSelect={(v) => {
                setId(v)
                setQuery('')
              }}
              helpText={
                insights.status === 'loading'
                  ? 'Listing the account’s insights…'
                  : insights.status === 'ready'
                    ? `${list.length} insights in this account.${inList ? ` Chosen: ${inList.insightName}.` : ''}`
                    : undefined
              }
              errorText={insights.status === 'error' ? `The account's insights could not be listed: ${insights.message}` : undefined}
            />
          )}
          <TextField
            label="Insight ID"
            placeholder="INS_…"
            helpText="An insight shared from another account is not in the list above: type its ID."
            value={id ?? ''}
            isReadOnly={readOnly}
            errorText={errors.get('insight')}
            onChange={(value) => setId(value.trim() || null)}
          />
          {insights.status === 'error' && !readOnly ? (
            <div className="st-actions st-actions--start">
              <Button size="sm" label="List the insights again" onClick={reload} />
            </div>
          ) : null}
          {id && !readOnly ? (
            <div className="st-actions st-actions--start">
              <Button variant="ghost" size="sm" label="Clear source" onClick={() => setId(null)} />
            </div>
          ) : null}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Recommendations"
        subtitle="Which part of each insight result the Recommendations panel shows. A key shows that field exactly as the insight published it."
      >
        <div className="st-fields">
          <RadioGroup
            label="Shown on the Recommendations panel"
            value={keyMode}
            isDisabled={readOnly}
            onChange={(value) => {
              setWantsKey(value === 'key')
              if (value === 'auto') setRecKey(null)
            }}
            options={[
              {
                value: 'auto',
                label: 'Automatic',
                help: 'The row-format recommendations when a result has them, else the recommendations read from its sentences.',
              },
              {
                value: 'key',
                label: 'One key of the result, exactly as published',
                help: 'A result without the key says so on the panel, and the automatic reading follows.',
              },
            ]}
          />
          {keyMode === 'key' ? (
            <>
              {!readOnly && keys.length > 0 ? (
                <SelectField
                  label="Keys the latest results carry"
                  value={readKey ?? ''}
                  onChange={(value) => setRecKey(value || null)}
                  options={[{ value: '', label: 'Choose a key…' }, ...keyOptions(keys, readKey, seen)]}
                  helpText="Inside result.rca, as the insight names them; the ones that usually hold recommendations first."
                />
              ) : null}
              <TextField
                label="Key"
                placeholder="rows.recommendations"
                helpText="Parts joined by dots, inside result.rca (brief.do, detail.recommendations). Type one the latest results do not carry yet."
                value={recKey ?? ''}
                isReadOnly={readOnly}
                errorText={errors.get('recommendationKey')}
                onChange={(value) => setRecKey(value.trim() ? value : null)}
              />
              {!id ? null : preview?.status === 'ready' && readKey && previewKey === readKey ? <KeyPreview page={preview.page} recKey={readKey} /> : null}
            </>
          ) : null}
        </div>
      </SettingsCard>

      <SettingsCard
        title="RCA sections"
        subtitle="A row-format (v17) result carries quality and SHC rows. The ranked causes and the watch rows are always shown, and the C3S and free lime change is always in the RCA panel's header."
      >
        <div className="st-fields">
          <Checkbox
            label="Quality section"
            help="C3S, free lime, lime level and the other quality rows, as a section of their own."
            checked={line.rcaSections.quality}
            isDisabled={readOnly}
            onChange={(quality) => onChange(patchLine(line, { rcaSections: { ...line.rcaSections, quality } }))}
          />
          <Checkbox
            label="SHC section"
            help="Average SHC by firing point, TSR and the reference they are compared with."
            checked={line.rcaSections.shc}
            isDisabled={readOnly}
            onChange={(shc) => onChange(patchLine(line, { rcaSections: { ...line.rcaSections, shc } }))}
          />
        </div>
      </SettingsCard>

      <SettingsCard title="Latest result" subtitle="Read the way the dashboard reads it.">
        {!id ? (
          <Muted>Choose an insight to see its latest result.</Muted>
        ) : !preview || preview.status === 'loading' ? (
          <Loading label="Reading the insight's results" />
        ) : preview.status === 'error' ? (
          <Notice tone="error" title="The insight's results could not be read" actions={<Button size="sm" label="Try again" onClick={() => setNonce((n) => n + 1)} />}>
            {preview.message}
          </Notice>
        ) : (
          <PreviewBody page={preview.page} at={preview.at} />
        )}
      </SettingsCard>
    </Section>
  )
}

/** The chosen key on the newest result, as the Recommendations panel will show it. */
function KeyPreview({ page, recKey }: { page: RcaPage; recKey: string }) {
  const f = page.findings[0]
  if (!f) return null
  const pub = f.published
  return (
    <div className="st-keypreview">
      <p className="st-text">{`On the newest result (event ${formatFull(f.eventTime)}):`}</p>
      {pub && pub.key === recKey && pub.present ? (
        pub.value ? (
          <PublishedValueView value={pub.value} />
        ) : (
          <Muted>{`${recKey} is there but empty.`}</Muted>
        )
      ) : (
        <Muted>{`This result has no ${recKey}; the panel shows the automatic reading for it.`}</Muted>
      )}
    </div>
  )
}

function PreviewBody({ page, at }: { page: RcaPage; at: number }) {
  const f = page.findings[0]
  if (!f) {
    return (
      <Muted>
        {page.totalCount === 0
          ? 'The insight has no results yet. The dashboard shows no RCA events until it has some.'
          : `None of the latest ${Math.min(PREVIEW_COUNT, page.totalCount)} results is an RCA event (${page.shiftCount} shift summaries${page.malformedCount ? `, ${page.malformedCount} the dashboard cannot read` : ''}).`}
      </Muted>
    )
  }
  const published = f.invocationTime ?? f.eventTime
  return (
    <div className="st-fields">
      <div className="st-icons">
        {f.zone ? <Badge tone="info">{f.zone}</Badge> : null}
        {f.direction ? <Badge tone={f.direction === 'low' ? 'low' : 'high'}>{`C3S ${f.direction}`}</Badge> : null}
        {f.source ? <Badge>{f.source === 'lab' ? 'Run on lab C3S' : 'Run on predicted C3S'}</Badge> : null}
      </div>
      <p className="st-text">
        {`Event ${formatFull(f.eventTime)}${f.c3s != null ? `, C3S ${f.c3s.toFixed(2)} %` : ''}. Published ${published ? `${formatFull(published)} (${formatAge(published, at)})` : 'at an unknown time'}.`}
      </p>
      {f.primaryCause ? <p className="st-text">{`Primary cause: ${f.primaryCause}`}</p> : null}
      {f.rootCauses.length ? (
        <ul className="st-bullets">
          {f.rootCauses.slice(0, 3).map((c) => (
            <li key={c.label} className="st-wrap">{`${c.label}: ${c.text}`}</li>
          ))}
        </ul>
      ) : null}
      {f.recommendations.length ? (
        <ul className="st-bullets">
          {f.recommendations.slice(0, 3).map((r) => (
            <li key={r.label} className="st-wrap">{`${r.label}: ${r.text}`}</li>
          ))}
        </ul>
      ) : null}
      <Muted>{`${page.totalCount} results in all; among the latest ${Math.min(PREVIEW_COUNT, page.totalCount)}: ${page.findings.length} RCA events, ${page.shiftCount} shift summaries${page.malformedCount ? `, ${page.malformedCount} the dashboard cannot read` : ''}.`}</Muted>
    </div>
  )
}
