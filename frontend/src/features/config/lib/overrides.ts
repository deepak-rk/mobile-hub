import type { Feature, FeatureToggles } from '../api/features.api';

const KEY = 'mh_feature_overrides';
const FEATURES: Feature[] = ['builds', 'execution', 'analytics', 'streaming'];

export type Overrides = Partial<FeatureToggles>;

/**
 * `?features=analytics:off,builds:on` → { analytics: false, builds: true }.
 * Unknown names and values are ignored; `?features=` (empty) clears.
 */
export function parseOverrideParam(value: string): Overrides {
  const out: Overrides = {};
  for (const part of value.split(',')) {
    const [name, state] = part.split(':').map((s) => s.trim().toLowerCase());
    if (!FEATURES.includes(name as Feature)) continue;
    if (state === 'on' || state === 'off') out[name as Feature] = state === 'on';
  }
  return out;
}

export function readOverrides(): Overrides {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseOverrideParam(Object.entries(JSON.parse(raw) as Record<string, boolean>).map(([k, v]) => `${k}:${v ? 'on' : 'off'}`).join(',')) : {};
  } catch {
    return {};
  }
}

export function writeOverrides(overrides: Overrides): void {
  try {
    if (Object.keys(overrides).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(overrides));
  } catch {
    // Storage blocked: the override simply does not stick.
  }
}

/** The server's toggles with this browser's overrides on top. */
export function applyOverrides(toggles: FeatureToggles, overrides: Overrides): FeatureToggles {
  return { ...toggles, ...overrides };
}
