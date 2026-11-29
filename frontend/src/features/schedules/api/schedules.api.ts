import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import type { Schedule, ScheduleInput } from '../types';

export function useSchedules() {
  return useQuery({
    queryKey: ['schedules'],
    queryFn: async () => (await api.get<Schedule[]>('/schedules')).data,
    // Next/last fire move on their own once a minute; keep the list honest.
    refetchInterval: 30_000,
  });
}

export function useCreateSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ScheduleInput) => (await api.post<Schedule>('/schedules', input)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });
}

export function useUpdateSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<ScheduleInput> }) =>
      (await api.patch<Schedule>(`/schedules/${encodeURIComponent(id)}`, patch)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });
}

export function useDeleteSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/schedules/${encodeURIComponent(id)}`);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });
}
