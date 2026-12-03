import { describe, it, expect } from 'vitest';
import { deviceActionSchema } from '../common/device-actions';
import { parseCurrentRotation, parseCurrentSize, quoteForInputText, runDeviceAction } from './device-actions';

/** Records every adb call; answers `dumpsys window displays` from `displays` in turn. */
function fakeAdb(displays: string[] = []) {
  const calls: string[] = [];
  let i = 0;
  const runFn = (_cmd: string, args: string[]) => {
    calls.push(args.join(' '));
    const stdout = args.includes('dumpsys') ? (displays[Math.min(i++, displays.length - 1)] ?? '') : '';
    return Promise.resolve({ stdout, stderr: '' });
  };
  return { calls, deps: { runFn, adbPath: 'adb', sleep: () => Promise.resolve() } };
}

// Lines as `dumpsys window displays` printed them on an Android 14 emulator.
const PORTRAIT = '    init=1080x2220 440dpi cur=1080x2220 app=1080x2154\n      mCurrentRotation=ROTATION_0';
const LANDSCAPE = '    init=1080x2220 440dpi cur=2220x1080 app=2220x1080\n      mCurrentRotation=ROTATION_90';

describe('runDeviceAction', () => {
  it('presses a key by its Android key code', async () => {
    const adb = fakeAdb();
    expect(await runDeviceAction('d1', { kind: 'key', key: 'home' }, adb.deps)).toEqual({ status: 'succeeded' });
    expect(adb.calls).toEqual(['-s d1 shell input keyevent 3']);
  });

  it('maps a tap from screen fractions to pixels in the current orientation', async () => {
    const adb = fakeAdb([LANDSCAPE]);
    await runDeviceAction('d1', { kind: 'tap', x: 0.5, y: 1 }, adb.deps);
    expect(adb.calls[1]).toBe('-s d1 shell input tap 1110 1079');
  });

  it('fails a tap it cannot place rather than guessing a size', async () => {
    const adb = fakeAdb(['nothing useful']);
    expect(await runDeviceAction('d1', { kind: 'tap', x: 0.5, y: 0.5 }, adb.deps)).toMatchObject({ status: 'failed' });
    expect(adb.calls).toHaveLength(1);
  });

  it('confirms a rotation from the display, not from the setting', async () => {
    const adb = fakeAdb([PORTRAIT, LANDSCAPE]);
    expect(await runDeviceAction('d1', { kind: 'rotate', rotation: 1 }, adb.deps)).toMatchObject({
      status: 'succeeded',
      output: 'display at 90°',
    });
    expect(adb.calls.slice(0, 2)).toEqual([
      '-s d1 shell settings put system accelerometer_rotation 0',
      '-s d1 shell settings put system user_rotation 1',
    ]);
  });

  it('reports a rotation the display never showed as failed', async () => {
    const adb = fakeAdb([PORTRAIT]);
    const out = await runDeviceAction('d1', { kind: 'rotate', rotation: 1 }, adb.deps);
    expect(out.status).toBe('failed');
    expect(out.error).toContain('stayed at 0°');
  });

  it('reports adb failing as a failed action with its message', async () => {
    const runFn = () => Promise.reject(Object.assign(new Error('Command failed'), { stderr: "adb: device 'd1' not found\n" }));
    expect(await runDeviceAction('d1', { kind: 'reboot' }, { runFn })).toEqual({
      status: 'failed',
      error: "adb: device 'd1' not found",
    });
  });
});

describe('quoteForInputText', () => {
  it('single-quotes for the phone shell and spells spaces as %s', () => {
    expect(quoteForInputText("it's a b")).toBe(`'it'\\''s%sa%sb'`);
    expect(quoteForInputText('$(reboot);`x`')).toBe("'$(reboot);`x`'");
  });
});

describe('parsers', () => {
  it('read size and rotation from dumpsys', () => {
    expect(parseCurrentSize(LANDSCAPE)).toEqual({ width: 2220, height: 1080 });
    expect(parseCurrentRotation(LANDSCAPE)).toBe(1);
    expect(parseCurrentRotation('no rotation here')).toBeNull();
  });
});

describe('deviceActionSchema', () => {
  it('takes fractions, printable ASCII text and known keys only', () => {
    expect(deviceActionSchema.safeParse({ kind: 'tap', x: 1.2, y: 0 }).success).toBe(false);
    expect(deviceActionSchema.safeParse({ kind: 'text', text: 'line\nbreak' }).success).toBe(false);
    expect(deviceActionSchema.safeParse({ kind: 'text', text: 'café' }).success).toBe(false);
    expect(deviceActionSchema.safeParse({ kind: 'key', key: 'self_destruct' }).success).toBe(false);
    expect(deviceActionSchema.parse({ kind: 'swipe', x1: 0, y1: 0, x2: 1, y2: 1 })).toMatchObject({ durationMs: 300 });
  });
});

