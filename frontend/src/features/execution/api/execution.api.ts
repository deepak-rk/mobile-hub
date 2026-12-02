import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { ExecutionRun } from '../types';

const IN_FLIGHT: ExecutionRun['status'][] = ['queued', 'preparing', 'running'];

export function isInFlight(status: ExecutionRun['status']): boolean {
  return IN_FLIGHT.includes(status);
}

export interface RunFilters {
  status?: string;
  project?: string;
  deviceUdid?: string;
  /** Host-scopes `deviceUdid` — udids like `emulator-5554` repeat across hosts. */
  machineId?: string;
  /** Exact suite, set by analytics links so a breakdown row opens its own runs. */
  suite?: string;
  /** A project variant: the runs of that variant only. */
  variant?: string;
  /** The runs one multi-variant trigger started. */
  group?: string;
}

/**
 * Filters are forwarded to `GET /execution`'s own `status`/`project` query
 * params rather than applied client-side — matches the same reasoning as
 * `useDevices`: the backend already supports them, so filtering there keeps
 * one source of truth for "what matched" instead of fetching everything and
 * hiding rows in the browser.
 */
export function useExecutionRuns(filters: RunFilters = {}) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v && v !== 'all'));
  return useQuery({
    queryKey: ['runs', params],
    queryFn: async () => (await api.get<ExecutionRun[]>('/execution', { params })).data,
    // Keep the list moving while anything is still running.
    refetchInterval: (query) =>
      query.state.data?.some((r) => isInFlight(r.status)) ? 3000 : false,
  });
}

/**
 * `livePush` should be true when a WebSocket is delivering this run's events:
 * the stream invalidates the query on every transition, so polling on top of
 * it is redundant traffic. Polling stays as the fallback whenever the socket
 * isn't connected, so the page is never stale just because the socket dropped.
 */
export function useExecutionRun(runId: string | undefined, livePush = false) {
  return useQuery({
    queryKey: ['runs', runId],
    queryFn: async () => (await api.get<ExecutionRun>(`/execution/${runId}`)).data,
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      if (livePush) return false;
      return query.state.data && isInFlight(query.state.data.status) ? 1000 : false;
    },
  });
}

/**
 * The run's stored log file.
 *
 * The WS stream only carries lines emitted while connected, so a finished run
 * (or one opened after the fact) has nothing to show without this. Fetched
 * only when the socket isn't live, so an in-flight run keeps using the stream
 * and doesn't double-render the same lines.
 */
export function useRunLog(runId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['runs', runId, 'logs'],
    queryFn: async () => (await api.get<string>(`/execution/${runId}/logs`)).data,
    enabled: Boolean(runId) && enabled,
    // A missing log is a real answer ("this run stored none"), not a transient
    // failure worth retrying.
    retry: false,
  });
}

/**
 * Projects selectable on the trigger form.
 *
 * Backed today by the distinct projects of past runs, which is a stopgap the
 * backend route documents: a project declared in config but never run yet
 * cannot appear. The `{ projects: string[] }` shape is deliberately what a
 * config-backed endpoint would return, so replacing the source changes nothing
 * here.
 */
export interface ProjectOption {
  id: string;
  displayName: string;
  /**
   * Declared in org/project YAML, as opposed to merely seen in run history.
   * Only a declared project carries its own automation config; an undeclared
   * one silently falls back to the org defaults, which the picker says out loud.
   */
  declared: boolean;
  /** Platforms the app ships on; empty means any. Filters the device picker. */
  platforms: ('android' | 'ios')[];
  /** Optional run dimension; when non-empty every run picks one. */
  variants: string[];
}

export function useProjects() {
  return useQuery({
    queryKey: ['execution', 'projects'],
    queryFn: async () =>
      (await api.get<{ projects: ProjectOption[] }>('/execution/projects')).data.projects,
  });
}

export interface DiscoveredSuite {
  id: string;
  name: string;
  kind: 'tag' | 'feature';
  file?: string;
  fileCount?: number;
}

/**
 * Suites this project can actually run, read from its automation repo.
 *
 * `unavailable` is a normal answer, not an error: a project with no repo, or
 * one whose framework has no discovery adapter, simply can't be enumerated —
 * the form falls back to a text field and says why.
 *
 * Read from `branch` — the branch the run will execute — so a suite that only
 * exists there can be picked. Empty means the repo's default branch. The
 * branch is debounced because it can be free text, and each new branch costs
 * the backend a clone.
 */
export const SUITE_BRANCH_DEBOUNCE_MS = 400;

