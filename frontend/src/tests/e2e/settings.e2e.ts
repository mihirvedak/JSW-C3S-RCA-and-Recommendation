/**
 * Settings against real accounts: first run, adding a line, mapping a sensor through the picker,
 * importing a line file, choosing an insight, the check on Save, the leave guard, and the read-only
 * page of a sub-user. Save is never pressed on a valid draft; guardPage aborts any write anyway.
 */

import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { clientLine, guardPage, serveNoSettings, serveSettings, serveSubUser, shot, signIn } from './support'

const ADANI_FILE = fileURLToPath(new URL('../../../../clients/adani/line.json', import.meta.url))

const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const saveBar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' })
const rail = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' })

test('first run: the master user adds the first line, which waits in the draft for Save', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveNoSettings(page)
  await page.goto('/?page=settings')
  await expect(page.getByRole('heading', { name: 'Set up the C3S dashboard' })).toBeVisible()
  await shot(page, 'settings-first-run')
  await page.getByRole('button', { name: 'Add the first line' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a kiln line' })
  await dialog.getByRole('textbox', { name: /Line name/ }).fill('Kiln 5')
  await dialog.getByRole('textbox', { name: 'Plant' }).fill('Nandyal')
  await dialog.getByRole('button', { name: 'Add line' }).click()
  await expect(page).toHaveURL(/line=kiln-5/)
  await expect(section(page, 'General').getByRole('textbox', { name: /Line name/ })).toHaveValue('Kiln 5')
  await expect(saveBar(page)).toContainText('Added Kiln 5')
  await shot(page, 'settings-first-line')
  expect(guard.blockedWrites).toEqual([])
  guard.verify()
})

test('JSW: a role is mapped through the sensor picker, with live values', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/?page=settings&tab=roles')
  const roles = section(page, 'Roles')
  await expect(roles.getByText(/JSW_C3S · D7 · Predicted C3S \(Bogue \+ Ridge\) — /)).toBeVisible()
  await roles.getByRole('button', { name: 'Change' }).first().click()
  const drawer = page.getByRole('dialog', { name: 'Sensor for Predicted C3S' })
  await drawer.getByRole('combobox', { name: 'Device' }).fill('C3S model')
  // The list opens over the page, outside the drawer.
  await page.getByRole('listbox', { name: 'Devices' }).getByRole('option', { name: /C3S model outputs/ }).click()
  await drawer.getByRole('searchbox', { name: 'Find a sensor' }).or(drawer.getByRole('textbox', { name: 'Find a sensor' })).fill('physics')
  await drawer.getByRole('option', { name: /Old physics C3S/ }).click()
  await shot(page, 'settings-picker')
  await drawer.getByRole('button', { name: 'Use sensor' }).click()
  await expect(roles.getByText(/JSW_C3S · D5 · Old physics C3S/)).toBeVisible()
  await expect(saveBar(page)).toContainText('Kiln line: roles')
  guard.verify()
})

test('JSW: a line file is imported as a second line', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/?page=settings&tab=general')
  const general = section(page, 'General')
  await general.locator('input[type="file"]').first().setInputFiles(ADANI_FILE)
  await expect(general.getByText(/Line 1 \(Adani Cement\): 2 devices, \d+ sensors, \d+ roles/)).toBeVisible()
  await general.getByRole('button', { name: 'Apply line set-up' }).click()
  await expect(page).toHaveURL(/line=line-1/)
  await expect(general.getByRole('textbox', { name: /Line name/ })).toHaveValue('Line 1')
  await expect(saveBar(page)).toContainText('Added Line 1')
  guard.verify()
})

test('Adani: the insight is typed by ID and its latest result previewed through the dashboard parser', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'adani')
  await serveSettings(page, [{ ...clientLine('adani'), insight: null }])
  await page.goto('/?page=settings&tab=insight')
  const insight = section(page, 'Insight')
  await expect(insight.getByText('Choose an insight to see its latest result.')).toBeVisible()
  await insight.getByRole('textbox', { name: 'Insight ID' }).fill('INS_df1b3c1a11de')
  await expect(insight.getByText(/results in all; among the latest 50/)).toBeVisible()
  await shot(page, 'settings-insight-preview')
  await expect(saveBar(page)).toContainText('Line 1: insight')
  guard.verify()
})

test('Save checks the draft first and goes to the first problem; leaving asks first', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await page.goto('/?page=settings&tab=general')
  await section(page, 'General').getByRole('textbox', { name: /Line name/ }).fill('')
  await rail(page).getByRole('button', { name: /Display/ }).click()
  await expect(page).toHaveURL(/tab=display/)
  await saveBar(page).getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/tab=general/)
  await expect(page.getByText('Form submission failed')).toBeVisible()
  await expect(section(page, 'General').getByText('Give the line a name.')).toBeVisible()
  await shot(page, 'settings-validation')
  expect(guard.blockedWrites).toEqual([])

  await page.getByRole('button', { name: 'Back to dashboard' }).click()
  const leave = page.getByRole('dialog', { name: 'Leave without saving?' })
  await expect(leave).toBeVisible()
  await leave.getByRole('button', { name: 'Stay here' }).click()
  await expect(page).toHaveURL(/page=settings/)
  await page.getByRole('button', { name: 'Back to dashboard' }).click()
  await leave.getByRole('button', { name: 'Leave' }).click()
  await expect(page).not.toHaveURL(/page=settings/)
  guard.verify()
})

test('a sub-user reads Settings and cannot change them', async ({ page }) => {
  const guard = guardPage(page)
  await guard.ready
  await signIn(page, 'jsw')
  await serveSettings(page, [clientLine('jsw')])
  await serveSubUser(page, 'operator@plant.example', 'nandyal@jsw.com')
  await page.goto('/?page=settings&tab=general')
  await expect(page.getByText('Only nandyal@jsw.com can change settings. You can read them here.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add line' })).toHaveCount(0)
  await expect(section(page, 'General').getByRole('textbox', { name: /Line name/ })).toHaveAttribute('readonly', '')
  await expect(section(page, 'General').getByRole('button', { name: 'Delete line' })).toHaveCount(0)
  await shot(page, 'settings-read-only')
  guard.verify()
})
