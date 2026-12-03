import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import {
  BuildFetchContext,
  BuildFetchProgress,
  BuildFetchResult,
  BuildListContext,
  BuildListPage,
  BuildListPagination,
  BuildProvider,
} from '../build-provider';
import { downloadToFile } from './http-download';
import { provenanceFrom } from './provenance';

export class UrlBuildProvider implements BuildProvider {
  readonly name = 'url' as const;

  async fetch(ctx: BuildFetchContext, destPath: string, onProgress?: BuildFetchProgress): Promise<BuildFetchResult> {
    if (!ctx.artifactUrl) {
      throw new Error("BuildProvider 'url' requires artifactUrl");
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    // `file://` is accepted alongside real http(s) URLs so a build already
    // sitting on this host's disk (e.g. fetched by a sibling automation repo)
    // can be registered as a real Build for local verification, without a
    // dedicated local-file provider. Node's own `fetch` doesn't support this
    // scheme, so it's handled separately via a plain copy.
    if (ctx.artifactUrl.startsWith('file://')) {
      const sourcePath = fileURLToPath(ctx.artifactUrl);
      // A local copy has no meaningful transfer curve to report; it either
      // completes or throws.
      await fs.promises.copyFile(sourcePath, destPath);
      const stat = fs.statSync(destPath);
      onProgress?.(stat.size, stat.size);
      return {
        sourceUrl: ctx.artifactUrl,
        sizeBytes: stat.size,
        // The copy's own mtime is just "when we fetched it", not a real
        // source timestamp — the source file's own mtime is what's genuine.
        provenance: provenanceFrom({ sourceUrl: ctx.artifactUrl, sourceTimestamp: fs.statSync(sourcePath).mtime }),
      };
    }

    const { sizeBytes, sourceTimestamp } = await downloadToFile(ctx.artifactUrl, {}, destPath, onProgress);
    return {
      sourceUrl: ctx.artifactUrl,
      sizeBytes,
      provenance: provenanceFrom({ sourceUrl: ctx.artifactUrl, sourceTimestamp }),
    };
  }

  /**
   * A direct URL is supplied per-fetch, not discovered — there is no registry
   * behind it to browse. Rejecting (rather than returning an empty page) is
   * the honest signal: "zero builds available" and "this provider can't list
   * at all" are different facts, and only the second is true here.
   */
  listBuilds(_ctx: BuildListContext, _pagination?: BuildListPagination): Promise<BuildListPage> {
    return Promise.reject(
      new Error("BuildProvider 'url' does not support listing — it fetches one artifactUrl at a time"),
    );
  }
}
