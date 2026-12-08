/**
 * Predicted vs live free lime, drawn with Highcharts, beside the C3S trend and read the same way.
 *
 *   - Live free lime is the line's laboratory free lime (the required `freeLime` role), sampled
 *     hours apart.
 *   - Predicted free lime is the model's (the optional `predictedFreeLime` role). A line that has
 *     not mapped it, or a prediction with no readings in the range, gets the laboratory series
 *     alone and a legend entry that says so, never anything drawn in its place. Expect this: a
 *     newly specified predicted tag often is not reporting yet.
 *
 * The x axis is the selected range in the viewer's time; drag to zoom, Shift-drag to pan, "Reset
 * zoom" to return. The mouse wheel scrolls the page, never the chart. A line breaks across a silence longer than
 * 2.5 × the series' own median sample interval instead of being drawn straight through it. The
 * band and target are the RCA insight's own free lime targets, when it gives them. RCA events sit
 * at the free lime the insight reported for them, in their zone colour.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Highcharts from 'highcharts'
import 'highcharts/modules/accessibility'
import '../lib/highchartsTheme'
import { HighchartsReact } from 'highcharts-react-official'
import type { MatchedSample, Point } from '../lib/series'
import { breakAtGaps, medianIntervalMs } from '../lib/series'
import { DISPLAY_TIMEZONE, MINUTE_MS } from '../lib/time'
import { ZONE_STYLE } from '../lib/zones'
import type { ZoneKey } from '../lib/zones'
import { useLine } from '../config/LineContext'
import { ROLE_LABELS } from '../lib/line-readiness'

/** An RCA event at the free lime the insight reported for it. */
export interface FreeLimeEvent {
  id: string
  t: number
  freeLime: number
  zone: ZoneKey
}

/** The same values as --c-actual / --c-pred in App.css, as on the C3S trend. */
const COLOR = {
  live: '#1f6fd0',
  pred: '#0f9b74',
  band: 'rgba(31, 111, 208, 0.09)',
  grid: '#dfe5ee',
  text: '#7b8799',
  ink: '#0f1b2d',
}

/** A line breaks across a silence longer than this many of the series' own sample intervals. */
export const GAP_FACTOR = 2.5

const NO_EVENTS: readonly FreeLimeEvent[] = []

/**
 * Plot-line methods exist on every Highcharts axis at runtime but are not in this version's
 * `Axis` typings. Moving the selected-event line this way, not through the options, keeps the
 * user's zoom when another event is selected.
 */
type PlotLineAxis = Highcharts.Axis & {
  addPlotLine: (options: Highcharts.XAxisPlotLinesOptions) => unknown
  removePlotLine: (id: string) => void
}

