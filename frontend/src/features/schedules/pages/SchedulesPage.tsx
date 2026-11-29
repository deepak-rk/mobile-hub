import { Link } from 'react-router-dom';
import { Button, Card, CardBody, EmptyState, QueryBoundary } from 'react-design-kit';
import { formatRelative } from 'ts-format-utils';
import { icons, iconSize } from '@/lib/icons';
import { useAuth } from '@/features/auth/useAuth';
import type { ApiError } from '@/services/api';
import { useDeleteSchedule, useSchedules, useUpdateSchedule } from '../api/schedules.api';
import { describeCadence } from '../lib/describeCadence';
import type { Schedule } from '../types';
import styles from './SchedulesPage.module.css';

function Outcome({ s }: { s: Schedule }) {
  if (!s.lastOutcome) return <span className={styles.muted}>Not fired yet</span>;
  const { result, message, at } = s.lastOutcome;
  return (
    <span title={message ?? undefined}>
      {result} {formatRelative(at)}
      {s.lastRunId && (result === 'started' || result === 'queued') ? (
        <>
          {' '}
          · <Link to={`/execution/${s.lastRunId}`}>run</Link>
        </>
      ) : null}
      {message ? <span className={styles.message}> · {message}</span> : null}
    </span>
  );
}

/** Recurring runs; a sub-tab of Execution (`?tab=schedules`), since schedules are runs too. */
export function SchedulesPanel() {
  const { can } = useAuth();
  const canEdit = can('operator', 'admin');
  const { data, isPending, error, refetch } = useSchedules();
  const update = useUpdateSchedule();
  const remove = useDeleteSchedule();
  const actionError = (update.error ?? remove.error) as ApiError | null;

  return (
    <>
      <p className={styles.intro}>
        Recurring runs. Create one from the Trigger tab (Schedule…). Two schedules on one device must fire at least 30 minutes apart.
      </p>
      {actionError ? (
        <p className={styles.error} role="alert">
          {actionError.message}
        </p>
      ) : null}
      <QueryBoundary
        isPending={isPending}
        error={error}
        isEmpty={data?.length === 0}
        onRetry={() => void refetch()}
        empty={
          <EmptyState
            icon={icons.schedule}
            title="No schedules yet"
            body="Fill in the run form on the Trigger tab and choose Schedule… to repeat it."
          />
        }
      >
        <Card>
          <CardBody>
            <div className={styles.wrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>What</th>
                    <th>When</th>
                    <th>Next</th>
                    <th>Last</th>
                    <th>App pre-warm</th>
                    {canEdit ? <th aria-label="Actions" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {data?.map((s) => (
                    <tr key={s._id} className={s.enabled ? undefined : styles.disabled}>
                      <td>{s.name}</td>
                      <td>
                        {s.target.project} · {s.target.branch} · {s.target.suite}
                        <div className={styles.muted}>
                          {s.target.deviceUdid} on {s.target.machineId}
                        </div>
                      </td>
                      <td>{describeCadence(s.cadence)}</td>
                      <td>{s.enabled ? formatRelative(s.nextRunAt) : 'Paused'}</td>
                      <td>
                        <Outcome s={s} />
                      </td>
                      <td>
                        {!s.target.buildId
                          ? <span className={styles.muted}>No build</span>
                          : s.prewarm
                            ? <span title={s.prewarm.message ?? undefined}>{s.prewarm.result}</span>
                            : <span className={styles.muted}>30 min before</span>}
                      </td>
                      {canEdit ? (
                        <td className={styles.actions}>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={update.isPending}
                            onClick={() => update.mutate({ id: s._id, patch: { enabled: !s.enabled } })}
                          >
                            {s.enabled ? 'Pause' : 'Resume'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Delete schedule ${s.name}`}
                            disabled={remove.isPending}
                            onClick={() => remove.mutate(s._id)}
                          >
                            <icons.remove size={iconSize.control} aria-hidden="true" />
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      </QueryBoundary>
    </>
  );
}
