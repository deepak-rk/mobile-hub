# 13 — Installed apps tab

Photos: 191755 (pointer on the tab).

## Purpose

Show which of the lab's apps are on this device and exactly which build of each, before someone claims it for a run.

## Anatomy

1. One row of **three equal chips** filling the panel width (inferred to wrap with more apps).
2. Each chip: 1px border, rounded, dark fill:
   - **App icon** (~24px rounded square, real launcher icon), left.
   - **Short app name**, bold white, after the icon.
   - **Version**, right-aligned, **monospace**, white: `26.12.0 (427)` — version name, then build code in brackets.
3. The three apps carry **different build codes** for the same version name (427, 426, 428) — the bracketed code is what tells builds apart.

## States and variants

| State | Look | Source |
|---|---|---|
| Lab apps installed | chips | SEEN |
| No lab apps | INFERRED empty message |
| Reading failed | INFERRED |
| Loading | INFERRED |
| Version newer/older than latest build | not shown — no "outdated" marker |

Grains:
- Only the **lab's own apps** are listed (three), not every user-installed package — the list is filtered to known apps and labelled with their short names, not package ids.
- No install time and no "outdated" hint, though the Builds module knows the latest build.

## Interactions

None visible (no uninstall, no link to the build).

## Data it needs

- Package list with versionName + versionCode, from the device.
- Mapping package → lab app (project) and icon.
- Latest known build per app (for an "outdated" hint).

## Copy

`<name>` + `<versionName> (<versionCode>)`.

## Our status — Partial

- `frontend/src/features/devices/components/InstalledOnDevice.tsx:16-45` — an on-demand "list packages" device job; shows **package id + `v<versionCode>` only**. Shown for operator/admin on online Android devices (`DeviceViewerPage.tsx:75-84`).
- Agent: `pm list packages -3 --show-versioncode` → `{packageName, versionCode}` only (`backend/src/agent/device-actions.ts:161-166`). **No versionName is collected.**
- **Stale tracker row**: `docs/accountability-2026-11.html` page 8 says "InstalledOnDevice.tsx shows versionName and versionCode from the agent package listing". The code shows versionCode only. Fix the row.
- Separately, the card's installed builds come from our own install history (`GET /api/devices/overview`, `backend/src/modules/devices/device-overview.service.ts:72-90`) — what *we* installed, not what the device reports. The viewer shows what the device reports. Two sources, neither cross-checked.
- Not mapped to projects, no icons, all third-party packages listed.

## Research

- `adb shell dumpsys package <pkg>` prints `versionName=` and `versionCode=` (https://developer.android.com/tools/adb#pm, https://developer.android.com/tools/dumpsys). One `dumpsys package` call per lab app (3–10) is cheap; avoid one per every installed package.
- iOS simulators: `xcrun simctl listapps <udid>` returns `CFBundleShortVersionString` and `CFBundleVersion`; real iOS devices need `ideviceinstaller -l` or `devicectl`.
- Accessibility: chips as a list (`<ul>`), version text not only in a tooltip.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Agent: for packages that match a configured project's package id, also read `versionName` via `dumpsys package` | S | Package ids per project are in `mobilehub.project.yaml`; pass them with the job so the agent stays config-free |
| 2 | Frontend: list lab apps first by project name with `versionName (versionCode)`; others behind "Show all packages" | S | — |
| 3 | Frontend: mark "older than the latest build" when the Builds module knows a newer build for that project/platform | M | Needs a version comparison rule; compare by versionCode when available |
| 4 | Fix the stale accountability row in the same change | S | Repo rule: update all trackers in the same commit |
| 5 | iOS simulator: `simctl listapps` parse | M | Plist-ish output; test fixtures needed |
| 6 | Tests: parse `dumpsys` versionName lines; unknown when absent | S | — |

## Acceptance checks

- For an Android device with a project's app installed, the tab shows the project's name and `versionName (versionCode)` as read from the device.
- When the device cannot be asked, the tab says "Unknown" with the reason, never "no apps".
- A device holding an older build than the newest known one shows an "older build" marker in text.
- The accountability page row matches what the code does.
