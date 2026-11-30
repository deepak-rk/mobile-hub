import { useTestImpact } from '../api/execution.api';
import styles from './ImpactHint.module.css';

/**
 * Under the suite picker on a non-default branch: which tests the branch
 * changed, each a one-click pick when it is a suite of its own, and a plain
 * warning when it also changed code those tests share (then only a full run
 * is safe).
 */
export function ImpactHint({
  project,
  branch,
  defaultBranch,
  suiteIds,
  onPick,
}: {
  project: string | undefined;
  branch: string;
  defaultBranch: string | null | undefined;
  suiteIds: string[];
  onPick: (suite: string) => void;
}) {
  const enabled = Boolean(defaultBranch) && branch !== defaultBranch;
  const { data, isFetching } = useTestImpact(project, branch, enabled);
  if (!enabled) return null;
  if (isFetching && !data) return <p className={styles.impact}>Comparing {branch} with {defaultBranch}…</p>;
  if (!data) return null;
  if ('unavailable' in data) return <p className={styles.impact}>Impact unknown: {data.unavailable}</p>;
  if (data.changed.length === 0) return <p className={styles.impact}>{branch} changes nothing since it left {data.base}.</p>;
  return (
    <div className={styles.impact} aria-label="Test impact">
      <p>
        Changed since {data.base}: {data.specs.length} test file{data.specs.length === 1 ? '' : 's'}
        {data.support.length > 0 ? `, ${data.support.length} other code file${data.support.length === 1 ? '' : 's'}` : ''}.
      </p>
      {data.specs.length > 0 ? (
        <ul className={styles.list}>
          {data.specs.map((spec) => (
            <li key={spec}>
              {suiteIds.includes(spec) ? (
                <button type="button" className={styles.pick} onClick={() => onPick(spec)}>
                  {spec}
                </button>
              ) : (
                <span>{spec}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {data.fullSuiteAdvised ? (
        <p className={styles.warn} title={data.support.join('\n')}>
          Shared code changed too (steps, page objects, config): any test may be affected, so run the full suite.
        </p>
      ) : null}
    </div>
  );
}
