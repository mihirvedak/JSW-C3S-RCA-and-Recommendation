/**
 * The IOsense routes behind Settings: the account's Settings document, who may edit it, and the
 * account's insights and devices the pickers offer.
 *
 *   GET  /api/account/processFlow/byType/{configType}   read; "No config found" is a first run
 *   POST /api/account/userConfig                        create
 *   PUT  /api/account/userConfig/{_id}                  update
 *   GET  /api/account/reportLogs2/getSubUsers           currentUser / parentUser → master or not
 *   PUT  /api/account/bruce/userInsight/fetch/paginated the account's own insights
 *   PUT  /api/account/devices/{page}/{limit}            device search, with each device's sensors
 */

import { ApiError, api } from '../apiClient'
import type { AppSettings, StoredSettings } from '../../types/config'
import { CONFIG_DESCRIPTION, CONFIG_TITLE, CONFIG_TYPE } from '../../types/config'
import { isRecord } from '../../lib/settings-defaults'

/* ------------------------------------------------------------------ *
 * The document
 * ------------------------------------------------------------------ */

/** The account's Settings document, or null when it has none yet (first run). */
export async function readSettings(signal?: AbortSignal): Promise<StoredSettings | null> {
  try {
    const data = await api.get<unknown>(`/api/account/processFlow/byType/${encodeURIComponent(CONFIG_TYPE)}`, signal)
    // Some accounts answer with a list of documents of the type; the newest one is the one in use.
    const doc = Array.isArray(data) ? data[0] : data
    if (!isRecord(doc) || typeof doc._id !== 'string') return null
    return {
      _id: doc._id,
      configType: typeof doc.configType === 'string' ? doc.configType : CONFIG_TYPE,
      title: typeof doc.title === 'string' ? doc.title : undefined,
      description: typeof doc.description === 'string' ? doc.description : undefined,
      config: doc.config,
      updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : undefined,
      createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : undefined,
    }
  } catch (err) {
    // No document: HTTP 200 with `success: false, errors: "No config found"`. A first run, not an error.
    if (err instanceof ApiError && err.status === 200 && /no config found/i.test(err.message)) return null
    throw err
  }
}

export async function createSettings(config: AppSettings): Promise<void> {
  await api.post<unknown>('/api/account/userConfig', {
    title: CONFIG_TITLE,
    description: CONFIG_DESCRIPTION,
    configType: CONFIG_TYPE,
    config,
    autoRefresh: false,
    autoRefreshTimeout: 60000,
    reloadActive: false,
  })
}

export async function updateSettings(id: string, config: AppSettings): Promise<void> {
  await api.put<unknown>(`/api/account/userConfig/${encodeURIComponent(id)}`, {
    title: CONFIG_TITLE,
    description: CONFIG_DESCRIPTION,
    configType: CONFIG_TYPE,
    config,
  })
}

/* ------------------------------------------------------------------ *
 * Who may edit
 * ------------------------------------------------------------------ */

export interface AccountRole {
  /** The signed-in user's email. */
  user: string
  /** The account's master (parent) user's email. */
  master: string
  isMaster: boolean
}

export async function readAccountRole(signal?: AbortSignal): Promise<AccountRole> {
  const body = await api.getEnvelope<{ currentUser?: unknown; parentUser?: unknown }>('/api/account/reportLogs2/getSubUsers', signal)
  const user = typeof body.currentUser === 'string' ? body.currentUser.trim() : ''
  const parent = body.parentUser
  const master = typeof parent === 'string' ? parent.trim() : isRecord(parent) && typeof parent.email === 'string' ? parent.email.trim() : ''
  if (!user || !master) throw new ApiError('The platform did not say who is signed in or who the master user is.', 200, '/api/account/reportLogs2/getSubUsers')
  return { user, master, isMaster: user.toLowerCase() === master.toLowerCase() }
}

/* ------------------------------------------------------------------ *
 * Pickers
 * ------------------------------------------------------------------ */

export interface InsightOption {
  insightID: string
  insightName: string
}

/** Every insight the account owns, page by page. */
export async function listInsights(signal?: AbortSignal): Promise<InsightOption[]> {
  const COUNT = 100
  const out: InsightOption[] = []
  for (let page = 1; page <= 20; page++) {
    const data = await api.put<{ data?: unknown; totalCount?: number }>(
      '/api/account/bruce/userInsight/fetch/paginated',
      { page, count: COUNT, projection: { insightID: 1, insightName: 1 } },
      signal,
    )
    const rows = Array.isArray(data?.data) ? data.data : []
    for (const r of rows) {
      if (!isRecord(r) || typeof r.insightID !== 'string') continue
      out.push({ insightID: r.insightID, insightName: typeof r.insightName === 'string' && r.insightName.trim() ? r.insightName.trim() : r.insightID })
    }
    if (rows.length < COUNT || out.length >= (data?.totalCount ?? 0)) break
  }
  return out
}

export interface DeviceSensorOption {
  sensorId: string
  /** IOsense's own name for the sensor; null when it is a bare id or a placeholder. */
  name: string | null
  unit: string | null
}

export interface DeviceOption {
  devID: string
  devName: string
  devTypeName: string | null
  sensors: DeviceSensorOption[]
}

/** Units IOsense fills in when none was set. */
const JUNK_UNITS = new Set(['', '.', '-', 'na', 'n/a', 'none'])

/** Devices of the account whose id or name matches `query`, with their sensors. */
export async function searchDevices(query: string, signal?: AbortSignal, limit = 20): Promise<DeviceOption[]> {
  const data = await api.put<{ data?: unknown }>(`/api/account/devices/1/${limit}`, { search: { all: [query.trim()] } }, signal)
  const rows = Array.isArray(data?.data) ? data.data : []
  const out: DeviceOption[] = []
  for (const d of rows) {
    if (!isRecord(d) || typeof d.devID !== 'string') continue
    const units = isRecord(d.unitSelected) ? d.unitSelected : {}
    const sensors: DeviceSensorOption[] = []
    for (const s of Array.isArray(d.sensors) ? d.sensors : []) {
      if (!isRecord(s) || typeof s.sensorId !== 'string') continue
      const rawName = typeof s.sensorName === 'string' ? s.sensorName.trim() : ''
      const rawUnit = typeof units[s.sensorId] === 'string' ? (units[s.sensorId] as string).trim() : ''
      sensors.push({
        sensorId: s.sensorId,
        name: rawName && rawName !== s.sensorId && !JUNK_UNITS.has(rawName.toLowerCase()) ? rawName : null,
        unit: JUNK_UNITS.has(rawUnit.toLowerCase()) ? null : rawUnit,
      })
    }
    out.push({
      devID: d.devID,
      devName: typeof d.devName === 'string' && d.devName.trim() ? d.devName.trim() : d.devID,
      devTypeName: typeof d.devTypeName === 'string' ? d.devTypeName : null,
      sensors,
    })
  }
  return out
}
