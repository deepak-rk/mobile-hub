import * as fs from 'fs';
import * as path from 'path';

/**
 * What each scenario of a run did, read from the run's kept Allure results:
 * its steps (Gherkin steps, with the WebDriver commands under each), how long
 * each took, which step failed and why, tags, parameters and screenshots.
 * The test summary only counts; this is what a reader opens to see a
 * scenario.
 */

export type ScenarioStatus = 'passed' | 'failed' | 'broken' | 'skipped' | 'unknown';

export interface ScenarioStep {
  name: string;
  status: ScenarioStatus;
  durationMs: number | null;
  error: string | null;
  /** Image attachments (file names inside the run's kept results). */
  images: string[];
  steps: ScenarioStep[];
}

export interface ScenarioDetail {
  id: string;
  title: string;
  feature: string | null;
  status: ScenarioStatus;
  start: number | null;
  durationMs: number | null;
  tags: string[];
  description: string | null;
  parameters: { name: string; value: string }[];
  error: { message: string; trace: string | null } | null;
  steps: ScenarioStep[];
  images: string[];
  /** Earlier attempts of the same scenario in this run (the newest is shown). */
  retries: number;
  /**
   * Example rows of a Scenario Outline that the reporter merged into this one
   * (0 when none). The reporter keys a scenario by its title; an outline whose
   * name has no `<placeholder>` gives every row the same title, so Allure,
   * the board and this list read the rows as retries of one test. Told apart
   * here by their expanded step text, which differs per row and not per retry.
   */
  mergedExamples: number;
}

const MAX_FILES = 5000;
const MAX_DEPTH = 4;
const MAX_STEPS_PER_LEVEL = 300;
const MAX_TRACE = 4000;
const STATUSES: ScenarioStatus[] = ['passed', 'failed', 'broken', 'skipped', 'unknown'];
/** Allure names attachments `<uuid>-attachment.<ext>`; only those are served. */
export const ATTACHMENT_IMAGE = /^[0-9a-f-]{8,64}-attachment\.(png|jpe?g|webp|gif)$/i;

interface RawStep {
  name?: unknown;
  status?: unknown;
  start?: unknown;
  stop?: unknown;
  statusDetails?: { message?: unknown; trace?: unknown };
  attachments?: { source?: unknown; type?: unknown }[];
  steps?: RawStep[];
}

