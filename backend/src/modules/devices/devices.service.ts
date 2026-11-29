import { Device, IDevice } from './device.model';
import { recordActivity } from '../activity/activity.service';
import { ConflictError } from '../../common/errors/app-error';

/** A target device; `machineId` is required to pick between hosts that share a udid. */
export interface DeviceRef {
  udid: string;
  machineId?: string;
}

/**
 * Picks the one target a host's agent is reporting about.
 *
 * Progress reports used to match by udid alone, so when one run targeted
 * emulator-5554 on two hosts, host B's reports landed on host A's target (A
 * shown done without its agent ever answering) while B's stayed queued and
 * was reinstalled on every poll. With a host, match exactly; without one (an
 * agent older than this fix), accept only an unambiguous udid.
 */
export function findReportedTarget<T extends { deviceUdid: string; machineId: string }>(
  targets: T[],
  deviceUdid: string,
  machineId?: string,
): T | undefined {
  if (machineId) return targets.find((t) => t.deviceUdid === deviceUdid && t.machineId === machineId);
  const matches = targets.filter((t) => t.deviceUdid === deviceUdid);
  if (matches.length > 1) throw new AmbiguousDeviceError(deviceUdid, matches.map((t) => t.machineId));
  return matches[0];
}

/** The same udid is attached to more than one host and the caller did not say which. */
export class AmbiguousDeviceError extends ConflictError {
  constructor(udid: string, machineIds: string[]) {
    super(
      `Device ${udid} is attached to more than one host (${machineIds.join(', ')}) — specify machineId`,
      'AMBIGUOUS_DEVICE',
    );
  }
}

/** How often releaseExpiredLocks should be polled. */
export const DEVICE_LOCK_SWEEP_INTERVAL_MS = 60_000; // once a minute — a lock TTL is measured in minutes, not seconds

export async function listDevices(filters: {
  platform?: string;
  status?: string;
  machineId?: string;
}): Promise<IDevice[]> {
  const query: Record<string, unknown> = {};
  if (filters.platform) query.platform = filters.platform;
  if (filters.status) query.status = filters.status;
  if (filters.machineId) query.machineId = filters.machineId;
  return Device.find(query).sort({ machineId: 1, name: 1 });
}

/**
 * `machineId` is optional for backward compatibility, but genuinely
 * disambiguating: the device model's own compound `{machineId, udid}` unique
 * index exists because the same UDID can appear on more than one host
 * (routine for emulators — `emulator-<port>` naming). Without it, this is a
 * best-effort `{udid}`-only lookup that can silently match the wrong host's
 * device the moment two hosts collide on a UDID — invisible with a single
 * real host, which is why it went unnoticed until now (see docs/LESSONS.md,
 * 2026-09-21). Callers that already know the machineId should always pass it.
 */
export async function getDevice(udid: string, machineId?: string): Promise<IDevice | null> {
  return Device.findOne(machineId ? { udid, machineId } : { udid });
}

/**
 * Like `getDevice`, but never guesses: with no `machineId`, a udid present on
 * more than one host is an `AmbiguousDeviceError` instead of whichever
 * document Mongo returns first.
 *
 * Use this anywhere a request *acts* on a device (install, uninstall, stream).
 * Emulator serials (`emulator-5554`) are reused on every host, so a bare-udid
 * `findOne` sent installs and streams to the wrong machine as soon as a
 * second host joined. A production farm in this domain hit exactly this
 * (preflight queued the install on the wrong agent; the run timed out) and
 * settled on "resolve by host + udid, never udid alone".
 */
export async function resolveDevice(udid: string, machineId?: string): Promise<IDevice | null> {
  if (machineId) return Device.findOne({ udid, machineId });
  const matches = await Device.find({ udid });
  if (matches.length > 1) throw new AmbiguousDeviceError(udid, matches.map((d) => d.machineId));
  return matches[0] ?? null;
}

/**
 * Batch lookup for a known set of udids — e.g. enriching an install history
 * with device names in one query instead of N+1 single lookups. Empty input
 * short-circuits rather than issuing a query that would just return nothing:
 * an empty `$in` is a legal but wasteful round trip.
 */
export async function getDevicesByUdids(udids: string[]): Promise<IDevice[]> {
  if (udids.length === 0) return [];
  return Device.find({ udid: { $in: udids } });
}