describe('screenshot, reconnect, clear app data', () => {
  const png = (w: number, h: number) => {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };

  it('captures a PNG and uploads it before reporting', async () => {
    const uploaded: Buffer[] = [];
    const out = await runDeviceAction('d1', { kind: 'screenshot' }, {
      ...fakeAdb().deps,
      runBinaryFn: async (_c, args) => {
        expect(args).toEqual(['-s', 'd1', 'exec-out', 'screencap', '-p']);
        return png(1080, 2220);
      },
      uploadArtifact: async (b) => void uploaded.push(b),
    });
    expect(out).toMatchObject({ status: 'succeeded', output: expect.stringContaining('1080x2220') as string });
    expect(uploaded).toHaveLength(1);
  });

  it('fails, uploading nothing, when the phone does not return a picture', async () => {
    const uploaded: Buffer[] = [];
    const out = await runDeviceAction('d1', { kind: 'screenshot' }, {
      ...fakeAdb().deps,
      runBinaryFn: async () => Buffer.from(''),
      uploadArtifact: async (b) => void uploaded.push(b),
    });
    expect(out.status).toBe('failed');
    expect(uploaded).toHaveLength(0);
  });

  it('reconnects and confirms the device answers again', async () => {
    const calls: string[] = [];
    let polls = 0;
    const runFn = (_c: string, args: string[]) => {
      calls.push(args.join(' '));
      if (args.includes('get-state')) return Promise.resolve({ stdout: ++polls >= 3 ? 'device\n' : 'offline\n', stderr: '' });
      return Promise.resolve({ stdout: '', stderr: '' });
    };
    const out = await runDeviceAction('d1', { kind: 'reconnect' }, { runFn, sleep: () => Promise.resolve() });
    expect(out.status).toBe('succeeded');
    expect(calls[0]).toBe('-s d1 reconnect');
    expect(polls).toBe(3);
  });

  it('fails a reconnect when the device never comes back', async () => {
    const runFn = (_c: string, args: string[]) =>
      args.includes('get-state') ? Promise.reject(new Error('device offline')) : Promise.resolve({ stdout: '', stderr: '' });
    const out = await runDeviceAction('d1', { kind: 'reconnect' }, { runFn, sleep: () => Promise.resolve() });
    expect(out).toMatchObject({ status: 'failed', error: expect.stringContaining('did not come back') as string });
  });

  it('clears app data, and reads a Failed answer as failure even though pm exits 0', async () => {
    const answer = (stdout: string) => (_c: string, _a: string[]) => Promise.resolve({ stdout, stderr: '' });
    expect(await runDeviceAction('d1', { kind: 'clear_app', packageName: 'com.example.app' }, { runFn: answer('Success\n') })).toEqual({
      status: 'succeeded',
      output: 'cleared com.example.app',
    });
    expect((await runDeviceAction('d1', { kind: 'clear_app', packageName: 'com.example.app' }, { runFn: answer('Failed\n') })).status).toBe('failed');
    // Newer Android: exit 1 with Failed on stdout.
    const rejecting = () => Promise.reject(Object.assign(new Error('Command failed'), { stdout: 'Failed\n', stderr: '' }));
    const out = await runDeviceAction('d1', { kind: 'clear_app', packageName: 'com.example.app' }, { runFn: rejecting });
    expect(out).toMatchObject({ status: 'failed', error: expect.stringContaining('not installed on this phone') as string });
  });

  it('only accepts real package names', () => {
    expect(deviceActionSchema.safeParse({ kind: 'clear_app', packageName: 'com.example.app' }).success).toBe(true);
    for (const bad of ['com', 'com.example; reboot', '1com.x', 'com..x']) {
      expect(deviceActionSchema.safeParse({ kind: 'clear_app', packageName: bad }).success).toBe(false);
    }
  });
});

