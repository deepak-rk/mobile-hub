import { Mono } from 'react-design-kit';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatRelative } from 'ts-format-utils';
import type { Build } from '../types';
import { changelog } from '../lib/changelog';
import styles from './Changelog.module.css';

/** One project's versions as a changelog: what each was built from, and what it replaced. */
export function Changelog({ builds, onView }: { builds: Build[]; onView: (build: Build) => void }) {
  const entries = changelog(builds);
  return (
    <section className={styles.changelog} aria-label="Changelog">
      <h2 className={styles.title}>Changelog</h2>
      <ol className={styles.list}>
        {entries.map(({ build, change, source, previousVersion }) => (
          <li key={build._id} className={styles.entry}>
            <div className={styles.line}>
              <button type="button" className={styles.version} onClick={() => onView(build)}>
                <Mono>{build.version}</Mono>
              </button>
              <span className={styles.platform}>{build.platform === 'ios' ? 'iOS' : 'Android'}</span>
              <StatusBadge status={build.status} />
              <span className={styles.when}>{formatRelative(build.createdAt)}</span>
            </div>
            <p className={styles.change}>{change ?? 'The build source recorded no commit or build number.'}</p>
            <p className={styles.meta}>
              {source ? <Mono>{source}</Mono> : null}
              {source && previousVersion ? ' · ' : null}
              {previousVersion ? (
                <>
                  replaces <Mono>{previousVersion}</Mono>
                </>
              ) : (
                'first build on this platform'
              )}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
