/**
 * C3S Quality Intelligence dashboard for one line.
 *
 * Three views over the line, as tabs in the top bar:
 *   - Executive View: C3S and free lime distributions and trends, the last shifts and compliance,
 *   - C3S and Free Lime Analysis: the 48-hour classification timeline, the C3S and free lime trends
 *     beside RCA and recommendations, and laboratory quality,
 *   - Trend Analysis: the process and laboratory data around the selected RCA event, and the
 *     Process Parameters comparison.
 *
 * The line (from Settings) selects the devices and RCA insight every load reads. The time picker
 * drives the ranged views; the selected RCA event is shared by all three. A live range reloads
 * every `refreshSeconds` while the browser tab is visible, keeping its data on screen meanwhile.
 *
 * Mounted with `key={line.key}`, so another line starts from a clean state.
 */

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { LoadingState } from '../primitives'

import { ScopeBar } from '../ScopeBar'
import { DataSources, DataSourcesToggle } from '../DataSources'
import { ExecutiveView } from '../ExecutiveView'
import { C3SAnalysisView } from '../C3SAnalysisView'
import { TopBar } from '../shell/TopBar'
import { LineSelect } from '../shell/LineSelect'
import type { LineOption } from '../shell/LineSelect'

import { useDashboardData } from '../../hooks/useDashboardData'
import type { TimeSelection } from '../../hooks/useDashboardData'
import { useEventTrends } from '../../hooks/useEventTrends'
import { useTimeline48 } from '../../hooks/useTimeline48'
import { useEventContext } from '../../hooks/useEventContext'
import { PROCESS_MAX_SPAN_MS } from '../../hooks/useDashboardData'
import { useNow } from '../../hooks/useNow'
import { contextWindow } from '../../lib/eventTrends'
import { applyDataEnd, clampEnd } from '../../config/dataWindow'
import { LineProvider } from '../../config/LineContext'
import type { LineModel } from '../../config/lineModel'
import { MINUTE_MS, formatFull } from '../../lib/time'
import type { RcaFinding } from '../../services/rcaService'
import { DASHBOARD_VIEWS } from '../../services/url-state'
import type { DashboardView } from '../../services/url-state'
import type { OpeningRange } from '../../types/config'

const TrendAnalysis = lazy(() => import('../TrendAnalysis').then((m) => ({ default: m.TrendAnalysis })))

export interface DashboardProps {
  line: LineModel
  lines: readonly LineOption[]
  onLineChange: (id: string) => void
  view: DashboardView
  onViewChange: (view: DashboardView) => void
  openingRange: OpeningRange
  refreshSeconds: number
  onOpenSettings: () => void
  /** Settings failed to reload; the dashboard runs on the settings loaded before. */
  settingsNotice?: { message: string; onRetry: () => void } | null
}

