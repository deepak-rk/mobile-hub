export interface DeviceOverview {
  machineId: string;
  udid: string;
  runHealth: Array<{ runId: string; status: 'passed' | 'failed' | 'cancelled'; at: string }>;
  installed: Array<{ buildId: string; project: string; platform: string; version: string | null; installedAt: string | null }>;
}

/** Share of the last finished runs that failed, or null with none to judge by (unknown, not 0 %). */
export function failureRate(runs: DeviceOverview['runHealth']): number | null {
  const judged = runs.filter((r) => r.status !== 'cancelled');
  if (judged.length === 0) return null;
  return judged.filter((r) => r.status === 'failed').length / judged.length;
}
