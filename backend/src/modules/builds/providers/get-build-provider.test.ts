import { describe, it, expect } from 'vitest';
import { getBuildProvider } from './get-build-provider';
import { UrlBuildProvider } from './url-build-provider';
import { NexusBuildProvider } from './nexus-build-provider';
import { S3BuildProvider } from './s3-build-provider';
import { WebhookBuildProvider } from './webhook-build-provider';

describe('getBuildProvider', () => {
  it('returns the provider the config names', () => {
    expect(getBuildProvider('url')).toBeInstanceOf(UrlBuildProvider);
    expect(getBuildProvider('nexus')).toBeInstanceOf(NexusBuildProvider);
    expect(getBuildProvider('s3')).toBeInstanceOf(S3BuildProvider);
    expect(getBuildProvider('webhook')).toBeInstanceOf(WebhookBuildProvider);
  });

  it.each([
    ['nexus', /build\.nexus\.baseUrl and build\.nexus\.repository/],
    ['s3', /build\.s3\.bucket and build\.s3\.region/],
    ['webhook', /build\.webhook\.endpoint/],
  ] as const)('an unconfigured %s source says which setting is missing', async (name, message) => {
    const provider = getBuildProvider(name);
    await expect(provider.fetch({ project: 'p', platform: 'android', version: '1' }, '/tmp/x')).rejects.toThrow(message);
    await expect(provider.listBuilds({ project: 'p', platform: 'android' })).rejects.toThrow(message);
  });

  it("listBuilds for 'url' rejects: a direct URL has nothing to browse", async () => {
    await expect(getBuildProvider('url').listBuilds({ project: 'p', platform: 'android' })).rejects.toThrow(/does not support listing/i);
  });
});
