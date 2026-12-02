import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, SortingState, useReactTable } from '@tanstack/react-table';
import { Mono, Table, Tbody, Td, Th, Thead, Tr } from 'react-design-kit';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatDurationBetween, formatRelative } from 'ts-format-utils';
import type { ExecutionRun } from '../types';
import { failureReason, runSource, shortRunId } from '../lib/runPresentation';
import { ResultBar } from './ResultBar';
import { LogTail } from './LogTail';
import { StageStrip } from './StageStrip';
import styles from './RunTable.module.css';

const columnHelper = createColumnHelper<ExecutionRun>();

const columns = [
  columnHelper.accessor('_id', {
    header: 'Run',
    enableSorting: false,
    cell: (info) => (
      <Link to={`/execution/${info.getValue()}`} className={styles.link} title={info.getValue()}>
        <Mono>{shortRunId(info.getValue())}</Mono>
      </Link>
    ),
  }),
  columnHelper.accessor('status', {
    header: 'Status',
    cell: (info) => {
      const run = info.row.original;
      return (
        <div className={styles.statusCell}>
          <StatusBadge status={info.getValue()} />
          {/* Position is only ever meaningful while still queued — once a run
              starts, "waiting" no longer describes it. */}
          {run.status === 'queued' && run.queuePosition !== null ? (
            <span className={styles.queueNote} title={`Waiting for device ${run.deviceUdid}`}>
              #{run.queuePosition} waiting for device
            </span>
          ) : null}
          {failureReason(run) ? (
            <span className={styles.reason} title={failureReason(run) ?? undefined}>
              {failureReason(run)}
            </span>
          ) : null}
        </div>
      );
    },
  }),
  columnHelper.accessor('project', {
    header: 'Project',
    cell: (info) => (
      <>
        <Link to={`/execution/${info.row.original._id}`} className={styles.link}>
          <span className={`${styles.project} ${styles.truncate}`} title={info.getValue()}>
            {info.getValue()}
          </span>
          {info.row.original.variant ? <span className={styles.variant}>{info.row.original.variant}</span> : null}
        </Link>
        {info.row.original.groupId ? (
          <Link
            to={`/execution?tab=history&group=${info.row.original.groupId}`}
            className={styles.variant}
            title="Started by one trigger with the other variants; show them together"
          >
            group
          </Link>
        ) : null}
      </>
    ),
  }),
  columnHelper.accessor('suite', {
    header: 'Suite',
    cell: (info) => (
      <span className={styles.suite} title={info.getValue()}>
        {info.getValue()}
      </span>
    ),
  }),
  columnHelper.accessor('branch', {
    header: 'Branch',
    cell: (info) => (
      <span className={styles.truncate} title={info.getValue()}>
        {info.getValue()}
      </span>
    ),
  }),
  columnHelper.accessor('deviceUdid', {
    header: 'Device',
    enableSorting: false,
    cell: (info) => (
      <Mono className={styles.truncate} title={info.getValue()}>
        {info.getValue()}
      </Mono>
    ),
  }),
  columnHelper.accessor((run) => run.testSummary?.total ?? -1, {
    id: 'results',
    header: 'Results',
    cell: (info) => <ResultBar summary={info.row.original.testSummary} />,
  }),
  columnHelper.accessor((run) => runSource(run), {
    id: 'source',
    header: 'Source',
    cell: (info) => <span className={styles.source}>{info.getValue()}</span>,
  }),
  columnHelper.accessor((run) => formatDurationBetween(run.startedAt, run.endedAt), {
    id: 'duration',
    header: 'Duration',
    enableSorting: false,
  }),
  columnHelper.accessor('createdAt', {
    header: 'Created',
    cell: (info) => formatRelative(info.getValue()),
  }),
];

export interface RunSelection {
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[], on: boolean) => void;
}

/**
 * Shared between the pipeline page's Current and History tabs. `selection`
 * adds a checkbox column for bulk actions; left out for callers without one.
 */
export function RunTable({ runs, selection }: { runs: ExecutionRun[]; selection?: RunSelection }) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'createdAt', desc: true }]);

  const allIds = runs.map((r) => r._id);
  const allOn = selection ? allIds.length > 0 && allIds.every((id) => selection.selected.has(id)) : false;
  const selectColumn = selection
    ? [
        columnHelper.display({
          id: 'select',
          header: () => (
            <input
              type="checkbox"
              aria-label="Select all runs"
              checked={allOn}
              onChange={() => selection.onToggleAll(allIds, !allOn)}
            />
          ),
          cell: (info) => (
            <input
              type="checkbox"
              aria-label={`Select run ${info.row.original._id}`}
              checked={selection.selected.has(info.row.original._id)}
              onChange={() => selection.onToggle(info.row.original._id)}
            />
          ),
        }),
      ]
    : [];

  const table = useReactTable({
    data: runs,
    columns: [...selectColumn, ...columns],
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <Table>
      <Thead>
        {table.getHeaderGroups().map((headerGroup) => (
          <Tr key={headerGroup.id}>
            {headerGroup.headers.map((header) => (
              <Th
                key={header.id}
                onSort={header.column.getCanSort() ? () => header.column.toggleSorting() : undefined}
                sort={header.column.getIsSorted() || false}
              >
                {flexRender(header.column.columnDef.header, header.getContext())}
              </Th>
            ))}
          </Tr>
        ))}
      </Thead>
      <Tbody>
        {table.getRowModel().rows.map((row) => (
          <Fragment key={row.id}>
            <Tr>
              {row.getVisibleCells().map((cell) => (
                <Td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</Td>
              ))}
            </Tr>
            {/* Started (preparing installs, running tests): the log is moving. Queued has none yet. */}
            {row.original.status === 'preparing' || row.original.status === 'running' ? (
              <Tr>
                <td colSpan={row.getVisibleCells().length} className={styles.tailCell}>
                  <StageStrip stages={row.original.stages ?? []} />
                  <LogTail runId={row.original._id} />
                </td>
              </Tr>
            ) : null}
          </Fragment>
        ))}
      </Tbody>
    </Table>
  );
}
