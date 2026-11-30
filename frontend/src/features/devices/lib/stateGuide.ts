import type { Device } from '../types';

type State = Device['status'];

/** Grid sections in the order they are shown, each with the action its state implies. */
export const STATE_GUIDE: Array<{ state: State; label: string; action: string }> = [
  { state: 'idle', label: 'Available', action: 'Install a build, view it live, or run a suite on it.' },
  { state: 'smoke', label: 'Smoke check', action: 'Being checked after a change; usable once it passes.' },
  { state: 'in-use', label: 'In use', action: 'Held by a run or a person; view it live, or wait for it.' },
  { state: 'offline', label: 'Offline', action: 'Reconnect the cable or restart the device, then check its host agent is running.' },
  { state: 'unreachable', label: 'Unreachable', action: 'Its host stopped reporting; check the host on the Hosts page.' },
];

/** The devices split into the guide's sections, empty sections left out, order kept within each. */
export function groupByState(devices: Device[]): Array<{ state: State; label: string; action: string; devices: Device[] }> {
  return STATE_GUIDE.map((g) => ({ ...g, devices: devices.filter((d) => d.status === g.state) })).filter((g) => g.devices.length > 0);
}
