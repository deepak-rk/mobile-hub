import type { IBuildProvenance } from '../build.model';

/** Every provenance field a provider cannot know, filled in around what it does. */
export function provenanceFrom(fields: Partial<IBuildProvenance>): IBuildProvenance {
  return {
    buildNumber: null,
    branch: null,
    commitSha: null,
    commitTitle: null,
    sourceTimestamp: null,
    sourceUrl: null,
    ...fields,
  };
}
