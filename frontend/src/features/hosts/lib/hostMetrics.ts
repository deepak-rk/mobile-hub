import { formatBytes } from 'ts-format-utils';
import type { Host } from '../types';

/** Memory in use, or null when the agent did not report both numbers (never shown as 0 %). */
export function memoryUse(diagnostics: NonNullable<Host['diagnostics']>): { usedPercent: number | null; label: string } {
  const total = diagnostics.memTotalBytes ?? null;
  const free = diagnostics.memFreeBytes ?? null;
  if (total === null || free === null || total <= 0) return { usedPercent: null, label: '' };
  const usedPercent = Math.min(100, Math.max(0, ((total - free) / total) * 100));
  return { usedPercent, label: `Memory ${formatBytes(free)} free of ${formatBytes(total)}` };
}

export type VersionState = 'match' | 'agent-older' | 'agent-newer' | 'unknown';

function parts(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Agent version against the hub's (both ship from the same package). Unknown when either is missing or not x.y.z. */
export function versionState(agent: string | null | undefined, hub: string | null | undefined): VersionState {
  const a = agent ? parts(agent) : null;
  const h = hub ? parts(hub) : null;
  if (!a || !h) return 'unknown';
  for (let i = 0; i < 3; i++) {
    if (a[i] !== h[i]) return a[i] < h[i] ? 'agent-older' : 'agent-newer';
  }
  return 'match';
}

export type ProtocolState = 'match' | 'agent-older' | 'agent-newer' | 'unknown';

/** Unknown when either side did not say: an agent or hub that predates the field. */
export function protocolState(agent: number | null | undefined, hub: number | undefined): ProtocolState {
  if (agent === null || agent === undefined || hub === undefined) return 'unknown';
  if (agent === hub) return 'match';
  return agent < hub ? 'agent-older' : 'agent-newer';
}
