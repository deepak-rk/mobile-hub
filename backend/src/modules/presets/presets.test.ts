import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { RunPreset, deletePreset, listPresets, savePreset } from './presets';

/** Against a real MongoDB: the unique name is what makes "save under a name" replace. */
const uri = testMongoUri('presets');
const input = { project: 'demo', branch: 'main', variant: null, suite: '@smoke', machineId: 'host-a', deviceUdid: 'emulator-5554', setupCmd: '', runCmd: '' };

describe.runIf(Boolean(uri))('shared run presets (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
    await RunPreset.syncIndexes();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await RunPreset.deleteMany({});
  });

  it('saves, replaces under the same name, lists by name and deletes', async () => {
    await savePreset('nightly', input, 'u1');
    await savePreset('alpha', { ...input, suite: '@a' }, 'u1');
    await savePreset('nightly', { ...input, suite: '@regression' }, 'u2');
    const all = await listPresets();
    expect(all.map((p) => [p.name, p.suite, p.savedBy])).toEqual([
      ['alpha', '@a', 'u1'],
      ['nightly', '@regression', 'u2'],
    ]);
    await deletePreset('alpha');
    expect((await listPresets()).map((p) => p.name)).toEqual(['nightly']);
    await expect(deletePreset('alpha')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('two saves of a new name at once leave one preset', async () => {
    await Promise.allSettled([savePreset('x', input, 'u1'), savePreset('x', { ...input, suite: '@b' }, 'u2')]);
    expect(await RunPreset.countDocuments({ name: 'x' })).toBe(1);
  });
});
