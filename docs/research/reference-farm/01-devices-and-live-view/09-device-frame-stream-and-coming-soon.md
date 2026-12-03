# 09 — Device frame, stream, and the honest "coming soon" card

Photos: 191752, 191755, 191757 (frame, top of page); 191804, 191806 (scrolled: dashed card and remote-control line below the frame).

## Purpose

Show the device screen live, make it obvious the picture is live, and be honest about what the viewer cannot do yet (metrics, remote control) instead of hiding or faking it.

## Anatomy (top to bottom, left column ~35 % of the page)

1. **Outer panel** — bordered, rounded, dark; the frame sits centred with generous side padding.
2. **Title bar** — **solid blue** strip across the top of the frame: device name, small white, left; a **small green dot**, right (live indicator).
3. **Screen** — the live device image at native aspect ratio (tall phone), **2px green outline** around the screen while live.
4. The image is crisp (device clock, notification icons readable) — not a low-res thumbnail.
5. **Coming-soon card** (below the frame, SEEN 191804/191806):
   - **Dashed 1px border**, rounded, transparent fill.
   - Clock icon + bold `FPS / latency indicators · coming soon`.
   - Body (small, light): `Depends on <ticket key> · stream telemetry. Tracked in the migration plan; not shipping until that dependency lands.` — the dependency phrase is in **monospace**.
6. **Remote-control line** — centred, small, muted: `ⓘ Remote control disabled · <quarter>` (a target quarter).

## States and variants

| State | Look | Source |
|---|---|---|
| Live | green dot + green screen outline | SEEN |
| Connecting / reconnecting / stopped / offline | not seen | INFERRED (outline colour probably changes) |
| Metrics not built | dashed card with dependency | SEEN |
| Remote control off | info line with target date | SEEN |
| Page scrolled | frame scrolls with the page (not sticky) | SEEN 191804 — while editing app flags lower down, the device screen scrolls out of view |

Grains:
- **Colour carries "live" twice** (blue title bar dot + green outline) and text not at all — there is no "Live" word near the frame.
- The left column is **not sticky**: in 191804 the user is editing flags (which drive the app's hidden settings screen *on this device*) while the device screen is half scrolled away. A sticky frame would let them watch the change happen.
- The dashed card is the reference's convention for unbuilt features: **dashed border = not real yet**, with the dependency and where it is tracked.

## Interactions

- Remote control is disabled: the screen does not accept input.
- No fullscreen, rotate, or quality controls visible.

## Data it needs

- Stream: our shared-capture pipeline (`backend/src/modules/streaming/streaming.service.ts`, one capture per `machineId + udid + protocol`, `:70-71`), browser hook `frontend/src/features/devices/api/useDeviceStream.ts`.
- FPS / latency: frame timestamps from the capture source; not collected today (inferred from the absence of any fps field in the stream session model — `streaming/stream-session.model.ts` should be checked before building).

## Copy

- `<Feature> · coming soon` + `Depends on <what>. Tracked in <where>; not shipping until that lands.`
- `Remote control disabled · <when>`.

## Our status — Present (ahead on control), metrics missing

| Piece | Status | Evidence |
|---|---|---|
| Live stream | Present, shared capture, MJPEG default + experimental H.264 | `features/devices/components/DeviceStream.tsx:116-131`, `:222-231` |
| Text state banner ("Live", "Reconnecting…") in a polite live region | Present — better than the reference's colour-only signal | `DeviceStream.tsx:13-21`, `:194` (`aria-live="polite"`) |
| Remote control (tap, swipe, keys, text) | **Present on Android** for the lock holder — the reference has it off | `DeviceViewerPage.tsx:60`; `components/RemoteControls.tsx` |
| FPS / latency readout | Missing | — |
| Sticky frame while scrolling | Not checked — see `DeviceViewerPage.module.css` `.split` |
| "Coming soon" convention | We follow "no measurement is not 0" (plan §11.7, lesson 53) but have no shared component for a "not built yet" card | — |

## Research

- Stream health: WebRTC tools expose fps / bitrate / RTT (`getStats()`); for MJPEG over WebSocket the honest equivalent is frames received per second and age of the last frame (now − capture timestamp). Scrcpy shows FPS on request (`--print-fps`, https://github.com/Genymobile/scrcpy/blob/master/doc/video.md).
- Honest placeholders: GOV.UK guidance favours not showing features that do not exist; the reference's alternative — show it with the dependency — works for an internal/OSS tool where users track the roadmap.
- Accessibility:
  - Give the live image an accessible name (ours: `aria-label="<name> screen"`, `DeviceStream.tsx:106`).
  - "Live" must be text, not only a green outline (WCAG 1.4.1).
  - Reduced motion: our pulsing dot must stop under `prefers-reduced-motion` (check `DeviceStream.module.css`).
  - Remote control on a canvas/image needs a keyboard alternative — our key buttons and text input cover it.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Agent/hub: stamp each frame with capture time; hub forwards it (header or envelope) | M | Touches the frame protocol for both MJPEG and H.264 paths; clock skew between agent and browser → measure on the hub, not in the browser |
| 2 | Frontend: fps (frames in the last 2 s) and frame age next to the stream banner; "—" when unknown, never 0 | S | After #1 for latency; fps alone can ship first from client receive times, labelled "received fps" |
| 3 | Frontend: sticky stream column on wide screens (`position: sticky` on the left column) | S | Must not exceed viewport height; disable under 900px |
| 4 | Frontend: a shared `NotYet` card (dashed border, what, depends on, where tracked) for unbuilt features | S | Use sparingly; must link to a real tracker row |
| 5 | Tests: fps shows "—" before 2 s of frames; sticky column off at narrow widths | S | — |

## Acceptance checks

- With a live stream, the viewer shows received fps updating at least every 2 s; before data it shows "—".
- Stopping the capture agent makes the banner leave "Live" within 5 s, as text.
- On a 1440×900 screen, scrolling to the bottom of the right column keeps the device screen in view.
- Under `prefers-reduced-motion: reduce`, no element on the viewer animates continuously.