export function useSuites(projectId: string | undefined, branch?: string) {
  const trimmed = branch?.trim() || undefined;
  const [debouncedBranch, setDebouncedBranch] = useState(trimmed);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedBranch(trimmed), SUITE_BRANCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  return useQuery({
    queryKey: ['execution', 'suites', projectId, debouncedBranch ?? null],
    queryFn: async () =>
      (
        await api.get<{ suites: DiscoveredSuite[]; unavailable?: string }>(
          `/execution/projects/${projectId}/suites`,
          {
            params: debouncedBranch ? { branch: debouncedBranch } : undefined,
          },
        )
      ).data,
    enabled: Boolean(projectId),
    // Discovery clones or fetches a repo; re-running it because a component
    // remounted would make the form feel broken.
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Real branch names for this project, straight from its git remote.
 *
 * Same `unavailable` shape as `useSuites`: a project with no `repoUrl`, or a
 * remote that can't be reached, simply can't be enumerated — the form falls
 * back to free text and says why, rather than blocking the trigger on it.
 */
export function useBranches(projectId: string | undefined) {
  return useQuery({
    queryKey: ['execution', 'branches', projectId],
    queryFn: async () =>
      (
        await api.get<{ branches: string[]; defaultBranch?: string | null; unavailable?: string }>(
          `/execution/projects/${projectId}/branches`,
        )
      ).data,
    enabled: Boolean(projectId),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export interface TriggerRunInput {
  /** Queue even when an identical run is already in flight (otherwise 409 DUPLICATE_RUN). */
  allowDuplicate?: boolean;
  machineId: string;
  deviceUdid: string;
  project: string;
  branch: string;
  /** Required when the project declares variants (or `variants`, for one run each). */
  variant?: string;
  /** Several variants at once: one run each, sharing a group id. */
  variants?: string[];
  suite: string;
  setup?: { command: string; args: string[] };
  /**
   * Omit to use the project's configured run command. Only a project with no
   * automation config still requires one, which the backend rejects clearly.
   */
  run?: { command: string; args: string[] };
}

/** What a multi-variant trigger answers: the runs it started, and any variant that could not start. */
export interface VariantGroup {
  groupId: string;
  runs: ExecutionRun[];
  failed: { variant: string; code: string; message: string }[];
}

export const isVariantGroup = (x: ExecutionRun | VariantGroup): x is VariantGroup => 'groupId' in x && 'runs' in x;

export function useTriggerRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: TriggerRunInput) =>
      (await api.post<ExecutionRun | VariantGroup>('/execution', input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['runs'] });
      void qc.invalidateQueries({ queryKey: ['devices'] });
    },
  });
}

export function useCancelRun(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post(`/execution/${runId}/cancel`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['runs'] });
      void qc.invalidateQueries({ queryKey: ['devices'] });
    },
  });
}

/**
 * Re-runs an existing run's immutable inputs (device, build, branch, suite)
 * as a brand-new trigger. The backend re-resolves config fresh rather than
 * replaying whatever the original run used — this is "run it again under
 * today's config," not "replay this exact past configuration."
 */
export function useRerunExecution(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    // `failedOnly` reruns just the failed tests of this run (409 when it has
    // none, or they cannot all be pinned down to a feature and scenario).
    mutationFn: async (opts?: { failedOnly?: boolean; comment?: string }) =>
      (
        await api.post<ExecutionRun>(`/execution/${runId}/rerun`, {
          ...(opts?.failedOnly ? { failedOnly: true } : {}),
          ...(opts?.comment ? { comment: opts.comment } : {}),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['runs'] });
      void qc.invalidateQueries({ queryKey: ['devices'] });
    },
  });
}

export interface ConfigReloadResult {
  reloaded: boolean;
  projects: { added: string[]; removed: string[]; total: number };
}

/**
 * Re-reads the org/project YAML on the hub.
 *
 * Lives beside the project query because that is the only place its effect is
 * visible: config was boot-only, so declaring a project meant restarting the
 * backend — which drops every live log stream and device capture with it.
 * Invalidates the project list on success so the dropdown updates without a
 * page reload, which is the whole point of the button.
 */
export function useReloadConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post<ConfigReloadResult>('/config/reload', {})).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['execution', 'projects'] });
      // A changed automation repo changes what suites exist, so the cached
      // suite lists are stale too — they are keyed per project, hence the
      // prefix rather than one key.
      void qc.invalidateQueries({ queryKey: ['execution', 'suites'] });
    },
  });
}

/** One entry per id asked for, in the same order; `ok: false` carries the refusal. */
export interface BulkResult {
  id: string;
  ok: boolean;
  runId?: string;
  code?: string;
  message?: string;
}

