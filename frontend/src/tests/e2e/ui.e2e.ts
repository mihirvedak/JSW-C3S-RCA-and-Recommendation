/**
 * The app's own controls, against a real account: the Dropdown that replaced the browser's native
 * selects (keyboard, filter on a long list, Escape, outside click, focus), and the charts' pointer
 * behaviour (the mouse wheel scrolls the page and never zooms; a drag across the plot still zooms,
 * Reset zoom returns; no "Highcharts.com" credit).
 */

import { expect, test } from '@playwright/test'
import { clientLine, guardPage, serveSettings, shot, signIn } from './support'

test('dropdown: picks a day by keyboard (filtering a long list), closes on Escape and outside clicks', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/')

  const day = page.getByRole('combobox', { name: 'Show the shifts of a day with RCA results', exact: true })
  await expect(day).toBeEnabled()
  await expect(day).toHaveText('Last two completed')

  // Opens with the current value marked.
  await day.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(page.getByRole('option', { selected: true })).toHaveText('Last two completed')
  const total = await page.getByRole('option').count()
  expect(total).toBeGreaterThan(1)
  const firstDay = ((await page.getByRole('option').nth(1).textContent()) ?? '').split(' · ')[0]
  await shot(page, 'ui-dropdown-open')

  // A long list (more than 8 options) gets a filter box, focused; typing narrows it and Enter picks
  // the first match. A short one is walked with the arrow keys.
  const filter = page.getByRole('combobox', { name: /^Filter / })
  if ((await filter.count()) > 0) {
    expect(total).toBeGreaterThan(8)
    await expect(filter).toBeFocused()
    await page.keyboard.type(firstDay)
    await expect.poll(() => page.getByRole('option').count()).toBeLessThan(total)
    await shot(page, 'ui-dropdown-filtered')
    await page.keyboard.press('Enter')
  } else {
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: `Shifts on ${firstDay}` })).toBeVisible()
  await expect(day).toBeFocused()

  // Escape closes without changing the value, and gives the focus back.
  await day.press('ArrowDown')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(day).toBeFocused()
  await expect(page.getByRole('heading', { name: `Shifts on ${firstDay}` })).toBeVisible()

  // A click elsewhere closes it too.
  await day.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.getByRole('heading', { name: 'Specification Compliance' }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)

  expect(guard.blockedWrites).toEqual([])
  guard.verify()
})

test('charts: the mouse wheel scrolls the page and never zooms; a drag still zooms', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/?view=analysis')

  const chart = page.locator('.analysis .timeline__chart').first()
  await expect(chart.locator('.highcharts-series-group')).toBeVisible()
  // Every load done (Refresh is disabled while any runs): RCA results arriving later redraw the
  // chart over its whole range, which would undo the zoom this test makes.
  await expect(page.getByRole('button', { name: 'Refresh data' })).toBeEnabled({ timeout: 150_000 })
  await expect(page.locator('.highcharts-credits')).toHaveCount(0)
  const reset = page.locator('.timeline__tools .btn', { hasText: 'Reset zoom' })

  await chart.scrollIntoViewIfNeeded()
  const box = await chart.boundingBox()
  if (!box) throw new Error('the C3S trend has no box')
  const before = await page.evaluate(() => window.scrollY)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before)
  await expect(reset).toHaveCount(0)

  // A drag across the plot zooms; Reset zoom returns to the whole range.
  await chart.scrollIntoViewIfNeeded()
  const b = await chart.boundingBox()
  if (!b) throw new Error('the C3S trend has no box')
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, { steps: 8 })
  await page.mouse.up()
  await expect(reset).toBeVisible()
  await reset.click()
  await expect(reset).toHaveCount(0)

  guard.verify()
})
