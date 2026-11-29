export type Cadence =
  | { kind: 'interval'; everyMinutes: number }
  | { kind: 'weekly'; days: number[]; at: string; timeZone: string };

export interface ScheduleTarget {
  machineId: string;
  deviceUdid: string;
  project: string;
  branch: string;
  variant: string | null;
  suite: string;
  buildId: string | null;
}

export interface Schedule {
  _id: string;
  name: string;
  enabled: boolean;
  createdBy: string;
  target: ScheduleTarget;
  cadence: Cadence;
  nextRunAt: string;
  lastFiredAt: string | null;
  lastRunId: string | null;
  lastOutcome: { at: string; result: 'started' | 'queued' | 'skipped' | 'failed'; message: string | null } | null;
  prewarm: { forFireAt: string; at: string; result: 'pending' | 'started' | 'skipped' | 'failed'; message: string | null } | null;
}

export interface ScheduleInput {
  name: string;
  enabled?: boolean;
  target: ScheduleTarget;
  cadence: Cadence;
}
