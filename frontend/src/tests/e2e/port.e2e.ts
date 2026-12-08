/**
 * The work ported on 2026-12-08, against live IOsense: the Executive View's 2 × 2 grid and free
 * lime, the row-format (v17) RCA card beside the older sentence format, the recommendation key and
 * RCA sections a line sets, the SHC Optimizer hand-off (clicked, not just read), Trend Analysis'
 * Process Parameters (both modes, a group, its own range, a corrupt stored pick), the laboratory
 * parameter dialog, the new Settings sections, and phone width on every tab.
 *
 * Settings are served from the client files with the new fields set per test (never written:
 * `guardPage` aborts writes). Everything else is real data. Adani's line ends at its data cut-off
 * (28 Aug 2026, 03:00 IST), so its three v17 events of 25–27 Aug are in its default range on every
 * run.
 */

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { LineConfig } from '../../types/config'
import { clientLine, expectLineInBar, guardPage, serveSettings, shot, signIn } from './support'

const panel = (page: Page, title: string): Locator =>
  page.locator('section.panel', { has: page.getByRole('heading', { name: title, exact: true }) })

async function openAdani(page: Page, over: Partial<LineConfig> = {}, path = '/') {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'adani')
  await serveSettings(page, [{ ...clientLine('adani'), ...over }])
  await page.goto(path)
  if (!path.includes('page=settings')) await expectLineInBar(page, 'Line 1', 'Adani Cement')
  return guard
}

/** The RCA panel once the insight's results have arrived (JSW's are tens of megabytes). */
async function rcaLoaded(page: Page) {
  const rca = panel(page, 'Root Cause Analysis')
  await expect(rca.getByText('Loading RCA findings…')).toHaveCount(0, { timeout: 170_000 })
  return rca
}

/* ------------------------------ Executive View ------------------------------ */

test('Executive View: the 2 x 2 grid, free lime beside C3S, each toggle changing only its panel', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/')
  await expectLineInBar(page, 'Kiln line', 'JSW Cement')

  for (const title of ['C3S Distribution', 'Free Lime Distribution', 'Actual vs Predicted C3S', 'Predicted vs Live Free Lime', 'Last Two Completed Shifts', 'Specification Compliance']) {
    await expect(panel(page, title)).toBeVisible()
  }
  // The four charts sit in one grid, two to a row, one size per row.
  const boxes = await page.locator('.exec--charts > .panel').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), h: Math.round(r.height) })))
  expect(boxes).toHaveLength(4)
  expect(boxes[0].y).toBe(boxes[1].y)
  expect(boxes[2].y).toBe(boxes[3].y)
  expect(boxes[0].h).toBe(boxes[1].h)
  expect(boxes[2].h).toBe(boxes[3].h)

  const c3sCount = panel(page, 'C3S Distribution').locator('.badge')
  await expect(c3sCount).toContainText(/n = \d+/)
  const before = await c3sCount.textContent()

  // JSW has not mapped a predicted free lime: the toggle says so and names where to map it.
  const lime = panel(page, 'Free Lime Distribution')
  await lime.getByRole('button', { name: 'Predicted' }).click()
  await expect(lime.getByText('Predicted free lime is not mapped for Kiln line.')).toBeVisible()
  await expect(lime.getByText(/Settings → Roles/)).toBeVisible()
  await expect(c3sCount).toHaveText(before ?? '')
  await lime.getByRole('button', { name: 'Live' }).click()

  // The trend draws the laboratory series alone and says why the prediction is missing; with no
  // laboratory free lime in the range either, it says that instead, naming the tag.
  const trend = panel(page, 'Predicted vs Live Free Lime')
  await expect(
    trend.getByText('Predicted free lime: not mapped for this line (Settings → Roles)').or(trend.getByText(/\(FLSCLINKER:D24\) reported nothing in the selected range, and no predicted free lime is mapped/)),
  ).toBeVisible()
  await shot(page, 'port-jsw-executive')
  guard.verify()
})

test('Free lime: an unmapped prediction is said to be unmapped, the laboratory series drawn alone', async ({ page }) => {
  const guard = await openAdani(page)
  const trend = panel(page, 'Predicted vs Live Free Lime')
  await expect(trend.getByText('Predicted free lime: not mapped for this line (Settings → Roles)')).toBeVisible()
  await expect(trend.locator('.highcharts-container')).toBeVisible()
  guard.verify()
})

