import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { distinctRows, mergedOutlineTitles, readScenarioDetails, scenarioOf } from './scenario-details';
import { allureCommand, generateRunReport } from './run-archives';

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-scen-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const result = (over: Record<string, unknown>) => ({
  uuid: 'u1',
  historyId: 'h1',
  name: 'Logs in',
  status: 'failed',
  start: 1000,
  stop: 4000,
  statusDetails: { message: 'Element not found', trace: 'at step\n'.repeat(1000) },
  labels: [
    { name: 'feature', value: 'Login' },
    { name: 'tag', value: '@smoke' },
    { name: 'tag', value: '@smoke' },
  ],
  parameters: [{ name: 'device', value: 'Pixel 3a' }],
  steps: [
    {
      name: 'Given the app is launched',
      status: 'passed',
      start: 1000,
      stop: 1500,
      steps: [{ name: 'findElement', status: 'passed', start: 1000, stop: 1200 }],
    },
    {
      name: 'When I sign in',
      status: 'failed',
      start: 1500,
      stop: 4000,
      statusDetails: { message: 'Element not found' },
      attachments: [
        { source: '0a1b2c3d-0000-4000-8000-000000000001-attachment.png', type: 'image/png' },
        { source: '../../etc/passwd', type: 'image/png' },
        { source: '0a1b2c3d-0000-4000-8000-000000000002-attachment.json', type: 'application/json' },
      ],
    },
  ],
  ...over,
});

describe('scenarioOf', () => {
  it('reads title, feature, tags, steps with durations, the failing step and its screenshot', () => {
    const s = scenarioOf(result({}));
    expect(s).toMatchObject({
      id: 'h1',
      title: 'Logs in',
      feature: 'Login',
      status: 'failed',
      durationMs: 3000,
      tags: ['@smoke'],
      parameters: [{ name: 'device', value: 'Pixel 3a' }],
    });
    expect(s.error?.message).toBe('Element not found');
    expect(s.error?.trace?.length).toBe(4000);
    expect(s.steps.map((x) => [x.name, x.status, x.durationMs])).toEqual([
      ['Given the app is launched', 'passed', 500],
      ['When I sign in', 'failed', 2500],
    ]);
    expect(s.steps[0].steps[0].name).toBe('findElement');
    // Only Allure's own image attachment names; never a path, never JSON.
    expect(s.steps[1].images).toEqual(['0a1b2c3d-0000-4000-8000-000000000001-attachment.png']);
  });

  it('survives a result with almost nothing in it', () => {
    expect(scenarioOf({ status: 'weird' })).toMatchObject({ title: '(unnamed scenario)', status: 'unknown', steps: [], error: null, durationMs: null });
  });
});

describe('readScenarioDetails', () => {
  it('shows a retried scenario once, as its newest attempt, oldest scenario first', () => {
    const dir = tmp();
    const write = (f: string, r: unknown) => fs.writeFileSync(path.join(dir, f), JSON.stringify(r));
    write('a-result.json', result({ uuid: 'a', start: 5000, stop: 6000, status: 'failed' }));
    write('b-result.json', result({ uuid: 'b', start: 7000, stop: 8000, status: 'passed' }));
    write('c-result.json', result({ uuid: 'c', historyId: 'h2', name: 'Earlier', start: 100, stop: 200, status: 'passed' }));
    write('broken-result.json', '{not json');
    write('x-container.json', { children: [] });
    const list = readScenarioDetails(dir);
    expect(list.map((s) => [s.title, s.status, s.retries])).toEqual([
      ['Earlier', 'passed', 0],
      ['Logs in', 'passed', 1],
    ]);
    expect(readScenarioDetails(path.join(dir, 'missing'))).toEqual([]);
  });
});

describe('Scenario Outline rows merged under one name', () => {
  const step = (name: string) => ({ name, status: 'passed', start: 1, stop: 2 });
  const attempt = (uuid: string, start: number, tab: string, extra: unknown[] = []) =>
    result({
      uuid,
      name: 'Opens a tab',
      start,
      stop: start + 10,
      status: 'passed',
      steps: [step('findElement'), step('Given the app is launched'), step(`When I open the "${tab}" tab`), ...extra],
    });

  it('tells example rows (different step text) from retries (same text, or cut short)', () => {
    expect(distinctRows([['Given a', 'When b'], ['Given a', 'When b']])).toBe(1); // a retry
    expect(distinctRows([['Given a'], ['Given a', 'When b']])).toBe(1); // a retry that failed early
    expect(distinctRows([['Given a', 'When b'], ['Given a', 'When c']])).toBe(2); // two rows
    expect(distinctRows([[], []])).toBe(1);
  });

  it('flags the merge and counts only real retries, and names it for the run log', () => {
    const dir = tmp();
    const write = (f: string, r: unknown) => fs.writeFileSync(path.join(dir, f), JSON.stringify(r));
    write('a-result.json', attempt('a', 100, 'Login'));
    write('b-result.json', attempt('b', 200, 'Home'));
    write('c-result.json', attempt('c', 300, 'Home')); // a retry of the Home row
    const [s] = readScenarioDetails(dir);
    expect(s).toMatchObject({ title: 'Opens a tab', mergedExamples: 2, retries: 1 });
    expect(mergedOutlineTitles([s])).toEqual(['Opens a tab (2 rows)']);

    const plain = tmp();
    fs.writeFileSync(path.join(plain, 'a-result.json'), JSON.stringify(attempt('a', 100, 'Login')));
    fs.writeFileSync(path.join(plain, 'b-result.json'), JSON.stringify(attempt('b', 200, 'Login')));
    expect(readScenarioDetails(plain)[0]).toMatchObject({ mergedExamples: 0, retries: 1 });
  });
});

describe('generateRunReport', () => {
  it("uses the project's own allure-commandline and swaps the report in whole", async () => {
    const nm = tmp();
    const bin = path.join(nm, 'allure-commandline', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    // Stands in for Allure: `generate <in> -o <out> --clean` writes index.html.
    fs.writeFileSync(
      path.join(bin, 'allure'),
      "const a = process.argv; const o = a[a.indexOf('-o') + 1]; require('fs').mkdirSync(o, { recursive: true }); require('fs').writeFileSync(o + '/index.html', 'report');",
    );
    expect(allureCommand([path.join(nm, 'none'), nm])?.args[0]).toBe(path.join(bin, 'allure'));
    const results = tmp();
    const out = path.join(tmp(), 'allure-report');
    expect(await generateRunReport(results, out, [nm])).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(out, 'index.html'), 'utf8')).toBe('report');
    expect(fs.existsSync(`${out}.part`)).toBe(false);
  });

  it('says why when there is no Allure, and leaves no half report when Allure fails', async () => {
    const results = tmp();
    const out = path.join(tmp(), 'allure-report');
    const none = await generateRunReport(results, out, [tmp()]);
    expect(none.ok).toBe(false);
    const nm = tmp();
    fs.mkdirSync(path.join(nm, 'allure-commandline', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(nm, 'allure-commandline', 'bin', 'allure'), 'process.exit(3)');
    const failed = await generateRunReport(results, out, [nm]);
    expect(failed.ok).toBe(false);
    expect(fs.existsSync(out)).toBe(false);
    expect(fs.existsSync(`${out}.part`)).toBe(false);
  });
});
