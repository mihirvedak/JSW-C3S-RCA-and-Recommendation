/**
 * What every end-to-end test uses: sign-in with a real account's token, the write guard, and
 * Settings fixtures built through the app's own import reader.
 *
 *   - `signIn(page, account)` puts the account's token where the sign-in gate reads it.
 *   - `guardPage(page)` aborts every POST/PUT to /api/account/userConfig (tests never write a
 *     client's Settings) and records console errors, page errors, failed IOsense requests, HTTP ≥ 400
 *     and `success: false` answers; `guard.verify()` asserts there were none.
 *   - `serveSettings(page, lines)` answers only the Settings read with a document holding the given
 *     client lines; everything else goes to real IOsense. `serveNoSettings` answers "No config found".
 */

import { readFileSync } from 'node:fs'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readLineFile } from '../../lib/imports'
import type { LineConfig } from '../../types/config'
import { CONFIG_TYPE } from '../../types/config'

const ROOT = new URL('../../../../', import.meta.url)

export const ACCOUNTS = {
  jsw: { tokenVar: 'JSW_Nandyal_PAT', email: 'nandyal@jsw.com', client: 'jsw-nandyal' },
  adani: { tokenVar: 'Data_Science_PAT', email: 'datascience@faclon.com', client: 'adani' },
} as const
export type Account = keyof typeof ACCOUNTS

function env(): Record<string, string> {
  const text = readFileSync(new URL('.env.local', ROOT), 'utf8')
  return Object.fromEntries(
    text
      .split('\n')
      .map((l) => /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l))
      .filter((m): m is RegExpExecArray => m != null)
      .map(([, k, v]) => [k, v.trim().replace(/^["']|["']$/g, '')]),
  )
}

export async function signIn(page: Page, account: Account): Promise<void> {
  const raw = env()[ACCOUNTS[account].tokenVar]
  if (!raw) throw new Error(`${ACCOUNTS[account].tokenVar} is not set in the repo-root .env.local`)
  const token = /^bearer\s/i.test(raw) ? raw : `Bearer ${raw}`
  await page.addInitScript((t) => window.localStorage.setItem('bearer_token', t), token)
}

export function clientLine(account: Account): LineConfig {
  const read = readLineFile(readFileSync(new URL(`clients/${ACCOUNTS[account].client}/line.json`, ROOT), 'utf8'))
  if (read.kind !== 'ok') throw new Error(`clients/${ACCOUNTS[account].client}/line.json does not read`)
  return read.value
}

const SETTINGS_ROUTE = `**/api/account/processFlow/byType/${CONFIG_TYPE}`

export async function serveSettings(page: Page, lines: LineConfig[], defaults = { refreshSeconds: 300, openingRange: '7d' }) {
  const doc = { _id: 'e2e-fixture', configType: CONFIG_TYPE, updatedAt: '2026-11-20T00:00:00.000Z', config: { version: 1, defaults, lines, changeLog: [] } }
  await page.route(SETTINGS_ROUTE, (r) => r.fulfill({ json: { success: true, data: doc } }))
}

export async function serveNoSettings(page: Page) {
  await page.route(SETTINGS_ROUTE, (r) => r.fulfill({ json: { success: false, errors: 'No config found' } }))
}

/** Answers the role check as a sub-user of `master`. */
export async function serveSubUser(page: Page, user: string, master: string) {
  await page.route('**/api/account/reportLogs2/getSubUsers', (r) =>
    r.fulfill({ json: { success: true, data: [], currentUser: user, parentUser: { email: master } } }),
  )
}

/** Answers that would be wrong on a healthy run, but are the app's job to report, not the test's. */
const EXPECTED_FAILURES = [/no config found/i]

export function guardPage(page: Page) {
  const problems: string[] = []
  const blockedWrites: string[] = []

  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text().slice(0, 300)}`)
  })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message.slice(0, 300)}`))
  page.on('requestfailed', (r) => {
    const failure = r.failure()?.errorText ?? ''
    // Aborted on purpose: a blocked write, or a request a newer selection cancelled.
    if (/\/api\//.test(r.url()) && !/ERR_ABORTED|aborted/i.test(failure)) problems.push(`requestfailed: ${r.method()} ${r.url()} ${failure}`)
  })
  page.on('response', async (res) => {
    const url = res.url()
    if (!/\/api\//.test(url)) return
    if (res.status() >= 400) problems.push(`HTTP ${res.status()}: ${res.request().method()} ${url}`)
    if (!/json/.test(res.headers()['content-type'] ?? '')) return
    try {
      const body = await res.json()
      if (body && body.success === false) {
        const msg = JSON.stringify(body.errors ?? '')
        if (!EXPECTED_FAILURES.some((re) => re.test(msg))) problems.push(`success:false: ${url} ${msg.slice(0, 200)}`)
      }
    } catch {
      // Not JSON after all, or the body is gone: nothing to check.
    }
  })

  const ready = page.route('**/api/account/userConfig**', (r) => {
    const m = r.request().method()
    if (m === 'POST' || m === 'PUT') {
      blockedWrites.push(`${m} ${r.request().url()}`)
      return r.abort()
    }
    return r.continue()
  })

  return {
    ready,
    problems,
    blockedWrites,
    verify() {
      expect(problems, 'console errors, failed requests or refused answers').toEqual([])
    },
  }
}

/** The top bar names the kiln line (the page's heading) with its plant under it. */
export async function expectLineInBar(page: Page, line: string, plant: string) {
  const bar = page.getByRole('banner')
  await expect(bar.getByRole('heading', { level: 1, name: line, exact: true })).toBeVisible()
  await expect(bar.getByText(plant, { exact: true })).toBeVisible()
}

const SHOTS = join(process.env.E2E_OUT || join(tmpdir(), 'c3s-e2e'), 'screenshots')
mkdirSync(SHOTS, { recursive: true })

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}
