# 14 — App setup rows (status + Configuration + Retry)

Photos: 191757 (collapsed, pointer on the tab), 191804 / 191806 (first row expanded, two collapsed below).

## Purpose

Per lab app on this device: did the post-install setup (environment, flags, permissions) succeed, why not, and a one-click retry — with the app's configuration one click away.

## Anatomy (one row per app)

1. Row: 1px border, rounded, dark fill, ~56px tall; rows stacked with ~8px gap inside the tab panel.
2. **App icon** (~22px), **short app name** bold white.
3. **Status text** — inline, starting at ~25 % of the row width: `Setup failed — badging parse failed` in **red**, regular weight, no icon, no pill. Format: outcome — reason (em dash).
4. **Configuration button** (right) — outline, list/sliders icon + `Configuration` + chevron `⌄`.
   - Expanded variant (191804): the button grows into a **summary**: `Configuration · UAT · 3 flags on · 14 perms ⌃` — environment, count of flags on, count of granted permissions; chevron flips up.
5. **Retry setup** (far right) — outline, circular-arrow icon + `Retry setup`.
6. Expanded row: the row's border stays; the editor (15, 16) opens **inside** the same bordered row below the header line.

## States and variants

| State | Look | Source |
|---|---|---|
| Setup failed | red inline text | SEEN 191757 (all three apps) |
| Expanded | summary in the button, chevron up | SEEN 191804, 191806 |
| Collapsed | `Configuration ⌄` | SEEN |
| Setup succeeded | INFERRED green/neutral text |
| Setup running | INFERRED (Retry probably disabled with progress) |
| Never set up | INFERRED |

Grains:
- **Every app failed with the same reason**, which points at one shared cause (the step that reads the app package's manifest), not three app problems. The UI does not group or say "same failure on all apps".
- The failure is **only visible inside this tab**; the device card and header say Online/Available (see 05).
- No timestamp on the failure (when did setup last run?).
- The collapsed button doesn't show the summary; only the expanded one does — so the summary is hidden exactly when you'd want to scan it across apps.
- "badging parse failed" is a raw internal reason (from reading the package's badging output) shown verbatim to the user — honest, but not actionable.

## Interactions

- Configuration toggles the inline editor (one row expanded at a time? unknown — only one seen expanded).
- Retry setup re-runs setup for that app on this device; feedback not seen.

## Data it needs

- Per `{machineId, udid, project}`: last setup attempt — status, step that failed, reason, time; current env/flags/perms summary (read back).

## Copy

`Setup failed — <reason>`; `Configuration · <env> · N flags on · M perms`; `Retry setup`.

## Our status — Partial / mostly Missing

- Installs are tracked per target with status `queued → downloading → transferring → installing → granting-permissions → done | error` and an `error` string: `backend/src/modules/device-installs/install-run.model.ts:28-84`. Permission granting at install is an org toggle `devices.grantPermissionsOnInstall` (`backend/src/config/org-config.schema.ts:78`), read back via dumpsys (`backend/src/agent/installer.ts:253-290`).
- **No per-device, per-app setup state** that outlives the install run, **no Retry setup**, no setup panel on the viewer. Accountability page 8: "App setup status per installed app … — P".
- Our agent deliberately avoids `aapt` (not guaranteed present, `installer.ts:136`, `:261`) and identifies the package by diffing package lists — i.e. we have already designed around the exact failure the reference shows.

## Research

- Error message guidance: say what happened, why, and what to do (NN/g error message guidelines: https://www.nngroup.com/articles/error-message-guidelines/). "badging parse failed" gives the what, not the what-to-do.
- Accessibility: red text must carry a word ("Setup failed") — it does; add an icon for colour-blind scanning; Retry result announced via `role="status"`; Configuration button uses `aria-expanded` + `aria-controls`.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Backend: `deviceAppSetup` record per `{machineId, udid, project, platform}` — `status`, `failedStep`, `error`, `at`, `installRunId` — written at the end of each install target | M | Derivable from install runs, but a small collection makes "current state" one query; keep install runs as the history |
| 2 | Backend: `POST /api/devices/:udid/apps/:project/setup/retry` → re-runs only the post-install steps (permissions now; env/flags if ever built) as a device job | M | Must take the install lock and refuse while a run holds the device; operator role |
| 3 | Frontend: "App setup" tab — one row per project app: name, status text + icon, when, Retry | M | Group identical failures: "3 apps: <same reason>" |
| 4 | Frontend: warning on the device card when any app's setup failed (ties to 05 ticket 7) | S | — |
| 5 | Error copy map: internal reason → plain sentence + next step; raw reason in a details disclosure | S | — |
| 6 | Tests: record written on install success/error; retry refused while locked | M | Mongo-backed tests |

Dependency: 15 and 16 live inside these rows.

## Acceptance checks

- After an install whose permission step fails, the device's App setup tab shows that app as "Setup failed", the failing step, a plain-language reason and the time.
- Retry setup on that row re-runs only the post-install steps, shows progress, and updates the row with the new result; it is refused with a message while a run holds the device.
- When several apps fail with the same reason, the tab says so once.
- The device card shows "N apps failed setup" while any failure is current.
