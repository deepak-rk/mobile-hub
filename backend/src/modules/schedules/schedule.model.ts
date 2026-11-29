import { Schema, model, Document, Types } from 'mongoose';
import type { Cadence } from './cadence';

/**
 * A recurring test run. The target is self-contained: everything a fire
 * needs is stored here, and everything derived from config (install and run
 * commands, Appium wiring) is resolved at fire time, so editing the org or
 * project config never leaves a schedule running stale commands. The target
 * itself is re-validated on every edit.
 */
export interface ScheduleTarget {
  machineId: string;
  deviceUdid: string;
  project: string;
  branch: string;
  variant: string | null;
  suite: string;
  /** When set, the app is installed on the device up to 30 min before the fire (skipped if the device is busy). */
  buildId: string | null;
}

export type ScheduleOutcome = 'started' | 'queued' | 'skipped' | 'failed';
export type PrewarmResult = 'pending' | 'started' | 'skipped' | 'failed';

export interface ISchedule extends Document {
  _id: Types.ObjectId;
  name: string;
  enabled: boolean;
  createdBy: string;
  target: ScheduleTarget;
  cadence: Cadence;
  /** The next fire. A fire is claimed by atomically moving this forward, so two hubs never both fire it. */
  nextRunAt: Date;
  lastFiredAt: Date | null;
  lastRunId: string | null;
  lastOutcome: { at: Date; result: ScheduleOutcome; message: string | null } | null;
  /** The app install ahead of `forFireAt`; one attempt per fire. */
  prewarm: { forFireAt: Date; at: Date; result: PrewarmResult; message: string | null } | null;
  createdAt: Date;
  updatedAt: Date;
}

const scheduleSchema = new Schema<ISchedule>(
  {
    name: { type: String, required: true },
    enabled: { type: Boolean, required: true, default: true },
    createdBy: { type: String, required: true },
    target: {
      machineId: { type: String, required: true },
      deviceUdid: { type: String, required: true },
      project: { type: String, required: true },
      branch: { type: String, required: true },
      variant: { type: String, default: null },
      suite: { type: String, required: true },
      buildId: { type: String, default: null },
    },
    // Validated by cadenceSchema at the route; stored as given.
    cadence: { type: Schema.Types.Mixed, required: true },
    nextRunAt: { type: Date, required: true },
    lastFiredAt: { type: Date, default: null },
    lastRunId: { type: String, default: null },
    lastOutcome: { type: Schema.Types.Mixed, default: null },
    prewarm: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

scheduleSchema.index({ enabled: 1, nextRunAt: 1 });
scheduleSchema.index({ 'target.machineId': 1, 'target.deviceUdid': 1 });

export const Schedule = model<ISchedule>('Schedule', scheduleSchema);