test('Free lime: a mapped prediction with no readings is drawn as nothing, and the legend says so', async ({ page }) => {
  const line = clientLine('adani')
  const guard = await openAdani(page, { roles: { ...line.roles, predictedFreeLime: { devID: 'ADANI_LAB', sensorId: 'D60' } } }, '/?view=analysis')
  const trend = panel(page, 'Predicted vs Live Free Lime')
  await expect(trend.getByText(/ADANI_LAB:D60\): no readings in this range/)).toBeVisible()
  // The chart is still drawn, from the laboratory series.
  await expect(trend.locator('.highcharts-container')).toBeVisible()
  await shot(page, 'port-adani-free-lime')
  guard.verify()
})

/* ------------------------------ RCA card formats ------------------------------ */

test('Adani: a v17 card shows ranked causes and watch rows, the quality change in the header, and its hand-off', async ({ page }) => {
  const guard = await openAdani(page, {}, '/?view=analysis')
  const rca = await rcaLoaded(page)
  await expect(rca.getByRole('heading', { name: 'Root cause', exact: true })).toBeVisible()
  await expect(rca.locator('.rrows--causes > .rrow').first()).toBeVisible()
  await expect(rca.locator('.rca__change').first()).toContainText(/target/)
  // Quality and SHC are not sections of their own unless the line asks.
  await expect(rca.getByRole('heading', { name: 'Quality', exact: true })).toHaveCount(0)
  await expect(rca.getByRole('heading', { name: 'SHC', exact: true })).toHaveCount(0)
  const recs = panel(page, 'Recommendations')
  await expect(recs.locator('.rrows--recs > .rrow').first()).toBeVisible()
  await expect(recs.getByRole('link', { name: /Proceed to the SHC optimizer → / })).toBeVisible()
  await shot(page, 'port-adani-v17')
  guard.verify()
})

test('Adani: a line can ask for the Quality and SHC sections', async ({ page }) => {
  const guard = await openAdani(page, { rcaSections: { quality: true, shc: true } }, '/?view=analysis')
  const rca = await rcaLoaded(page)
  await expect(rca.getByRole('heading', { name: 'Quality', exact: true })).toBeVisible()
  await expect(rca.getByRole('heading', { name: 'SHC', exact: true })).toBeVisible()
  await expect(rca.locator('.rca__section--quality .rrow').first()).toBeVisible()
  guard.verify()
})

test('JSW: results of both formats render in the same list, each in its own way', async ({ page }) => {
  test.setTimeout(420_000)
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/?view=analysis')
  await expectLineInBar(page, 'Kiln line', 'JSW Cement')

  // The insight's row-format results run to 21 Nov; its newest live result has no rows yet, so a
  // range from 21 Nov to today holds both kinds.
  await page.locator('.scopebar .trp__trigger').click()
  const pop = page.locator('.scopebar .trp__pop')
  await pop.getByLabel('Start date').fill('11/21/2026')
  await pop.getByLabel('Start time').fill('00:00')
  await pop.getByLabel('End date').fill('12/08/2026')
  await pop.getByLabel('End time').fill('23:59')
  await pop.getByRole('button', { name: 'Apply' }).click()

  const rca = await rcaLoaded(page)
  const sentence = rca.getByRole('heading', { name: 'Primary cause and evidence', exact: true })
  const rows = rca.getByRole('heading', { name: 'Root cause', exact: true })
  await expect(sentence.or(rows)).toBeVisible()
  const seen = { sentence: false, rows: false }
  const position = page.locator('.event-nav__pos')
  for (let i = 0; i < 60 && !(seen.sentence && seen.rows); i++) {
    seen.sentence ||= await sentence.isVisible()
    if (await rows.isVisible()) {
      seen.rows = true
      // The insight writes a basis line and a note under most of its cause and watch rows; the
      // card shows neither (asked by the user, 2026-12-08).
      await expect(rca.getByText(/^basis: /)).toHaveCount(0)
      await expect(rca.getByText(/^pushes C3S the other way|^moved with C3S; /)).toHaveCount(0)
    }
    const older = page.getByRole('button', { name: 'Older RCA event' })
    if (await older.isDisabled()) break
    const before = await position.textContent()
    await older.click()
    await expect(position).not.toHaveText(before ?? '')
  }
  expect(seen).toEqual({ sentence: true, rows: true })
  await shot(page, 'port-jsw-both-formats')
  guard.verify()
})

/* ------------------------------ Recommendations key ------------------------------ */

