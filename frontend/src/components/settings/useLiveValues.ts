/**
 * The newest reading of each sensor a Settings view shows, read in one lastDP request per device
 * (a few devices at a time), so a section of pickers makes one batch, not one request per field.
 *
 * Reads only while the view is active, and again every minute while it stays active.
 */

import { useEffect, useMemo, useState } from 'react'
import type { SensorRef } from '../../types/config'
import { fetchLatest } from '../../services/deviceDataService'
import type { LastReading } from '../../services/deviceDataService'

const PARALLEL = 3
const EVERY_MS = 60_000

export const liveKey = (r: SensorRef): string => `${r.devID}:${r.sensorId}`

export function useLiveValues(refs: readonly SensorRef[], isActive: boolean): { values: Map<string, LastReading>; failed: string[] } {
  const want = useMemo(() => {
    const byDevice = new Map<string, Set<string>>()
    for (const r of refs) {
      if (!byDevice.has(r.devID)) byDevice.set(r.devID, new Set())
      byDevice.get(r.devID)!.add(r.sensorId)
    }
    return [...byDevice.entries()].map(([devID, ids]) => [devID, [...ids].sort()] as const).sort(([a], [b]) => a.localeCompare(b))
  }, [refs])
  const key = JSON.stringify(want)
  const [state, setState] = useState<{ key: string; values: Map<string, LastReading>; failed: string[] }>({ key: '', values: new Map(), failed: [] })

  useEffect(() => {
    if (!isActive || want.length === 0) return
    const controller = new AbortController()
    let timer = 0
    const load = async () => {
      const values = new Map<string, LastReading>()
      const failed: string[] = []
      const queue = [...want]
      const worker = async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          const [devID, ids] = job
          try {
            const got = await fetchLatest(devID, ids, controller.signal)
            for (const [sensorId, reading] of got) values.set(`${devID}:${sensorId}`, reading)
          } catch {
            if (controller.signal.aborted) return
            failed.push(devID)
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(PARALLEL, want.length) }, worker))
      if (controller.signal.aborted) return
      setState({ key, values, failed })
      timer = window.setTimeout(load, EVERY_MS)
    }
    void load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
    // `want` is identified by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, isActive])

  return state.key === key ? state : { values: new Map(), failed: [] }
}
