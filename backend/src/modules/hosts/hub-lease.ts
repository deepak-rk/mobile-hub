import * as crypto from 'crypto';
import * as os from 'os';
import { Schema, model } from 'mongoose';

/**
 * One hub per database. Two hubs on one database each believe they own every
 * run: the second one's boot recovery marks the first one's runs failed
 * ("hub restarted"), both dispatch the same queue and both sweep the same
 * locks. Agents have had a single-instance guard per machine id since
 * 2026-11-24; the hub had none.
 *
 * The guard is one lease document. The hub takes it before boot recovery and
 * renews it while it runs; a hub that finds another live holder waits for the
 * lease to lapse and refuses to start if the holder keeps renewing. A holder
 * on this same machine whose process is gone (a crash, a killed watcher) is
 * taken over at once rather than after the lease runs out.
 */

export const HUB_LEASE_MS = 30_000;
export const HUB_LEASE_RENEW_MS = 10_000;
const LEASE_ID = 'hub';

export interface HubLeaseHolder {
  instanceId: string;
  hostname: string;
  pid: number;
  startedAt: Date;
  renewedAt: Date;
}

const leaseSchema = new Schema(
  {
    _id: { type: String },
    instanceId: { type: String, required: true },
    hostname: { type: String, required: true },
    pid: { type: Number, required: true },
    startedAt: { type: Date, required: true },
    renewedAt: { type: Date, required: true },
  },
  { versionKey: false },
);

export const HubLease = model('HubLease', leaseSchema, 'hublease');

export interface LeaseDeps {
  now: () => number;
  hostname: string;
  pid: number;
  /** Whether a process with this id exists on this machine. */
  pidAlive: (pid: number) => boolean;
  sleep: (ms: number) => Promise<void>;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it exists, we just may not signal it.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export const defaultLeaseDeps: LeaseDeps = {
  now: () => Date.now(),
  hostname: os.hostname(),
  pid: process.pid,
  pidAlive,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export type AcquireResult = { ok: true; instanceId: string } | { ok: false; holder: HubLeaseHolder };

const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;

/**
 * One attempt: takes the lease when it is free, lapsed, already ours, or held
 * by a dead process on this machine. Otherwise returns the live holder.
 * Exported for testing.
 */
export async function tryAcquireHubLease(instanceId: string, deps: LeaseDeps = defaultLeaseDeps): Promise<AcquireResult> {
  const now = new Date(deps.now());
  const mine = { instanceId, hostname: deps.hostname, pid: deps.pid, startedAt: now, renewedAt: now };
  const current = await HubLease.findById(LEASE_ID).lean<HubLeaseHolder & { _id: string }>();
  const takeable =
    !current ||
    current.instanceId === instanceId ||
    current.renewedAt.getTime() < deps.now() - HUB_LEASE_MS ||
    (current.hostname === deps.hostname && current.pid !== deps.pid && !deps.pidAlive(current.pid));
  if (!takeable) return { ok: false, holder: current };
  try {
    // Conditional on what was read, so two hubs starting together cannot both
    // win: an insert when there was no lease (the losers hit the unique _id),
    // otherwise a replace of exactly the holder that was read.
    if (!current) {
      await HubLease.create({ _id: LEASE_ID, ...mine });
      return { ok: true, instanceId };
    }
    const res = await HubLease.updateOne(
      { _id: LEASE_ID, instanceId: current.instanceId, renewedAt: current.renewedAt },
      { $set: mine },
    );
    if (res.matchedCount === 0) {
      const winner = await HubLease.findById(LEASE_ID).lean<HubLeaseHolder>();
      return winner ? { ok: false, holder: winner } : tryAcquireHubLease(instanceId, deps);
    }
    return { ok: true, instanceId };
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const winner = await HubLease.findById(LEASE_ID).lean<HubLeaseHolder>();
    if (!winner) throw err;
    return { ok: false, holder: winner };
  }
}

/**
 * Takes the lease at boot. A live holder elsewhere gets one lease period to
 * lapse (it may be a hub that just died without releasing); if it is still
 * renewing after that, this hub must not start.
 */
export async function acquireHubLease(
  log: (msg: string) => void,
  deps: LeaseDeps = defaultLeaseDeps,
): Promise<AcquireResult> {
  const instanceId = crypto.randomUUID();
  const deadline = deps.now() + HUB_LEASE_MS + HUB_LEASE_RENEW_MS;
  let warned = false;
  for (;;) {
    const res = await tryAcquireHubLease(instanceId, deps);
    if (res.ok || deps.now() >= deadline) return res;
    if (!warned) {
      log(`Another hub holds this database (${describeHolder(res.holder)}); waiting up to ${Math.round((deadline - deps.now()) / 1000)} s for it to let go`);
      warned = true;
    }
    await deps.sleep(Math.min(HUB_LEASE_RENEW_MS / 2, Math.max(0, deadline - deps.now())));
  }
}

/** Renews our lease. False when another hub has taken it (this one stalled past the lease). */
export async function renewHubLease(instanceId: string, deps: LeaseDeps = defaultLeaseDeps): Promise<boolean> {
  const res = await HubLease.updateOne({ _id: LEASE_ID, instanceId }, { $set: { renewedAt: new Date(deps.now()) } });
  return res.matchedCount === 1;
}

/** Lets go at a clean shutdown, so the next hub starts at once. */
export async function releaseHubLease(instanceId: string): Promise<void> {
  await HubLease.deleteOne({ _id: LEASE_ID, instanceId });
}

export function describeHolder(h: HubLeaseHolder): string {
  return `host ${h.hostname}, pid ${h.pid}, started ${h.startedAt.toISOString()}, last renewed ${h.renewedAt.toISOString()}`;
}
