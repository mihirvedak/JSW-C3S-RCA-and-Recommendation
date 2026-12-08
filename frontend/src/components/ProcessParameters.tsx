/**
 * Process Parameters (Trend Analysis): pick process parameters of the line and compare them.
 *
 *   - Every process sensor reporting in the window, grouped by the sections its device's tag map
 *     gives, searchable by name, section, device or tag. Tags the devices report that no tag map
 *     names are listed too, under "Unnamed signals", by category and position, never by an
 *     invented name. Tick up to MAX_COMPARED; they are drawn together, overlaid (one axis per
 *     unit) or stacked (one strip each), with the RCA event marked.
 *   - Parameter groups: the line's named sets, set up in Settings, applied with one click.
 *   - Own time range: by default the panel follows Trend Analysis (the selected range or the event
 *     window) and fetches nothing. Its own picker, the same control as the scope bar, loads any
 *     other range for this panel alone; "Follow Trend Analysis" goes back.
 *   - Under the chart, a table per parameter: latest, min, mean, max, standard deviation, readings,
 *     and how closely it moves with the first parameter picked (Pearson r on shared timestamps,
 *     with the number of pairs). The compared readings download as CSV.
 *
 * The pick and the chart mode are remembered in this browser, per line.
 */

import { useMemo, useState } from 'react'
import { useLine } from '../config/LineContext'
import type { SensorDef } from '../config/lineModel'
import { extractSeries } from '../lib/series'
import type { TimestampRow } from '../lib/series'
import { COMPARE_PALETTE, MAX_COMPARED, compareCsv, correlationWord, pearson, seriesStats } from '../lib/compare'
import type { CompareMode } from '../lib/paramGroups'
import { DISPLAY_TIMEZONE, epochToWallClock, formatAge, formatFull, formatStamp } from '../lib/time'
import type { TimeSelection } from '../hooks/useDashboardData'
import { resolveSelection, useProcessRange } from '../hooks/useProcessRange'
import type { TimeWindow } from '../hooks/useProcessRange'
import { useParameterGroups, useStoredPick } from '../hooks/useParameterGroups'
import type { ApplicableGroup } from '../hooks/useParameterGroups'
import { CompareChart } from './CompareChart'
import type { CompareSeries } from './CompareChart'
import { ParameterGroupsBar } from './ParameterGroupsBar'
import { TimeRangePicker } from './TimeRangePicker'
import { EmptyState, ErrorState, LoadingState, Panel } from './primitives'

/** Natural order, so "Cooler Fan 2" sorts before "Cooler Fan 10". */
const byLabel = (a: SensorDef, b: SensorDef) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })

const UNNAMED = { id: '__unnamed', label: 'Unnamed signals' }

interface Section {
  id: string
  label: string
  items: SensorDef[]
}

const fmt = (v: number) => v.toFixed(Math.abs(v) >= 100 ? 1 : 2)

