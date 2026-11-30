import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AnalyticsExport } from './AnalyticsExport';

describe('AnalyticsExport', () => {
  it('links every table with the current filters; only trends takes the window', () => {
    render(<AnalyticsExport project="shop" platform="android" window="weekly" />);
    const trends = new URL(screen.getByRole('link', { name: 'trends' }).getAttribute('href') ?? '', 'http://x');
    expect(trends.pathname).toBe('/api/analytics/export.csv');
    expect(Object.fromEntries(trends.searchParams)).toEqual({ report: 'trends', platform: 'android', project: 'shop', window: 'weekly' });
    const tests = new URL(screen.getByRole('link', { name: 'flaky tests' }).getAttribute('href') ?? '', 'http://x');
    expect(Object.fromEntries(tests.searchParams)).toEqual({ report: 'tests', platform: 'android', project: 'shop' });
  });
});
