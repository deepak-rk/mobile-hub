# 16 — Permissions editor (per app, per device)

Photos: 191806 (Permissions sub-tab open, list scrolled inside the panel).

## Purpose

See every runtime permission of an app on this device as it stands now, and grant or revoke just the ones you pick — so a test that needs, say, location denied can be set up without reinstalling.

## Anatomy

1. Same sub-tabs as 15, `Permissions` active (blue underline); same **amber lock pill** `Locked · click to edit` at right.
2. Same legend line: `Colored = set on the device now · refresh`.
3. **Permission grid** — two columns; each row: permission name in **human words, title case** ("Access Fine Location", "Read Phone State", "Read Media Visual User Selected" …) + a segmented **`Grant | Revoke`** control.
   - Granted now: `Grant` segment **filled green**.
   - Not granted: **both segments outline** (no red anywhere).
4. The list is a **scroll area inside the card** (rows cut off at the bottom edge: the last visible row is half hidden) — no fade or "more" hint.
5. Seen permissions include fine/coarse/background location, camera, record audio, read/write contacts, get accounts, read phone state/numbers, call phone, read/write call log, read media audio/images/video/visual-user-selected, access media location (≈20 visible).
6. Footer: small blue `Apply changes` + `Only the permissions you pick are changed.`

## States and variants

| State | Look | Source |
|---|---|---|
| Granted | green Grant | SEEN (≈12 visible; summary says 14 — rest below the fold) |
| Not granted | both outline | SEEN |
| Unknown / not read | indistinguishable from not granted | SEEN by absence |
| Locked | amber pill; controls look enabled | SEEN |
| Picked, not applied | INFERRED |
| Applying / result | INFERRED |

Grains:
- Same "not granted = unknown" ambiguity as flags.
- The inner scroll hides 14 → only ~12 green visible; nothing says more rows exist.
- Names are humanised from Android constants (`ACCESS_FINE_LOCATION` → "Access Fine Location") — readable, but the exact constant is not shown, which a test author may need.
- No "grant all" / "revoke all" / "reset to install defaults".
- "One-time" / "only while using" (Android 11+ location) states are not represented — Grant/Revoke is binary.

## Interactions

Unlock → pick per permission → Apply. "refresh" re-reads.

## Data it needs

- Declared runtime permissions of the package and their grant state: `adb shell dumpsys package <pkg>` "runtime permissions:" block.
- Set: `adb shell pm grant|revoke <pkg> <permission>`.
- iOS simulator: `xcrun simctl privacy <udid> grant|revoke|reset <service> <bundleId>` (services, not Android permissions; no read-back command).

## Copy

`Only the permissions you pick are changed.`

## Our status — Partial (read side exists, editor missing)

- Agent parses the runtime-permission block into the **ungranted** set: `backend/src/agent/installer.ts:253-290` (`parseUngrantedRuntimePermissions`), used to grant at install when `devices.grantPermissionsOnInstall` is on (`backend/src/config/org-config.schema.ts:78`); install status includes `granting-permissions` (`backend/src/modules/device-installs/install-run.model.ts:80`).
- **No per-device editor**, no read-back API, no revoke. Plan §11.1 item 2; accountability page 8 row = G.

## Research

- Android: runtime permissions and `pm grant/revoke` (https://developer.android.com/tools/adb#pm); revoking a permission **kills the app process** — warn the user. Background location requires foreground location first; `pm grant` of background location alone can fail.
- iOS: `simctl privacy` (run `xcrun simctl help privacy`) — Apple docs are sparse; treat as best-effort.
- Accessibility: same as 15 — radio group per permission with explicit current-state text; inner scroll regions need `tabindex="0"` and a label so keyboard users can scroll them (WCAG 2.1.1); or avoid the inner scroll.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Agent: `read_permissions` device job → `{ name, granted }[]` for a package (extend the existing parser to return both states) | S | Parser exists; return granted too |
| 2 | Agent: `set_permissions` device job → `pm grant/revoke` per changed item, then re-read; per-item result | M | Order: foreground before background location; report per-item failures, never all-or-nothing silently |
| 3 | Backend: routes on device-jobs (operator role, device lock held or device idle; refuse while a run holds it) | S | Reuse device-job durability (`backend/src/modules/device-jobs`) |
| 4 | Frontend: Permissions panel in the App setup row: unlock, three-state current value, picked diff, Apply, "revoking restarts the app" note, constant name in a tooltip/secondary text | M | No inner scroll — let the panel grow, or a filter box |
| 5 | iOS simulator: grant/revoke via `simctl privacy` with "current state unknown" shown honestly | M | Later |
| 6 | Tests: parser fixtures across Android versions (granted/ungranted/flags suffix); only changed items sent | S | — |

## Acceptance checks

- Opening the panel reads the current grant state from the device and shows each permission as granted, not granted, or unknown (read failed), distinguishably in text.
- Apply sends only permissions whose picked state differs from the read-back, then re-reads and shows the result per permission.
- A failed grant shows that permission's error; the others still apply.
- While locked (or without operator role), no control is operable.
- The panel is fully usable with a keyboard; no content is reachable only by mouse-scrolling an inner area.