function downloadText(fileName: string, text: string) {
  // A byte-order mark so spreadsheet programs read units like "°C" correctly.
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const wall = (ms: number) => epochToWallClock(ms).replace('T', ' ')

export function ProcessParameters({
  pageRows,
  pageWindow,
  pageLoading,
  pageError,
  onRetry,
  pageScope,
  pageMaxGapMs,
  eventMs,
  anchorMs,
  now,
}: {
  /** The process rows Trend Analysis holds for its window. */
  pageRows: readonly TimestampRow[]
  pageWindow: TimeWindow
  pageLoading: boolean
  pageError: { message: string } | null
  onRetry: () => void
  /** "the selected range", "the event window", … */
  pageScope: string
  pageMaxGapMs: number
  eventMs: number | null
  /** Newest sample on the line; the picker's "Last …" presets end here. */
  anchorMs: number | null
  now: number
}) {
  const line = useLine()

  // ---- time range: follow Trend Analysis, or this panel's own ----
  const [ownSelection, setOwnSelection] = useState<TimeSelection | null>(null)
  const ownWindow = ownSelection ? resolveSelection(ownSelection, anchorMs, pageWindow) : null
  const own = useProcessRange(line, line.processDevices, ownWindow)
  const following = ownSelection == null
  const rows = following ? pageRows : own.rows
  const win: TimeWindow = following ? pageWindow : (own.shown ?? pageWindow)
  const loading = following ? pageLoading : own.loading
  const error = following ? (pageError?.message ?? null) : own.error
  const scope = following ? pageScope : 'this range'
  const minGapMs = following ? pageMaxGapMs : own.maxGapMs

  // ---- the list: sensors reporting in the window, with their newest reading there ----
  const latest = useMemo(() => {
    const out = new Map<string, { value: number; time: number }>()
    for (const r of rows) {
      if (r.t < win.start || r.t > win.end) continue
      for (const [key, value] of Object.entries(r.values)) out.set(key, { value, time: r.t })
    }
    return out
  }, [rows, win.start, win.end])

  const listed = useMemo(() => line.groups('process'), [line])
  const listedCount = useMemo(() => listed.reduce((n, g) => n + g.sensors.length, 0), [listed])
  const sections = useMemo<Section[]>(() => {
    const out: Section[] = listed
      .map((g) => ({ id: g.id, label: g.label, items: g.sensors.filter((s) => latest.has(s.key)).sort(byLabel) }))
      .filter((g) => g.items.length > 0)
    const unnamed: SensorDef[] = []
    for (const key of latest.keys()) {
      if (line.sensorByKey(key) || line.isHidden(key)) continue
      const def = line.describe(key)
      if (def.kind === 'process') unnamed.push(def)
    }
    if (unnamed.length) out.push({ ...UNNAMED, items: unnamed.sort(byLabel) })
    return out
  }, [listed, latest, line])
  const reporting = useMemo(() => sections.flatMap((g) => g.items), [sections])
  // Every process sensor the line lists, reporting or not: what a group can be applied from.
  const known = useMemo(() => new Set(line.processSensors.map((s) => s.key)), [line])

  const labelOf = (key: string) => {
    const def = line.describe(key)
    return def.name == null ? `${line.deviceLabel(def.devID)} · ${def.label}` : def.label
  }

  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const filtered = q
    ? sections
        .map((g) => ({
          ...g,
          items: g.items.filter(
            (s) =>
              s.key.toLowerCase().includes(q) ||
              s.label.toLowerCase().includes(q) ||
              g.label.toLowerCase().includes(q) ||
              line.deviceLabel(s.devID).toLowerCase().includes(q),
          ),
        }))
        .filter((g) => g.items.length > 0)
    : sections

  // ---- the pick: remembered; until the viewer picks, the first parameter listed ----
  const [stored, setStored] = useStoredPick(line.key)
  const firstListed = reporting[0]?.key
  // Memoised: a fresh array each render would rebuild the chart (and drop its zoom) on every tick.
  const storedKeys = stored?.keys
  const selected = useMemo(() => storedKeys ?? (firstListed ? [firstListed] : []), [storedKeys, firstListed])
  const mode: CompareMode = stored?.mode ?? 'overlay'
  const setSelected = (keys: string[]) => setStored({ keys, mode })
  const setMode = (m: CompareMode) => setStored({ keys: selected, mode: m })
  const toggle = (key: string) =>
    setSelected(selected.includes(key) ? selected.filter((x) => x !== key) : selected.length < MAX_COMPARED ? [...selected, key] : selected)

  const groups = useParameterGroups(line, known)
  const applyGroup = (g: ApplicableGroup) => setSelected(g.keys)

  const colorOf = (key: string) => COMPARE_PALETTE[selected.indexOf(key) % COMPARE_PALETTE.length]

  const series = useMemo<CompareSeries[]>(
    () =>
      selected.map((key, i) => ({
        key,
        label: labelOf(key),
        unit: line.unit(key),
        color: COMPARE_PALETTE[i % COMPARE_PALETTE.length],
        points: extractSeries(rows, key).filter((p) => p.t >= win.start && p.t <= win.end),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelOf reads `line`
    [selected, rows, win.start, win.end, line],
  )

  const table = useMemo(
    () =>
      series.map((s, i) => ({
        s,
        stats: seriesStats(s.points),
        corr: i === 0 ? null : pearson(series[0].points, s.points),
      })),
    [series],
  )

  const downloadCsv = () => {
    const csv = compareCsv(
      rows,
      series.map((s) => ({ key: s.key, label: s.label, unit: s.unit })),
      win.start,
      win.end,
      wall,
      `Time (${DISPLAY_TIMEZONE})`,
    )
    const stamp = (ms: number) => epochToWallClock(ms).replace(/[:T]/g, '-')
    downloadText(`process-parameters_${line.id}_${stamp(win.start)}_${stamp(win.end)}.csv`, csv)
  }

  const picker = (
    <div className="pparams__range">
      <TimeRangePicker
        selection={ownSelection ?? { kind: 'custom', start: pageWindow.start, end: pageWindow.end }}
        onChange={setOwnSelection}
        windowStart={win.start}
        windowEnd={win.end}
        anchorMs={anchorMs}
      />
      {following ? (
        <span className="pparams__follow-note">Follows Trend Analysis</span>
      ) : (
        <button type="button" className="btn btn--sm" onClick={() => setOwnSelection(null)}>
          Follow Trend Analysis
        </button>
      )}
    </div>
  )

  return (
    <Panel title="Process Parameters" actions={picker} className="pparams-panel">
      {!following && own.capped ? (
        <p className="notice notice--warn pparams__note" role="status">
          Process data loads up to 7 days at a time: showing {formatFull(win.start)} to {formatFull(win.end)}.
        </p>
      ) : null}
      {line.processDevices.length === 0 ? (
        <EmptyState message={`No process device is set up for ${line.name}.`} hint="Add the line's process devices in Settings → Devices." />
      ) : loading ? (
        <LoadingState message="Loading process parameters…" />
      ) : error ? (
        <ErrorState message="Process data unavailable" detail={error} onRetry={following ? onRetry : own.reload} />
      ) : rows.length === 0 || reporting.length === 0 ? (
        <EmptyState message={`No process readings in ${scope}.`} hint="Pick a longer range, or one of the “Last …” ranges, which end at the newest data." />
      ) : (
        <div className="process pparams">
          <div className="process__list">
            <input
              type="search"
              className="process__search"
              placeholder="Filter process sensors…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter process sensors"
            />
            <p className="process__count">
              {reporting.length} sensor{reporting.length === 1 ? '' : 's'} reporting in {scope}
              {listedCount ? ` · ${listedCount} named in the line's set-up` : ''}
            </p>
            <p className="pparams__picked">
              <span>
                {selected.length} of {MAX_COMPARED} picked
              </span>
              {selected.length > 0 ? (
                <button type="button" className="pparams__clear" onClick={() => setSelected([])}>
                  Clear
                </button>
              ) : null}
            </p>
            <ul className="process__items">
              {filtered.length === 0 ? <li className="process__none">No sensors match.</li> : null}
              {filtered.map((g) => (
                <li key={g.id} className="process__section">
                  <h4 className="process__group">
                    {g.label}
                    <span className="process__group-count">{g.items.length}</span>
                  </h4>
                  <ul>
                    {g.items.map((s) => {
                      const r = latest.get(s.key)
                      const on = selected.includes(s.key)
                      const full = !on && selected.length >= MAX_COMPARED
                      return (
                        <li key={s.key}>
                          <label
                            className={`process__item pparams__item ${on ? 'is-active' : ''} ${full ? 'is-disabled' : ''}`}
                            title={full ? `At most ${MAX_COMPARED} parameters at once` : s.key}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={full}
                              onChange={() => toggle(s.key)}
                              style={on ? { accentColor: colorOf(s.key) } : undefined}
                            />
                            <span className="process__item-name">{s.name == null ? `${line.deviceLabel(s.devID)} · ${s.label}` : s.label}</span>
                            <span className="process__item-val">
                              {r == null ? '—' : r.value.toFixed(2)}
                              {s.unit ? <span className="process__item-unit"> {s.unit}</span> : null}
                            </span>
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          </div>

          <div className="process__detail pparams__detail">
            <ParameterGroupsBar groups={groups} selected={selected} onApply={applyGroup} lineId={line.id} labelOf={labelOf} />

            {selected.length === 0 ? (
              <EmptyState message="Tick one or more parameters in the list to chart and compare them, or apply a group." />
            ) : (
              <>
                <div className="pparams__bar">
                  <ul className="pparams__chips" aria-label="Parameters compared">
                    {series.map((s) => (
                      <li key={s.key} className="pchip" title={s.key}>
                        <span className="pchip__dot" style={{ background: s.color }} aria-hidden="true" />
                        {s.label}
                        {s.unit ? <span className="pchip__unit"> {s.unit}</span> : null}
                        {s.points.length === 0 ? <span className="pchip__none"> · no readings</span> : null}
                        <button type="button" className="pchip__remove" aria-label={`Remove ${s.label}`} onClick={() => toggle(s.key)}>
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="pparams__tools">
                    <div className="toggle" role="group" aria-label="Chart layout">
                      {(
                        [
                          ['overlay', 'Overlay'],
                          ['stacked', 'Stacked'],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          className={`toggle__btn ${mode === m ? 'is-active' : ''}`}
                          aria-pressed={mode === m}
                          disabled={selected.length < 2}
                          onClick={() => setMode(m)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="btn btn--sm" onClick={downloadCsv}>
                      Download CSV
                    </button>
                  </div>
                </div>

                <CompareChart series={series} mode={mode} windowStart={win.start} windowEnd={win.end} eventMs={eventMs} minGapMs={minGapMs} />

                <div className="pparams__table-wrap">
                  <table className="pparams__table">
                    <caption>
                      Over {scope} ({formatStamp(win.start)} – {formatStamp(win.end)})
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Parameter</th>
                        <th scope="col">Latest</th>
                        <th scope="col">Min</th>
                        <th scope="col">Mean</th>
                        <th scope="col">Max</th>
                        <th scope="col" title="Standard deviation">
                          Std dev
                        </th>
                        <th scope="col">Readings</th>
                        <th scope="col" title={`Pearson correlation with ${series[0]?.label}, on the timestamps where both reported`}>
                          r vs {series[0]?.label}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.map(({ s, stats, corr }, i) => (
                        <tr key={s.key}>
                          <th scope="row">
                            <span className="pchip__dot" style={{ background: s.color }} aria-hidden="true" />
                            {s.label}
                            {s.unit ? <span className="pchip__unit"> {s.unit}</span> : null}
                          </th>
                          {stats ? (
                            <>
                              <td title={formatFull(stats.latest.t)}>
                                {fmt(stats.latest.v)}
                                <span className="pparams__age"> {formatAge(stats.latest.t, now)}</span>
                              </td>
                              <td>{fmt(stats.min)}</td>
                              <td>{fmt(stats.mean)}</td>
                              <td>{fmt(stats.max)}</td>
                              <td>{fmt(stats.std)}</td>
                              <td>{stats.n.toLocaleString('en-IN')}</td>
                            </>
                          ) : (
                            <td colSpan={6} className="muted">
                              No readings in {scope}
                            </td>
                          )}
                          <td>
                            {i === 0 ? (
                              <span className="muted">reference</span>
                            ) : corr ? (
                              <span title={`${corr.pairs.toLocaleString('en-IN')} paired readings`}>
                                {corr.r >= 0 ? '+' : '−'}
                                {Math.abs(corr.r).toFixed(2)} <span className="muted">{correlationWord(corr.r)}</span>
                                <span className="pparams__pairs"> · {corr.pairs.toLocaleString('en-IN')} pairs</span>
                              </span>
                            ) : (
                              <span className="muted" title="Fewer than 3 shared readings, or a flat parameter">
                                —
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted small">
                  Drag across the chart to zoom. Correlation shows how closely two parameters move together over this range; it
                  does not show that one causes the other.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
