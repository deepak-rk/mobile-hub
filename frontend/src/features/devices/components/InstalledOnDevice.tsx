import { Button, Mono } from 'react-design-kit';
import type { ApiError } from '@/services/api';
import { useDeviceAction } from '../api/devices.api';
import type { Device } from '../types';
import { parsePackages } from '../lib/packages';
import styles from './InstalledOnDevice.module.css';

/**
 * Asks the phone itself which apps a user installed, as opposed to the hub's
 * install history. Read-only, so it needs no lock and works during a run. A
 * failed check is "unknown", never "nothing installed".
 */
export function InstalledOnDevice({ device }: { device: Device }) {
  const ask = useDeviceAction(device.udid, device.machineId);
  const job = ask.data;
  const packages = job?.status === 'succeeded' ? parsePackages(job.output) : null;
  const error = ask.error as ApiError | null;
  const failed = job && job.status !== 'succeeded' && job.status !== 'queued' && job.status !== 'running';

  return (
    <div className={styles.wrap}>
      <Button size="sm" variant="secondary" disabled={ask.isPending} onClick={() => ask.mutate({ kind: 'list_packages' })}>
        {ask.isPending ? 'Asking the device…' : 'Check installed apps'}
      </Button>
      {error ? (
        <p className={styles.unknown} role="alert">
          Unknown: {error.message ?? 'the request failed'}.
        </p>
      ) : failed ? (
        <p className={styles.unknown} role="alert">
          Unknown: the device could not be asked{job.error ? ` (${job.error})` : ''}.
        </p>
      ) : packages ? (
        packages.length === 0 ? (
          <p className={styles.note}>The device reports no apps installed by a user.</p>
        ) : (
          <ul className={styles.list} aria-label="Apps on the device">
            {packages.map((p) => (
              <li key={p.packageName}>
                <Mono>{p.packageName}</Mono>
                <span className={styles.version}>{p.versionCode ? `v${p.versionCode}` : 'version unknown'}</span>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
