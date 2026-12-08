/**
 * What a line still lacks before the dashboard can show it, and where in Settings it is fixed.
 *
 * Blocking problems stop the dashboard for that line: without an RCA insight or the three
 * required roles there is nothing to anchor a C3S view on. The rest are warnings: the dashboard
 * runs and the affected part says what is missing.
 */

import type { LineConfig, Role, SensorRef } from '../types/config'
import { REQUIRED_ROLES } from '../types/config'

/** The Settings sections, as they appear in the URL (`?tab=`). */
export type SettingsTab = 'general' | 'devices' | 'roles' | 'insight' | 'limits' | 'trends' | 'groups' | 'display' | 'changelog'

export interface LineProblem {
  tab: SettingsTab
  message: string
  blocking: boolean
}

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  predictedC3S: 'Predicted C3S',
  actualC3S: 'Laboratory C3S',
  freeLime: 'Free lime',
  predictedFreeLime: 'Predicted free lime',
  kilnFeed: 'Kiln feed',
  kilnCoal: 'Kiln coal',
  pcCoal: 'PC coal',
  lowNoxCoal: 'Low-NOx coal',
  solidAfr: 'Solid AFR',
  kilnRpm: 'Kiln speed',
  burningZoneTemp: 'Burning zone temperature',
  secondaryAirTemp: 'Secondary air temperature',
  tertiaryAirTemp: 'Tertiary air temperature',
  kilnInletO2: 'Kiln inlet O2',
  kilnInletTemp: 'Kiln inlet temperature',
  pcOutletTemp: 'PC outlet temperature',
  coolerGrateSpeed: 'Cooler grate speed',
  kilnFeedLsf: 'Kiln feed LSF',
  kilnFeedSm: 'Kiln feed SM',
  kilnFeedAm: 'Kiln feed AM',
  rawMixLsf: 'Raw mix LSF',
  rawMixSm: 'Raw mix SM',
  rawMixAm: 'Raw mix AM',
  rawMealCaO: 'Raw meal CaO',
  rawMealSiO2: 'Raw meal SiO2',
  rawMealAl2O3: 'Raw meal Al2O3',
  rawMealFe2O3: 'Raw meal Fe2O3',
  rawMealLoi: 'Raw meal LOI',
  clinkerSO3: 'Clinker SO3',
  coalAsh: 'Kiln coal ash',
  pcCoalAsh: 'PC coal ash',
  afrAsh: 'AFR ash',
  coalNcv: 'Kiln coal NCV',
  pcCoalNcv: 'PC coal NCV',
  afrNcv: 'AFR NCV',
}

/** True when a device of the line lists this sensor (named or unnamed). */
export function isListed(line: LineConfig, ref: SensorRef): boolean {
  const d = line.devices.find((dev) => dev.devID === ref.devID)
  return !!d && (d.sensors.some((s) => s.id === ref.sensorId) || d.unnamed.some((u) => u.id === ref.sensorId))
}

export function lineProblems(line: LineConfig): LineProblem[] {
  const out: LineProblem[] = []
  if (!line.insight) out.push({ tab: 'insight', message: 'No RCA insight is chosen.', blocking: true })
  for (const role of REQUIRED_ROLES) {
    if (!line.roles[role]) out.push({ tab: 'roles', message: `${ROLE_LABELS[role]} is not mapped to a sensor.`, blocking: true })
  }
  for (const [role, ref] of Object.entries(line.roles) as Array<[Role, SensorRef | undefined]>) {
    if (ref && !isListed(line, ref)) {
      out.push({
        tab: 'roles',
        message: `${ROLE_LABELS[role]} names ${ref.devID} · ${ref.sensorId}, which no device on this line lists.`,
        blocking: false,
      })
    }
  }
  return out
}

export const isLineReady = (line: LineConfig): boolean => !lineProblems(line).some((p) => p.blocking)
