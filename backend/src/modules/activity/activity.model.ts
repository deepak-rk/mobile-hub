import { Schema, model, Document, Types } from 'mongoose';

/**
 * One thing that happened in the lab: a run finished, a device dropped off,
 * a lock was released, a schedule failed to fire. The activity log is the
 * list of these; notifications are the subset marked `notify` (the bell
 * counts those since the user last looked). Records expire after 30 days.
 */
export const ACTIVITY_KINDS = [
  'run_passed',
  'run_failed',
  'run_cancelled',
  'device_offline',
  'device_online',
  'device_locked',
  'device_released',
  'host_offline',
  'schedule_failed',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type ActivitySeverity = 'success' | 'info' | 'warning' | 'error';

export interface IActivity extends Document {
  _id: Types.ObjectId;
  kind: ActivityKind;
  severity: ActivitySeverity;
  /** Counted by the bell. Routine events (a lock taken for a run) are logged but do not notify. */
  notify: boolean;
  title: string;
  detail: string | null;
  /** In-app path to the subject, e.g. /execution/<id>. */
  link: string | null;
  machineId: string | null;
  deviceUdid: string | null;
  /** Who caused it, when a person did (null for the hub's own sweeps). */
  actor: string | null;
  /** One record per real event: a retried write with the same key is dropped. */
  dedupeKey: string | null;
  at: Date;
}

export const ACTIVITY_TTL_SECONDS = 30 * 24 * 60 * 60;

const activitySchema = new Schema<IActivity>({
  kind: { type: String, enum: ACTIVITY_KINDS, required: true },
  severity: { type: String, enum: ['success', 'info', 'warning', 'error'], required: true },
  notify: { type: Boolean, required: true },
  title: { type: String, required: true },
  detail: { type: String, default: null },
  link: { type: String, default: null },
  machineId: { type: String, default: null },
  deviceUdid: { type: String, default: null },
  actor: { type: String, default: null },
  dedupeKey: { type: String, default: null },
  at: { type: Date, required: true, default: () => new Date() },
});

activitySchema.index({ at: -1 });
activitySchema.index({ notify: 1, at: -1 });
activitySchema.index({ at: 1 }, { expireAfterSeconds: ACTIVITY_TTL_SECONDS });
activitySchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

export const Activity = model<IActivity>('Activity', activitySchema);

/** When each user last opened the activity list; unread = notify events after this. */
export interface IActivitySeen extends Document {
  userId: string;
  seenAt: Date;
}

const seenSchema = new Schema<IActivitySeen>({
  userId: { type: String, required: true, unique: true },
  seenAt: { type: Date, required: true },
});

export const ActivitySeen = model<IActivitySeen>('ActivitySeen', seenSchema);
