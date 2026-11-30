import { Card, CardBody } from 'react-design-kit';
import type { Host } from '../types';
import { commonVersion, toolColumns } from '../lib/toolchain';
import styles from './AgentReleasesPanel.module.css';

type Toolchain = NonNullable<Host['toolchain']>;

/**
 * Fleet toolchain: every host's tool versions side by side, with each cell
 * that differs from the version most of the fleet runs marked. The hub cannot
 * install SDKs or Xcode for a host, so there is no sync here: the marks say
 * which hosts to update by hand. Hidden until two hosts report a toolchain.
 */
export function ToolchainTable({ hosts }: { hosts: Host[] }) {
  const reporting = hosts.filter((h) => h.toolchain);
  if (reporting.length < 2) return null;
  const columns = toolColumns(reporting);
  const common = new Map(
    columns.map((c) => [
      c.key,
      commonVersion(reporting.map((h) => c.read(h.toolchain as Toolchain))),
    ]),
  );
  const drifted = reporting.filter((h) =>
    columns.some((c) => {
      const v = c.read(h.toolchain as Toolchain);
      return v !== null && v !== common.get(c.key);
    }),
  ).length;

  return (
    <div className={styles.fleetRow}>
      <Card>
        <CardBody>
          <div className={styles.head}>
            <span className={styles.title}>Fleet toolchain</span>
            <span className={styles.meta}>
              {drifted === 0
                ? `all ${reporting.length} hosts match`
                : `${drifted}/${reporting.length} hosts differ from the fleet`}
            </span>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Host</th>
                  {columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reporting.map((h) => (
                  <tr key={h._id}>
                    <td>{h.hostname}</td>
                    {columns.map((c) => {
                      const v = c.read(h.toolchain as Toolchain);
                      const off = v !== null && v !== common.get(c.key);
                      return (
                        <td
                          key={c.key}
                          className={off ? styles.drift : styles.mono}
                          title={off ? `most hosts run ${String(common.get(c.key))}` : undefined}
                        >
                          {v ?? '—'}
                          {off ? ' ≠' : ''}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.note}>
            ≠ marks a version other than the one most hosts run. Update those by hand on the host;
            the hub does not install SDKs.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
