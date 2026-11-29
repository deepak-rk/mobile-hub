import mongoose from 'mongoose';
import { Activity, ActivitySeen, ActivityKind, ActivitySeverity, IActivity } from './activity.model';

export interface ActivityInput {
  kind: ActivityKind;
  title: string;
  detail?: string | null;
  link?: string | null;
  machineId?: string | null;
  deviceUdid?: string | null;
  actor?: string | null;
  dedupeKey?: string | null;
  at?: Date;
}

/** Severity and whether the bell counts it, decided per kind so every writer agrees. */
const KIND_RULES: Record<ActivityKind, { severity: ActivitySeverity; notify: boolean }> = {
  run_passed: { severity: 'success', notify: true },
  run_failed: { severity: 'error', notify: true },
  run_cancelled: { severity: 'info', notify: false },
  device_offline: { severity: 'warning', notify: true },
  device_online: { severity: 'info', notify: false },
  device_locked: { severity: 'info', notify: false },
  device_released: { severity: 'info', notify: false },
  host_offline: { severity: 'warning', notify: true },
  schedule_failed: { severity: 'error', notify: true },
};

function isDuplicateKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

/**
 * Records an event. Best effort by design: the activity log must never be
 * the reason a run, a sync or a sweep fails, so errors are logged here and
 * not thrown. A duplicate `dedupeKey` (the same event written twice) is
 * dropped silently, which is the point of the key.
 */
export async function recordActivity(input: ActivityInput): Promise<void> {
  const rule = KIND_RULES[input.kind];
  // Not connected (a unit test, or Mongo reconnecting): skip rather than let
  // Mongoose buffer the write and stall the caller.
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected) return;
  try {
    await Activity.create({
      kind: input.kind,
      severity: rule.severity,
      notify: rule.notify,
      title: input.title,
      detail: input.detail ?? null,
      link: input.link ?? null,
      machineId: input.machineId ?? null,
      deviceUdid: input.deviceUdid ?? null,
      actor: input.actor ?? null,
      dedupeKey: input.dedupeKey ?? null,
      at: input.at ?? new Date(),
    });
  } catch (err) {
    if (isDuplicateKey(err)) return;
    console.error(`activity: could not record ${input.kind}:`, err);
  }
}

export async function listActivity(filters: {
  limit?: number;
  before?: Date;
  notifyOnly?: boolean;
  machineId?: string;
  deviceUdid?: string;
}): Promise<IActivity[]> {
  const query: Record<string, unknown> = {};
  if (filters.before) query.at = { $lt: filters.before };
  if (filters.notifyOnly) query.notify = true;
  if (filters.machineId) query.machineId = filters.machineId;
  if (filters.deviceUdid) query.deviceUdid = filters.deviceUdid;
  return Activity.find(query)
    .sort({ at: -1, _id: -1 })
    .limit(Math.min(Math.max(filters.limit ?? 50, 1), 200));
}

/** Notifications since this user last looked. A user who never looked counts the last 7 days, not all 30. */
export async function unreadFor(userId: string, now = Date.now()): Promise<{ count: number; seenAt: Date | null }> {
  const seen = await ActivitySeen.findOne({ userId });
  const since = seen?.seenAt ?? new Date(now - 7 * 24 * 60 * 60 * 1000);
  const count = await Activity.countDocuments({ notify: true, at: { $gt: since } });
  return { count, seenAt: seen?.seenAt ?? null };
}

/** Moves the user's "seen" mark forward, never back (two tabs racing cannot un-read anything). */
export async function markSeen(userId: string, at: Date): Promise<Date> {
  const doc = await ActivitySeen.findOneAndUpdate({ userId }, { $max: { seenAt: at } }, { upsert: true, new: true });
  return doc.seenAt;
}
