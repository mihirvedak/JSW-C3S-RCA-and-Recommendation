/**
 * Each account's own stored Settings document, as IOsense holds it (no fixture): the dashboard
 * opens on the account's line and the change log shows how the document was made.
 */

import { expect, test } from '@playwright/test'
import { expectLineInBar, guardPage, shot, signIn } from './support'

const CASES = [
  { account: 'jsw', line: 'Kiln line', plant: 'JSW Cement' },
  { account: 'adani', line: 'Line 1', plant: 'Adani Cement' },
] as const

for (const { account, line, plant } of CASES) {
  test(`${account}: the stored Settings open the dashboard`, async ({ page }) => {
    const guard = guardPage(page)
    await guard.ready
    await signIn(page, account)
    await page.goto('/')
    await expectLineInBar(page, line, plant)
    await expect(page.getByRole('tab', { name: 'Executive View' })).toHaveAttribute('aria-selected', 'true')
    // The screenshot shows the loaded view, not the spinner.
    await expect(page.getByRole('button', { name: 'Refresh data' })).toBeEnabled()
    await shot(page, `stored-${account}`)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page).toHaveURL(/page=settings/)
    await page.goto('/?page=settings&tab=changelog')
    await expect(page.getByText(/migration script/).first()).toBeVisible()
    expect(guard.blockedWrites).toEqual([])
    guard.verify()
  })
}
