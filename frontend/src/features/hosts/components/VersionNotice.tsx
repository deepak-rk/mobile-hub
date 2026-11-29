import { versionState } from '../lib/hostMetrics';
import styles from './IdConflictNotice.module.css';

/** Says so when this host's agent is a different version from the hub. Silent when they match or either is unknown. */
export function VersionNotice({ agent, hub }: { agent: string; hub: string | undefined }) {
  const state = versionState(agent, hub);
  if (state === 'match' || state === 'unknown') return null;
  const fix = state === 'agent-older' ? 'Update the agent on this host.' : 'This agent is newer than the hub; update the hub.';
  return (
    <p className={styles.notice} role="status">
      Agent {agent}, hub {hub}. {fix}
    </p>
  );
}