/** Reruns (or cancels) many runs at once; each id succeeds or is refused on its own. */
export function useBulkRunAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { action: 'rerun' | 'cancel'; ids: string[]; failedOnly?: boolean }) => {
      const body = input.action === 'rerun' && input.failedOnly ? { ids: input.ids, failedOnly: true } : { ids: input.ids };
      return (await api.post<{ results: BulkResult[] }>(`/execution/bulk/${input.action}`, body)).data.results;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['runs'] });
      void qc.invalidateQueries({ queryKey: ['devices'] });
    },
  });
}

export type BoardStatus = 'ready' | 'scheduled' | 'executing' | 'completed' | 'failed' | 'partial';

export interface StatusTree {
  groups: {
    platform: string;
    variant: string | null;
    status: BoardStatus;
    features: {
      spec: string;
      status: BoardStatus;
      scenarios: {
        testId: string;
        title: string;
        status: Exclude<BoardStatus, 'partial'>;
        runId: string;
        updatedAt: string;
        history: { runId: string; status: Exclude<BoardStatus, 'partial'>; at: string }[];
      }[];
    }[];
  }[];
}

/** The status board for one project; refreshed while the page is open. */
export function useStatusTree(project: string) {
  return useQuery({
    queryKey: ['status-tree', project],
    enabled: project.length > 0,
    refetchInterval: 10_000,
    queryFn: async () =>
      (await api.get<StatusTree>('/execution/status-tree', { params: { project } })).data,
  });
}

/** Resets scenarios held by runs that are no longer in flight back to not run. */
export function useClearStuck(project: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.post<{ cleared: number }>('/execution/status-tree/clear-stuck', { project })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['status-tree', project] }),
  });
}

/** One result per test across a run and all its reruns, newest result winning. */
export interface CombinedResults {
  rootId: string;
  runIds: string[];
  total: number;
  passed: number;
  failed: number;
  broken: number;
  skipped: number;
  unknown: number;
  passRate: number | null;
  testCases: { id: string; name: string; title?: string; status: string; runId: string }[];
  /** A merged HTML report has been built for this chain. */
  mergedReport: boolean;
  /** The hub has an Allure command line to build one. */
  canBuildReport: boolean;
}

/** Builds the merged HTML report of a run and its reruns on the hub. */
export function useBuildCombinedReport(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post(`/execution/${runId}/combined/report`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['runs', runId, 'combined'] }),
  });
}

export function useCombinedResults(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['runs', runId, 'combined'],
    enabled: enabled && runId.length > 0,
    queryFn: async () => (await api.get<CombinedResults>(`/execution/${runId}/combined`)).data,
  });
}

export interface ScenarioStep {
  name: string;
  status: string;
  durationMs: number | null;
  error: string | null;
  images: string[];
  steps: ScenarioStep[];
}

export interface ScenarioDetail {
  id: string;
  title: string;
  feature: string | null;
  status: string;
  start: number | null;
  durationMs: number | null;
  tags: string[];
  description: string | null;
  parameters: { name: string; value: string }[];
  error: { message: string; trace: string | null } | null;
  steps: ScenarioStep[];
  images: string[];
  retries: number;
  /** Outline example rows the reporter merged under this one name (0 when none). */
  mergedExamples: number;
}

/** Each scenario of a run with its steps; polled while the run is going (results land as it runs). */
export function useRunScenarios(runId: string, live: boolean) {
  return useQuery({
    queryKey: ['runs', runId, 'scenarios'],
    enabled: runId.length > 0,
    refetchInterval: live ? 5000 : false,
    queryFn: async () => (await api.get<ScenarioDetail[]>(`/execution/${runId}/scenarios`)).data,
  });
}

export interface RunFrame {
  name: string;
  /** When the frame was taken (ms since the epoch). */
  at: number;
}

/** A run's replay frames; polled while the run is still going. */
export function useRunFrames(runId: string, live: boolean) {
  return useQuery({
    queryKey: ['runs', runId, 'frames'],
    queryFn: async () => (await api.get<RunFrame[]>(`/execution/${encodeURIComponent(runId)}/frames`)).data,
    enabled: Boolean(runId),
    refetchInterval: live ? 5000 : false,
  });
}


export interface TestImpact {
  base: string;
  branch: string;
  changed: string[];
  specs: string[];
  support: string[];
  fullSuiteAdvised: boolean;
}

/** What a branch changed since it left the base branch, and which tests that touches (`GET /projects/:id/impact`). */
export function useTestImpact(projectId: string | undefined, branch: string, enabled: boolean) {
  return useQuery({
    queryKey: ['execution', 'impact', projectId, branch],
    queryFn: async () =>
      (await api.get<TestImpact | { unavailable: string }>(`/execution/projects/${projectId}/impact`, { params: { branch } })).data,
    enabled: Boolean(projectId) && Boolean(branch) && enabled,
    staleTime: 60_000,
    retry: false,
  });
}
