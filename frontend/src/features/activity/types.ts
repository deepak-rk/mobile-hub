export type ActivityKind =
  | 'run_passed'
  | 'run_failed'
  | 'run_cancelled'
  | 'device_offline'
  | 'device_online'
  | 'device_locked'
  | 'device_released'
  | 'host_offline'
  | 'schedule_failed';

export interface ActivityItem {
  _id: string;
  kind: ActivityKind;
  severity: 'success' | 'info' | 'warning' | 'error';
  notify: boolean;
  title: string;
  detail: string | null;
  link: string | null;
  machineId: string | null;
  deviceUdid: string | null;
  actor: string | null;
  at: string;
}
