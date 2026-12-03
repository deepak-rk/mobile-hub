# 12 — Cinema replay (finished run)

Photo: 192210. Live cinema is in prior notes (191950 loading, 191953 live waiting, 192054–192103 live during execution).

## Purpose

After the run, replay it **scenario by scenario**: for each scenario, the screen at its end (the failure screenshot for a failed one) next to its steps, its error and its timing, with keyboard stepping between scenarios. It is a visual way into the same facts as the Scenarios tab, tuned for "show me what the app looked like when it broke".

## Anatomy

A bordered card filling the tab.

### Top bar
1. **Mode pill** `Replay (steps)` — small, grey filled, rounded, white text. While live the same slot is `● LIVE` (prior notes). "(steps)" implies the replay is built from step data and screenshots, not video; INFERRED that another mode (video / frames) exists or is planned.
2. **`Scenario 2 of 11`** — monospace, white. It opened on scenario 2, which is the **first failed scenario** (scenario 1 passed). INFERRED: replay opens on the first failure.
3. Right-aligned, three square outlined buttons: `←` (previous scenario), `→` (next scenario), `⛶ F` (fullscreen, with its keyboard key printed on the button).

### Outcome bar
4. A thin full-width bar: **green** for 6/11, then **red** for 5/11. Right of it: `6✓ 5✖ · 11/11` (green 6✓, red 5✖, mid-dot, mono `11/11`).
   Note: the Scenarios tab drew the same 5 in **amber** (broken); Cinema draws them **red** (see 13).

### Left pane (about one third)
5. Caption **`FAILURE SCREENSHOT`** — small uppercase, bold, letter-spaced, **red**, centred above the frame.
6. **Frame** — the phone screenshot (portrait, status bar included), **red border** ~2px, rounded corners, filling the pane height (cut off at the bottom of the photo). A thin vertical divider separates the panes.

### Right pane
7. **Scenario header** — `FAILED` red filled pill, then the scenario name in semibold white; far right, stacked and right-aligned in mono: start time `16:37:41` and duration `52.3s`.
8. **Error box** — same as 09: red border, maroon wash, mono red message (wraps to a second line here: "…but should NOT / be"), then `Stack trace` + blue `View in log (line 4,881) →`.
9. **Step list** — one row per Gherkin step, **monospace**:
   - status glyph left: green `✓` passed, red `✖` failed, grey `–` skipped;
   - the step text with its data placeholders (`"$<data key>"`) verbatim;
   - duration right-aligned mono (`8.7s`, `0.7s`, `1.9s`, `16.7s`, `24.4s`); **skipped step has no duration**.
   - **Failing step row is highlighted**: full-width red/maroon wash behind the row (no border), text stays white.
   - Step durations sum to 52.4s ≈ the scenario's 52.3s.

No play/pause, no scrubber, no per-step frames in replay mode — one image per scenario.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Replay, failed scenario | as above | SEEN 192210 |
| Replay, passed scenario | presumably "final screenshot" caption, green; no error box | INFERRED |
| Scenario with no screenshot | unknown (placeholder?) | UNKNOWN |
| Loading | skeleton | prior notes 191950 |
| Live, no scenario yet | "Waiting for the first scenario to start…" | prior notes 191953 |
| Live, running | `● LIVE Scenario 3 of ~70`, live device frame, steps streaming, "6.0s so far" | prior notes 192054 |
| Fullscreen | keyboard hint footer "← → scenarios · F fullscreen · R resume live" | prior notes 192101 |
| First / last scenario | ← / → presumably disabled | INFERRED |

## Interactions

- `←` / `→` buttons and arrow keys: previous / next scenario. `F`: fullscreen. `R`: resume live (live only). Prior notes saw the key hints in fullscreen.
- Error box link → Log tab at the line (10).
- Clicking a step: no evidence it does anything (no per-step frames).

## Data it needs

