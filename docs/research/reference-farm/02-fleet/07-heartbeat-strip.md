# 07 — Heartbeat strip (last 60 minutes)

## Purpose
Show *when* an agent stopped or flickered, not only that it is offline. A solid strip is healthy, a speckled strip is flaky, a strip that ends is dead.

## Anatomy
(191812, zoomed)
1. Label "HEARTBEAT · LAST 60 MIN" — uppercase, bold, letter-spaced, white.
2. Below it a strip ~180 px wide, ~14 px tall, made of thin vertical ticks packed edge to edge (≈60 ticks — one per minute). All bright green in every visible row, including the hub.
3. No axis labels, no "now" marker, no count of gaps.

## States and variants
- All ticks present — SEEN (hub and three agents).
- Gaps, partial minutes, never-seen host — INFERRED (10 stale agents exist but are below the fold).
- The agent log (11, 191829) shows heartbeats roughly once a minute with occasional 70 s gaps; at one tick per minute a single late beat can leave a minute empty — a false gap. Bucketing must tolerate jitter.

## Interactions
- None visible. Expected: hover a tick to see the minute and the count — INFERRED.

## Data it needs
- Per host per minute heartbeat counts: we already store them in `HeartbeatMinute` with a 2-hour TTL (`backend/src/modules/hosts/heartbeat-history.ts`) and send `heartbeatHistory` (60 numbers, oldest first) with `GET /api/hosts` (`hosts.routes.ts:128`).
- Expected beats per minute: our agent beats every 10 s → 6 per minute (`frontend/src/features/hosts/lib/fleet.ts` `EXPECTED_PER_MINUTE`). Three states: full (≥5), partial (1–4, or the current minute), none.

## Copy
- Our legend: "60 min ago … N min missed … now" (`HeartbeatStrip.tsx:20-24`) — better than the reference's unlabeled strip.
- Accessible summary: "Heartbeats every minute for the last hour" / "N of the last 60 minutes had no heartbeat".

## Our status
**Present** (plan §10.3 item 14, done 2026-11-29). `frontend/src/features/hosts/components/HeartbeatStrip.tsx` with `role="img"` and a computed `aria-label`; three cell states (full / partial / none) from `lib/fleet.ts`; tests in `HeartbeatStrip.test.tsx`. The current minute is never counted as missed. Not present: per-tick hover detail; a strip for the hub (the hub does not heartbeat; see 04).

## Research
- Sparkline / uptime-bar pattern used by status pages (e.g. 90-day bars) — each bar is a time bucket; hover reveals bucket detail. Keep bucket width ≥ 2 px and gaps visible at 1× zoom.
- `role="img"` with a text summary is the right a11y choice for a 60-cell decoration; do not make 60 focusable elements.
- Respect reduced motion if ticks animate in (https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion).

## Realistic build plan
1. FE — optional hover tooltip per cell (minute + count) via a single positioned tooltip on mouse move, not 60 tooltips. **S**.
2. BE — hub self-tick (see 04 task 4). **S**.
Nothing else needed; this component is done.

## Acceptance checks
- (Already met) A host that missed 3 minutes shows 3 empty cells and the text "3 min missed".
- (Already met) The current minute never shows as missed.
- Tooltip, if built, does not trap focus and is not required to read the summary.
