export type HeartbeatCell = 'full' | 'partial' | 'none';

/** Heartbeats an agent beating every 10 s sends in a full minute. */
const EXPECTED_PER_MINUTE = 6;

/** Exported for tests. The last cell is the current minute, still filling, so it is never called missed. */
export function heartbeatCells(history: number[]): HeartbeatCell[] {
  return history.map((count, i) => {
    if (count >= EXPECTED_PER_MINUTE - 1) return 'full';
    if (count > 0 || i === history.length - 1) return 'partial';
    return 'none';
  });
}

/** Exported for tests: online agents out of all agents not removed from the lab. */
export function fleetHealth(hosts: Array<{ status: string; blocked?: unknown }> | undefined) {
  if (!Array.isArray(hosts)) return null;
  const counted = hosts.filter((h) => !h.blocked);
  const online = counted.filter((h) => h.status === 'online').length;
  return { online, total: counted.length };
}

