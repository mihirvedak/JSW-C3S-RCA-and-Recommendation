/**
 * The two client lines, for tests: Adani (two devices, full tag maps) and JSW (fifteen devices).
 *
 * Built from the client files at the repo root (`clients/<client>/line.json`) through the app's
 * own import reader and model builder, so a test sees exactly what importing the file in Settings
 * would give.
 */
import { readFileSync } from 'node:fs'
import { buildLine } from '../config/lineModel'
import { readLineFile } from '../lib/imports'
import type { LineConfig } from '../types/config'

export function clientLine(client: 'adani' | 'jsw-nandyal'): LineConfig {
  const read = readLineFile(readFileSync(new URL(`../../../clients/${client}/line.json`, import.meta.url), 'utf8'))
  if (read.kind !== 'ok') throw new Error(`clients/${client}/line.json: ${read.kind === 'invalid' ? read.message : 'empty'}`)
  return read.value
}

export const ADANI_CONFIG = clientLine('adani')
export const JSW_CONFIG = clientLine('jsw-nandyal')
export const ADANI = buildLine(ADANI_CONFIG, 'test')
export const JSW = buildLine(JSW_CONFIG, 'test')
export const ALL_LINES = [JSW, ADANI] as const

/** Shorthand for Adani keys in fixtures. */
export const lab = (id: string) => `ADANI_LAB:${id}`
export const raw = (id: string) => `ADANI_RAW:${id}`
