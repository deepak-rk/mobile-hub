import { Schema, model, Document } from 'mongoose';

/**
 * Install compatibility info a `BuildProvider` *can* supply — nothing in this
 * repo populates it yet (no provider extracts a min OS version, architecture,
 * or feature-flag requirement from anywhere). Optional and nullable end to
 * end on purpose: better to show nothing than to invent a value no provider
 * actually reported.
 */
export interface IBuildConstraints {
  minOsVersion: string | null;
  architecture: string | null;
  features: string[];
}

/**
 * Provenance info a `BuildProvider` *can* supply about where a build came
 * from. Nullable end to end, same reasoning as `IBuildConstraints`: today only
 * `url-build-provider.ts` can genuinely populate `sourceUrl`/`sourceTimestamp`
 * (from the fetch itself); the CI-metadata fields (build number, branch,
 * commit) have no current source and stay null rather than being guessed at.
 */
export interface IBuildProvenance {
  buildNumber: string | null;
  branch: string | null;
  commitSha: string | null;
  commitTitle: string | null;
  sourceTimestamp: Date | null;
  sourceUrl: string | null;
}

export interface IBuild extends Document {
  project: string;
  platform: 'android' | 'ios';
  /**
   * The project variant this artifact is for, in the project's declared
   * spelling; null for a build every variant runs (the usual case: one
   * build, several brand or market targets chosen at run time).
   */
  variant: string | null;
  version: string;
  artifactUrl: string;
  artifactPath: string | null;
  sizeBytes: number | null;
  /**
   * Bytes written so far while `status === 'downloading'`.
   *
   * Lives on `Build` rather than reviving the specified-but-dead `InstallJob`
   * model: one object per build is simpler than two, and `InstallJob` is
   * already easy to confuse with `InstallRun` (device installs). Meaningless
   * once the build is `ready` — read it only against `sizeBytes` mid-download.
   */
  downloadedBytes: number;
  checksum: string | null;
  checksumAlgorithm: 'sha256';
  status: 'downloading' | 'validating' | 'corrupt' | 'ready' | 'purged';
  integrityValidatedAt: Date | null;
  fetchedAt: Date | null;
  /** Set when the retention GC removes this build's artifact from disk. */
  purgedAt: Date | null;
  /** Null when the provider that fetched this build didn't report any. */
  constraints: IBuildConstraints | null;
  /** Null when the provider that fetched this build didn't report any. */
  provenance: IBuildProvenance | null;
  createdAt: Date;
  updatedAt: Date;
}

const buildSchema = new Schema<IBuild>(
  {
    project: { type: String, required: true, index: true },
    platform: { type: String, enum: ['android', 'ios'], required: true },
    variant: { type: String, default: null },
    version: { type: String, required: true },
    artifactUrl: { type: String, required: true },
    artifactPath: { type: String, default: null },
    sizeBytes: { type: Number, default: null },
    downloadedBytes: { type: Number, default: 0 },
    checksum: { type: String, default: null },
    checksumAlgorithm: { type: String, enum: ['sha256'], default: 'sha256' },
    status: {
      type: String,
      enum: ['downloading', 'validating', 'corrupt', 'ready', 'purged'],
      default: 'downloading',
    },
    integrityValidatedAt: { type: Date, default: null },
    fetchedAt: { type: Date, default: null },
    purgedAt: { type: Date, default: null },
    constraints: {
      type: {
        minOsVersion: { type: String, default: null },
        architecture: { type: String, default: null },
        features: { type: [String], default: [] },
      },
      default: null,
    },
    provenance: {
      type: {
        buildNumber: { type: String, default: null },
        branch: { type: String, default: null },
        commitSha: { type: String, default: null },
        commitTitle: { type: String, default: null },
        sourceTimestamp: { type: Date, default: null },
        sourceUrl: { type: String, default: null },
      },
      default: null,
    },
  },
  { timestamps: true },
);

buildSchema.index({ project: 1, platform: 1, version: 1 });

/**
 * At most one in-flight fetch per (project, platform, version).
 *
 * This is what makes `startBuildFetch`'s upsert genuinely atomic rather than
 * merely usually-atomic: MongoDB only guarantees that concurrent upserts can't
 * both insert when a unique index covers the query fields. Without it two
 * requests arriving in the same tick would each download the whole artifact
 * and leave duplicate rows for one logical build.
 *
 * Partial, so it constrains only rows that are actually being fetched right
 * now. A `corrupt` row must not block a retry, and repeated `ready` rows for a
 * version are a legitimate re-fetch, so neither is covered.
 *
 * Note `validating` is deliberately outside the filter: `partialFilterExpression`
 * is restricted to simple predicates, and covering both states would need `$in`
 * — supported only on newer servers. The unguarded window is the checksum of an
 * already-downloaded local file, so the worst case is one redundant download,
 * never a corrupted artifact.
 */
buildSchema.index(
  { project: 1, platform: 1, variant: 1, version: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'downloading' },
    // Variant joined the key on 2026-12-02: two brands of one version are two
    // artifacts. The old index of the same purpose is dropped at boot
    // (`retireLegacyBuildIndexes`), or it would still refuse the second brand.
    name: 'one_inflight_fetch_per_variant_version',
  },
);

/** Index names this model no longer declares. */
export const LEGACY_BUILD_INDEXES = ['one_inflight_fetch_per_version'];

export const Build = model<IBuild>('Build', buildSchema);