test('Recommendations: a key is shown exactly as published, and a missing one says so and falls back', async ({ page }) => {
  const guard = await openAdani(page, { recommendationKey: 'recommendations' }, '/?view=analysis')
  const recs = panel(page, 'Recommendations')
  await expect(recs.getByText('As published under')).toBeVisible()
  await expect(recs.locator('code').first()).toHaveText('recommendations')
  await expect(recs.locator('.rca__item-label').first()).toHaveText(/^Action \d+$/)
  guard.verify()
})

test('Recommendations: a key the results do not carry falls back to the automatic reading', async ({ page }) => {
  const guard = await openAdani(page, { recommendationKey: 'brief.do' }, '/?view=analysis')
  const recs = panel(page, 'Recommendations')
  await expect(recs.getByText(/This result has no/)).toBeVisible()
  await expect(recs.locator('.rrows--recs > .rrow').first()).toBeVisible()
  guard.verify()
})

/* ------------------------------ Optimizer hand-off ------------------------------ */

test('the hand-off opens the optimizer in a new tab, on the section the card names', async ({ page }) => {
  const base = 'https://optimizer.e2e.test/launchpad/view?id=e2e&fromLink=true'
  // The optimizer host is stubbed: the suite makes no request to a real one.
  await page.context().route('https://optimizer.e2e.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Optimizer stub</title><p>stub</p>' }))
  const guard = await openAdani(page, { shcOptimizerUrl: base }, '/?view=analysis')
  const link = panel(page, 'Recommendations').getByRole('link', { name: /Proceed to the SHC optimizer → / })
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(link).toContainText('(opens in a new tab)')
  const section = await link.getAttribute('data-section')
  expect(section).toBeTruthy()
  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await tab.waitForLoadState()
  expect(tab.url()).toBe(`${base}&section=${section}`)
  await expect(tab).toHaveTitle('Optimizer stub')
  await tab.close()
  guard.verify()
})

/* ------------------------------ Process Parameters ------------------------------ */

const GROUP = (line: LineConfig): LineConfig['parameterGroups'] => [
  {
    id: 'kiln-e2e',
    name: 'Kiln temperatures and feed',
    // Two in °C and one in t/h: two axes overlaid, three strips stacked.
    sensors: [line.roles.burningZoneTemp!, line.roles.kilnInletTemp!, line.roles.kilnFeed!],
  },
]

test('Process Parameters: a group from Settings, overlay and stacked, remembered, and a corrupt pick survived', async ({ page }) => {
  const line = clientLine('adani')
  const guard = await openAdani(page, { parameterGroups: GROUP(line) }, '/?view=trend')
  const pp = panel(page, 'Process Parameters')
  await expect(pp.locator('.process__item').first()).toBeVisible()

  await pp.getByRole('button', { name: /Kiln temperatures and feed/ }).click()
  await expect(pp.locator('.pchip')).toHaveCount(3)
  await expect(pp.getByRole('button', { name: /Kiln temperatures and feed/ })).toHaveAttribute('aria-pressed', 'true')
  const axes = pp.locator('.compare__chart .highcharts-yaxis-labels')
  await expect(axes).toHaveCount(2)
  await pp.getByRole('button', { name: 'Stacked' }).click()
  await expect(axes).toHaveCount(3)
  await expect(pp.locator('.pparams__table tbody tr')).toHaveCount(3)
  await shot(page, 'port-adani-process-parameters')

  // The pick and the mode come back after a reload.
  await page.reload()
  await expect(pp.locator('.pchip')).toHaveCount(3)
  await expect(pp.getByRole('button', { name: 'Stacked' })).toHaveAttribute('aria-pressed', 'true')

  // A corrupt stored pick is dropped: the page loads with the default pick.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('c3s.processParams.pick.v1:')) localStorage.setItem(k, '{not json')
  })
  await page.reload()
  await expect(pp.locator('.pchip')).toHaveCount(1)
  guard.verify()
})

