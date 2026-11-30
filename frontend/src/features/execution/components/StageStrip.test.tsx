import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { StageStrip } from './StageStrip';
import type { RunStage } from '../types';

const stage = (
  name: RunStage['name'],
  status: RunStage['status'],
  startedAt: string | null,
  endedAt: string | null,
): RunStage => ({
  name,
  status,
  startedAt,
  endedAt,
  error: null,
});

describe('StageStrip', () => {
  it('shows one segment per stage, each with its own duration or state', () => {
    render(
      <StageStrip
        stages={[
          stage('pulling', 'done', '2026-11-30T10:00:00Z', '2026-11-30T10:00:04Z'),
          stage('restoring_cache', 'skipped', null, null),
          stage('installing', 'done', '2026-11-30T10:00:04Z', '2026-11-30T10:01:04Z'),
          stage('app_preflight', 'done', '2026-11-30T10:01:04Z', '2026-11-30T10:01:06Z'),
          stage('execute', 'running', '2026-11-30T10:01:06Z', null),
          stage('collecting', 'pending', null, null),
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Stages' })).getAllByRole('listitem');
    expect(items).toHaveLength(6);
    expect(items[0]).toHaveTextContent(/^Pull 4.0s$/);
    expect(items[1]).toHaveTextContent('Cache skipped');
    expect(items[5]).toHaveTextContent('Collect pending');
    expect(items[4]).toHaveAttribute('title', 'Execute suite: running');
  });

  it('renders nothing for a run with no stages yet', () => {
    const { container } = render(<StageStrip stages={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
