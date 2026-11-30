import { formatDurationBetween } from 'ts-format-utils';
import type { RunStage } from '../types';
import { STAGE_LABELS, stageColor } from '../lib/stageMeta';
import styles from './StageStrip.module.css';

/** Short names: six segments must fit one table row. The full name is the tooltip. */
const SHORT: Record<RunStage['name'], string> = {
  pulling: 'Pull',
  restoring_cache: 'Cache',
  installing: 'Install',
  app_preflight: 'App',
  execute: 'Tests',
  collecting: 'Collect',
};

/**
 * One segment per pipeline stage of a live run, in the order the run
 * reports them, each carrying its own measurement: how long it took, or has
 * taken so far. A stage that never started shows its state instead of a time.
 */
export function StageStrip({ stages }: { stages: RunStage[] }) {
  if (stages.length === 0) return null;
  return (
    <ol className={styles.strip} aria-label="Stages">
      {stages.map((stage) => {
        const measure = stage.startedAt
          ? formatDurationBetween(stage.startedAt, stage.endedAt)
          : stage.status;
        return (
          <li
            key={stage.name}
            className={styles.segment}
            title={`${STAGE_LABELS[stage.name]}: ${stage.status}`}
          >
            <span
              className={`${styles.bar} ${stage.status === 'running' ? styles.live : ''}`}
              style={{ background: stageColor(stage.status) }}
              aria-hidden="true"
            />
            <span className={styles.text}>
              {SHORT[stage.name]} <span className={styles.measure}>{measure}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
