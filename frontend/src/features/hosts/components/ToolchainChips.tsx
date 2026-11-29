import type { Host } from '../types';
import styles from '../pages/HostsPage.module.css';

/** "adb 1.0.41 · Appium 2.11.2 · uiautomator2 4.2.9 · Xcode 16.1 · iOS 18.1": what the host can drive, by version. */
export function ToolchainChips({ toolchain }: { toolchain: Host['toolchain'] }) {
  if (!toolchain) return null;
  const chips = [
    toolchain.adb ? `adb ${toolchain.adb}` : null,
    toolchain.emulator ? `emulator ${toolchain.emulator}` : null,
    toolchain.appium ? `Appium ${toolchain.appium}` : null,
    ...toolchain.drivers.map((d) => `${d.name}${d.version ? ` ${d.version}` : ''}`),
    toolchain.xcode ? `Xcode ${toolchain.xcode}` : null,
    ...toolchain.iosRuntimes,
  ].filter((c): c is string => c !== null);
  if (chips.length === 0) return null;
  return (
    <div className={styles.platforms} aria-label="Toolchain">
      {chips.map((c) => (
        <span key={c} className={styles.chip}>
          {c}
        </span>
      ))}
    </div>
  );
}
