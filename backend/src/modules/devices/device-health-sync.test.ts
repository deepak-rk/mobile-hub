import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { Device } from './device.model';
import { syncDevices } from './devices.service';

/** Against a real MongoDB: the pushed snapshot is stored, and a sync without one leaves it. */
const uri = testMongoUri('device_health');

describe.runIf(Boolean(uri))('pushed device health (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Device.deleteMany({});
  });

  const phone = { udid: 'emulator-5554', platform: 'android' as const, name: 'Pixel', osVersion: '14', model: 'sdk', connectionType: 'emulator' as const };
  const health = {
    batteryPercent: 87,
    charging: true,
    temperatureC: 25,
    storageFreeBytes: 4e9,
    storageTotalBytes: 6e9,
    bootCompleted: true,
    screenOn: null,
    collectedAt: '2026-11-29T10:00:00.000Z',
  };

  it('stores the snapshot with its time, keeps unknown fields null, and a sync without one leaves it alone', async () => {
    await syncDevices('host-a', [{ ...phone, health }]);
    await syncDevices('host-a', [phone]);
    const d = await Device.findOne({ udid: 'emulator-5554' }).lean();
    expect(d?.health).toMatchObject({ batteryPercent: 87, temperatureC: 25, screenOn: null });
    expect(d?.health?.collectedAt).toBeInstanceOf(Date);
  });
});
