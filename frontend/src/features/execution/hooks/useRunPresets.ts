import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';

/** `mh_` prefix matches the naming already used for `services/api.ts`'s `TOKEN_STORAGE_KEY`. */
const STORAGE_KEY = 'mh_execution_presets';

export interface RunPreset {
  id: string;
  name: string;
  project: string;
  branch: string;
  variant?: string;
  suite: string;
  /**
   * Host of the saved device. Optional only because presets saved before
   * device identity became host-scoped carry a udid alone — see
   * `resolvePresetDevice` for how those still load.
   */
  machineId?: string;
  deviceUdid: string;
  setupCmd: string;
  runCmd: string;
  savedAt: string;
}

export type RunPresetInput = Omit<RunPreset, 'id' | 'savedAt'>;

/**
 * The device a preset points at, or undefined when it can't be pinned down.
 * A udid alone isn't a device (emulator serials repeat across hosts), so a
 * legacy preset without a host resolves only when exactly one device has that
 * udid — with two candidates it stays unselected rather than guessing a host.
 */
export function resolvePresetDevice<D extends { machineId: string; udid: string }>(
  preset: Pick<RunPreset, 'machineId' | 'deviceUdid'>,
  devices: readonly D[],
): D | undefined {
  if (!preset.deviceUdid) return undefined;
  if (preset.machineId) {
    return devices.find((d) => d.machineId === preset.machineId && d.udid === preset.deviceUdid);
  }
  const matches = devices.filter((d) => d.udid === preset.deviceUdid);
  return matches.length === 1 ? matches[0] : undefined;
}

function readPresets(): RunPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RunPreset[]) : [];
  } catch {
    return [];
  }
}

function clearLocalPresets(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do: the next load tries again.
  }
}

/** A preset as the hub stores it. */
interface ServerPreset {
  _id: string;
  name: string;
  project: string;
  branch: string;
  variant: string | null;
  suite: string;
  machineId: string | null;
  deviceUdid: string;
  setupCmd: string;
  runCmd: string;
  updatedAt: string;
}

function fromServer(p: ServerPreset): RunPreset {
  return {
    // Presets are keyed by name on the hub: saving under a name replaces it.
    id: p.name,
    name: p.name,
    project: p.project,
    branch: p.branch,
    ...(p.variant ? { variant: p.variant } : {}),
    suite: p.suite,
    ...(p.machineId ? { machineId: p.machineId } : {}),
    deviceUdid: p.deviceUdid,
    setupCmd: p.setupCmd,
    runCmd: p.runCmd,
    savedAt: p.updatedAt,
  };
}

function toBody(input: RunPresetInput) {
  return {
    project: input.project,
    branch: input.branch,
    variant: input.variant ?? null,
    suite: input.suite,
    machineId: input.machineId || null,
    deviceUdid: input.deviceUdid,
    setupCmd: input.setupCmd,
    runCmd: input.runCmd,
  };
}

const putPreset = (input: RunPresetInput) => api.put(`/presets/${encodeURIComponent(input.name)}`, toBody(input));

/**
 * Named snapshots of the trigger form, shared on the hub (`/api/presets`)
 * rather than kept in one browser. Presets this browser saved before they
 * moved to the hub are uploaded once (those whose name the hub does not have
 * yet) and then removed locally; if that fails (offline, or a viewer without
 * the role), they stay local and still show. Saving under an existing name
 * replaces it, as before.
 */
export function useRunPresets() {
  const qc = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<ServerPreset[]>('/presets')).data,
  });
  const migrated = useRef(false);

  useEffect(() => {
    if (!data || migrated.current) return;
    migrated.current = true;
    const local = readPresets();
    if (local.length === 0) return;
    const onHub = new Set(data.map((p) => p.name));
    Promise.all(local.filter((p) => !onHub.has(p.name)).map((p) => putPreset(p)))
      .then(() => {
        clearLocalPresets();
        void qc.invalidateQueries({ queryKey: ['presets'] });
      })
      .catch(() => {
        // Kept locally; shown below and tried again on the next load.
      });
  }, [data, qc]);

  const local = readPresets();
  const fromHub = (data ?? []).map(fromServer);
  const hubNames = new Set(fromHub.map((p) => p.name));
  // Until the hub has them (or when it cannot be reached), local ones still show.
  const presets = [...fromHub, ...(isError || data ? local.filter((p) => !hubNames.has(p.name)) : local)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  const save = useMutation({
    mutationFn: putPreset,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['presets'] }),
  });
  const remove = useMutation({
    mutationFn: async (name: string) => {
      await api.delete(`/presets/${encodeURIComponent(name)}`);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['presets'] }),
  });

  const savePreset = useCallback((input: RunPresetInput) => save.mutate(input), [save]);
  const deletePreset = useCallback((id: string) => remove.mutate(id), [remove]);

  return { presets, savePreset, deletePreset };
}