export function Dashboard({
  line,
  lines,
  onLineChange,
  view,
  onViewChange,
  openingRange,
  refreshSeconds,
  onOpenSettings,
  settingsNotice,
}: DashboardProps) {
  // The line's data cut-off is in force before any load below starts: applied during render, ahead
  // of the hooks' effects and state initialisers. Idempotent, so re-renders are harmless.
  applyDataEnd(line.dataEndMs)

  const [selection, setSelectionState] = useState<TimeSelection>({ kind: 'preset', rangeId: openingRange })
  // The 48-hour timeline loads the first time its view is opened, not on the landing view.
  const [analysisOpened, setAnalysisOpened] = useState(view === 'analysis')
  const [pickedId, setPickedId] = useState<string | null>(null)
  // The event Trend Analysis is opened on. Set only by opening one (the RCA panel's "View process
  // trends", or the view's own picker); opening the view itself shows the selected range alone.
  const [trendEventId, setTrendEventId] = useState<string | null>(null)
  const [sourcesOpen, setSourcesOpen] = useState(false)

  const d = useDashboardData(selection, line)
  const now = useNow()

  // A live range reloads on its own; a fixed (custom) range never does.
  const { refresh } = d
  useEffect(() => {
    if (selection.kind !== 'preset') return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, refreshSeconds * 1000)
    return () => window.clearInterval(id)
  }, [selection.kind, refreshSeconds, refresh])

  const setView = (t: DashboardView) => {
    if (t === 'analysis') setAnalysisOpened(true)
    onViewChange(t)
  }
  // From the tab strip, Trend Analysis opens on the selected range with no event.
  const openViewFromBar = (t: DashboardView) => {
    if (t === 'trend') setTrendEventId(null)
    setView(t)
  }
  // An event opened on Trend Analysis becomes the dashboard's selection too.
  const openTrendEvent = (id: string | null) => {
    setTrendEventId(id)
    if (id != null) setPickedId(id)
  }
  // A new range drops the pick, so no view keeps an event from another scope.
  const setSelection = (s: TimeSelection) => {
    setSelectionState(s)
    setPickedId(null)
    setTrendEventId(null)
  }

  // Derived during render: a pick is any event the insight holds (the 48-hour timeline can
  // reach outside the selected range); with no pick, the newest event in the range.
  const selected: RcaFinding | null = useMemo(
    () => (pickedId != null ? d.rcaAll.find((f) => f.id === pickedId) : undefined) ?? d.rca[0] ?? null,
    [d.rca, d.rcaAll, pickedId],
  )

  const trendEvent: RcaFinding | null = useMemo(
    () => (trendEventId != null ? (d.rcaAll.find((f) => f.id === trendEventId) ?? null) : null),
    [d.rcaAll, trendEventId],
  )

  // The insight's targets: the event's own, else the newest result that has them.
  const focus = view === 'trend' ? trendEvent : selected
  const zoneTargets = useMemo(
    () => focus?.targets ?? d.rcaAll.find((f) => f.targets != null)?.targets ?? null,
    [focus, d.rcaAll],
  )

  // Minute data around an event: Trend Analysis charts it around the event it is opened on, and
  // the RCA panel reads the named parameters' values at the selected event from it. Each event's
  // data is kept once fetched.
  const trends = useEventTrends(
    view === 'trend' ? (trendEvent?.eventTime ?? null) : view === 'analysis' ? (selected?.eventTime ?? null) : null,
    line,
  )
  const timeline = useTimeline48(analysisOpened ? d.anchorMs : null, line, d.refreshKey)

  // A range longer than 7 days loads only its newest 7 days of process data (as fetchRangeChunked
  // cuts it, from the data cut-off back). An event opened on Trend Analysis further back than that
  // gets its own 7 days of the range.
  const rangeEnd = d.windowEnd == null ? null : clampEnd(d.windowEnd)
  const loadedStart =
    d.windowStart == null || rangeEnd == null
      ? null
      : rangeEnd - d.windowStart > PROCESS_MAX_SPAN_MS + MINUTE_MS
        ? rangeEnd - PROCESS_MAX_SPAN_MS
        : d.windowStart
  const trendEventMs = view === 'trend' ? (trendEvent?.eventTime ?? null) : null
  const contextW = useMemo(
    () =>
      trendEventMs != null &&
      d.windowStart != null &&
      rangeEnd != null &&
      loadedStart != null &&
      trendEventMs >= d.windowStart &&
      trendEventMs < loadedStart
        ? contextWindow(trendEventMs, { start: d.windowStart, end: rangeEnd }, PROCESS_MAX_SPAN_MS)
        : null,
    [trendEventMs, d.windowStart, rangeEnd, loadedStart],
  )
  const context = useEventContext(contextW, line)

  const isStale = d.anchorMs != null && now - d.anchorMs > d.staleAfterMs
  const loadingAny = d.labLoading || d.rcaLoading || d.processLoading

  const topBar = (
    <TopBar
      title={line.name}
      subtitle={line.plantName}
      lineSelect={lines.length > 1 ? <LineSelect lines={lines} value={line.id} onChange={onLineChange} /> : null}
      nav={
        <div className="tabs tabs--bar" role="tablist" aria-label="Dashboard views">
          {DASHBOARD_VIEWS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={view === t.id}
              aria-controls={`panel-${t.id}`}
              className={`tabs__tab ${view === t.id ? 'is-active' : ''}`}
              onClick={() => openViewFromBar(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
      onRefresh={d.refresh}
      isRefreshing={loadingAny || d.refreshing}
      onOpenSettings={onOpenSettings}
    />
  )

  return (
    <LineProvider line={line}>
      <div className="app">
        {topBar}
        <main className="app__main">
          {settingsNotice ? (
            <div className="notice notice--warn" role="status">
              <strong>Showing the settings loaded before.</strong> Reloading the settings failed: {settingsNotice.message}{' '}
              <button type="button" className="btn btn--sm" onClick={settingsNotice.onRetry}>
                Try again
              </button>
            </div>
          ) : null}

          {d.windowStart == null ? (
            // Nothing can be drawn until the window is known (a preset needs the newest sample).
            <LoadingState message="Loading plant data…" />
          ) : (
            <>
              {isStale && d.anchorMs && selection.kind === 'preset' ? (
                <div className="notice notice--warn" role="status">
                  <strong>Feed is behind.</strong> The newest laboratory sample is {formatFull(d.anchorMs)}. The range below is anchored to that
                  sample rather than to the current time, so the charts show real data instead of an empty range.
                </div>
              ) : null}

              {d.dataError ? (
                <div className="notice notice--error" role="alert">
                  <strong>Plant data unavailable.</strong> {d.dataError.message}
                  {d.dataError.isAuth ? ' Sign in again to continue.' : ''}{' '}
                  <button type="button" className="btn btn--sm" onClick={d.refresh}>
                    Try again
                  </button>
                </div>
              ) : null}

              {/* Directly above each view, so the scope reads as the view's own header. */}
              <ScopeBar
                selection={selection}
                onSelectionChange={setSelection}
                windowStart={d.windowStart}
                windowEnd={d.windowEnd}
                anchorMs={d.anchorMs}
                trailing={
                  <DataSourcesToggle sources={d.sources} windowStart={d.windowStart} open={sourcesOpen} onToggle={() => setSourcesOpen((o) => !o)} />
                }
              />

              {/* What each device holds and returned: the first stop when a panel says "no data". */}
              {sourcesOpen ? <DataSources sources={d.sources} windowStart={d.windowStart} windowEnd={d.windowEnd} now={now} /> : null}

              {view === 'executive' ? (
                <div role="tabpanel" id="panel-executive" aria-labelledby="tab-executive">
                  <ExecutiveView d={d} now={now} targets={zoneTargets} />
                </div>
              ) : view === 'trend' ? (
                <div role="tabpanel" id="panel-trend" aria-labelledby="tab-trend">
                  <Suspense fallback={<LoadingState message="Loading trend analysis…" />}>
                    <TrendAnalysis
                      findings={trendEvent && !d.rca.includes(trendEvent) ? [trendEvent, ...d.rca] : d.rca}
                      event={trendEvent}
                      onSelect={openTrendEvent}
                      range={{
                        start: d.windowStart,
                        end: d.windowEnd ?? d.windowStart,
                        rows: d.processRows,
                        loading: d.processLoading,
                        error: d.processError,
                        thinned: !d.processFull,
                        fetchedStart: loadedStart != null && loadedStart !== d.windowStart ? loadedStart : null,
                        reload: d.refresh,
                      }}
                      rangeLab={{ rows: d.labRows, loading: d.labLoading, error: d.labError, reload: d.refresh }}
                      trends={trends}
                      context={context}
                      zoneTargets={zoneTargets}
                      rcaLoading={d.rcaLoading}
                      rcaError={d.rcaError}
                      anchorMs={d.anchorMs}
                      now={now}
                    />
                  </Suspense>
                </div>
              ) : (
                <div role="tabpanel" id="panel-analysis" aria-labelledby="tab-analysis">
                  <C3SAnalysisView
                    d={d}
                    now={now}
                    selected={selected}
                    onSelectId={setPickedId}
                    targets={zoneTargets}
                    timeline={timeline}
                    eventProcess={{ rows: trends.processRows, loading: trends.processLoading, error: trends.processError }}
                    eventLab={{ rows: trends.labRows, loading: trends.labLoading }}
                    onOpenTrends={() => {
                      // Trend Analysis opens on this event: the range's trends with its RCA analysis.
                      setTrendEventId(selected?.id ?? null)
                      setView('trend')
                      window.scrollTo({ top: 0 })
                    }}
                  />
                </div>
              )}

              <footer className="app__footer">
                <p>
                  Predicted C3S is a model output; actual C3S is the laboratory result. Root cause findings come from the platform&rsquo;s C3S RCA
                  insight ({line.insightId}). Every value is read live from the platform; none is sample or demonstration data.
                </p>
              </footer>
            </>
          )}
        </main>
      </div>
    </LineProvider>
  )
}
