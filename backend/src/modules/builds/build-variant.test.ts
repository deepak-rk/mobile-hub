import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { PLATFORM_DEFAULTS, resolveProjects } from '../../config/org-config.schema';
import type { EffectiveConfig } from '../../config/org-config.schema';
import { Build } from './build.model';
import { resolveBuildVariant, retireLegacyBuildIndexes } from './builds.service';

const config = {
  ...PLATFORM_DEFAULTS,
  projects: resolveProjects({ branded: { variants: ['brand-a', 'brand-b'] }, plain: {} }, PLATFORM_DEFAULTS.automation),
} as unknown as EffectiveConfig;

describe('resolveBuildVariant', () => {
  it('maps any spelling to the declared variant; no variant is a build for all of them', () => {
    expect(resolveBuildVariant(config, 'branded', 'BRAND_A')).toBe('brand-a');
    expect(resolveBuildVariant(config, 'branded', undefined)).toBeNull();
    const codeOf = (fn: () => unknown) => {
      try {
        fn();
      } catch (err) {
        return (err as { code?: string }).code;
      }
      return null;
    };
    expect(codeOf(() => resolveBuildVariant(config, 'branded', 'brand-c'))).toBe('VARIANT_UNKNOWN');
    expect(codeOf(() => resolveBuildVariant(config, 'plain', 'brand-a'))).toBe('VARIANT_NOT_DECLARED');
  });
});

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('build_variant');

describe.runIf(Boolean(uri))('builds of one version for two variants (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Build.deleteMany({});
  });

  const downloading = (variant: string | null) =>
    Build.create({ project: 'branded', platform: 'android', version: '1.2.0', variant, artifactUrl: 'http://x', status: 'downloading' });

  it('drops the old index that ignored the variant, then fetches two variants of one version at once', async () => {
    await Build.createCollection();
    await Build.collection.createIndex(
      { project: 1, platform: 1, version: 1 },
      { unique: true, partialFilterExpression: { status: 'downloading' }, name: 'one_inflight_fetch_per_version' },
    );
    expect(await retireLegacyBuildIndexes()).toEqual(['one_inflight_fetch_per_version']);
    expect(await retireLegacyBuildIndexes()).toEqual([]);
    await Build.syncIndexes();

    await downloading('brand-a');
    await downloading('brand-b');
    await downloading(null);
    // The same variant twice is still one fetch.
    await expect(downloading('brand-a')).rejects.toMatchObject({ code: 11000 });
  });
});
