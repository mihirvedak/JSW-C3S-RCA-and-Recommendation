/**
 * Several process parameters on one time axis, for comparing them.
 *
 *   - Overlay: one plot, one y axis per unit. Parameters with the same unit share an axis, so their
 *     levels compare directly; different units each get their own scale.
 *   - Stacked: one strip per parameter, one above the other, sharing the time axis, the zoom and the
 *     event line, so shapes and timing line up without scales fighting.
 *
 * The viewer's time on the x axis, a shared tooltip with every parameter's reading at that moment,
 * gaps left as gaps, the RCA event marked, drag to zoom with Highcharts' own Reset zoom.
 */

import { useMemo } from 'react'
import Highcharts from 'highcharts'
import 'highcharts/modules/accessibility'
import '../lib/highchartsTheme'
import { HighchartsReact } from 'highcharts-react-official'
import type { Point } from '../lib/series'
import { breakAtGaps, medianIntervalMs } from '../lib/series'
import { DISPLAY_TIMEZONE, HOUR_MS, MINUTE_MS } from '../lib/time'
import type { CompareMode } from '../lib/paramGroups'

export interface CompareSeries {
  /** Sensor key (`DEVICE:SENSOR`). */
  key: string
  label: string
  unit: string | null
  color: string
  points: readonly Point[]
}

const COLOR = { event: '#d6324b', after: 'rgba(214, 50, 75, 0.06)', grid: '#dfe5ee', text: '#7b8799' }

/** A line breaks across a silence longer than this many of the parameter's own sample intervals. */
const GAP_FACTOR = 3

const fmt = (v: number) => v.toFixed(Math.abs(v) >= 100 ? 1 : 2)

/** Height of one stacked strip, and of the overlay plot. */
const STRIP_PX = 130
const OVERLAY_PX = 340

