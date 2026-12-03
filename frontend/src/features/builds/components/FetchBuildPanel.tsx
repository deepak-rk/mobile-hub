import { useState, type FormEvent } from 'react';
import { Button, Card, CardBody } from 'react-design-kit';
import { formatRelative } from 'ts-format-utils';
import type { ApiError } from '@/services/api';
import type { ProjectOption } from '@/features/execution/api/execution.api';
import { useAvailableBuilds, useBuildSource, useFetchBuild } from '../api/builds.api';
import type { Build } from '../types';
import styles from './FetchBuildPanel.module.css';

type Platform = 'android' | 'ios';

/**
 * Brings a build in from the configured source. A source that can be
 * browsed (Nexus, S3, webhook) lists its versions with a Fetch button each;
 * the plain URL source takes a version and a URL. Fetches run in the
 * background; the catalog below follows their progress.
 */
export function FetchBuildPanel({ projects, builds }: { projects: ProjectOption[]; builds: Build[] }) {
  const { data: source } = useBuildSource();
  const fetchBuild = useFetchBuild();
  const [project, setProject] = useState('');
  const [platform, setPlatform] = useState<Platform>('android');
  const [variant, setVariant] = useState('');
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [version, setVersion] = useState('');
  const [url, setUrl] = useState('');

  const selected = projects.find((p) => p.id === project);
  const platforms: Platform[] = selected && selected.platforms.length > 0 ? selected.platforms : ['android', 'ios'];
  const effectivePlatform = platforms.includes(platform) ? platform : platforms[0];
  const variants = selected?.variants ?? [];
  const cursor = cursors[cursors.length - 1];
  const available = useAvailableBuilds(project, effectivePlatform, cursor, Boolean(source?.canList));
  const apiError = (fetchBuild.error as ApiError | null) ?? (available.error as ApiError | null);

  const have = new Set(
    builds
      .filter((b) => b.project === project && b.platform === effectivePlatform && b.status !== 'purged' && b.status !== 'corrupt')
      .map((b) => `${b.version}|${b.variant ?? ''}`),
  );
  const fetched = (v: string) => have.has(`${v}|${variant}`) || have.has(`${v}|`);

  const start = (v: string, artifactUrl?: string) =>
    fetchBuild.mutate({
      project,
      platform: effectivePlatform,
      version: v,
      ...(variant ? { variant } : {}),
      ...(artifactUrl ? { artifactUrl } : {}),
    });

  function onUrlSubmit(e: FormEvent) {
    e.preventDefault();
    if (!version.trim() || !url.trim()) return;
    start(version.trim(), url.trim());
  }

  if (!source) return null;

  return (
    <Card>
      <CardBody>
        <div className={styles.head}>
          <span className={styles.title}>Fetch a build</span>
          <span className={styles.source}>source: {source.provider}</span>
        </div>
        <div className={styles.row}>
          <label className={styles.field}>
            <span className={styles.label}>App</span>
            <select
              className={styles.select}
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                setVariant('');
                setCursors([null]);
              }}
            >
              <option value="">Select an app…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Platform</span>
            <select
              className={styles.select}
              value={effectivePlatform}
              onChange={(e) => {
                setPlatform(e.target.value as Platform);
                setCursors([null]);
              }}
            >
              {platforms.map((p) => (
                <option key={p} value={p}>
                  {p === 'ios' ? 'iOS' : 'Android'}
                </option>
              ))}
            </select>
          </label>
          {variants.length > 0 ? (
            <label className={styles.field}>
              <span className={styles.label}>Variant</span>
              <select className={styles.select} value={variant} onChange={(e) => setVariant(e.target.value)}>
                <option value="">Every variant</option>
                {variants.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {apiError ? (
          <p className={styles.error} role="alert">
            {apiError.message ?? 'The build source did not answer.'}
          </p>
        ) : null}

        {!project ? null : source.canList ? (
          <>
            {available.isPending ? <p className={styles.muted}>Asking the source…</p> : null}
            {available.data && available.data.items.length === 0 ? (
              <p className={styles.muted}>The source holds no {effectivePlatform === 'ios' ? 'iOS' : 'Android'} builds of this app on this page.</p>
            ) : null}
            {available.data && available.data.items.length > 0 ? (
              <ul className={styles.list} aria-label="Builds at the source">
                {available.data.items.map((item) => (
                  <li key={item.version} className={styles.item}>
                    <span className={styles.version}>{item.version}</span>
                    <span className={styles.muted}>
                      {item.provenance?.buildNumber ? `#${item.provenance.buildNumber} ` : ''}
                      {item.provenance?.branch ? `${item.provenance.branch} ` : ''}
                      {item.provenance?.sourceTimestamp ? formatRelative(item.provenance.sourceTimestamp) : ''}
                    </span>
                    {fetched(item.version) ? (
                      <span className={styles.muted}>fetched</span>
                    ) : (
                      <Button size="sm" variant="secondary" disabled={fetchBuild.isPending} onClick={() => start(item.version)}>
                        Fetch {item.version}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className={styles.row}>
              {cursors.length > 1 ? (
                <Button size="sm" variant="ghost" onClick={() => setCursors(cursors.slice(0, -1))}>
                  Previous
                </Button>
              ) : null}
              {available.data?.nextCursor ? (
                <Button size="sm" variant="ghost" onClick={() => setCursors([...cursors, available.data?.nextCursor ?? null])}>
                  More
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <form className={styles.row} onSubmit={onUrlSubmit}>
            <label className={styles.field}>
              <span className={styles.label}>Version</span>
              <input className={styles.input} value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.4.0" />
            </label>
            <label className={`${styles.field} ${styles.grow}`}>
              <span className={styles.label}>Artifact URL</span>
              <input className={styles.input} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/app.apk" inputMode="url" />
            </label>
            <Button size="sm" type="submit" variant="primary" disabled={!version.trim() || !url.trim() || fetchBuild.isPending}>
              Fetch
            </Button>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
