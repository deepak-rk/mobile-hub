import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProjectVersionTable } from './ProjectVersionTable';
import type { Build } from '../types';

const build = (id: string, version: string) =>
  ({
    _id: id,
    project: 'shop',
    platform: 'android',
    variant: null,
    version,
    artifactUrl: 'https://example.com/a.apk',
    artifactPath: null,
    sizeBytes: 10,
    checksum: null,
    status: 'ready',
    integrityValidatedAt: null,
    fetchedAt: null,
    purgedAt: null,
    constraints: null,
    provenance: null,
  }) as unknown as Build;

describe('ProjectVersionTable devices column', () => {
  it('shows how many devices hold each build now', () => {
    render(<ProjectVersionTable builds={[build('b1', '1.0.0'), build('b2', '2.0.0')]} onView={vi.fn()} installedCounts={{ b2: 2 }} />);
    expect(screen.getByText('on 2 devices')).toBeInTheDocument();
    expect(screen.getByText('none')).toBeInTheDocument();
  });

  it('says nothing it does not know: a dash while the counts are unknown, never 0', () => {
    render(<ProjectVersionTable builds={[build('b1', '1.0.0')]} onView={vi.fn()} />);
    expect(screen.queryByText('none')).toBeNull();
    expect(screen.queryByText(/on \d device/)).toBeNull();
  });
});
