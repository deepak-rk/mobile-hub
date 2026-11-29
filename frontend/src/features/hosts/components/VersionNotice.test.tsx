import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VersionNotice } from './VersionNotice';

describe('VersionNotice', () => {
  it('names both versions and the fix when the agent is older', () => {
    render(<VersionNotice agent="0.1.0" hub="0.2.0" />);
    expect(screen.getByRole('status')).toHaveTextContent('Agent 0.1.0, hub 0.2.0. Update the agent on this host.');
  });
  it('renders nothing when the versions match or the hub did not say', () => {
    const { container, rerender } = render(<VersionNotice agent="0.2.0" hub="0.2.0" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<VersionNotice agent="0.2.0" hub={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
