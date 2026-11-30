import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, CardBody } from 'react-design-kit';
import { api } from '@/services/api';
import { formatRelative } from 'ts-format-utils';
import styles from './AgentReleasesPanel.module.css';

interface AgentRelease {
  version: string;
  file: string;
  sha256: string;
  bytes: number;
  builtAt?: string;
}

interface AgentReleases {
  releases: AgentRelease[];
  desired: string | null;
  /** `versionHistory`: the host's last few agent versions, newest first (absent on older hubs). */
  hosts: Array<{ machineId: string; hostname: string; agentVersion: string; versionHistory?: Array<{ version: string; at: string }> }>;
}

function useAgentReleases() {
  return useQuery({
    queryKey: ['agent-releases'],
    queryFn: async () => (await api.get<AgentReleases>('/agent-releases')).data,
    refetchInterval: 10_000,
  });
}

function useSetDesired() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (version: string | null) => (await api.put('/agent-releases/desired', { version })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agent-releases'] }),
  });
}

/**
 * Agent rollout: which release every agent should run, and who runs what.
 * An admin picks the release ("sync all" picks the newest); each idle host's
 * agent then installs it, verifies it, and restarts into it on trial, rolling
 * back on its own if it fails. Hidden when the hub has no releases.
 */
export function AgentReleasesPanel({ isAdmin }: { isAdmin: boolean }) {
  const { data } = useAgentReleases();
  const setDesired = useSetDesired();
  if (!data || data.releases.length === 0) return null;
  const newest = data.releases[data.releases.length - 1].version;
  const behind = data.desired ? data.hosts.filter((h) => h.agentVersion !== data.desired) : [];

  return (
    <Card>
      <CardBody>
        <div className={styles.head}>
          <span className={styles.title}>Agent releases</span>
          <span className={styles.meta}>
            {data.desired ? (
              <>
                rollout <b>{data.desired}</b> · {data.hosts.length - behind.length}/{data.hosts.length} hosts on it
              </>
            ) : (
              'no rollout: agents keep what they run'
            )}
          </span>
        </div>

        {isAdmin ? (
          <div className={styles.controls}>
            <label className={styles.label}>
              <span>Release for every agent</span>
              <select
                className={styles.select}
                value={data.desired ?? ''}
                disabled={setDesired.isPending}
                onChange={(e) => setDesired.mutate(e.target.value === '' ? null : e.target.value)}
              >
                <option value="">None (no rollout)</option>
                {[...data.releases].reverse().map((r) => (
                  <option key={r.version} value={r.version}>
                    {r.version}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" variant="secondary" disabled={setDesired.isPending || data.desired === newest} onClick={() => setDesired.mutate(newest)}>
              sync all to {newest}
            </Button>
          </div>
        ) : null}
        {setDesired.isError ? (
          <p className={styles.error} role="alert">
            Could not change the rollout.
          </p>
        ) : null}

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Host</th>
                <th scope="col">Agent</th>
                <th scope="col">State</th>
                <th scope="col">Deployed</th>
              </tr>
            </thead>
            <tbody>
              {data.hosts.map((h) => (
                <tr key={h.machineId}>
                  <td>{h.hostname}</td>
                  <td className={styles.mono}>{h.agentVersion}</td>
                  <td>{!data.desired ? '—' : h.agentVersion === data.desired ? 'on rollout' : 'updating or held back'}</td>
                  <td className={styles.mono} title={h.versionHistory?.map((v) => `${v.version} since ${new Date(v.at).toLocaleString()}`).join('\n')}>
                    {h.versionHistory?.[0] ? formatRelative(h.versionHistory[0].at) : '—'}
                    {h.versionHistory?.[1] ? ` · was ${h.versionHistory[1].version}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {behind.length > 0 ? (
          <p className={styles.note}>
            A host moves when it is idle (no run in flight). One that stays behind has either not installed it yet or rolled it back after a failed
            start; its agent log says which.
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
