import { useState, type FormEvent } from 'react';
import { Button, Dialog } from 'react-design-kit';
import type { ApiError } from '@/services/api';
import { useDeviceAction, useJobScreenshot, type DeviceAction } from '../api/devices.api';
import { KEYS, labelOf, lastResultText } from '../lib/remoteControl';
import type { Device } from '../types';
import styles from './RemoteControls.module.css';

/**
 * Buttons, typing, rotation and reboot for a phone the viewer holds. Taps and
 * swipes go on the live view itself (see DeviceStream's `onGesture`). The
 * caller decides whether to render this (`canControl`).
 */
export function RemoteControls({ device, send }: { device: Device; send: ReturnType<typeof useDeviceAction> }) {
  const [text, setText] = useState('');
  const [confirmReboot, setConfirmReboot] = useState(false);
  const [clearPackage, setClearPackage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const latitude = Number(lat);
  const longitude = Number(lon);
  const validLocation =
    lat.trim() !== '' && lon.trim() !== '' && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  const shotJob = send.data && send.data.status === 'succeeded' && send.data.action.kind === 'screenshot' ? send.data._id : null;
  const shot = useJobScreenshot(shotJob);
  const validPackage = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(clearPackage);
  // From the mutation itself, so a tap on the live view is named too.
  const lastLabel = labelOf(send.variables);

  function run(action: DeviceAction) {
    send.mutate(action);
  }

  function onType(e: FormEvent) {
    e.preventDefault();
    if (!text) return;
    run({ kind: 'text', text });
    setText('');
  }

  const error = send.error as ApiError | null;
  const printable = /^[\x20-\x7e]*$/.test(text);

  return (
    <div className={styles.wrap}>
      <div className={styles.row} role="group" aria-label="Phone buttons">
        {KEYS.map((k) => (
          <Button key={k.key} size="sm" variant="secondary" onClick={() => run({ kind: 'key', key: k.key })}>
            {k.label}
          </Button>
        ))}
      </div>
      <div className={styles.row} role="group" aria-label="Rotation">
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'rotate', rotation: 0 })}>
          Portrait
        </Button>
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'rotate', rotation: 1 })}>
          Landscape
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirmReboot(true)}>
          Reboot
        </Button>
      </div>
      <div className={styles.row} role="group" aria-label="Device tools">
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'screenshot' })}>
          Screenshot
        </Button>
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'reconnect' })}>
          Reconnect adb
        </Button>
      </div>
      <div className={styles.row} role="group" aria-label="Device state">
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'appearance', mode: 'dark' })}>
          Dark
        </Button>
        <Button size="sm" variant="secondary" onClick={() => run({ kind: 'appearance', mode: 'light' })}>
          Light
        </Button>
        {[1, 1.3, 2].map((scale) => (
          <Button key={scale} size="sm" variant="secondary" onClick={() => run({ kind: 'font_scale', scale })}>
            Text {scale}x
          </Button>
        ))}
      </div>
      {device.udid.startsWith('emulator-') ? (
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            if (validLocation) run({ kind: 'location', latitude, longitude });
          }}
        >
          <label className={styles.label} htmlFor={`lat-${device.udid}`}>
            Location
          </label>
          <input
            id={`lat-${device.udid}`}
            className={styles.input}
            value={lat}
            placeholder="Latitude"
            inputMode="decimal"
            aria-label="Latitude"
            onChange={(e) => setLat(e.target.value)}
          />
          <input
            id={`lon-${device.udid}`}
            className={styles.input}
            value={lon}
            placeholder="Longitude"
            inputMode="decimal"
            aria-label="Longitude"
            onChange={(e) => setLon(e.target.value)}
          />
          <Button size="sm" type="submit" variant="secondary" disabled={!validLocation}>
            Set
          </Button>
        </form>
      ) : null}
      <form
        className={styles.row}
        onSubmit={(e) => {
          e.preventDefault();
          if (validPackage) setConfirmClear(true);
        }}
      >
        <label className={styles.label} htmlFor={`clear-${device.udid}`}>
          Clear app data
        </label>
        <input
          id={`clear-${device.udid}`}
          className={styles.input}
          value={clearPackage}
          placeholder="com.example.app"
          autoComplete="off"
          onChange={(e) => setClearPackage(e.target.value.trim())}
          aria-invalid={clearPackage !== '' && !validPackage}
        />
        <Button size="sm" type="submit" variant="ghost" disabled={!validPackage}>
          Clear
        </Button>
      </form>
      {shot.data ? (
        <a href={shot.data} target="_blank" rel="noreferrer" className={styles.shot}>
          <img src={shot.data} alt={`Screenshot of ${device.name}`} />
        </a>
      ) : null}
      <form className={styles.row} onSubmit={onType}>
        <label className={styles.label} htmlFor={`type-${device.udid}`}>
          Type on the phone
        </label>
        <input
          id={`type-${device.udid}`}
          className={styles.input}
          value={text}
          maxLength={500}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!printable}
          aria-describedby={`type-hint-${device.udid}`}
        />
        <Button size="sm" type="submit" disabled={!text || !printable}>
          Send
        </Button>
      </form>
      <p id={`type-hint-${device.udid}`} className={styles.hint}>
        {printable
          ? 'Plain ASCII only. Tap or swipe on the live view to touch the screen.'
          : 'Only plain ASCII characters can be typed on the phone.'}
      </p>

      <p className={styles.status} role="status" aria-live="polite">
        {send.isPending
          ? `${lastLabel}…`
          : error
            ? `${lastLabel}: ${error.message ?? 'the request failed'}`
            : send.data
              ? lastResultText(lastLabel, send.data)
              : ''}
      </p>

      <Dialog
        open={confirmReboot}
        onClose={() => setConfirmReboot(false)}
        title={`Reboot ${device.name}?`}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReboot(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setConfirmReboot(false);
                run({ kind: 'reboot' });
              }}
            >
              Reboot
            </Button>
          </>
        }
      >
        The phone restarts and drops off the lab for a minute or two. Anything unsaved on it is lost.
      </Dialog>

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={`Clear ${clearPackage}?`}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setConfirmClear(false);
                run({ kind: 'clear_app', packageName: clearPackage });
              }}
            >
              Clear data
            </Button>
          </>
        }
      >
        Deletes the app&apos;s data, caches and sign-ins on {device.name}, as if freshly installed. The app itself stays installed. This cannot be undone.
      </Dialog>
    </div>
  );
}