| Element | Ours |
|---|---|
| ordered scenarios with status, start, duration, steps, error | `GET /:id/scenarios` (`scenario-details.ts`) |
| failure screenshot | failing step's image / `evidence` (`allure-summary.ts:174`) |
| final screenshot for passed scenarios | last image of the scenario, if the project takes one |
| log line | 11 |
| periodic frames (our own cinema) | `GET /:id/frames` → `{name, at}` (`execution.api.ts:428-442`), recorded by `startFrameRecorder` (`execution.service.ts:587-601`) |

## Our status — Partial (different idea)

- `CinemaPanel.tsx:14-81`: a frame player (frame n/m, offset, `<input type=range>` scrubber, prev/play/next) over screenshots taken every `EXECUTION_RECORD_FRAMES_SECONDS` = 5 s, at most `EXECUTION_RECORD_FRAMES_MAX` = 120 (`config/env.ts:70-71`), Android only. Shown as a side panel (`RunDetailPage.tsx:439`), not a tab; hidden when there are no frames.
- **Coverage gap**: 120 × 5 s = **10 minutes**. The reference run's execute stage took 24m 25s; anything after the first ~10 minutes of execution has no frames. A late failure is exactly the one people want to see.
- No link between frames and scenarios/steps; no failure screenshot mode; no keyboard; no fullscreen.
- What we have that the reference does not show: real time-lapse frames *between* steps. Combined, the two give a better replay: per scenario, the failure screenshot **plus** the frames inside the scenario's [start, stop] window.

## Research

- Playwright trace viewer: action list left, screenshot filmstrip across the top, the failed action marked red with an Errors tab, snapshots per action ([trace viewer](https://playwright.dev/docs/trace-viewer)). The "steps beside the picture, failing step highlighted" layout is the same pattern; the filmstrip is what our frames could add.
- Keyboard: single-letter shortcuts (`F`, `R`) must be remappable or disableable, or only active when the cinema has focus (WCAG 2.2 SC 2.1.4 Character Key Shortcuts). Arrow keys must not hijack page scroll outside the component.
- Fullscreen: use the Fullscreen API on the cinema element; `Esc` exits; announce mode changes.
- Images: `alt` = "Screen at failure of <scenario>"; red border is decorative, the caption says "Failure screenshot".
- Reduced motion: no auto-advance animation; if a play mode exists, it must be user-started (ours is).

## Realistic build plan

1. **FE — scenario replay mode** (M): Cinema tab with `Replay (steps)`: scenario n of m, prev/next, outcome bar, left pane failure (or final) screenshot, right pane header + error box + step list with the failing step highlighted. Data from the existing scenarios endpoint; opens on the first failed scenario or `?scenario=<id>`.
2. **FE — frames inside a scenario** (M): if frames exist within the scenario's time window, show a small filmstrip/scrubber under the screenshot ("12 frames during this scenario"). Joins our existing frames to scenarios by time.
3. **BE — frame coverage** (S/M): raise the default cap or make it adaptive — e.g. keep the first N, then thin older frames (keep every 2nd) when the cap is reached, so the whole run is covered at decreasing density; or prioritise frames around failures (keep frames within ±30 s of a failed result, drop others). Disk cost per frame should be measured before choosing.
4. **FE — keyboard + fullscreen** (S): ← → scenarios, F fullscreen, R resume live, only while the cinema region has focus; visible hint row.
5. **FE — live mode** (M, overlaps 04-execution-live): `● LIVE` with the live device stream (existing `DeviceStream`) and the running scenario's steps.
6. **Tests** (S): opens on first failure; prev/next bounds; frames-in-window join; shortcuts inactive when focus is elsewhere.

Dependencies: 02 (tab), 09 (error box component reused), 11 (log link). Risk: iOS has no frames today (screenshot job is Android-only) — replay (steps) still works from Allure screenshots, so iOS gets mode 1 without mode 2.

## Acceptance checks

- On a finished failed run, the Cinema tab opens on the first failed scenario and shows its failure screenshot, error, and steps with the failing step highlighted.
- `←`/`→` move between scenarios; at the ends the buttons are disabled.
- A failure that happens 20 minutes into execution has at least one frame or screenshot shown (no 10-minute blind spot).
- Keyboard shortcuts do nothing when focus is outside the cinema region.
- Passed scenarios show their final screenshot (or an honest "no screenshot taken"), never a red caption.