interface RawResult extends RawStep {
  uuid?: unknown;
  historyId?: unknown;
  fullName?: unknown;
  description?: unknown;
  labels?: { name?: unknown; value?: unknown }[];
  parameters?: { name?: unknown; value?: unknown }[];
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function statusOf(v: unknown): ScenarioStatus {
  return STATUSES.includes(v as ScenarioStatus) ? (v as ScenarioStatus) : 'unknown';
}

function duration(s: RawStep): number | null {
  const a = num(s.start);
  const b = num(s.stop);
  return a !== null && b !== null && b >= a ? b - a : null;
}

function imagesOf(s: RawStep): string[] {
  return (Array.isArray(s.attachments) ? s.attachments : [])
    .map((a) => str(a?.source))
    .filter((src): src is string => src !== null && ATTACHMENT_IMAGE.test(src));
}

function stepOf(s: RawStep, depth: number): ScenarioStep {
  const children = depth < MAX_DEPTH && Array.isArray(s.steps) ? s.steps.slice(0, MAX_STEPS_PER_LEVEL) : [];
  return {
    name: str(s.name) ?? '(unnamed step)',
    status: statusOf(s.status),
    durationMs: duration(s),
    error: str(s.statusDetails?.message),
    images: imagesOf(s),
    steps: children.map((c) => stepOf(c, depth + 1)),
  };
}

/** One scenario from one `*-result.json`. Exported for testing. */
export function scenarioOf(raw: RawResult): ScenarioDetail {
  const labels = Array.isArray(raw.labels) ? raw.labels : [];
  const label = (name: string) => labels.filter((l) => l?.name === name).map((l) => str(l.value)).filter((v): v is string => v !== null);
  const message = str(raw.statusDetails?.message);
  const trace = str(raw.statusDetails?.trace);
  return {
    id: str(raw.historyId) ?? str(raw.fullName) ?? str(raw.uuid) ?? str(raw.name) ?? 'unknown',
    title: str(raw.name) ?? '(unnamed scenario)',
    feature: label('feature')[0] ?? label('suite')[0] ?? null,
    status: statusOf(raw.status),
    start: num(raw.start),
    durationMs: duration(raw),
    tags: [...new Set(label('tag'))],
    description: str(raw.description),
    parameters: (Array.isArray(raw.parameters) ? raw.parameters : [])
      .map((p) => ({ name: str(p?.name) ?? '', value: typeof p?.value === 'string' ? p.value : String(p?.value ?? '') }))
      .filter((p) => p.name !== ''),
    error: message || trace ? { message: message ?? '', trace: trace ? trace.slice(0, MAX_TRACE) : null } : null,
    steps: (Array.isArray(raw.steps) ? raw.steps.slice(0, MAX_STEPS_PER_LEVEL) : []).map((s) => stepOf(s, 1)),
    images: imagesOf(raw),
    retries: 0,
    mergedExamples: 0,
  };
}

const GHERKIN_STEP = /^(Given|When|Then|And|But)\s/;

/** The Gherkin step texts of one attempt: what differs between example rows. */
function stepSignature(s: ScenarioDetail): string[] {
  return s.steps.map((st) => st.name).filter((n) => GHERKIN_STEP.test(n));
}

/** One is the start of the other: an attempt cut short by a failure is still the same row. */
function sameRow(a: string[], b: string[]): boolean {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** How many distinct example rows a set of same-titled attempts covers. Exported for testing. */
export function distinctRows(signatures: string[][]): number {
  const rows: string[][] = [];
  for (const sig of signatures) {
    const match = rows.findIndex((r) => sameRow(r, sig));
    if (match === -1) rows.push(sig);
    else if (sig.length > rows[match].length) rows[match] = sig;
  }
  return rows.length;
}

/**
 * Every scenario in a results directory, oldest first. A scenario that ran
 * more than once (a retry) appears once, as its newest attempt, with the
 * number of earlier attempts. Unreadable files are skipped, never fatal.
 */
export function readScenarioDetails(resultsDir: string): ScenarioDetail[] {
  let files: string[];
  try {
    files = fs.readdirSync(resultsDir).filter((f) => f.endsWith('-result.json')).slice(0, MAX_FILES);
  } catch {
    return [];
  }
  const byId = new Map<string, ScenarioDetail>();
  const signatures = new Map<string, string[][]>();
  for (const f of files) {
    let raw: RawResult;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(resultsDir, f), 'utf8')) as RawResult;
    } catch {
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const s = scenarioOf(raw);
    signatures.set(s.id, [...(signatures.get(s.id) ?? []), stepSignature(s)]);
    const seen = byId.get(s.id);
    if (!seen) {
      byId.set(s.id, s);
    } else if ((s.start ?? 0) >= (seen.start ?? 0)) {
      byId.set(s.id, { ...s, retries: seen.retries + 1 });
    } else {
      seen.retries += 1;
    }
  }
  for (const [id, s] of byId) {
    const sigs = signatures.get(id) ?? [];
    const rows = distinctRows(sigs);
    if (rows > 1) {
      s.mergedExamples = rows;
      s.retries = sigs.length - rows;
    }
  }
  return [...byId.values()].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
}

/** Titles of scenarios whose outline example rows were merged, for the run log. */
export function mergedOutlineTitles(scenarios: ScenarioDetail[]): string[] {
  return scenarios.filter((s) => s.mergedExamples > 1).map((s) => `${s.title} (${s.mergedExamples} rows)`);
}
