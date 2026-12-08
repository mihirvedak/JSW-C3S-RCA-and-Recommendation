/**
 * End-to-end tests against real IOsense data (`src/tests/e2e/*.e2e.ts`).
 *
 * Sign-in uses the tokens in the repo-root `.env.local` (see `src/tests/e2e/support.ts`); every test
 * starts with `guardPage`, which aborts any write to the Settings document. Screenshots and traces go
 * outside the repo (E2E_OUT, default <tmp>/c3s-e2e).
 */

import { defineConfig, devices } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 3456
const OUT = process.env.E2E_OUT || join(tmpdir(), 'c3s-e2e')

export default defineConfig({
  testDir: 'src/tests/e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: join(OUT, 'results'),
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Kolkata',
    screenshot: 'on',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
