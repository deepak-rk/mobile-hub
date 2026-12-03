# 10 — Cinema loading skeleton

Photo: 191950 (then 191953 shows the loaded state ~4 s later).

## Purpose
Hold the Cinema tab's space while the device stream and scenario timeline connect, so the page does not jump and the user knows something is coming.

## Anatomy
1. Directly under the tab bar: **one large rounded rectangle** spanning the content width, roughly 170 px tall, filled with a lighter blue-grey than the page, with a soft **diagonal shimmer** (lighter band) across it. No text, no spinner, no icon.
2. Nothing else renders below it.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Loading | Single shimmering block | SEEN 191950 |
| Loaded, before first scenario | "● LIVE —" header, live device frame, "Waiting for the first scenario to start…" | SEEN 191953 (component 11) |
| Load failure / no stream | Not seen; INFERRED message |

Small grains:
- The skeleton is **much shorter than the loaded content** (the loaded cinema is ~2.5× taller), so there is a layout jump when it resolves — the skeleton's job is half done.
- The skeleton does not mirror the two-pane structure (frame left, timeline right). A shape-matching skeleton would set expectations better.
- No text alternative is visible; whether it has `aria-busy` cannot be told from a photo.

## Interactions
None. Replaced automatically.

## Data it needs
Nothing — it is shown while the first stream frame and the scenario snapshot load.

## Copy
None in the reference. Generic: a visually hidden "Loading live view…" for screen readers.

## Our status
**Partial.** `QueryBoundary` renders skeletons for whole pages (`frontend/src/features/execution/pages/RunDetailPage.tsx:381`, `skeletonCount={2}`). `CinemaPanel` renders nothing until frames exist (`components/CinemaPanel.tsx:268`) — no placeholder, and the panel appears suddenly in the side column. `DeviceStream` (reused from the device page, `RunDetailPage.tsx:431-437`) has its own connecting state (not re-checked here).

## Research
- Skeletons should match the final layout's shape to avoid layout shift (CLS) and should not shimmer for users who ask for reduced motion (https://web.dev/articles/cls; https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion).
- Mark the region `aria-busy="true"` while loading and provide a text status (https://www.w3.org/TR/wai-aria-1.2/#aria-busy). NN/g: skeleton screens suit loads of 2–10 s; beyond that show progress or a message (https://www.nngroup.com/articles/skeleton-screens/).
- Time-out the skeleton: if nothing arrives in ~10 s, replace it with a reason ("No live view: the device stream did not start — <retry>").

## Realistic build plan
1. **FE: two-pane skeleton** for Cinema (S): a phone-shaped block at the frame's size and a few step-line bars, same height as the loaded layout; `aria-busy`; shimmer off under reduced motion.
2. **FE: timeout to a reason** (S) after 10 s, distinguishing "stream unavailable (iOS / recording off)" from "connecting".
3. Tests: no layout shift when content arrives (assert container height stable); reduced motion disables the animation; timeout message appears.

## Acceptance checks
- The Cinema tab's height does not change by more than 10 % when the loaded content replaces the skeleton.
- With reduced motion, the skeleton does not animate.
- If no frame arrives within 10 s, a specific reason replaces the skeleton.
