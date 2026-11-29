import type { Device } from '../types';

/** Status order for sorting: what can be used first, then busy, then gone. */
const STATUS_ORDER: Record<Device['status'], number> = { idle: 0, smoke: 1, 'in-use': 2, unreachable: 3, offline: 4 };

export function statusRank(status: Device['status']): number {
  return STATUS_ORDER[status] ?? 9;
}

/** Default table order: status order, then name. */
export function compareDevices(a: Device, b: Device): number {
  return statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name);
}

/** Share of the last finished runs that passed, for sorting the health column; null (sorted last) with none. */
export function passRate(runs: Array<{ status: string }>): number | null {
  const judged = runs.filter((r) => r.status !== 'cancelled');
  if (judged.length === 0) return null;
  return judged.filter((r) => r.status === 'passed').length / judged.length;
}
