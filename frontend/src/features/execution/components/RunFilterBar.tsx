import { Field, Mono } from 'react-design-kit';
import styles from './RunFilterBar.module.css';

/**
 * Project is the only typed filter here — status is now expressed by the
 * pipeline page's Current/History tabs (see `usePipelineTab`), not a
 * dropdown alongside this one. A device filter arrives only via a link (the
 * analytics device breakdowns), so it's shown read-only with its own clear,
 * rather than silently narrowing the list with nothing on screen to say so.
 */
export function RunFilterBar({
  project,
  onProjectChange,
  device,
  onClearDevice,
  suite,
  onClearSuite,
  group = '',
  onClearGroup,
  variant = '',
  variants = [],
  onVariantChange,
}: {
  project: string;
  onProjectChange: (v: string) => void;
  device: { udid: string; machineId: string } | null;
  onClearDevice: () => void;
  suite: string;
  onClearSuite: () => void;
  /** A multi-variant group being shown, by id. */
  group?: string;
  onClearGroup?: () => void;
  variant?: string;
  /** Every variant the declared projects use; the filter is hidden when there are none. */
  variants?: string[];
  onVariantChange?: (v: string) => void;
}) {
  return (
    <div className={styles.bar}>
      {variants.length > 0 && onVariantChange ? (
        <label className={styles.field}>
          <span className={styles.label}>Variant</span>
          <select className={styles.select} value={variant} onChange={(e) => onVariantChange(e.target.value)}>
            <option value="">All variants</option>
            {variants.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className={styles.field}>
        <Field
          label="Project"
          placeholder="Filter by project…"
          value={project}
          onChange={(e) => onProjectChange(e.target.value)}
        />
      </div>

      {device ? (
        <span className={styles.device}>
          Device <Mono>{device.udid}</Mono>
          {device.machineId ? <> · {device.machineId}</> : null}
          <button type="button" className={styles.clear} onClick={onClearDevice}>
            Clear device
          </button>
        </span>
      ) : null}

      {suite !== '' ? (
        <span className={styles.device}>
          Suite <Mono>{suite}</Mono>
          <button type="button" className={styles.clear} onClick={onClearSuite}>
            Clear suite
          </button>
        </span>
      ) : null}

      {group !== '' && onClearGroup ? (
        <span className={styles.device}>
          One trigger, every variant
          <button type="button" className={styles.clear} onClick={onClearGroup}>
            Show all runs
          </button>
        </span>
      ) : null}

      {project !== '' ? (
        <button type="button" className={styles.clear} onClick={() => onProjectChange('')}>
          Clear filter
        </button>
      ) : null}
    </div>
  );
}
