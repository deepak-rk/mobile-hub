/**
 * The agent launcher: the long-lived process a host's service runs. It starts
 * the release named in current.json, applies a release that self-update
 * staged (pending.json), and rolls back when a new release does not survive
 * its trial. Copied to `<root>/launcher.js` at install, so it lives outside
 * every release and keeps working whichever one is broken.
 *
 * Self-contained (Node built-ins only) for the same reason as release-install.
 */
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/** The agent exits with this after staging an update: restart into it now. */
export const EXIT_FOR_UPDATE = 75;
/**
 * True while a process with this pid exists. The agent uses it to stop when
 * its launcher is gone: a launcher killed outright (no signal to forward)
 * would otherwise leave the agent running, holding the instance lock, and the
 * next launcher could never start one.
 */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** A new release that exits (other than for an update) within this long is rolled back. */
export const TRIAL_MS = 120_000;

export interface Pointer {
  version: string;
  previous: string | null;
  trialUntil?: number | null;
}

export type Decision =
  | { kind: 'restart'; pointer: Pointer; delayMs: number }
  | { kind: 'rollback'; pointer: Pointer; bad: string; delayMs: number };

/** Applies a staged release: it becomes current, on trial, with a way back. */
export function applyPending(current: Pointer | null, pending: string, now: number): Pointer {
  return { version: pending, previous: current?.version ?? null, trialUntil: now + TRIAL_MS };
}

/**
 * What to do when the agent process exits. Pure, so the rollback rule is
 * tested without spawning anything.
 */
export function onExit(pointer: Pointer, code: number | null, now: number, failures: number): Decision {
  if (code === EXIT_FOR_UPDATE) return { kind: 'restart', pointer, delayMs: 0 };
  const onTrial = pointer.trialUntil != null && now < pointer.trialUntil;
  if (onTrial && pointer.previous) {
    return {
      kind: 'rollback',
      pointer: { version: pointer.previous, previous: null, trialUntil: null },
      bad: pointer.version,
      delayMs: 0,
    };
  }
  // A crash outside a trial: restart with backoff, capped at a minute.
  return { kind: 'restart', pointer, delayMs: Math.min(60_000, 1000 * 2 ** Math.min(failures, 6)) };
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

function launch(root: string): void {
  const files = {
    current: path.join(root, 'current.json'),
    pending: path.join(root, 'pending.json'),
    bad: path.join(root, 'bad.json'),
  };
  let failures = 0;
  let child: ReturnType<typeof spawn> | null = null;
  let stopping = false;

  const log = (msg: string) => console.log(`[launcher ${new Date().toISOString()}] ${msg}`);

  const start = (): void => {
    let pointer = readJson<Pointer | null>(files.current, null);
    const pending = readJson<{ version: string } | null>(files.pending, null);
    if (pending?.version) {
      pointer = applyPending(pointer, pending.version, Date.now());
      writeJsonAtomic(files.current, pointer);
      fs.rmSync(files.pending, { force: true });
      log(`applying ${pending.version} (on trial for ${TRIAL_MS / 1000} s; previous ${String(pointer.previous)})`);
    }
    if (!pointer) {
      log('no current.json: nothing installed. Run the installer first.');
      process.exit(1);
    }
    const entry = path.join(root, 'releases', pointer.version, 'dist', 'agent', 'main.js');
    const startedAt = Date.now();
    log(`starting agent ${pointer.version}`);
    child = spawn(process.execPath, [entry], { cwd: root, env: { ...process.env, AGENT_INSTALL_ROOT: root, AGENT_LAUNCHER_PID: String(process.pid) }, stdio: 'inherit' });

    // Surviving the trial makes the release the known-good one.
    const trialTimer = pointer.trialUntil
      ? setTimeout(() => {
          const now = readJson<Pointer | null>(files.current, null);
          if (now?.version === pointer?.version) {
            writeJsonAtomic(files.current, { ...now, trialUntil: null });
            log(`${now.version} passed its trial`);
          }
        }, Math.max(0, pointer.trialUntil - Date.now()))
      : null;

    child.on('exit', (code) => {
      if (trialTimer) clearTimeout(trialTimer);
      if (stopping) process.exit(0);
      const latest = readJson<Pointer | null>(files.current, pointer);
      if (!latest) process.exit(1);
      failures = Date.now() - startedAt > 60_000 ? 0 : failures + 1;
      const decision = onExit(latest, code, Date.now(), failures);
      if (decision.kind === 'rollback') {
        const bad = new Set(readJson<string[]>(files.bad, []));
        bad.add(decision.bad);
        writeJsonAtomic(files.bad, [...bad]);
        writeJsonAtomic(files.current, decision.pointer);
        log(`${decision.bad} exited (code ${String(code)}) during its trial: rolled back to ${decision.pointer.version}`);
      } else if (code !== EXIT_FOR_UPDATE) {
        log(`agent exited (code ${String(code)}); restarting in ${decision.delayMs / 1000} s`);
      }
      setTimeout(start, decision.delayMs);
    });
  };

  const stop = (signal: NodeJS.Signals) => {
    stopping = true;
    if (child && child.exitCode === null) child.kill(signal);
    else process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  start();
}

if (require.main === module) {
  // The launcher sits in the install root it manages.
  launch(process.env.AGENT_INSTALL_ROOT ?? __dirname);
}
