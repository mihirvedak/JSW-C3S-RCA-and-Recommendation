/**
 * The frame and the page gate, against real accounts: first run, sub-user, a line that is not
 * ready, both clients' dashboards from their line files, the view tabs in the address, the data
 * cut-off, and a phone-width layout.
 */

import { expect, test } from '@playwright/test'
import { clientLine, expectLineInBar, guardPage, serveNoSettings, serveSettings, serveSubUser, shot, signIn } from './support'

test('first run: the master user is sent to Settings', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveNoSettings(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'The C3S dashboard is not set up yet' })).toBeVisible()
  await shot(page, 'first-run')
  await page.getByRole('button', { name: 'Open Settings' }).click()
  await expect(page).toHaveURL(/page=settings/)
  expect(guard.blockedWrites).toEqual([])
  guard.verify()
})

test('first run: a sub-user is told who can set it up', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveNoSettings(page)
  await serveSubUser(page, 'operator@plant.example', 'nandyal@jsw.com')
  await page.goto('/')
  await expect(page.getByText('Ask nandyal@jsw.com to set it up in Settings.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Settings' })).toHaveCount(0)
  guard.verify()
})

test('a line without an RCA insight says what it lacks and where to fix it', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [{ ...clientLine('jsw'), insight: null }])
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Kiln line is not ready yet' })).toBeVisible()
  await expect(page.getByText('No RCA insight is chosen.')).toBeVisible()
  await page.getByRole('button', { name: 'Open Settings' }).click()
  await expect(page).toHaveURL(/page=settings.*tab=insight|tab=insight.*page=settings/)
  guard.verify()
})

test('JSW: the dashboard opens on its line, and the view follows the address', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  const newest = page.waitForResponse((r) => /deviceData\/lastDP/.test(r.url()))
  await page.goto('/')
  await expectLineInBar(page, 'Kiln line', 'JSW Cement')
  await newest
  for (const name of ['Executive View', 'C3S and Free Lime Analysis', 'Trend Analysis']) await expect(page.getByRole('tab', { name })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Executive View' })).toHaveAttribute('aria-selected', 'true')
  // The bar carries the line and its plant, Refresh and Settings: no product name, data clock or Sign out.
  await expect(page.getByText('C3S Quality Intelligence')).toHaveCount(0)
  await expect(page.getByText(/Data through|Feed behind|refreshed/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Refresh data' })).toBeVisible()
  await shot(page, 'jsw-executive')

  await page.getByRole('tab', { name: 'C3S and Free Lime Analysis' }).click()
  await expect(page).toHaveURL(/view=analysis/)
  await page.reload()
  await expect(page.getByRole('tab', { name: 'C3S and Free Lime Analysis' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(/page=settings/)
  await page.goBack()
  await expect(page).toHaveURL(/view=analysis/)
  guard.verify()
})

test('Adani: nothing after the data cut-off (28 Aug 2026, 03:00 IST) is shown', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'adani')
  await serveSettings(page, [clientLine('adani')])
  await page.goto('/')
  await expectLineInBar(page, 'Line 1', 'Adani Cement')
  // The newest sample is the cut-off's, said in the "Feed is behind" notice.
  const behind = page.getByRole('status').filter({ hasText: 'Feed is behind.' })
  await expect(behind).toContainText(/2[78] Aug 2026/)
  await expect(behind).not.toContainText(/Sep|Oct|Nov/)
  await shot(page, 'adani-executive')
  guard.verify()
})

test('two lines: the line picker switches the dashboard', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  const second = { ...clientLine('jsw'), id: 'kiln-line-copy', name: 'Kiln line copy' }
  await serveSettings(page, [clientLine('jsw'), second])
  await page.goto('/?line=kiln-line-copy')
  await expectLineInBar(page, 'Kiln line copy', 'JSW Cement')
  // The line picker is the app's own Dropdown: open it, then pick the option.
  await page.getByRole('combobox', { name: 'Line', exact: true }).click()
  await page.getByRole('option', { name: /^Kiln line · / }).click()
  await expect(page).toHaveURL(/line=kiln-line(&|$)/)
  await expectLineInBar(page, 'Kiln line', 'JSW Cement')
  guard.verify()
})

test('phone width: the frame fits without sideways scrolling', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/')
  await expect(page.getByRole('tab', { name: 'Executive View' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await shot(page, 'jsw-phone')
  guard.verify()
})
