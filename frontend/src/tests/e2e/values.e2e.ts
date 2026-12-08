/**
 * Values on screen against what IOsense returned during the run. Adani's line is used because its
 * data cut-off (28 Aug 2026, 03:00 IST) freezes what the dashboard can show, so the check is the
 * same on every run.
 */

import { expect, test } from '@playwright/test'
import { clientLine, guardPage, serveSettings, shot, signIn } from './support'

const CUTOFF = Date.parse('2026-08-28T03:00:00+05:30')

test('Adani: the latest laboratory C3S in range is the one IOsense returned', async ({ page }) => {
  const line = clientLine('adani')
  const actual = line.roles.actualC3S!
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'adani')
  await serveSettings(page, [line])

  // Every reading of the laboratory C3S the range requests return, as IOsense sent them.
  const readings: Array<{ t: number; v: number }> = []
  page.on('response', async (res) => {
    if (!res.url().includes(`/getDataByStEt/${actual.devID}/`) || res.status() !== 200) return
    try {
      const body = await res.json()
      for (const row of Array.isArray(body?.data) ? body.data : []) {
        const t = typeof row.time === 'number' ? row.time : Date.parse(row.time)
        const v = Number(row[actual.sensorId])
        // The line's plausible C3S range drops impossible readings; the cut-off drops later ones.
        if (Number.isFinite(t) && Number.isFinite(v) && row[actual.sensorId] !== '' && v >= line.c3sRange.min && v <= line.c3sRange.max && t <= CUTOFF) {
          readings.push({ t, v })
        }
      }
    } catch {
      // A body the page aborted: nothing to read.
    }
  })

  await page.goto('/?view=analysis')
  const card = page.locator(`.stat[title="${actual.devID}:${actual.sensorId} · latest in range"]`)
  await expect(card).toBeVisible()
  await expect(card).not.toContainText('—')
  await page.waitForLoadState('networkidle')

  expect(readings.length).toBeGreaterThan(0)
  const latest = readings.reduce((a, b) => (b.t > a.t ? b : a))
  await expect(card).toContainText(latest.v.toFixed(2))
  await shot(page, 'adani-analysis-values')
  guard.verify()
})
