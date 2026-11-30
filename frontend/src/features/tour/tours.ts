/**
 * The guided tours, as data. Each step names the page it runs on and the
 * element it points at (a `data-tour` attribute on the real UI), so a tour
 * shows the product itself, not screenshots of it. A step whose element is
 * not on the page (a feature switched off, nothing to show yet) is shown
 * centred instead of being skipped silently.
 */
export interface TourStep {
  /** Path to open first; the step waits for its element there. */
  path: string;
  /** `data-tour` value of the element to point at; omit for a centred note. */
  target?: string;
  title: string;
  body: string;
  /** The longer explanation, behind the notes toggle. */
  notes?: string;
}

export interface Tour {
  id: string;
  title: string;
  steps: TourStep[];
}

export const TOURS: Tour[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    steps: [
      {
        path: '/devices',
        title: 'Welcome to Mobile Hub',
        body: 'A shared lab of phones and emulators: claim a device, run a suite on it, and read the result. This tour takes about a minute.',
        notes:
          'Use the arrow keys or the buttons to move, and Esc to leave. You can restart the tour from [ tour ] in the header.',
      },
      {
        path: '/devices',
        target: 'fleet',
        title: 'Is the lab healthy?',
        body: 'How many hosts are reporting, and how many have gone quiet. Click it to open Hosts.',
      },
      {
        path: '/devices',
        target: 'device-view',
        title: 'Cards or a table',
        body: 'Cards to pick a handset; the table to compare and sort the whole fleet. Your choice is remembered.',
      },
      {
        path: '/devices',
        target: 'device-card',
        title: 'A device',
        body: 'Status, OS, what is installed, the last ten run results, battery and temperature, who holds it, and a live view.',
        notes:
          'Open a device to control it remotely (once you hold it), take a screenshot, reconnect adb, or check which apps are really installed.',
      },
      {
        path: '/execution?tab=trigger',
        target: 'execution-tabs',
        title: 'Runs',
        body: 'Trigger a run, watch what is in flight, read history, see every scenario on the board, and manage schedules.',
        notes:
          'A run checks out the test repo, installs dependencies, puts the app on the device and runs the suite. Each stage shows its own time and error.',
      },
      {
        path: '/execution?tab=trigger',
        target: 'trigger-form',
        title: 'Start or schedule a run',
        body: 'Pick a project, branch, suite and device. Start it now, save it as a preset for the team, or schedule it to repeat.',
      },
      {
        path: '/execution?tab=history',
        target: 'run-history',
        title: 'Results',
        body: 'Every run with its pass/fail bar, the reason a failure happened, and where it came from. Open one to see its log and replay its screen.',
      },
      {
        path: '/hosts',
        target: 'host-heartbeat',
        title: 'Hosts',
        body: 'Each machine with devices attached: its tools and versions, load, and an hour of heartbeats, so you can see when it stopped reporting.',
      },
      {
        path: '/hosts',
        target: 'activity',
        title: 'Activity',
        body: 'Failed runs, devices going offline, failed schedules: the bell counts what you have not seen yet.',
      },
    ],
  },
];
