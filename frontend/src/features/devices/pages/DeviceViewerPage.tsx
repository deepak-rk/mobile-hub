import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Button,
  Card,
  CardBody,
  DescriptionList,
  Mono,
  Page,
  PageHeader,
  QueryBoundary,
} from 'react-design-kit';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { icons, iconSize } from '@/lib/icons';
import { formatRelative, shortId } from 'ts-format-utils';
import { useDevice, useDeviceAction } from '../api/devices.api';
import { RemoteControls } from '../components/RemoteControls';
import { InstalledOnDevice } from '../components/InstalledOnDevice';
import { canControl } from '../lib/remoteControl';
import { LockControls } from '../components/LockControls';
import { DeviceStream, StreamStopButton } from '../components/DeviceStream';
import { AppiumCapabilities } from '../components/AppiumCapabilities';
import { modelDetail } from '../lib/deviceLabels';
import { useAuth } from '@/features/auth/useAuth';
import styles from './DeviceViewerPage.module.css';

export function DeviceViewerPage() {
  const { udid } = useParams<{ udid: string }>();
  // `?machineId=` picks which host's device this is — the same udid (every
  // host's emulator-5554) can exist on several. Optional so old links still work.
  const [searchParams] = useSearchParams();
  const { data: device, isPending, error, refetch } = useDevice(udid, searchParams.get('machineId') || undefined);
  const { user, can } = useAuth();
  const model = device ? modelDetail(device) : null;
  const send = useDeviceAction(udid ?? '', device?.machineId);
  const controllable = device ? canControl(device, user?.id) : false;

  return (
    <Page>
      <PageHeader
        title={device?.name ?? 'Device'}
        subtitle={udid}
        actions={
          <>
            {device ? <StreamStopButton device={device} /> : null}
            <Link to="/devices">
              <Button size="sm" variant="ghost">
                Back to devices
              </Button>
            </Link>
          </>
        }
      />

      <QueryBoundary isPending={isPending} error={error} onRetry={() => void refetch()} skeletonCount={2}>
        {device ? (
          <div className={styles.split}>
            <div className={styles.mainColumn}>
              <Card>
                <CardBody>
                  <DeviceStream device={device} onGesture={controllable ? (g) => send.mutate(g) : undefined} />
                </CardBody>
              </Card>

              {controllable ? (
                <Card>
                  <CardBody>
                    <div className={styles.panelHead}>
                      <span className={styles.panelTitle}>Control</span>
                    </div>
                    <RemoteControls device={device} send={send} />
                  </CardBody>
                </Card>
              ) : null}

              {can('operator', 'admin') && device.platform === 'android' && device.status !== 'offline' && device.status !== 'unreachable' ? (
                <Card>
                  <CardBody>
                    <div className={styles.panelHead}>
                      <span className={styles.panelTitle}>On the device</span>
                    </div>
                    <InstalledOnDevice device={device} />
                  </CardBody>
                </Card>
              ) : null}

              <AppiumCapabilities device={device} />
            </div>

            <Card>
              <CardBody>
                <div className={styles.panelHead}>
                  <span className={styles.panelTitle}>Details</span>
                  <StatusBadge status={device.status} />
                </div>

                <DescriptionList
                  items={[
                    { term: 'UDID', value: <Mono>{device.udid}</Mono> },
                    { term: 'Host', value: <Mono>{device.machineId}</Mono> },
                    {
                      term: 'Platform',
                      value: `${device.platform === 'ios' ? 'iOS' : 'Android'} ${device.osVersion}`,
                    },
                    // Spread rather than a fixed row: an emulator's "model" is
                    // a system image id, so it gets that label instead of a
                    // false one, and a model that only repeats the name is
                    // dropped entirely.
                    ...(model ? [model] : []),
                    { term: 'Connection', value: device.connectionType },
                    { term: 'Reachable', value: device.isLocallyReachable ? 'Yes' : 'No' },
                    { term: 'Last seen', value: formatRelative(device.lastSeenAt) },
                  ]}
                />

                <div className={styles.lockSection}>
                  <div className={styles.lockHead}>
                    <span className={styles.panelTitle}>Lock</span>
                  </div>
                  {device.lock ? (
                    <DescriptionList
                      items={[
                        {
                          term: 'Held by',
                          // A raw user id tells the reader nothing; naming the
                          // caller's own lock is the one case we can resolve
                          // without a user-lookup endpoint.
                          value:
                            user && device.lock.heldBy === user.id ? (
                              <span>You</span>
                            ) : (
                              <Mono>{shortId(device.lock.heldBy)}</Mono>
                            ),
                        },
                        { term: 'Since', value: formatRelative(device.lock.acquiredAt) },
                        { term: 'Reason', value: device.lock.reason ?? '—' },
                      ]}
                    />
                  ) : (
                    <p className={styles.free}>
                      <icons.unlocked size={iconSize.dense} aria-hidden="true" />
                      Available — no one is holding this device.
                    </p>
                  )}
                  <div className={styles.lockActions}>
                    <LockControls device={device} />
                  </div>
                </div>
              </CardBody>
            </Card>
          </div>
        ) : null}
      </QueryBoundary>
    </Page>
  );
}
