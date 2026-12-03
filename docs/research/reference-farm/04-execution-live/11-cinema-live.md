# 11 — Cinema, live (frame + synchronised scenario/steps, scenario stepping, fullscreen, keyboard hints, resume live)

Photos: 191953 (live, before first scenario, iOS simulator), 192054 and 192056 (live, executing, Android), 192101 and 192103 (fullscreen).

## Purpose
Watch the test drive the app — the device screen next to the scenario and step that are running now — so a person can see *why* a step is slow or failing as it happens, and step back to an earlier scenario without losing the live position.

## Anatomy
A bordered panel under the tab bar.

Header row:
1. **"● LIVE"** — red dot + red uppercase bold "LIVE".
2. **Position** — mono: "—" before the first scenario (191953); "Scenario 3 of ~70" while executing (192054). This is the index of the scenario being shown (the running one when live).
3. Right: three small outlined square buttons: **"←"** (previous scenario), **"→"** (next scenario), **"⛶ F"** (fullscreen icon with the key letter F printed on the button). Prior notes called this a "GIF/export" button — it is the fullscreen control (192101 shows the browser's full-screen banner after it).

Progress row (only once executing, 192054):
4. **Segmented bar** — thin; green (passed) then amber (running) at the left, rest empty.
5. Right label, mono: "2✓ · 2/~70 · 67 pending" (passed count with tick, done of estimated, pending). Note: "Scenario 3 of ~70" in the header vs "2/~70" here — 2 done, the 3rd is running. Consistent once you read both.

Body: two panes split by a vertical rule.
6. **Device frame** (left, fixed ~360 px wide):
   - Title bar: blue fill, white device name (with host suffix on Android), a small green dot at the right end.
   - **Green outline** around the screen while live.
   - Live screen image, phone aspect, not scaled up in fullscreen (192101: same size, more empty space around).
   - Shows whatever the app is doing, including a masked password field and the on-screen keyboard, and a loading spinner.
7. **Timeline pane** (right, fills the rest):
   - Before first scenario: grey "Waiting for the first scenario to start…" (191953). The iOS simulator home screen shows the app icon still "Installing…" — the frame is live before tests start.
   - Executing: **scenario header** — "RUNNING" amber pill + scenario name bold; right-aligned **start time** "19:20:49" (mono) and under it amber "6.0s so far" (ticks: 14.3s at 192103).
   - **Step lines** (mono): "✓ When <step text with data references>" with the step duration right ("3.0s"); then **"● next step running…"** in amber with an amber dot — an explicit placeholder for the step in progress (its text is not known/shown yet).
8. **Keyboard hint footer** (seen in fullscreen at the bottom of the timeline pane; not visible in the windowed photos because the panel extends below the fold): mono grey "← → scenarios · F fullscreen · R resume live".

## States and variants
| State | Look | Evidence |
|---|---|---|
| Live, before first scenario | "LIVE —", live frame, waiting text, no progress row | SEEN 191953 |
| Live, executing | Scenario n of ~M, progress row, running scenario + steps | SEEN 192054/192056 |
| Fullscreen | Panel fills the screen; browser "press Esc to exit" banner; hint footer visible | SEEN 192101/192103 |
| Scrubbed to an earlier scenario | INFERRED: LIVE label changes (e.g. greyed / "Viewing scenario 1"), R returns to live |
| Step failed | INFERRED: red ✗ step, red error box (replay photo in another area shows this) |
| Finished run | Prior notes photo 42: mode label "Replay (steps)", bar green/red with "6✓ 5✗ · 11/11", frames replayed |
| No live frame (iOS without stream / stream error) | Not seen; the iOS photo *does* show a live frame, so the reference streams iOS simulators |

Small grains:
- The step in progress has no text — "next step running…" — which suggests the reference learns step *text* only at step end (it may know start without name, or just infer "something is running" between finished steps). (INFERRED)
- The F key letter is printed on the button itself — the shortcut is discoverable without the footer.
- "Scenario 3 of ~70" is the scenario index; the bar label counts done. Two numbers for two meanings; a label on each would help.
- Fullscreen does not enlarge the device frame — the extra space goes to the step list. For watching a test, a larger frame would be more useful.
- The frame's green outline = live; the title-bar green dot repeats it.
- Start time is absolute clock time (hh:mm:ss), which lets the viewer match it with log timestamps and the device clock visible in the frame's status bar (7:20 / 7:21 in the screenshots).

## Interactions
- **← / →** buttons and arrow keys: previous / next scenario (leaves live mode when moving back).
- **F** key / button: browser Fullscreen API on the panel; Esc exits (browser).
- **R**: resume live (jump to the running scenario and live frame).
- Live updates: frame stream continuous; steps append as they finish; "so far" ticks per second.
- Keyboard shortcuts are single letters without modifiers — must not fire while typing in an input, and should be scoped to the panel (WCAG 2.1.4).

## Data it needs
- Live frame: a device stream for the run's device. We have shared-capture streaming with fan-out (`backend/src/modules/streaming/`), Android sources only (`sources/adb-h264.source.ts`, `adb-mjpeg.source.ts`, `agent-relay.source.ts`); no iOS source.
- Scenario/step timeline: per-scenario and per-step start/finish with timestamps (components 07, 08, 12).
- For scrubbing back to an earlier scenario: frames recorded per run with timestamps (we have: every `EXECUTION_RECORD_FRAMES_SECONDS`, Android, capped — `backend/src/modules/execution/execution.service.ts:582-600`, `GET /:id/frames`, `execution.routes.ts:676-686`), and scenario start/end times to map a scenario to its frame range.

## Copy
- "LIVE", "Scenario 3 of ~70", "2✓ · 2/~70 · 67 pending", "RUNNING", "6.0s so far", "next step running…", "Waiting for the first scenario to start…".
- Hint footer: "← → scenarios · F fullscreen · R resume live".
- Generic, for scrubbed mode: "Viewing scenario 1 of ~70 — press R to return to live".

## Our status
**Partial — two separate pieces, not synchronised.**
- Live device view during the run: Present — `DeviceStream` reused in the side column while preparing/running (`frontend/src/features/execution/pages/RunDetailPage.tsx:266, 431-437`). Android only.
- Cinema: Present as a **frame replay**, not a live view: screenshots every few seconds, Android only, with frame counter, scrubber, prev/play/next (`frontend/src/features/execution/components/CinemaPanel.tsx:247-313`, polled every 5 s while live, `api/execution.api.ts:435-442`). Hidden when there are no frames.
- Missing: scenario/step timeline beside the frame; scenario stepping; mapping frames to scenarios; fullscreen; keyboard shortcuts; resume-live; LIVE marker; iOS frames.
- Keyboard handling precedent exists in the tour (`frontend/src/features/tour/Tour.tsx:82-83`).
- Plan: §11.4 #15 (`docs/reconciliation-plan-2026-11.md:282`).

## Research
- Comparable products: Sauce Labs and BrowserStack show a live video of the device next to the command log during a session, then a recorded video with a command list synced to the timestamp after it (https://docs.saucelabs.com/test-results/viewing-test-results/; https://www.browserstack.com/docs/app-automate/appium/debug-failed-tests/video-recording). Playwright's trace viewer pairs each action with a DOM snapshot and a filmstrip — the same "step ↔ frame" sync, after the fact (https://playwright.dev/docs/trace-viewer).
- Live vs scrubbed: video players with a live edge (YouTube Live, HLS players) show "LIVE" in red when at the edge and a grey "Go live" when behind — the same contract as "R resume live".
- Fullscreen: `element.requestFullscreen()` on the panel; Esc is handled by the browser; listen to `fullscreenchange` to update the button state (https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen).
- Keyboard: single-character shortcuts must be turn-off-able, remappable, or active only on focus (WCAG 2.2 SC 2.1.4, https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html). Scope them to the focused Cinema panel. Show the hints on screen (the reference does).
- Moving content: a live video is allowed, but the auto-updating step list must be pausable or not announce (SC 2.2.2 Pause, Stop, Hide: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html). The device image needs a text alternative ("Live screen of <device>"); the running step should be exposed as text, which it already is.
- Security: the frame shows whatever is on the device, including masked password fields and test-account names. Cinema frames are sensitive artifacts; keep them behind the same auth as logs and subject to the artifact retention policy.

## Realistic build plan
1. **FE: Cinema tab layout** (M): frame left (live `DeviceStream` while in flight; recorded frame when scrubbing / finished), timeline right. Depends on component 05 tabs.
2. **BE: scenario/step timeline** (L): components 07/08/12. Without step events, the timeline shows finished scenarios and their steps (from result files) and "Scenario running…" without a name.
3. **BE: frame ↔ scenario mapping** (S): frames already carry `at`; scenarios carry `startedAt/durationMs`; map by time on the client. Raise recording rate while executing if storage allows (5 s is too coarse for a 3 s step).
4. **FE: stepping, live edge, resume** (M): ← → change the shown scenario; leaving the running one switches LIVE → "Viewing n — R to go live"; R returns. Buttons plus panel-scoped keys; ignore keys while focus is in inputs.
5. **FE: fullscreen** (S): Fullscreen API on the panel; enlarge the frame to fit height; hint footer always visible in fullscreen.
6. **Agent/BE: iOS frames** (L, separate track): simulator screenshots via `xcrun simctl io <udid> screenshot` or the XCUITest driver's screenshot/MJPEG endpoint; real iOS devices need the driver's MJPEG server. Risk: per-host tooling, and it runs on the agent host, not the hub.
7. Tests: arrow/F/R keys scoped to panel; scrubbing back then R returns to live; fullscreen toggles state on `fullscreenchange`; frame-to-scenario mapping picks the frame within the scenario's time span.

## Acceptance checks
- While a run executes, the Cinema tab shows the live device screen and, beside it, the running scenario's name, start time, ticking duration and finished steps.
- Pressing ← (with the panel focused) shows the previous scenario's frames and steps and the header no longer says LIVE; R returns to the live edge.
- F enters fullscreen on the panel; Esc leaves; the frame grows to use the height.
- Shortcuts do nothing while typing in any input on the page.
- With no stream available for the device, the panel says why instead of a blank frame.
