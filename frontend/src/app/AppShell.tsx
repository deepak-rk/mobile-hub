import { useCallback, useState } from 'react';
import { Tour } from '@/features/tour/Tour';
import { tourSeen } from '@/features/tour/seen';
import { TOURS } from '@/features/tour/tours';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { FleetHealth } from '@/features/hosts/components/FleetHealth';
import { ActivityBell } from '@/features/activity/components/ActivityBell';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Button, useTheme } from 'react-design-kit';
import { icons, iconSize } from '@/lib/icons';
import { useAuth } from '@/features/auth/useAuth';
import { useFeatures, type Feature } from '@/features/config/api/features.api';
import { FeatureOverrideBanner } from '@/features/config/components/FeatureOverrideBanner';
import styles from './AppShell.module.css';

// `feature` names the org toggle (features.* in org config) a module sits
// behind; items without one are core and always shown.
const navItems: {
  to: string;
  label: string;
  icon: (typeof icons)[keyof typeof icons];
  feature?: Feature;
}[] = [
  { to: '/devices', label: 'Devices', icon: icons.device },
  { to: '/builds', label: 'Builds', icon: icons.build, feature: 'builds' },
  { to: '/execution', label: 'Execution', icon: icons.execution, feature: 'execution' },
  { to: '/analytics', label: 'Analytics', icon: icons.analytics, feature: 'analytics' },
  { to: '/hosts', label: 'Hosts', icon: icons.host },
];

// Every other nav item is a public read gated only on its actions — this one
// is different because the backend gates the *read itself* (GET
// /api/agent-credentials is admin-only, unlike /devices or /hosts), so
// showing the link to anyone else would just point at a page that can never
// load anything for them.
const adminNavItems = [{ to: '/agent-credentials', label: 'Agent tokens', icon: icons.credential }];

function UserMenu() {
  const { user, isLoading, logout } = useAuth();
  const location = useLocation();

  if (isLoading) return <span className={styles.userSkeleton} aria-hidden="true" />;

  if (!user) {
    return (
      <Link to="/login" state={{ from: location.pathname }}>
        <Button size="sm" variant="secondary">
          Sign in
        </Button>
      </Link>
    );
  }

  return (
    <div className={styles.user}>
      <span className={styles.userInfo}>
        <span className={styles.userName}>{user.name}</span>
        <span className={styles.userRole}>{user.role}</span>
      </span>
      <Button size="sm" variant="ghost" onClick={logout}>
        Sign out
      </Button>
    </div>
  );
}

export function AppShell() {
  // The storage key is passed explicitly rather than taking the kit's generic
  // default: `mh_theme` is what mobile-hub has always written, so anyone with
  // a saved preference keeps it.
  const { theme, toggle } = useTheme({ storageKey: 'mh_theme', defaultTheme: 'dark' });
  const ThemeIcon = theme === 'dark' ? icons.themeLight : icons.themeDark;
  const { can } = useAuth();
  // Offered once, on a first visit; [ tour ] in the header replays it.
  const [tourOpen, setTourOpen] = useState(() => !tourSeen(TOURS[0].id));
  const closeTour = useCallback(() => setTourOpen(false), []);
  const { data: features } = useFeatures();
  // Hidden only once the server has said a module is off: while the toggles
  // are loading or the request failed every item stays, because unknown is
  // not disabled (see useFeatureDisabled).
  const enabledNavItems = navItems.filter(
    ({ feature }) => !feature || features?.[feature] !== false,
  );
  const visibleNavItems = can('admin') ? [...enabledNavItems, ...adminNavItems] : enabledNavItems;

  return (
    <div className={styles.shell}>
      <div className={styles.frame}>
        <header className={styles.header}>
          {/* Row 1: identity, the fleet bar (hosts and stale count), and the
              per-user controls. */}
          <div className={styles.bar}>
            <NavLink to="/" className={styles.logo} aria-label="Mobile Hub home">
              <BrandLogo />
            </NavLink>
            <div className={styles.fleet} data-tour="fleet">
              <FleetHealth />
            </div>
            <div className={styles.right}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setTourOpen(true)}
                title="A one-minute tour of the hub"
              >
                tour
              </Button>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={toggle}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                <ThemeIcon size={iconSize.control} aria-hidden="true" />
              </Button>
              <span data-tour="activity">
                <ActivityBell />
              </span>
              <UserMenu />
            </div>
          </div>

          {/* Row 2: the destinations, as command-style tabs. */}
          <nav className={styles.nav} aria-label="Main">
            {visibleNavItems.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </header>

        <FeatureOverrideBanner />
        <main className={styles.main}>
          <Outlet />
        </main>
        {tourOpen ? <Tour tour={TOURS[0]} onClose={closeTour} /> : null}
      </div>
    </div>
  );
}
