import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FetchBuildPanel } from './FetchBuildPanel';
import type { Build } from '../types';

const get = vi.fn();
const post = vi.fn();
vi.mock('@/services/api', () => ({
  api: { get: (url: string, config?: unknown) => get(url, config), post: (url: string, body?: unknown) => post(url, body) },
}));

const projects = [
  { id: 'shop', displayName: 'Shop', declared: true, platforms: ['android' as const], variants: [] },
];
const existing = [{ _id: 'b1', project: 'shop', platform: 'android', version: '1.0.0', variant: null, status: 'ready' }] as unknown as Build[];

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  get.mockReset();
  post.mockReset();
});

describe('FetchBuildPanel', () => {
  it('lists what a browsable source holds, marks what is already here, and fetches the rest', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/builds/source') return { data: { provider: 'nexus', canList: true } };
      return { data: { items: [{ version: '1.0.0' }, { version: '1.1.0', provenance: { buildNumber: '42' } }], nextCursor: null } };
    });
    post.mockResolvedValue({ data: { _id: 'b2' } });
    wrap(<FetchBuildPanel projects={projects} builds={existing} />);

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'App' }), 'shop');
    expect(await screen.findByText('#42')).toBeInTheDocument();
    expect(screen.getByText('fetched')).toBeInTheDocument(); // 1.0.0 is already here
    expect(screen.queryByRole('button', { name: 'Fetch 1.0.0' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Fetch 1.1.0' }));
    expect(post).toHaveBeenCalledWith('/builds', { project: 'shop', platform: 'android', version: '1.1.0', async: true });
    expect(get).toHaveBeenCalledWith('/builds/available', { params: { project: 'shop', platform: 'android', limit: 50 } });
  });

  it('takes a version and a URL when the source is a plain URL', async () => {
    get.mockResolvedValue({ data: { provider: 'url', canList: false } });
    post.mockResolvedValue({ data: { _id: 'b3' } });
    wrap(<FetchBuildPanel projects={projects} builds={[]} />);

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'App' }), 'shop');
    const fetchButton = screen.getByRole('button', { name: 'Fetch' });
    expect(fetchButton).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Version'), '2.0.0');
    await userEvent.type(screen.getByLabelText('Artifact URL'), 'https://example.com/shop.apk');
    await userEvent.click(fetchButton);
    expect(post).toHaveBeenCalledWith('/builds', { project: 'shop', platform: 'android', version: '2.0.0', artifactUrl: 'https://example.com/shop.apk', async: true });
  });

  it("shows the source's own error", async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/builds/source') return { data: { provider: 's3', canList: true } };
      throw { code: 'BUILD_SOURCE_LIST_FAILED', message: 'S3 answered 403 Forbidden listing bucket' };
    });
    wrap(<FetchBuildPanel projects={projects} builds={[]} />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'App' }), 'shop');
    expect(await screen.findByRole('alert')).toHaveTextContent('S3 answered 403 Forbidden listing bucket');
  });
});
