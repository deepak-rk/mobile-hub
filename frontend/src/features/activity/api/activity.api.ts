import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { ActivityItem } from '../types';

export function useActivity(notifyOnly: boolean) {
  return useQuery({
    queryKey: ['activity', notifyOnly],
    queryFn: async () =>
      (await api.get<ActivityItem[]>('/activity', { params: { limit: 100, ...(notifyOnly ? { notifyOnly: 'true' } : {}) } })).data,
    refetchInterval: 15_000,
  });
}

/** Unread notifications for the signed-in user; polled, so the bell catches up without a reload. */
export function useUnreadActivity(enabled: boolean) {
  return useQuery({
    queryKey: ['activity', 'unread'],
    queryFn: async () => (await api.get<{ count: number; seenAt: string | null }>('/activity/unread')).data,
    refetchInterval: 30_000,
    enabled,
  });
}

export function useMarkActivitySeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (at: string) => (await api.post<{ seenAt: string }>('/activity/seen', { at })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['activity', 'unread'] }),
  });
}