export async function syncDevices(
  machineId: string,
  discovered: Array<{
    udid: string;
    platform: IDevice['platform'];
    name: string;
    osVersion: string;
    model: string;
    connectionType: IDevice['connectionType'];
    health?: Omit<NonNullable<IDevice['health']>, 'collectedAt'> & { collectedAt: string | Date };
  }>,
): Promise<{ upserted: number; markedOffline: number }> {
  const now = new Date();
  const discoveredUdids = discovered.map((d) => d.udid);

  // Upsert all discovered devices. Deliberately does NOT set `status` here:
  // a device already locked (in-use) must keep that status across a routine
  // re-sync, and a brand-new device gets 'idle' from the schema default.
  await Promise.all(
    discovered.map((d) =>
      Device.findOneAndUpdate(
        { machineId, udid: d.udid },
        {
          ...d,
          ...(d.health ? { health: { ...d.health, collectedAt: new Date(d.health.collectedAt) } } : {}),
          machineId,
          isLocallyReachable: true,
          lastSeenAt: now,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ),
    ),
  );

  // A device that was offline and is now reachable again goes back to idle
  // (offline devices never hold a lock — see the offline-marking below).
  // Each transition is read first so the activity log can name the devices.
  const comingBack = await Device.find({ machineId, udid: { $in: discoveredUdids }, status: 'offline' }).select('udid name');
  await Device.updateMany({ machineId, udid: { $in: discoveredUdids }, status: 'offline' }, { status: 'idle' });

  // Mark devices no longer seen as offline, and release any lock they held —
  // a device that dropped off its host must not stay locked forever.
  const goingAway = await Device.find({ machineId, udid: { $nin: discoveredUdids }, status: { $ne: 'offline' } }).select('udid name lock');
  const offlineResult = await Device.updateMany(
    { machineId, udid: { $nin: discoveredUdids }, status: { $ne: 'offline' } },
    { status: 'offline', isLocallyReachable: false, lock: null },
  );
  for (const d of comingBack ?? []) {
    await recordActivity({ kind: 'device_online', title: `${d.name} is back online`, machineId, deviceUdid: d.udid, link: '/devices' });
  }
  for (const d of goingAway ?? []) {
    await recordActivity({
      kind: 'device_offline',
      title: `${d.name} went offline`,
      detail: d.lock ? `Its lock (${d.lock.reason ?? d.lock.sessionId}) was released.` : `No longer reported by ${machineId}.`,
      machineId,
      deviceUdid: d.udid,
      link: '/devices',
    });
  }

  return { upserted: discovered.length, markedOffline: offlineResult.modifiedCount };
}

/** See `getDevice`'s doc comment — `machineId` is optional but genuinely disambiguating when supplied. */
export async function acquireLock(
  udid: string,
  userId: string,
  sessionId: string,
  reason?: string,
  machineId?: string,
): Promise<IDevice | null> {
  // Atomic: only succeeds if lock is currently null
  const device = await Device.findOneAndUpdate(
    machineId ? { udid, machineId, lock: null } : { udid, lock: null },
    {
      lock: { heldBy: userId, sessionId, acquiredAt: new Date(), reason },
      status: 'in-use',
    },
    { new: true },
  );
  if (device) {
    await recordActivity({
      kind: 'device_locked',
      title: `${device.name} locked${reason ? `: ${reason}` : ''}`,
      machineId: device.machineId,
      deviceUdid: device.udid,
      actor: userId,
      link: '/devices',
    });
  }
  return device;
}

export async function releaseLock(
  udid: string,
  userId: string,
  isAdmin: boolean,
  machineId?: string,
): Promise<IDevice | null> {
  const base = isAdmin ? { udid } : { udid, 'lock.heldBy': userId };
  const filter = machineId ? { ...base, machineId } : base;
  // One write; the document as it was tells us whether a lock was actually released.
  const before = await Device.findOneAndUpdate(filter, { lock: null, status: 'idle' }, { new: false });
  if (before?.lock) {
    await recordActivity({
      kind: 'device_released',
      title: `${before.name} released`,
      detail: before.lock?.reason ?? null,
      machineId: before.machineId,
      deviceUdid: before.udid,
      actor: userId,
      link: '/devices',
    });
  }
  if (before) {
    // Callers get the device as it now is, as with `new: true`.
    before.lock = null;
    before.status = 'idle';
  }
  return before;
}

/**
 * Renews a held lock's TTL clock by resetting `acquiredAt` to now — the lock
 * itself is unchanged (still `in-use`, same holder), only how much longer it
 * survives the sweep below. Same owner-or-admin rule as `releaseLock`: the
 * two are the only ways a lock's lifecycle can be affected by its holder.
 */
export async function renewLock(
  udid: string,
  userId: string,
  isAdmin: boolean,
  machineId?: string,
): Promise<IDevice | null> {
  const base = isAdmin ? { udid, lock: { $ne: null } } : { udid, 'lock.heldBy': userId };
  const filter = machineId ? { ...base, machineId } : base;
  return Device.findOneAndUpdate(filter, { 'lock.acquiredAt': new Date() }, { new: true });
}

/**
 * Releases locks that have outlived `lockTtlMinutes` since they were last
 * acquired or renewed — the *online* counterpart to
 * `hosts.service.ts#markStaleHostsOffline`, which already handles a device
 * going offline entirely. This is the case that was still missing: the
 * device keeps heartbeating, but the client holding the lock crashed or was
 * simply left open, and nothing was releasing it except an admin
 * force-unlock.
 *
 * `ttlMinutes: null` disables expiry entirely (the pre-2026-08-27 default
 * behaviour) — every lock survives until explicit unlock or the device going
 * offline, same as before this feature existed.
 */
export async function releaseExpiredLocks(ttlMinutes: number | null): Promise<number> {
  if (ttlMinutes == null) return 0;

  const cutoff = new Date(Date.now() - ttlMinutes * 60_000);
  const expired = await Device.find({ lock: { $ne: null }, 'lock.acquiredAt': { $lt: cutoff } }).select('udid name machineId lock');
  const result = await Device.updateMany(
    { lock: { $ne: null }, 'lock.acquiredAt': { $lt: cutoff } },
    { lock: null, status: 'idle' },
  );
  for (const d of expired ?? []) {
    await recordActivity({
      kind: 'device_released',
      title: `${d.name} released: lock expired after ${ttlMinutes} min`,
      detail: d.lock?.reason ?? null,
      machineId: d.machineId,
      deviceUdid: d.udid,
      link: '/devices',
    });
  }
  return result.modifiedCount;
}
