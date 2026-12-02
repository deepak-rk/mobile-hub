import { useState } from 'react';
import { Card, CardBody } from 'react-design-kit';
import { formatDuration } from 'ts-format-utils';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getStatusMeta } from '@/lib/status';
import { iconSize } from '@/lib/icons';
import { useRunScenarios, type ScenarioDetail, type ScenarioStep } from '../api/execution.api';
import styles from './ScenarioList.module.css';

type Filter = 'all' | 'failed' | 'passed' | 'skipped';

const isFailure = (s: { status: string }) => s.status === 'failed' || s.status === 'broken';

function matches(s: ScenarioDetail, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'failed') return isFailure(s);
  if (f === 'skipped') return s.status === 'skipped' || s.status === 'unknown';
  return s.status === 'passed';
}

/** Allure's `unknown` is a test that never reported: shown as not run. */
const badgeStatus = (status: string) => (status === 'unknown' ? 'not-run' : status);

const ms = (v: number | null) => (v === null ? '—' : formatDuration(v));

/** "Given the app is launched" → keyword "Given", rest "the app is launched". */
function splitKeyword(name: string): { keyword: string | null; rest: string } {
  const m = /^(Given|When|Then|And|But)\s+(.*)$/s.exec(name);
  return m ? { keyword: m[1], rest: m[2] } : { keyword: null, rest: name };
}

/** A step's status as its icon alone (the label is for screen readers): a badge on every step repeats "Passed" down the page. */
function StepIcon({ status }: { status: string }) {
  const meta = getStatusMeta(badgeStatus(status));
  const Icon = meta.icon;
  return (
    <span className={styles.stepIcon} style={{ color: `var(${meta.token})` }}>
      <Icon size={iconSize.dense} aria-hidden="true" />
      <span className={styles.srOnly}>{meta.label}</span>
    </span>
  );
}