describe('list_packages', () => {
  it('lists the apps a user installed with version codes, as JSON', async () => {
    const calls: string[] = [];
    const runFn = (_c: string, args: string[]) => {
      calls.push(args.join(' '));
      return Promise.resolve({ stdout: 'package:com.example.app versionCode:42\npackage:org.other versionCode:7\n', stderr: '' });
    };
    const out = await runDeviceAction('d1', { kind: 'list_packages' }, { runFn });
    expect(calls).toEqual(['-s d1 shell pm list packages -3 --show-versioncode']);
    expect(out.status).toBe('succeeded');
    expect(JSON.parse(out.output ?? '')).toEqual([
      { packageName: 'com.example.app', versionCode: '42' },
      { packageName: 'org.other', versionCode: '7' },
    ]);
  });

  it('fails (unknown), never reports an empty list, when the device cannot be asked', async () => {
    const runFn = () => Promise.reject(Object.assign(new Error('device offline'), { stderr: 'error: device offline' }));
    const out = await runDeviceAction('d1', { kind: 'list_packages' }, { runFn });
    expect(out.status).toBe('failed');
    expect(out.output).toBeUndefined();
  });
});


describe('screen_state', () => {
  it('reads the focused window from dumpsys and reports a system dialog over the screen', async () => {
    const calls: string[] = [];
    const runFn = (_c: string, args: string[]) => {
      calls.push(args.join(' '));
      return Promise.resolve({ stdout: 'WINDOW MANAGER\n  mCurrentFocus=Window{70e210 u0 Application Not Responding: system}\n', stderr: '' });
    };
    const out = await runDeviceAction('d1', { kind: 'screen_state' }, { runFn });
    expect(calls).toEqual(['-s d1 shell dumpsys window']);
    expect(out.status).toBe('succeeded');
    expect(JSON.parse(out.output ?? '')).toEqual({ focus: 'Application Not Responding: system', systemDialog: "system isn't responding" });
  });
});

describe('device state', () => {
  /** A phone that remembers night mode and font scale, answering the way a real emulator does. */
  function phone(opts: { ignoreWrites?: boolean } = {}) {
    let night = 'no';
    let scale = 'null';
    const calls: string[] = [];
    const runFn = (_c: string, args: string[]) => {
      const line = args.slice(2).join(' ');
      calls.push(line);
      if (line === 'shell cmd uimode night') return Promise.resolve({ stdout: `Night mode: ${night}\n`, stderr: '' });
      if (line.startsWith('shell cmd uimode night ') && !opts.ignoreWrites) night = line.split(' ').pop() ?? night;
      if (line === 'shell settings get system font_scale') return Promise.resolve({ stdout: `${scale}\n`, stderr: '' });
      if (line.startsWith('shell settings put system font_scale ') && !opts.ignoreWrites) scale = line.split(' ').pop() ?? scale;
      if (line.startsWith('emu geo fix')) return Promise.resolve({ stdout: 'OK\n', stderr: '' });
      return Promise.resolve({ stdout: '', stderr: '' });
    };
    return { runFn, calls };
  }

  it('switches to dark mode and confirms it from the phone', async () => {
    const { runFn } = phone();
    expect(await runDeviceAction('emulator-5554', { kind: 'appearance', mode: 'dark' }, { runFn })).toEqual({ status: 'succeeded', output: 'dark mode' });
  });

  it('fails when the phone did not take the setting', async () => {
    const { runFn } = phone({ ignoreWrites: true });
    const dark = await runDeviceAction('emulator-5554', { kind: 'appearance', mode: 'dark' }, { runFn });
    expect(dark).toMatchObject({ status: 'failed', error: 'The phone stayed in light mode.' });
    const text = await runDeviceAction('emulator-5554', { kind: 'font_scale', scale: 1.3 }, { runFn });
    expect(text).toMatchObject({ status: 'failed', error: 'The phone reports text size unknown.' });
  });

  it('sets the text size and reads it back', async () => {
    const { runFn } = phone();
    expect(await runDeviceAction('emulator-5554', { kind: 'font_scale', scale: 1.3 }, { runFn })).toEqual({ status: 'succeeded', output: 'text size 1.3x' });
  });

  it('sends an emulator a GPS fix, longitude first, and refuses a real phone', async () => {
    const { runFn, calls } = phone();
    const ok = await runDeviceAction('emulator-5554', { kind: 'location', latitude: 48.85, longitude: 2.35 }, { runFn });
    expect(ok.status).toBe('succeeded');
    expect(calls).toContain('emu geo fix 2.35 48.85');
    const real = await runDeviceAction('R58M123ABC', { kind: 'location', latitude: 48.85, longitude: 2.35 }, { runFn });
    expect(real.status).toBe('failed');
  });

  it('accepts only sane values', () => {
    expect(deviceActionSchema.safeParse({ kind: 'font_scale', scale: 5 }).success).toBe(false);
    expect(deviceActionSchema.safeParse({ kind: 'location', latitude: 91, longitude: 0 }).success).toBe(false);
    expect(deviceActionSchema.safeParse({ kind: 'appearance', mode: 'sepia' }).success).toBe(false);
  });
});
