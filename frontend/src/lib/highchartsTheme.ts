/**
 * What every chart in the app shares, set once on the Highcharts instance. Each chart module
 * imports this file for its side effect, so the options hold whichever chart loads first.
 *
 *   - The accessibility module, loaded here once for every chart.
 *   - Times on the viewer's time zone.
 *   - No "Highcharts.com" credit under the plot.
 *   - The mouse wheel never zooms: scrolling over a chart scrolls the page. Zoom is a drag across
 *     the plot (Shift-drag pans), and Reset zoom returns to the whole range. The mouse-wheel-zoom
 *     module is not loaded anywhere; the option is set as well, so a chart can never pick it up.
 *   - Highcharts' own Reset zoom button looks like the app's small button. SVG cannot read the CSS
 *     variables, so their values are repeated in `CHART_TOKENS` (App.css `:root` is the source).
 */

import Highcharts from 'highcharts'
// Every chart gets the accessibility module (keyboard and screen-reader access), whichever loads first.
import 'highcharts/modules/accessibility'
import { DISPLAY_TIMEZONE } from './time'

/** App.css token values for chart options (SVG attributes cannot use CSS variables). */
export const CHART_TOKENS = {
  surface: '#ffffff',
  surface2: '#f7f9fc',
  border: '#dfe5ee',
  borderStrong: '#c8d2e0',
  ink: '#0f1b2d',
  ink2: '#46556b',
  ink3: '#7b8799',
  brand: '#0b4da2',
} as const

Highcharts.setOptions({
  time: { timezone: DISPLAY_TIMEZONE },
  credits: { enabled: false },
  lang: { thousandsSep: '', resetZoom: 'Reset zoom', resetZoomTitle: 'Show the whole range' },
  chart: {
    style: { fontFamily: 'inherit' },
    zooming: {
      mouseWheel: { enabled: false },
      resetButton: {
        position: { align: 'right', verticalAlign: 'top', x: -4, y: 4 },
        theme: {
          fill: CHART_TOKENS.surface,
          stroke: CHART_TOKENS.borderStrong,
          'stroke-width': 1,
          r: 6,
          padding: 6,
          style: { color: CHART_TOKENS.ink, fontSize: '12px', fontWeight: '500' },
          states: { hover: { fill: CHART_TOKENS.surface2, stroke: CHART_TOKENS.ink3 } },
        },
      },
    },
  },
})