function CommandList({ steps, label }: { steps: ScenarioStep[]; label: string }) {
  return (
    <details className={styles.commands}>
      <summary>{label}</summary>
      <ul className={styles.commandList}>
        {steps.map((c, i) => (
          <li key={i} className={isFailure(c) ? styles.commandFailed : undefined}>
            <span className={styles.commandName}>{c.name}</span>
            <span className={styles.duration}>{ms(c.durationMs)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

const commandsLabel = (n: number) => `${n} command${n === 1 ? '' : 's'}`;

function Images({ files, url, title }: { files: string[]; url: (f: string) => string; title: string }) {
  if (files.length === 0) return null;
  return (
    <div className={styles.images}>
      {files.map((f) => (
        <a key={f} href={url(f)} target="_blank" rel="noreferrer">
          <img className={styles.thumb} src={url(f)} alt={`Screenshot from ${title}`} loading="lazy" />
        </a>
      ))}
    </div>
  );
}

function Step({ step, total, url }: { step: ScenarioStep; total: number | null; url: (f: string) => string }) {
  const { keyword, rest } = splitKeyword(step.name);
  const share = total && step.durationMs !== null ? Math.max(1, Math.round((step.durationMs / total) * 100)) : 0;
  return (
    <li className={[styles.step, isFailure(step) ? styles.stepFailed : ''].join(' ')}>
      <div className={styles.stepRow}>
        <StepIcon status={step.status} />
        <span className={styles.stepName}>
          {keyword ? <strong className={styles.keyword}>{keyword}</strong> : null} {rest}
        </span>
        <span className={styles.duration}>{ms(step.durationMs)}</span>
      </div>
      {share > 0 ? (
        <div className={styles.share} aria-hidden="true">
          <span style={{ width: `${share}%` }} />
        </div>
      ) : null}
      {step.error ? <pre className={styles.stepError}>{step.error}</pre> : null}
      <Images files={step.images} url={url} title={step.name} />
      {step.steps.length > 0 ? <CommandList steps={step.steps} label={commandsLabel(step.steps.length)} /> : null}
    </li>
  );
}

/**
 * With Gherkin, commands the runner logged before the first step (hooks) are
 * setup, not part of the story: folded into one line unless one failed.
 */
function splitSetup(steps: ScenarioStep[]): { setup: ScenarioStep[]; story: ScenarioStep[] } {
  const first = steps.findIndex((st) => splitKeyword(st.name).keyword !== null);
  if (first <= 0) return { setup: [], story: steps };
  const setup = steps.slice(0, first);
  if (setup.some(isFailure)) return { setup: [], story: steps };
  return { setup, story: steps.slice(first) };
}

function Scenario({ s, url }: { s: ScenarioDetail; url: (f: string) => string }) {
  const { setup, story } = splitSetup(s.steps);
  return (
    <details className={styles.scenario} open={isFailure(s)}>
      <summary className={styles.summary}>
        <StatusBadge status={badgeStatus(s.status)} bare />
        <span className={styles.titleBlock}>
          <span className={styles.title}>{s.title}</span>
          {s.feature ? <span className={styles.feature}>{s.feature}</span> : null}
        </span>
        {s.tags.map((t) => (
          <span key={t} className={styles.tag}>
            {t}
          </span>
        ))}
        {s.retries > 0 ? <span className={styles.tag}>retried {s.retries}×</span> : null}
        {s.mergedExamples > 1 ? <span className={styles.tag}>{s.mergedExamples} example rows merged</span> : null}
        <span className={styles.duration}>{ms(s.durationMs)}</span>
      </summary>
      <div className={styles.body}>
        {s.mergedExamples > 1 ? (
          <p className={styles.note} role="note">
            This Scenario Outline ran {s.mergedExamples} example rows under one name, so they count as one test and only
            the last row is shown. Put a &lt;placeholder&gt; from the Examples table in the scenario name to report each row
            separately.
          </p>
        ) : null}
        {s.description ? <p className={styles.description}>{s.description}</p> : null}
        {s.parameters.length > 0 ? (
          <div className={styles.params}>
            {s.parameters.map((p) => (
              <span key={p.name} className={styles.param}>
                {p.name}: <span className={styles.paramValue}>{p.value}</span>
              </span>
            ))}
          </div>
        ) : null}
        {s.error ? (
          <div className={styles.error} role="note">
            <div className={styles.errorMessage}>{s.error.message || 'Failed'}</div>
            {s.error.trace ? (
              <details>
                <summary>Stack trace</summary>
                <pre className={styles.trace}>{s.error.trace}</pre>
              </details>
            ) : null}
          </div>
        ) : null}
        {setup.length > 0 ? <CommandList steps={setup} label={`Setup: ${commandsLabel(setup.length)}`} /> : null}
        {story.length > 0 ? (
          <ol className={styles.steps}>
            {story.map((st, i) => (
              <Step key={i} step={st} total={s.durationMs} url={url} />
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>No steps were recorded for this scenario.</p>
        )}
        <Images files={s.images} url={url} title={s.title} />
      </div>
    </details>
  );
}

/**
 * Every scenario of a run, as the runner reported it: steps with the time
 * each took, the step that failed and why, tags, parameters and screenshots.
 * Failed scenarios open by default. Rendered only when the run kept results.
 */
export function ScenarioList({
  runId,
  live,
  attachmentUrl,
}: {
  runId: string;
  live: boolean;
  attachmentUrl: (file: string) => string;
}) {
  const { data } = useRunScenarios(runId, live);
  const [filter, setFilter] = useState<Filter>('all');
  if (!data || data.length === 0) return null;

  const count = (f: Filter) => data.filter((s) => matches(s, f)).length;
  const shown = data.filter((s) => matches(s, filter));
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'failed', label: 'Failed' },
    { key: 'passed', label: 'Passed' },
    { key: 'skipped', label: 'Skipped' },
  ];

  return (
    <Card>
      <CardBody>
        <div className={styles.head}>
          <span className={styles.heading}>
            Scenarios <span className={styles.count}>{data.length}</span>
          </span>
          <div className={styles.filters} role="group" aria-label="Show scenarios">
            {filters
              .filter((f) => f.key === 'all' || count(f.key) > 0)
              .map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={styles.filter}
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label} <span className={styles.count}>{count(f.key)}</span>
                </button>
              ))}
          </div>
        </div>
        <div className={styles.list}>
          {shown.map((s) => (
            <Scenario key={s.id} s={s} url={attachmentUrl} />
          ))}
        </div>
      </CardBody>
    </Card>
  );
}
