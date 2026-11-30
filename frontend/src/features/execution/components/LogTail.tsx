import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import styles from './LogTail.module.css';

const TAIL_LINES = 3;

// ANSI colour/cursor codes would otherwise show as "[32m" noise.
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** The last few lines of a running run's log, refreshed every few seconds. */
function useRunLogTail(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['runs', runId, 'log-tail'],
    queryFn: async () => (await api.get<{ lines: string[] }>(`/execution/${runId}/logs`, { params: { tail: TAIL_LINES } })).data.lines,
    enabled,
    refetchInterval: 3000,
    retry: false,
  });
}

/**
 * The list's answer to "is it moving": a running run's last log lines under
 * its row, so nobody has to open the run to see it is not stuck.
 */
export function LogTail({ runId }: { runId: string }) {
  const { data } = useRunLogTail(runId, true);
  if (!data || data.length === 0) return <p className={styles.tail}>Waiting for output…</p>;
  return (
    <pre className={styles.tail} aria-label="Latest log lines" aria-live="off">
      {data.map((line) => line.replace(ANSI, '')).join('\n')}
    </pre>
  );
}