export function CompareChart({
  series,
  mode,
  windowStart,
  windowEnd,
  eventMs,
  minGapMs,
}: {
  series: readonly CompareSeries[]
  mode: CompareMode
  windowStart: number
  windowEnd: number
  /** The open RCA event, or null. */
  eventMs: number | null
  /** Never break a line over a shorter silence than this (e.g. 15 min for 5-minute buckets). */
  minGapMs: number
}) {
  const stacked = mode === 'stacked' && series.length > 1
  const height = stacked ? series.length * STRIP_PX + 70 : OVERLAY_PX

  const options = useMemo<Highcharts.Options>(() => {
    const short = windowEnd - windowStart <= 3 * HOUR_MS
    const marker = eventMs != null && eventMs >= windowStart && eventMs <= windowEnd ? eventMs : null

    // Overlay: one axis per unit (a parameter with no unit gets its own). Stacked: one per parameter.
    const axisKeys: string[] = []
    const axisOf = series.map((s) => {
      const k = stacked ? s.key : (s.unit ?? `#${s.key}`)
      if (!axisKeys.includes(k)) axisKeys.push(k)
      return axisKeys.indexOf(k)
    })
    const n = axisKeys.length
    // Stacked strips: equal heights with a fixed ~32 px gap between them, room for each strip's
    // title so it never sits on the strip above. Plot height ≈ chart height − margins − x axis.
    const plotPx = height - 24 - 40
    const gapPct = n > 1 ? Math.min(20, (32 / plotPx) * 100) : 0
    const stripPct = (100 - (n - 1) * gapPct) / n
    const yAxis: Highcharts.YAxisOptions[] = axisKeys.map((k, i) => {
      const members = series.filter((_, j) => axisOf[j] === i)
      const only = members.length === 1 ? members[0] : null
      const title = stacked ? (only?.unit ? `${only.label} (${only.unit})` : (only?.label ?? '')) : k.startsWith('#') ? (only?.label ?? '') : k
      const tint = only ? only.color : COLOR.text
      return {
        title: {
          text: title,
          style: { color: tint, fontSize: '10px', fontWeight: '600', whiteSpace: 'nowrap', textOverflow: 'none' },
          ...(stacked ? { align: 'high' as const, rotation: 0, offset: 0, y: -8, x: -4, textAlign: 'left' as const, reserveSpace: false } : {}),
        },
        labels: { style: { color: tint, fontSize: '10px' } },
        gridLineColor: COLOR.grid,
        startOnTick: false,
        endOnTick: false,
        ...(stacked
          ? { top: `${i * (stripPct + gapPct)}%`, height: `${stripPct}%`, offset: 0, lineWidth: 1, lineColor: COLOR.grid }
          : { opposite: i % 2 === 1, gridLineWidth: i === 0 ? 1 : 0 }),
      }
    })

    return {
      chart: {
        height,
        spacing: [stacked ? 18 : 12, 12, 10, 4],
        marginTop: stacked ? 24 : undefined,
        style: { fontFamily: 'inherit' },
        backgroundColor: 'transparent',
        zooming: { type: 'x' },
      },
      title: { text: undefined },
      credits: { enabled: false },
      legend: { enabled: false }, // the chips above the chart name and colour each parameter
      time: { timezone: DISPLAY_TIMEZONE },
      accessibility: {
        description: `${series.map((s) => s.label).join(', ')} compared over the selected time range.`,
      },
      xAxis: {
        type: 'datetime',
        min: windowStart,
        max: windowEnd,
        lineColor: COLOR.grid,
        tickColor: COLOR.grid,
        crosshair: { width: 1, color: COLOR.grid },
        labels: {
          style: { color: COLOR.text, fontSize: '10px', whiteSpace: 'nowrap', textOverflow: 'none' },
          formatter() {
            const t = this.value as number
            const clock = Highcharts.dateFormat('%H:%M', t)
            return !short && clock === '00:00' ? Highcharts.dateFormat('%e %b', t).trim() : clock
          },
        },
        plotBands: marker == null ? [] : [{ from: marker, to: Math.min(marker + 30 * MINUTE_MS, windowEnd), color: COLOR.after, zIndex: 0 }],
        plotLines:
          marker == null
            ? []
            : [
                {
                  value: marker,
                  color: COLOR.event,
                  width: 2,
                  zIndex: 4,
                  label: {
                    text: `Event ${Highcharts.dateFormat(short ? '%H:%M' : '%e %b %H:%M', marker)}`,
                    rotation: 0,
                    verticalAlign: 'top',
                    textAlign: marker > (windowStart + windowEnd) / 2 ? 'right' : 'left',
                    x: marker > (windowStart + windowEnd) / 2 ? -4 : 4,
                    y: 10,
                    style: { color: COLOR.event, fontSize: '10px', fontWeight: '700' },
                  },
                },
              ],
      },
      yAxis,
      tooltip: {
        shared: true,
        useHTML: true,
        borderColor: COLOR.grid,
        formatter() {
          const x = this.x as number
          const rows = (this.points ?? [])
            .map((p) => {
              const s = series[p.series.index]
              return (
                `<div style="display:flex;gap:12px;justify-content:space-between">` +
                `<span><span style="color:${p.color}">●</span> ${p.series.name}</span>` +
                `<strong>${fmt(p.y as number)}${s?.unit ? ` ${s.unit}` : ''}</strong></div>`
              )
            })
            .join('')
          return `<div style="font-size:12px"><div style="font-weight:650;margin-bottom:4px">${Highcharts.dateFormat('%e %b %Y, %H:%M', x)}</div>${rows}</div>`
        },
      },
      plotOptions: { series: { animation: false, states: { inactive: { opacity: 1 } } } },
      series: series.map((s, i) => {
        const gap = medianIntervalMs(s.points)
        return {
          type: 'line' as const,
          id: s.key,
          name: s.label,
          color: s.color,
          yAxis: axisOf[i],
          lineWidth: 1.5,
          marker: { enabled: false, symbol: 'circle', states: { hover: { enabled: true, radius: 3 } } },
          data: breakAtGaps(s.points, Math.max(minGapMs, (gap ?? MINUTE_MS) * GAP_FACTOR)),
        }
      }),
    }
  }, [series, stacked, height, windowStart, windowEnd, eventMs, minGapMs])

  return (
    <div className="compare__chart">
      {/* A new pick or mode is a new chart: an update would merge the old axes into the new ones. */}
      <HighchartsReact
        key={`${stacked ? 'stacked' : 'overlay'}:${series.map((s) => s.key).join(',')}`}
        highcharts={Highcharts}
        options={options}
      />
    </div>
  )
}
