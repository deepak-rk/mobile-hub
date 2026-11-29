import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { ActivityPage } from '@/features/activity/pages/ActivityPage';
import { AppShell } from './AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { DevicesPage } from '@/features/devices/pages/DevicesPage';
import { BuildsPage } from '@/features/builds/pages/BuildsPage';
import { RunListPage } from '@/features/execution/pages/RunListPage';
import { TriggerRunPage } from '@/features/execution/pages/TriggerRunPage';
import { HostsPage } from '@/features/hosts/pages/HostsPage';
import { AgentCredentialsPage } from '@/features/agent-credentials/pages/AgentCredentialsPage';
import { FeatureGate } from '@/features/config/components/FeatureGate';

// Code-split: the stream viewers, run detail and the charts are the heavy
// pages, loaded when first opened rather than with the shell.
const DeviceViewerPage = lazy(() => import('@/features/devices/pages/DeviceViewerPage').then((m) => ({ default: m.DeviceViewerPage })));
const MultiDeviceViewPage = lazy(() => import('@/features/devices/pages/MultiDeviceViewPage').then((m) => ({ default: m.MultiDeviceViewPage })));
const RunDetailPage = lazy(() => import('@/features/execution/pages/RunDetailPage').then((m) => ({ default: m.RunDetailPage })));
const AnalyticsPage = lazy(() => import('@/features/analytics/pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div aria-busy="true" />}>{children}</Suspense>;
}

// Reads are public (the backend leaves list routes unauthenticated), so the
// app shell is reachable signed-out and only *actions* are gated. Signing in
// unlocks them in place rather than gating the whole product behind a wall.
// Modules an org can switch off (features.* in org config) sit behind
// FeatureGate, so a direct visit says "disabled" rather than erroring.
const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/devices" replace /> },
      { path: 'devices', element: <DevicesPage /> },
      {
        path: 'devices/multi-view',
        element: (
          <FeatureGate feature="streaming">
            <Lazy><MultiDeviceViewPage /></Lazy>
          </FeatureGate>
        ),
      },
      { path: 'devices/:udid', element: <Lazy><DeviceViewerPage /></Lazy> },
      {
        path: 'builds',
        element: (
          <FeatureGate feature="builds">
            <BuildsPage />
          </FeatureGate>
        ),
      },
      {
        path: 'execution',
        element: (
          <FeatureGate feature="execution">
            <RunListPage />
          </FeatureGate>
        ),
      },
      {
        path: 'execution/new',
        element: (
          <FeatureGate feature="execution">
            <TriggerRunPage />
          </FeatureGate>
        ),
      },
      // Schedules is a sub-tab of Execution now; the old URL still lands there.
      { path: 'schedules', element: <Navigate to="/execution?tab=schedules" replace /> },
      {
        path: 'execution/:runId',
        element: (
          <FeatureGate feature="execution">
            <Lazy><RunDetailPage /></Lazy>
          </FeatureGate>
        ),
      },
      {
        path: 'analytics',
        element: (
          <FeatureGate feature="analytics">
            <Lazy><AnalyticsPage /></Lazy>
          </FeatureGate>
        ),
      },
      { path: 'hosts', element: <HostsPage /> },
      { path: 'activity', element: <ActivityPage /> },
      { path: 'agent-credentials', element: <AgentCredentialsPage /> },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
