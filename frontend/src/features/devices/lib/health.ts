import { formatBytes } from 'ts-format-utils';
import type { Device } from '../types';

/** Older than this, a snapshot is shown as stale: the agent stopped pushing. */
const STALE_MS = 5 * 60_000;

export interface HealthSummary {
  parts: string[];
  warnings: string[];
  stale: boolean;
}

/**
 * The card's one-line health: what was read, plus the warnings worth acting
 * on (low battery while not charging, hot, little storage, not booted).
 * Fields the agent could not read are left out, never shown as 0.
 */
export function healthSummary(health: Device['health'], now = Date.now()): HealthSummary | null {
  if (!health) return null;
  const parts: string[] = [];
  const warnings: string[] = [];
  if (health.batteryPercent !== null) {
    parts.push(`battery ${health.batteryPercent}%${health.charging ? ' charging' : ''}`);
    if (health.batteryPercent < 20 && health.charging === false) warnings.push('battery low');
  }
  if (health.temperatureC !== null) {
    parts.push(`${health.temperatureC.toFixed(0)} °C`);
    if (health.temperatureC >= 45) warnings.push('running hot');
  }
  if (health.storageFreeBytes !== null) {
    parts.push(`${formatBytes(health.storageFreeBytes)} free`);
    if (health.storageFreeBytes < 1024 ** 3) warnings.push('storage nearly full');
  }
  if (health.bootCompleted === false) warnings.push('still booting');
  if (health.screenOn === false) parts.push('screen off');
  return { parts, warnings, stale: now - Date.parse(health.collectedAt) > STALE_MS };
}
