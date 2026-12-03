import { BuildProviderName, EffectiveConfig } from '../../../config/org-config.schema';
import { BuildProvider } from '../build-provider';
import { UrlBuildProvider } from './url-build-provider';
import { NexusBuildProvider } from './nexus-build-provider';
import { S3BuildProvider } from './s3-build-provider';
import { WebhookBuildProvider } from './webhook-build-provider';

/** The build source the org config selects, with that source's settings. */
export function getBuildProvider(name: BuildProviderName, settings: Partial<EffectiveConfig['build']> = {}): BuildProvider {
  switch (name) {
    case 'url':
      return new UrlBuildProvider();
    case 'nexus':
      return new NexusBuildProvider(settings.nexus ?? {});
    case 's3':
      return new S3BuildProvider(settings.s3 ?? {});
    case 'webhook':
      return new WebhookBuildProvider(settings.webhook ?? {});
  }
}
