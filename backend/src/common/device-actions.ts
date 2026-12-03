import { z } from 'zod';

/**
 * What a person can ask a phone to do from the hub: press a button, tap,
 * swipe, type, rotate, reboot, take a screenshot, reconnect, clear an app's data. Shared by the hub (validates a request) and
 * the agent (runs it), so the two can never disagree on what an action is.
 *
 * Tap and swipe take coordinates as fractions of the screen (0–1), not
 * pixels: the person clicks on a scaled stream image, and only the agent can
 * read the phone's real size in its current orientation.
 */
export const DEVICE_KEYS = ['home', 'back', 'app_switch', 'power', 'volume_up', 'volume_down', 'enter'] as const;

/** Android key codes (`input keyevent`). */
export const ANDROID_KEYCODES: Record<(typeof DEVICE_KEYS)[number], number> = {
  home: 3,
  back: 4,
  app_switch: 187,
  power: 26,
  volume_up: 24,
  volume_down: 25,
  enter: 66,
};

const fraction = z.number().min(0).max(1);

/** An Android application id: dot-separated segments starting with a letter. */
export const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export const deviceActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('key'), key: z.enum(DEVICE_KEYS) }),
  z.object({ kind: z.literal('tap'), x: fraction, y: fraction }),
  z.object({
    kind: z.literal('swipe'),
    x1: fraction,
    y1: fraction,
    x2: fraction,
    y2: fraction,
    durationMs: z.number().int().min(50).max(5000).default(300),
  }),
  // Printable ASCII only: Android's `input text` cannot send a newline or a
  // tab, and drops or garbles characters outside ASCII.
  z.object({
    kind: z.literal('text'),
    text: z.string().min(1).max(500).regex(/^[\x20-\x7e]+$/, 'printable ASCII text only'),
  }),
  // 0 = natural portrait, 1 = 90°, 2 = 180°, 3 = 270°.
  z.object({ kind: z.literal('rotate'), rotation: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]) }),
  z.object({ kind: z.literal('reboot') }),
  // The PNG is uploaded by the agent and served by GET /api/device-jobs/:id/artifact.
  z.object({ kind: z.literal('screenshot') }),
  // Drops and re-establishes the adb connection, then waits for the device to answer again.
  z.object({ kind: z.literal('reconnect') }),
  // `pm clear`: the app's data and caches, as if freshly installed (the app itself stays).
  z.object({ kind: z.literal('clear_app'), packageName: z.string().regex(PACKAGE_NAME, 'not an Android package name') }),
  // Read-only: the apps a user installed (not system apps), with version codes, as JSON in the job output.
  z.object({ kind: z.literal('list_packages') }),
  // Read-only: which window has focus, and whether it is an Android system
  // dialog (an app not responding, an app that crashed) covering the screen.
  z.object({ kind: z.literal('screen_state') }),
  // Device state a suite may depend on. Each is read back from the phone.
  z.object({ kind: z.literal('appearance'), mode: z.enum(['dark', 'light']) }),
  // Android's text-size setting: 1 is default; the system UI offers 0.85 to 2.
  z.object({ kind: z.literal('font_scale'), scale: z.number().min(0.85).max(2) }),
  // A GPS fix. Emulators only: adb cannot move a real phone's location.
  z.object({ kind: z.literal('location'), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
]);

/**
 * Actions that only read the device. They need no lock and may run while a
 * test or an install uses the phone: they change nothing it depends on.
 */
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set(['list_packages', 'screen_state']);

/** What `screen_state` reports, as JSON in the job output. */
export interface ScreenState {
  /** The focused window, e.g. `com.example/.MainActivity`; null when none was found. */
  focus: string | null;
  /** A system dialog covering the screen, in words ("system isn't responding"); null when there is none. */
  systemDialog: string | null;
}

/**
 * Reads `dumpsys window` for the focused window. Android titles its own
 * dialogs "Application Not Responding: <process>" and "Application Error:
 * <package>"; either one over the app makes every selector miss, which a
 * suite reports as a test failure. Exported for the agent and for testing.
 */
export function parseScreenState(dumpsysWindow: string): ScreenState {
  const m = /mCurrentFocus=Window\{[0-9a-f]+ u\d+ ([^}\r\n]+)\}/.exec(dumpsysWindow);
  const focus = m ? m[1].trim() : null;
  if (!focus) return { focus: null, systemDialog: null };
  const anr = /^Application Not Responding: (.+)$/.exec(focus);
  if (anr) return { focus, systemDialog: `${anr[1]} isn't responding` };
  const crash = /^Application Error: (.+)$/.exec(focus);
  if (crash) return { focus, systemDialog: `${crash[1]} has stopped` };
  return { focus, systemDialog: null };
}

export type DeviceAction = z.infer<typeof deviceActionSchema>;

/** One line for a job list or a dry run. Never includes typed text: it may be a password. */
export function describeAction(action: DeviceAction): string {
  switch (action.kind) {
    case 'key':
      return `press ${action.key}`;
    case 'tap':
      return `tap at ${pct(action.x)}, ${pct(action.y)}`;
    case 'swipe':
      return `swipe ${pct(action.x1)}, ${pct(action.y1)} → ${pct(action.x2)}, ${pct(action.y2)} in ${action.durationMs} ms`;
    case 'text':
      return `type ${action.text.length} character(s)`;
    case 'rotate':
      return `rotate to ${action.rotation * 90}°`;
    case 'reboot':
      return 'reboot';
    case 'screenshot':
      return 'take a screenshot';
    case 'reconnect':
      return 'reconnect adb';
    case 'clear_app':
      return `clear app data of ${action.packageName}`;
    case 'list_packages':
      return 'list installed apps';
    case 'screen_state':
      return 'read what is on screen';
    case 'appearance':
      return `switch to ${action.mode} mode`;
    case 'font_scale':
      return `set text size to ${action.scale}x`;
    case 'location':
      return `set location to ${action.latitude}, ${action.longitude}`;
  }
}

function pct(f: number): string {
  return `${Math.round(f * 100)}%`;
}
