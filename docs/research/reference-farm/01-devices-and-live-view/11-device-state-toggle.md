# 11 — Reproducible device state toggle

Photos: 191752, 191755, 191757, 191804, 191806 (always OFF).

## Purpose

A per-device switch that, when on, puts the device into a known state before a run ("set reproducible device state for this run"), so results do not depend on whatever the last person left on the phone.

## Anatomy

1. Full-width bordered row card between the connection panel and the tabs.
2. **Switch** at the left — pill track (~44×24px), **grey/light track, white knob on the left** = off.
3. **Title** — bold white, the feature's name (a product-specific label), followed by an inline tinted-green **NEW** badge.
4. **Caption** — small, light: `Set reproducible device state for this run`.
5. No settings link, no summary of *what* state would be applied, no last-applied time.

## States and variants

| State | Look | Source |
|---|---|---|
| Off | knob left, grey track | SEEN (all five photos) |
| On | INFERRED: knob right, coloured track |
| Applying / applied / failed | not seen | INFERRED — no feedback area exists in the row |

Grains:
- "**for this run**" while sitting on a device page with no run in sight — ambiguous scope: next run on this device? every run? the current manual session?
- The toggle does not say which settings it will apply. A user cannot tell what "reproducible" means here.

## Interactions

- Click/keyboard toggles. Inferred to persist per device.

## Data it needs

- Desired state definition (which settings), scope (per device / per project / per run), last applied result with read-back.

## Copy

- Title + one-line purpose. Missing: what will change.

## Our status — Partial (different scope, better defined)

- Per **project** in config: `deviceState { appearance, fontScale, location, settleSeconds }` — `backend/src/config/org-config.schema.ts:170-187` (each setting read back from the phone, Android only).
- Applied before each run: `backend/src/modules/execution/execution.service.ts:3`, `:232` (`applyRunDeviceState`).
- Individual settings can also be set by hand on the viewer for the lock holder (appearance, font scale, location): device job kinds in `backend/src/agent/device-actions.ts:168-192`; UI in `frontend/src/features/devices/components/RemoteControls.tsx:73-125`.
- **No per-device on/off switch** on the viewer, and the run's applied/read-back result is not shown on the device page.
- Accountability page 8 row: "Reproducible device state switch beside the stream — P".

## Research

- Switch semantics: APG Switch pattern (`role="switch"`, `aria-checked`), use only for settings that take effect immediately: https://www.w3.org/WAI/ARIA/apg/patterns/switch/. If the effect is deferred ("for the next run"), a checkbox with explicit wording is more honest.
- Device reset in commercial device clouds is usually a lab policy ("devices are cleaned after every session"), not a per-user toggle. Stated from general knowledge; no source checked in this pass.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: read-only "Run device state" panel on the viewer showing the project state(s) that apply to this device and the last applied result (values read back, when) | M | Needs the last run's applied-state result surfaced — check what `applyRunDeviceState` stores on the run before building |
| 2 | Decide whether a per-device opt-out is needed (e.g. a device kept in dark mode on purpose). If yes: `devices.deviceStateOptOut` + switch, operator role, checked in `applyRunDeviceState` | M | Adds a second source of truth next to config; ask the owner first |
| 3 | Tests: panel shows "not applied yet" vs read-back values | S | — |

Recommendation: do #1, skip the switch unless asked — config already gives a defined, reviewable state.

## Acceptance checks

- The viewer states, in words, which settings a run will apply to this device and from which project config.
- After a run, the viewer shows each applied setting with the value read back from the phone and the time; a setting that could not be read back shows "unknown".
- If a switch is added, it uses `role="switch"`, and its label names the scope ("Apply project device state before runs on this device").