export function FreeLimeTrend({
  predicted,
  live,
  matched,
  band,
  target,
  windowStart,
  windowEnd,
  selectedTime,
  events = NO_EVENTS,
  onSelectEvent,
  fill = false,
}: {
  predicted: readonly Point[]
  live: readonly Point[]
  matched: readonly MatchedSample[]
  /** The insight's free lime band. */
  band: { low: number; high: number } | null
  /** The insight's free lime target. */
  target: number | null
  windowStart: number | null
  windowEnd: number | null
  /** The selected RCA event, marked with a dashed line. */
  selectedTime: number | null
  events?: readonly FreeLimeEvent[]
  onSelectEvent?: (id: string) => void
  /** Grow to the height of the box it sits in (at least 300 px) instead of a fixed 300 px. */
  fill?: boolean
}) {
  const line = useLine()
  const liveKey = line.freeLime
  const predKey = line.predictedFreeLime
  const LIVE_LABEL = line.label(liveKey)
  const PRED_LABEL = predKey ? line.label(predKey) : ROLE_LABELS.predictedFreeLime

  const chartRef = useRef<HighchartsReact.RefObject>(null)
  const onSelectEventRef = useRef(onSelectEvent)
  useEffect(() => {
    onSelectEventRef.current = onSelectEvent
  }, [onSelectEvent])

  // Whether the view is narrower than the range, so Reset zoom shows only when it does something.
  const [zoomed, setZoomed] = useState(false)
  const windowRef = useRef({ start: windowStart, end: windowEnd })
  useEffect(() => {
    windowRef.current = { start: windowStart, end: windowEnd }
  }, [windowStart, windowEnd])

  const options = useMemo<Highcharts.Options>(() => {
    const predGap = medianIntervalMs(predicted)
    const liveGap = medianIntervalMs(live)
    const matchedByTime = new Map(matched.map((m) => [m.labTime, m]))
    const eventByTime = new Map(events.map((e) => [e.t, e]))

    return {
      chart: {
        // The same 300 as the C3S trend: the two stand side by side.
        height: fill ? undefined : 300,
        spacing: [12, 12, 8, 4],
        style: { fontFamily: 'inherit' },
        backgroundColor: 'transparent',
        zooming: {
          type: 'x',
          // Hidden: the page renders its own reset button, as on the C3S trend.
          resetButton: { theme: { style: { display: 'none' } } },
        },
        panning: { enabled: true, type: 'x' },
        panKey: 'shift',
      },
      title: { text: undefined },
      legend: { enabled: false }, // the page's own legend below names the series
      time: { timezone: DISPLAY_TIMEZONE },
      accessibility: { description: `${PRED_LABEL} against ${LIVE_LABEL} over the selected range.` },
      xAxis: {
        type: 'datetime',
        min: windowStart ?? undefined,
        max: windowEnd ?? undefined,
        minRange: 15 * MINUTE_MS,
        lineColor: COLOR.grid,
        tickColor: COLOR.grid,
        crosshair: { width: 1, color: COLOR.grid },
        labels: {
          style: { color: COLOR.text, fontSize: '10px' },
          // 24-hour clock, with the date at each midnight, as on the C3S trend.
          formatter() {
            const t = this.value as number
            const clock = Highcharts.dateFormat('%H:%M', t)
            return clock === '00:00' ? Highcharts.dateFormat('%e %b', t).trim() : clock
          },
        },
        // The selected event's line is added and moved without touching the zoom (see below).
        plotLines: [],
        events: {
          afterSetExtremes(e) {
            const { start, end } = windowRef.current
            if (start == null || end == null) return
            setZoomed(Math.abs(e.min - start) > 1 || Math.abs(e.max - end) > 1)
          },
        },
      },
      yAxis: {
        title: { text: undefined },
        gridLineColor: COLOR.grid,
        labels: { style: { color: COLOR.text, fontSize: '10px' }, format: '{value:.2f}' },
        startOnTick: false,
        endOnTick: false,
        // Keep the band in view even when the readings sit away from it.
        softMin: band?.low,
        softMax: band?.high,
        plotBands: band ? [{ from: band.low, to: band.high, color: COLOR.band, zIndex: 0 }] : [],
        plotLines: target != null ? [{ value: target, color: COLOR.text, width: 1, dashStyle: 'Dash', zIndex: 1 }] : [],
      },
      tooltip: {
        shared: true,
        useHTML: true,
        borderColor: COLOR.grid,
        formatter() {
          const x = this.x as number
          const rows = (this.points ?? [])
            .filter((p) => p.series.options.id !== 'rca-events')
            .map(
              (p) =>
                `<div style="display:flex;gap:12px;justify-content:space-between">` +
                `<span><span style="color:${p.color}">●</span> ${p.series.name}</span>` +
                `<strong>${(p.y as number).toFixed(2)}%</strong></div>`,
            )
            .join('')
          const m = matchedByTime.get(x)
          const extra = m
            ? m.error != null
              ? `<div style="color:${COLOR.text}">Error ${m.error >= 0 ? '+' : ''}${m.error.toFixed(2)} pp</div>`
              : `<div style="color:${COLOR.text}">No prediction within tolerance</div>`
            : ''
          const ev = eventByTime.get(x)
          const evRow = ev
            ? `<div style="margin-top:4px;border-top:1px solid ${COLOR.grid};padding-top:4px">` +
              `<span style="color:${ZONE_STYLE[ev.zone].fill}">◆</span> RCA event · <b>${ev.zone}</b> · free lime ${ev.freeLime.toFixed(2)}%</div>`
            : ''
          return (
            `<div style="font-size:12px"><div style="font-weight:650;margin-bottom:4px">` +
            `${Highcharts.dateFormat('%e %b %Y, %H:%M', x)}</div>${rows}${extra}${evRow}</div>`
          )
        },
      },
      plotOptions: { series: { animation: false, states: { inactive: { opacity: 1 } } } },
      series: [
        {
          type: 'line',
          id: 'predicted',
          name: PRED_LABEL,
          color: COLOR.pred,
          lineWidth: 1.75,
          marker: { enabled: false, symbol: 'circle', states: { hover: { enabled: true, radius: 3 } } },
          data: breakAtGaps(predicted, predGap == null ? null : predGap * GAP_FACTOR),
          zIndex: 1,
        },
        {
          type: 'line',
          id: 'live',
          name: LIVE_LABEL,
          color: COLOR.live,
          lineWidth: 2,
          marker: { enabled: true, symbol: 'circle', radius: 3.5, lineColor: '#fff', lineWidth: 1.5 },
          data: breakAtGaps(live, liveGap == null ? null : liveGap * GAP_FACTOR),
          zIndex: 2,
        },
        {
          type: 'scatter',
          id: 'rca-events',
          name: 'RCA events',
          cursor: 'pointer',
          data: events.map((e) => ({
            x: e.t,
            y: e.freeLime,
            id: e.id,
            marker: { symbol: 'diamond', radius: 6, fillColor: ZONE_STYLE[e.zone].fill, lineColor: '#fff', lineWidth: 1.5 },
          })),
          point: {
            events: {
              click() {
                onSelectEventRef.current?.(String(this.options.id))
              },
            },
          },
          stickyTracking: false,
          zIndex: 4,
        },
      ],
    }
  }, [predicted, live, matched, band, target, windowStart, windowEnd, events, fill, LIVE_LABEL, PRED_LABEL])

  // New data or a new range draws the chart at full extent again (as the C3S trend does).
  useEffect(() => {
    setZoomed(false)
  }, [options])

  // Mark the selected event without rebuilding the chart, so zoom is kept.
  useEffect(() => {
    const axis = chartRef.current?.chart?.xAxis[0] as PlotLineAxis | undefined
    if (!axis) return
    axis.removePlotLine('selected')
    if (selectedTime != null) {
      axis.addPlotLine({ id: 'selected', value: selectedTime, color: COLOR.ink, width: 1, dashStyle: 'ShortDash', zIndex: 3 })
    }
  }, [selectedTime, options])

  if (predicted.length === 0 && live.length === 0) {
    return (
      <div className="state state--empty">
        <p className="state__msg">No free lime readings in this range.</p>
        <p className="state__hint">
          {predKey
            ? `Neither ${LIVE_LABEL} (${liveKey}) nor ${PRED_LABEL} (${predKey}) reported in the selected range.`
            : `${LIVE_LABEL} (${liveKey}) reported nothing in the selected range, and no predicted free lime is mapped for this line (Settings → Roles).`}{' '}
          Pick a longer range, or one of the &ldquo;Last &hellip;&rdquo; ranges, which end at the newest data.
        </p>
      </div>
    )
  }

  return (
    <div className={`timeline freelime ${fill ? 'timeline--fill' : ''}`}>
      <HighchartsReact ref={chartRef} highcharts={Highcharts} options={options} containerProps={{ className: 'timeline__chart' }} />

      {zoomed ? (
        <div className="timeline__tools">
          <button type="button" className="btn btn--sm" onClick={() => chartRef.current?.chart.zoomOut()}>
            Reset zoom
          </button>
        </div>
      ) : null}

      <ul className="legend">
        <li title={liveKey}>
          <span className="dot dot--actual" /> {LIVE_LABEL}
        </li>
        {predicted.length > 0 ? (
          <li title={predKey ?? undefined}>
            <span className="dot dot--pred" /> {PRED_LABEL}
          </li>
        ) : predKey ? (
          <li className="legend__muted freelime__no-pred">
            {PRED_LABEL} ({predKey}): no readings in this range
          </li>
        ) : (
          <li className="legend__muted freelime__no-pred">{PRED_LABEL}: not mapped for this line (Settings → Roles)</li>
        )}
        {events.length > 0 ? (
          <li>
            <span className="legend__diamond" /> RCA event (zone colour)
          </li>
        ) : null}
        {band ? (
          <li>
            <span className="swatch swatch--band" /> Band {band.low.toFixed(2)}–{band.high.toFixed(2)}%
            {target != null ? `, target ${target}` : ''} · from RCA insight
          </li>
        ) : (
          <li className="legend__muted">No free lime band supplied by the insight</li>
        )}
      </ul>
    </div>
  )
}
