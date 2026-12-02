import { useEffect, useState } from 'react';
import { useSearchParamsState } from 'react-design-kit';

const PROJECT_DEBOUNCE_MS = 300;

/**
 * URL-synced project and device filters, backed by the same `project` /
 * `deviceUdid` / `machineId` query params `GET /api/execution` accepts server-side — filtering happens on
 * the backend, matching the same pattern `useDeviceFilters` established.
 *
 * There is no `status` filter here anymore: the pipeline page's Trigger /
 * Current / History tabs (`usePipelineTab`) now partition runs by terminal
 * state, which was the old status dropdown's main job — keeping both would
 * mean two overlapping ways to ask the same question (e.g. selecting
 * "Passed" while on the Current tab would always show nothing).
 *
 * `project` is free text (there's no fixed list of project names to offer as
 * a dropdown), so it's debounced: the input reflects every keystroke
 * instantly, but the URL — and therefore the actual query — only updates
 * once typing pauses, so a request isn't fired per character.
 */
export function useRunFilters() {
  const [urlProject, setUrlProject] = useSearchParamsState('project', '');
  const [project, setProjectInput] = useState(urlProject);
  // Set by links into this page (the analytics device breakdowns), not typed,
  // so not debounced. Host + udid together: a udid alone would merge every
  // host's `emulator-5554` into one device's history.
  const [deviceUdid, setDeviceUdid] = useSearchParamsState('deviceUdid', '');
  const [machineId, setMachineId] = useSearchParamsState('machineId', '');
  // Also link-set (analytics suite rows). Read but never typed: the backend
  // supported it and the page ignored it, so those links filtered by project only.
  const [suite, setSuite] = useSearchParamsState('suite', '');
  // Variant is a first-class way runs are organised (a brand or market build), so it is a top-level filter.
  const [variant, setVariant] = useSearchParamsState('variant', '');
  // Link-set by a multi-variant trigger and the group badge on a run.
  const [group, setGroup] = useSearchParamsState('group', '');

  useEffect(() => {
    const timer = setTimeout(() => setUrlProject(project), PROJECT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setUrlProject is stable; only `project` should re-arm the timer.
  }, [project]);

  return {
    project,
    setProject: setProjectInput,
    deviceUdid,
    machineId,
    suite,
    clearSuite: () => setSuite(''),
    variant,
    setVariant,
    group,
    clearGroup: () => setGroup(''),
    clearDevice: () => {
      setDeviceUdid('');
      setMachineId('');
    },
  };
}
