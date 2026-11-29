import { FormEvent, useState } from 'react';
import { Button, Dialog, Field } from 'react-design-kit';
import type { ApiError } from '@/services/api';
import { useCreateSchedule } from '../api/schedules.api';
import { WEEKDAY_LABELS } from '../lib/describeCadence';
import type { Cadence, ScheduleTarget } from '../types';
import styles from './ScheduleDialog.module.css';

const localZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

/**
 * Saves the run form's current choices as a recurring run. Commands are not
 * stored: each fire uses the project's configured commands as they are then.
 */
export function ScheduleDialog({
  open,
  onClose,
  target,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  target: ScheduleTarget;
  onCreated?: () => void;
}) {
  const create = useCreateSchedule();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Cadence['kind']>('weekly');
  const [everyMinutes, setEveryMinutes] = useState('60');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [at, setAt] = useState('02:00');

  const cadence: Cadence =
    kind === 'interval'
      ? { kind, everyMinutes: Number(everyMinutes) }
      : { kind, days, at, timeZone: localZone };

  function toggleDay(d: number) {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate(
      { name: name.trim(), target, cadence },
      {
        onSuccess: () => {
          setName('');
          onCreated?.();
          onClose();
        },
      },
    );
  }

  const error = create.error as ApiError | null;
  const invalid = !name.trim() || (kind === 'weekly' && days.length === 0) || (kind === 'interval' && !(Number(everyMinutes) >= 15));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Schedule this run"
      actions={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="schedule-form" variant="primary" disabled={invalid || create.isPending}>
            {create.isPending ? 'Saving…' : 'Save schedule'}
          </Button>
        </>
      }
    >
      <form id="schedule-form" className={styles.form} onSubmit={onSubmit}>
        <Field label="Name" value={name} required autoFocus placeholder="e.g. nightly smoke" onChange={(e) => setName(e.target.value)} />
        <p className={styles.hint}>
          {target.project} · {target.branch} · {target.suite} on {target.deviceUdid} ({target.machineId}). Each run uses the
          project&apos;s configured commands at the time it fires.
        </p>
        <fieldset className={styles.fieldset}>
          <legend className={styles.label}>Repeat</legend>
          <label className={styles.inline}>
            <input type="radio" name="kind" checked={kind === 'weekly'} onChange={() => setKind('weekly')} /> On days, at a time
          </label>
          <label className={styles.inline}>
            <input type="radio" name="kind" checked={kind === 'interval'} onChange={() => setKind('interval')} /> Every N minutes
          </label>
        </fieldset>
        {kind === 'weekly' ? (
          <>
            <div className={styles.days} role="group" aria-label="Days">
              {WEEKDAY_LABELS.map((label, d) => (
                <label key={label} className={styles.inline}>
                  <input type="checkbox" checked={days.includes(d)} onChange={() => toggleDay(d)} /> {label}
                </label>
              ))}
            </div>
            <label className={styles.inline}>
              <span className={styles.label}>At</span>
              <input type="time" value={at} required onChange={(e) => setAt(e.target.value)} />
              <span className={styles.hint}>{localZone}</span>
            </label>
          </>
        ) : (
          <Field
            label="Every (minutes)"
            type="number"
            min={15}
            value={everyMinutes}
            hint="At least 15."
            onChange={(e) => setEveryMinutes(e.target.value)}
          />
        )}
        {error ? (
          <div className={styles.error} role="alert">
            {error.message ?? 'The schedule could not be saved.'}
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
