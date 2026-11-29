import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, SortingState, useReactTable } from '@tanstack/react-table';
import { Mono, Table, Tbody, Td, Th, Thead, Tr } from 'react-design-kit';
import { formatRelative } from 'ts-format-utils';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { icons, iconSize } from '@/lib/icons';
import { RunHealthStrip } from './RunHealthStrip';
import { healthSummary } from '../lib/health';
import { isOfflineStatus } from '../lib/deviceCounts';
import { displayModel } from '../lib/deviceLabels';
import { deviceHref, deviceKey } from '../lib/deviceKey';
import { passRate, statusRank } from '../lib/deviceTable';
import type { DeviceOverview } from '../lib/overview';
import type { Device } from '../types';
import styles from './DeviceTable.module.css';

interface Row {
  device: Device;
  overview: DeviceOverview | undefined;
  hostStale: boolean;
}

const col = createColumnHelper<Row>();

/**
 * The devices as a table: compare, sort and scan the fleet. Same data as the
 * cards, nothing dropped: status (and an install in flight), name and model,
 * OS, host (marked when its agent went quiet), installed builds, run health,
 * claim, device health, Appium latency, last seen, and the live action.
 * Unknown values read "—", never 0.
 */
export function DeviceTable({
  devices,
  overviewByKey,
  staleHosts,
  selection,
}: {
  devices: Device[];
  overviewByKey: Map<string, DeviceOverview>;
  staleHosts: Set<string>;
  /** Multi-view picking: a checkbox column, as on the cards. */
  selection?: { selected: string[]; full: boolean; onToggle: (key: string) => void };
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'status', desc: false }]);
  const rows: Row[] = devices.map((device) => ({
    device,
    overview: overviewByKey.get(deviceKey(device)),
    hostStale: staleHosts.has(device.machineId),
  }));

  const columns = [
    ...(selection
      ? [
          col.display({
            id: 'select',
            header: () => <span className={styles.sr}>Select</span>,
            cell: (info) => {
              const d = info.row.original.device;
              const key = deviceKey(d);
              const on = selection.selected.includes(key);
              return (
                <input
                  type="checkbox"
                  aria-label={`Select ${d.name} for multi-view`}
                  checked={on}
                  disabled={isOfflineStatus(d.status) || (!on && selection.full)}
                  onChange={() => selection.onToggle(key)}
                />
              );
            },
          }),
        ]
      : []),
    col.accessor((r) => statusRank(r.device.status), {
      id: 'status',
      header: 'Status',
      sortingFn: (a, b) =>
        a.original.device.status === b.original.device.status
          ? a.original.device.name.localeCompare(b.original.device.name)
          : statusRank(a.original.device.status) - statusRank(b.original.device.status),
      cell: (info) => (
        <div className={styles.stack}>
          <StatusBadge status={info.row.original.device.status} />
          {info.row.original.device.activeInstall ? <StatusBadge status="installing" /> : null}
        </div>
      ),
    }),
    col.accessor((r) => r.device.name, {
      id: 'device',
      header: 'Device',
      cell: (info) => {
        const d = info.row.original.device;
        const model = displayModel(d);
        return (
          <div className={styles.stack}>
            <Link to={deviceHref(d.udid, d.machineId)} className={styles.name} title={d.name}>
              {d.name}
            </Link>
            <Mono className={styles.dim} title={d.udid}>
              {model ? `${model} · ` : ''}
              {d.udid}
            </Mono>
          </div>
        );
      },
    }),
    col.accessor((r) => r.device.osVersion, {
      id: 'os',
      header: 'OS',
      cell: (info) => (
        <Mono>
          {info.row.original.device.platform === 'ios' ? 'iOS' : 'android'} {info.getValue()}
        </Mono>
      ),
    }),
    col.accessor((r) => r.device.machineId, {
      id: 'host',
      header: 'Host',
      cell: (info) => (
        <span className={styles.truncate} title={info.getValue()}>
          <Mono>{info.getValue()}</Mono>
          {info.row.original.hostStale ? <span className={styles.stale}> · stale</span> : null}
        </span>
      ),
    }),
    col.display({
      id: 'installed',
      header: 'Installed',
      cell: (info) => {
        const d = info.row.original.device;
        const builds = info.row.original.overview?.installed ?? [];
        if (builds.length === 0) return <span className={styles.dim}>{isOfflineStatus(d.status) ? 'apps unknown' : '—'}</span>;
        const all = builds.map((b) => `${b.project}${b.version ? ` ${b.version}` : ''}`);
        return (
          <span className={styles.chips} title={all.join(', ')}>
            {all.slice(0, 2).map((b) => (
              <Mono key={b} className={styles.chip}>
                {b}
              </Mono>
            ))}
            {all.length > 2 ? <span className={styles.dim}>+{all.length - 2}</span> : null}
          </span>
        );
      },
    }),
    col.accessor((r) => passRate(r.overview?.runHealth ?? []) ?? -1, {
      id: 'health',
      header: 'Run health',
      cell: (info) => <RunHealthStrip runs={info.row.original.overview?.runHealth ?? []} />,
    }),
    col.accessor((r) => (r.device.lock ? Date.parse(r.device.lock.acquiredAt) : Number.MAX_SAFE_INTEGER), {
      id: 'claim',
      header: 'Claim',
      cell: (info) => {
        const lock = info.row.original.device.lock;
        if (!lock) return <span className={styles.dim}>—</span>;
        const reason = lock.reason ?? '';
        const runId = reason.startsWith('execution:') ? reason.slice('execution:'.length) : null;
        return (
          <div className={styles.stack}>
            {runId ? (
              <Link to={`/execution/${runId}`}>run {runId.slice(-6)}</Link>
            ) : (
              <span className={styles.truncate} title={reason || lock.heldBy}>
                {reason || 'held'}
              </span>
            )}
            <span className={styles.dim}>since {formatRelative(lock.acquiredAt)}</span>
          </div>
        );
      },
    }),
    col.display({
      id: 'device-health',
      header: 'Device health',
      cell: (info) => {
        const s = healthSummary(info.row.original.device.health ?? null);
        if (!s || (s.parts.length === 0 && s.warnings.length === 0)) return <span className={styles.dim}>—</span>;
        return (
          <div className={styles.stack}>
            {s.warnings.length > 0 ? <span className={styles.warn}>{s.warnings.join(', ')}</span> : null}
            <span className={`${styles.dim} ${styles.wrapText}`}>
              {s.parts.join(' · ')}
              {s.stale ? ' (stale)' : ''}
            </span>
          </div>
        );
      },
    }),
    col.accessor((r) => (r.device.appiumHealth?.ok ? (r.device.appiumHealth.latencyMs ?? -1) : -1), {
      id: 'appium',
      header: 'Appium',
      cell: (info) => {
        const h = info.row.original.device.appiumHealth;
        if (!h) return <span className={styles.dim}>—</span>;
        return (
          <Mono className={styles.num} title={`Checked ${formatRelative(h.checkedAt)}`}>
            {h.ok ? `${h.latencyMs ?? '—'} ms` : 'down'}
          </Mono>
        );
      },
    }),
    col.accessor((r) => Date.parse(r.device.lastSeenAt), {
      id: 'seen',
      header: 'Last seen',
      cell: (info) => <span className={styles.dim}>{formatRelative(info.row.original.device.lastSeenAt)}</span>,
    }),
    col.display({
      id: 'actions',
      header: () => <span className={styles.sr}>Actions</span>,
      cell: (info) => {
        const d = info.row.original.device;
        if (isOfflineStatus(d.status)) return null;
        return (
          <Link to={deviceHref(d.udid, d.machineId)} className={styles.action}>
            <icons.stream size={iconSize.dense} aria-hidden="true" />[ view live ]
          </Link>
        );
      },
    }),
  ];

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className={styles.wrap}>
      <Table>
        <Thead>
          {table.getHeaderGroups().map((hg) => (
            <Tr key={hg.id}>
              {hg.headers.map((h) => (
                <Th
                  key={h.id}
                  onSort={h.column.getCanSort() ? () => h.column.toggleSorting() : undefined}
                  sort={h.column.getIsSorted() || false}
                >
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </Th>
              ))}
            </Tr>
          ))}
        </Thead>
        <Tbody>
          {table.getRowModel().rows.map((row) => (
            <Tr key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <Td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</Td>
              ))}
            </Tr>
          ))}
        </Tbody>
      </Table>
    </div>
  );
}
