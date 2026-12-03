# 07 — Install-on-device picker

Photos: 20261203_191909 (top of list), 20261203_191912 (rows 1–10), 20261203_191914 (rows 10–19).

## Purpose
Choose farm devices and install this build on them, in one batch, while showing per device what will happen (where the artifact comes from) before the user commits.

## Anatomy
Lower part of the Download & install panel, separated by a full-width hairline.
1. **Header row**: "Install on device" (bold white) followed inline by "Pick devices from the farm to install this build." (regular, grey). Right side: "0 selected" (white, slightly italic/medium) and an **"Install" button** — filled blue but **paler/desaturated at 0 selected** (disabled look).
2. **List container**: bordered box, rounded; rows separated by hairlines; tall rows.
3. **Select-all row**: checkbox + "Select all (15 of 19)" bold.
4. **Device rows** — two distinct row types:
   - **Type A — hub-local devices (4 rows)**: checkbox · device name (bold white) · "emulator" kind pill (small, slate fill, grey text, lowercase) · **"Not downloaded"** pill (**amber/orange fill or thick amber outline, dark/amber text**, letter-spaced) · right-aligned small blue filled button **"↓ Download + Install"**.
   - **Type B — agent devices (15 rows)**: checkbox · device name · "emulator" pill · **"Agent · <host>"** pill (slate fill, white text, middle dot) · **"Will download on agent"** pill (**yellow fill, dark text**) · no row button.
   - Some device names carry a host suffix chosen by people ("<model> - <host>"), so names alone are not unique across hosts.
5. All 19 rows are emulators; no physical devices, no offline/busy markers visible. Rows are grouped by host (all of one host together), but there are no group headers.

**Key finding:** "15 of 19" equals exactly the 15 agent-hosted rows. The 4 hub-local rows marked "Not downloaded" are **excluded from Select all** and must be installed one by one with their own "Download + Install" button. Prior notes read "15 of 19" as "only compatible devices"; the photos support "only devices that can be batch-installed (agent devices)". INFERRED from counts; the photo does not say why.

## States and variants
- 0 selected, Install disabled-looking — SEEN (191909, 191912).
- Row: hub-local + not downloaded — SEEN; agent + will download on agent — SEEN.
- INFERRED other per-device states: "Cached on agent" (agent already holds the build — would pair with 05's cache list), "Downloaded" (hub-local holds it), "Installed" (already on this version), "Incompatible" (wrong platform / OS too old), "Busy" (in a run/locked), "Offline".
- In-progress / done / failed install per row — not visible.
- Some selected — not visible; INFERRED count updates and Install enables.

## Interactions
- Checkboxes per row; Select all toggles the 15 eligible rows.
- Install starts a batch install for selected rows.
- "↓ Download + Install" per hub-local row starts download then install for that one device.
- Page scrolls long (19 rows, full width); no search or host filter in the picker.

## Data it needs
- Devices for the build's platform with `machineId`, `udid`, name, kind (emulator/physical), host name, status: ours — `useDevices({ platform })` (`frontend/src/features/device-installs/components/InstallDialog.tsx:43`), keyed by `machineId`+`udid` (l.34).
- Per-device artifact state = combination of (host cache contains build? — **Missing**, see 05), (device has this build installed? — Present: `useInstalledDevices`, `InstallDialog.tsx:47`; backend `GET /device-installs/builds/:buildId/devices`, `install-runs.routes.ts:52`).
- Compatibility: platform check Present server-side (`IncompatibleDeviceError`, `backend/src/modules/device-installs/install-runs.service.ts:53`, `:117`); `constraints.minOsVersion` exists on the model but nothing populates or checks it (`build.model.ts:3-14`).
- Busy/locked device: install-lock exists (`install-lock.test.ts`), and the dialog shows backend refusals (`InstallDialog.tsx:165-170`), but it does not pre-mark busy devices.

## Copy
- Header: "Install on device" + one-sentence hint.
- Counter: "<n> selected"; Select all names its scope: "Select all (<eligible> of <total>)".
- Per-row source state: "Not downloaded", "Will download on agent". Suggested additions: "Cached on <host>", "Already on this build", "Busy — in a run", "Offline", "Needs Android 12+".
- Button text can carry the count: "Install on 3 devices" (ours already does: `InstallDialog.tsx:104-105`).

## Our status — Partial
`frontend/src/features/device-installs/components/InstallDialog.tsx`: modal opened from the build dialog; lists platform-matching devices with checkbox, name, "installed" tag (reinstall allowed, l.184-186) and status badge; offline devices disabled (l.178-181); Install button disabled at 0 and labelled with the count (l.104-105); live per-target progress after start (download → transfer → install → permissions, l.110-135) via `useInstallRunStream`. Missing: select all, eligible-of-total count, host pill, per-device artifact-source state ("will download on agent" / "cached"), busy pre-marking, grouping by host. Ours is ahead on post-start progress and on refusing offline devices.

There is no hub-local device class in our architecture (every device is behind an agent keyed by `machineId`), so the reference's two row types collapse into one for us; the "Not downloaded vs will download on agent" distinction becomes "cached on host vs will download to host".

## Research
- Checkbox list with select-all: use a native checkbox with `indeterminate` when some are selected (HTML `indeterminate` property, https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input/checkbox#indeterminate_state_checkboxes); APG checkbox (mixed) pattern (https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/examples/checkbox-mixed/).
- Disabled rows must say why (text, not just greyed): WCAG 1.4.1, and disabled controls are skipped by Tab — keep the reason readable as plain text.
- The paler "disabled" Install in the reference is low-contrast; disabled controls are exempt from contrast rules, but the "0 selected" text carries the explanation — keep it.
- Group by host with a sticky group header ("Host A · 6 devices · cached") — mirrors how device clouds group by location; reduces repeated "Agent · x" pills.
- "Selected" counter changes should be announced (live region) — WCAG 4.1.3.

## Realistic build plan
1. **FE — select all with eligible count** (S): eligible = online, platform-match, not busy; tri-state checkbox; "Select all (e of t)".
2. **FE — per-device reason text** (S): offline / busy / incompatible as text next to the disabled checkbox. Busy needs device lock state — check `devices` API already exposes it (the device page shows locks).
3. **FE — host grouping + host pill** (S): group rows by `machineId`, header shows host name and its cache state for this build. Dep: 05 task 1–2 for cache state; until then say "Cache state unknown".
4. **FE — per-device source state** (S): "Cached on host" / "Will download to host" / "Already on this build". Dep: 05.
5. **BE — minOsVersion check** (M): only once a provider fills `constraints.minOsVersion` (APK `minSdkVersion` parse at validation); refuse with `INCOMPATIBLE_DEVICE` and pre-mark in UI. Ask before a manifest-parser dependency.
6. **FE — move picker into the build page** (S, dep: 04): inline section instead of a modal-on-modal.
7. **Tests**: select-all excludes offline/busy; indeterminate state; reason text rendered; batch install request contains `{machineId, udid}` pairs only for eligible rows.

Risk: device names are not unique across hosts (seen in the reference); always display host alongside name and key by `machineId`+`udid` (we already do).

## Acceptance checks
- "Select all (e of t)" selects exactly the eligible devices; ineligible rows show a text reason.
- The select-all checkbox shows mixed state when some, not all, eligible rows are selected.
- Each row says where the artifact will come from (cached on host / will download to host) or "Unknown" when the host has not reported.
- Install is disabled at 0 selected and its label states the count otherwise.
- Two devices with the same name on different hosts are distinguishable in the list.
