import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { Build } from '../types';

export function useBuilds() {
  return useQuery({
    queryKey: ['builds'],
    queryFn: async () => (await api.get<Build[]>('/builds')).data,
    // Polls only while a fetch is in progress, so the download bar moves
    // (the backend samples `downloadedBytes` ~1s) and the row reaches
    // ready/corrupt without a manual reload. Idle otherwise.
    refetchInterval: (query) =>
      query.state.data?.some((b) => b.status === 'downloading' || b.status === 'validating') ? 2000 : false,
  });
}

/**
 * Removes a build's local artifact, reclaiming its disk space.
 *
 * Not a delete: the record survives as `purged`, so the version stays in the
 * catalog and can be fetched again. The backend refuses (409) while an install
 * is still reading the file.
 */
/**
 * Downloads a purged build's artifact again from the source on its record.
 * The counterpart to purge — without it, reclaiming space was one-way.
 */
export function useRefetchBuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (buildId: string) => (await api.post<Build>(`/builds/${buildId}/refetch`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['builds'] });
    },
  });
}

export function usePurgeBuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (buildId: string) => (await api.post<Build>(`/builds/${buildId}/purge`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['builds'] });
    },
  });
}

/** How many devices hold each build of an app right now, by build id. */
export function useInstalledCounts(project: string | null) {
  return useQuery({
    queryKey: ['builds', 'installed-counts', project],
    enabled: Boolean(project),
    queryFn: async () =>
      (await api.get<Record<string, number>>(`/device-installs/projects/${encodeURIComponent(project ?? '')}/installed-counts`)).data,
  });
}

/** The configured build source: its kind, and whether it can be browsed (a plain URL source cannot). */
export function useBuildSource() {
  return useQuery({
    queryKey: ['builds', 'source'],
    queryFn: async () => (await api.get<{ provider: string; canList: boolean }>('/builds/source')).data,
    staleTime: 60_000,
  });
}

export interface AvailableBuild {
  version: string;
  artifactUrl?: string;
  provenance?: { sourceTimestamp?: string | null; buildNumber?: string | null; branch?: string | null } | null;
}

/** One page of what the source holds for an app; nothing is downloaded. */
export function useAvailableBuilds(project: string, platform: 'android' | 'ios', cursor: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['builds', 'available', project, platform, cursor],
    enabled: enabled && project.length > 0,
    queryFn: async () =>
      (
        await api.get<{ items: AvailableBuild[]; nextCursor: string | null }>('/builds/available', {
          params: { project, platform, limit: 50, ...(cursor ? { cursor } : {}) },
        })
      ).data,
  });
}

export interface FetchBuildInput {
  project: string;
  platform: 'android' | 'ios';
  version: string;
  variant?: string;
  artifactUrl?: string;
}

/** Starts a fetch and returns as soon as the build row exists; the list then follows its progress. */
export function useFetchBuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: FetchBuildInput) => (await api.post<Build>('/builds', { ...input, async: true })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['builds'] });
    },
  });
}

