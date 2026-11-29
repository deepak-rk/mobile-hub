import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardBody, EmptyState, Page, PageHeader, QueryBoundary } from 'react-design-kit';
import { formatRelative } from 'ts-format-utils';
import { icons } from '@/lib/icons';
import { useActivity, useMarkActivitySeen, useUnreadActivity } from '../api/activity.api';
import styles from './ActivityPage.module.css';

/**
 * The activity log, newest first. Opening it marks notifications as seen up
 * to the newest one shown; anything that arrives later stays unread.
 */
export function ActivityPage() {
  const [notifyOnly, setNotifyOnly] = useState(false);
  const { data, isPending, error, refetch } = useActivity(notifyOnly);
  const { data: unread } = useUnreadActivity(true);
  const markSeen = useMarkActivitySeen();
  const newest = data?.[0]?.at;
  const seenAt = unread?.seenAt ?? null;

  useEffect(() => {
    if (newest && (!seenAt || newest > seenAt) && !markSeen.isPending) markSeen.mutate(newest);
    // markSeen is a stable mutation object; only a newer event should trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, seenAt]);

  return (
    <Page>
      <PageHeader title="Activity" subtitle="What happened in the lab over the last 30 days: runs, devices, hosts and schedules." />
      <label className={styles.filter}>
        <input type="checkbox" checked={notifyOnly} onChange={(e) => setNotifyOnly(e.target.checked)} /> Notifications only
      </label>
      <QueryBoundary
        isPending={isPending}
        error={error}
        isEmpty={data?.length === 0}
        onRetry={() => void refetch()}
        empty={<EmptyState icon={icons.activity} title="Nothing yet" body="Runs, device and host changes appear here as they happen." />}
      >
        <Card>
          <CardBody>
            <ul className={styles.list}>
              {data?.map((a) => {
                const isNew = a.notify && seenAt !== null && a.at > seenAt;
                return (
                  <li key={a._id} className={styles.item}>
                    <span className={`${styles.sev} ${styles[a.severity]}`}>{a.severity}</span>
                    <div className={styles.body}>
                      <div className={styles.title}>
                        {a.link ? <Link to={a.link}>{a.title}</Link> : a.title}
                        {isNew ? <span className={styles.new}>new</span> : null}
                      </div>
                      {a.detail ? <div className={styles.detail}>{a.detail}</div> : null}
                      <div className={styles.meta}>
                        {formatRelative(a.at)}
                        {a.machineId ? ` · ${a.machineId}` : ''}
                        {a.deviceUdid ? ` · ${a.deviceUdid}` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      </QueryBoundary>
    </Page>
  );
}