test('Process Parameters: its own range fetches for it alone; following the page fetches nothing', async ({ page }) => {
  const guard = await openAdani(page, {}, '/?view=trend')
  const pp = panel(page, 'Process Parameters')
  await expect(pp.locator('.process__item').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  const scopeBefore = await page.locator('.scopebar .trp__value').textContent()

  const requests: string[] = []
  page.on('request', (r) => {
    if (/getDataByStEt\//.test(r.url())) requests.push(r.url())
  })
  await pp.locator('.trp__trigger').click()
  await pp.locator('.trp__pop').getByRole('button', { name: 'Last 24 Hours' }).click()
  await expect(pp.getByRole('button', { name: 'Follow Trend Analysis' })).toBeVisible()
  await expect(pp.locator('.process__item').first()).toBeVisible()
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((u) => u.includes('/getDataByStEt/ADANI_RAW/'))).toBe(true)
  // The page's own range is untouched.
  await expect(page.locator('.scopebar .trp__value')).toHaveText(scopeBefore ?? '')

  requests.length = 0
  await pp.getByRole('button', { name: 'Follow Trend Analysis' }).click()
  await expect(pp.getByText('Follows Trend Analysis')).toBeVisible()
  await page.waitForTimeout(1500)
  expect(requests).toEqual([])
  guard.verify()
})

/* ------------------------------ Laboratory parameter dialog ------------------------------ */

test('Laboratory parameter: its history opens in a dialog on the page range, with a range of its own', async ({ page }) => {
  const guard = await openAdani(page, {}, '/?view=analysis')
  const cell = page.locator('.lab-cell--open').first()
  await expect(cell).toBeVisible()
  const sensor = await cell.getAttribute('data-sensor')

  await cell.click()
  const dialog = page.getByRole('dialog').filter({ has: page.locator('.tdialog__head') })
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('data-sensor', sensor ?? '')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await cell.click()
  await expect(dialog).toBeVisible()
  await page.locator('.tdialog__backdrop').click({ position: { x: 5, y: 5 } })
  await expect(dialog).toHaveCount(0)

  await cell.click()
  const scopeBefore = await page.locator('.scopebar .trp__value').textContent()
  await dialog.locator('.trp__trigger').click()
  const own = page.waitForRequest((r) => r.url().includes(`/getDataByStEt/${sensor!.split(':')[0]}/`))
  await dialog.locator('.trp__pop').getByRole('button', { name: 'Last 3 Days' }).click()
  await own
  await expect(dialog.locator('.highcharts-container').or(dialog.getByText(/No laboratory sample for/))).toBeVisible()
  await expect(dialog.locator('.trp__value')).toHaveText('Last 3 Days')
  // The page's own range is untouched.
  await expect(page.locator('.scopebar .trp__value')).toHaveText(scopeBefore ?? '')
  await shot(page, 'port-adani-lab-dialog')
  await page.keyboard.press('Escape')
  guard.verify()
})

/* ------------------------------ Settings ------------------------------ */

test('Settings: parameter groups and the insight’s recommendation key and sections are set up without a write', async ({ page }) => {
  const line = clientLine('adani')
  const guard = await openAdani(page, { parameterGroups: GROUP(line) }, `/?page=settings&line=${line.id}&tab=groups`)
  const groups = page.locator('section[aria-labelledby="st-groups-title"]')
  await expect(groups.getByRole('heading', { name: 'Parameter groups', level: 2 })).toBeVisible()
  await expect(groups.getByLabel('Name', { exact: true }).first()).toHaveValue('Kiln temperatures and feed')
  await expect(groups.locator('.st-list__item')).toHaveCount(3)
  await groups.getByRole('button', { name: 'Add group' }).click()
  await expect(groups.getByLabel('Name', { exact: true }).nth(1)).toHaveValue('Group 2')

  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Insight' }).click()
  const insight = page.locator('section[aria-labelledby="st-insight-title"]')
  await insight.getByText('One key of the result, exactly as published').click()
  const keys = insight.getByRole('combobox', { name: 'Keys the latest results carry', exact: true })
  await expect(keys).toBeVisible()
  await keys.click()
  const recKey = page.getByRole('option', { name: /^rows\.recommendations — rows/ })
  await expect(recKey).toHaveCount(1)
  await recKey.click()
  await expect(insight.getByLabel('Key', { exact: true })).toHaveValue('rows.recommendations')
  await expect(insight.locator('.st-keypreview .rrow').first()).toBeVisible()
  await insight.getByText('Quality section').click()
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible()
  await shot(page, 'port-settings-insight')
  expect(guard.blockedWrites).toEqual([])
  guard.verify()
})

/* ------------------------------ Phone width ------------------------------ */

test('phone width: no tab scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const guard = await openAdani(page)
  for (const view of ['executive', 'analysis', 'trend'] as const) {
    await page.goto(`/?view=${view}`)
    await expect(page.locator('.panel').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${view} overflows by ${overflow}px`).toBeLessThanOrEqual(1)
    await shot(page, `port-phone-${view}`)
  }
  guard.verify()
})
