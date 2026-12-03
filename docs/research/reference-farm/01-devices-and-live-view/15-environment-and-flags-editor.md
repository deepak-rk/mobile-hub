# 15 — Environment & flags editor (with lock and read-back)

Photos: 191804 (Environment & flags sub-tab open inside the first app's setup row).

## Purpose

Switch an app under test to a backend environment and set its debug flags on one device, see what is set on the device *now*, and change only what the user picks — guarded against accidental edits.

## Anatomy (inside the expanded app row)

1. **Sub-tabs** — `Environment & flags` (active: white bold, blue underline) | `Permissions`.
2. **Lock pill** (right, same line) — **amber outline, amber text, lock icon**: `Locked · click to edit`. The only amber element in the panel.
3. **Legend line** — small: `Colored = set on the device now · refresh` — "refresh" is a link-like word (re-reads from the device).
4. **Environment row** — label `Environment` bold; a **select** showing `Leave as UAT ⌄` (default option = no change, naming the current value); hint to the right: `Set first; a real change resets some flags.`
5. **FLAGS** — uppercase small label.
6. **Flag grid** — two columns, five rows each (10 flags). Each row: flag name (bold white, sentence-like title case, app-specific debug switches such as "disable a validation", "enable a mock", "auto-fill an address") + a **segmented `On | Off`** control on the right.
   - Flag currently **on on the device**: the `On` segment **filled green**.
   - Flag **not on**: **both segments outline**, neither filled.
   - Rows separated by hairlines.
7. **Apply changes** — small solid blue button.
8. **Explanation paragraph** (small, light): only what you pick is changed; environment first, then flags; the app's hidden settings screen is driven **on the device**; takes about a minute; keep the device unlocked.

## States and variants

| State | Look | Source |
|---|---|---|
| Locked | amber pill "Locked · click to edit" | SEEN |
| Unlocked / editing | INFERRED (pill changes; picks become possible) |
| Flag on (read back) | green On | SEEN (3 flags: matches "3 flags on" in the summary) |
| Flag off | no fill on either side | SEEN |
| Flag picked but not applied | INFERRED |
| Applying (~1 min) | INFERRED |
| Read-back failed / unknown | not distinguishable — see grain |

Grains:
- **"Off" and "unknown" look identical** (neither side filled). The legend says "Colored = set now", so uncoloured could mean "off" or "never read". Our rule (no measurement is not 0, lesson 53) says these must differ.
- While "Locked", the controls and **Apply changes are not visibly disabled** — they look clickable. Whether they are is not knowable from the photo.
- The summary "3 flags on" is computed from the read-back, so the collapsed row could show it — but doesn't (see 14).
- The environment option text "Leave as <current>" is a neat no-op default: it names the current state and makes "no change" the explicit default.
- The method — **UI automation of the app's hidden settings screen** — is why it takes a minute and needs the device unlocked. The copy says so up front.

## Interactions

- Click lock pill → unlock (inferred: per session).
- Pick environment / flags → Apply → device job drives the app.
- "refresh" → re-read state from the device.

## Data it needs

- Per project: environment list and flag catalogue (names, how to read, how to set) — **app-specific**.
- Per device: last read-back of env + flags with time.
- A way to set them: debug screen automation, a debug broadcast/intent, a prefs file, or a launch argument.

## Copy

- `Colored = set on the device now · refresh`; `Leave as <current>`; `Set first; a real change resets some flags.`; `Only what you pick is changed …`.

## Our status — Missing, and classed as not applicable

- Accountability page 4 row "App env flags via debug screen / prefs CLI" = N (app-specific); page 8 row "App debug flags and environment switched by driving the app hidden settings screen" = N, noting the generic lesson (read-back, change only what's picked) is covered by the permission editor row.
- Nothing in `backend/src/config/org-config.schema.ts` describes app environments or flags.

Assessment: the N classification is right for the **mechanism** (driving one app's hidden screen is app code). A **generic, config-driven** version is in scope for this project's "configurable, not prescriptive" principle if the setter is declared, not coded: e.g. per project, a list of flags each with a `set` command template (`adb shell am broadcast …`, or `adb shell cmd … `) and a `read` command + parse rule. That keeps the platform app-agnostic.

## Research

- Common app-side mechanisms that avoid UI automation: debug-build broadcast receivers (`adb shell am broadcast -a <action> --es key value`, https://developer.android.com/tools/adb#am), launch arguments / `adb shell am start -e`, and iOS launch arguments/environment via XCUITest or `simctl launch` with args. All faster and more reliable than driving a settings screen.
- Segmented On/Off with three states: use a radio group per flag (APG radio: https://www.w3.org/WAI/ARIA/apg/patterns/radio/) with a separate "current: on/off/unknown" text, rather than overloading fill to mean both "current" and "picked".
- Lock-to-edit: GitHub's branch protection / "Edit" modes and Grafana's dashboard "Edit" toggle follow the same idea; make locked controls `disabled` (or read-only) so the lock is not cosmetic.

## Realistic build plan (only if the owner wants a generic version)

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 0 | Owner decision: build a generic, config-declared flag/env setter, or keep N | — | Default: keep N |
| 1 | Config schema: `projects[].deviceFlags[]` — `{ id, label, read: {command, parse}, set: {on, off} }`, `environments[]` similarly | M | Commands run on the agent → **command injection risk**; templates only, values from an enum, never free text |
| 2 | Agent: generic `read_flags` / `set_flags` device jobs running declared templates, with read-back after set | M | Android first |
| 3 | Frontend: editor with explicit unlock, three-state current value, picked-vs-current diff, Apply | M | — |
| 4 | Tests: template rendering refuses non-enum values; read-back unknown ≠ off | M | — |

## Acceptance checks (for the generic version)

- A flag whose read failed shows "unknown", visually different from "off".
- While locked, every control in the editor is disabled and Apply is not focusable as an action.
- Apply sends only the flags whose picked value differs from the read-back value.
- After Apply, the panel shows the new read-back values and the time read.
