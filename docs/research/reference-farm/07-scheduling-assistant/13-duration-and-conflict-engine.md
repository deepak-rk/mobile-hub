# 13 — Duration and conflict engine (backend core behind every panel)

No single photo shows this engine. Its existence is implied by the verdict (03), the hatched tails (06), suggestions (07), capacity (10) and forecast (11). Every number on the modal comes from it.

## Purpose
One pure, tested function computes, for a plan (times, days, picked devices, time zone, p90): which fires clash with what, on which days, and by how much. The UI (live, while dragging) and the server (authoritative, on save) must use **the same rules**.

## Anatomy (the model)
1. **Duration stats per schedule:** `{ p50Ms, p90Ms, n, source }` from finished runs (`startedAt → endedAt`), last 20, excluding cancelled and never-started runs. Fall back to suite-level history, then a config default, and label the source (02).
2. **Bookings per device** `(machineId, udid)` over `[now, now + 7 d + own p90)`:
   - other enabled schedules' fires (`upcomingFires`, `backend/src/modules/schedules/cadence.ts:169`) × **their** p50/p90;
   - runs queued or running now (`executionruns`), with an expected end of `startedAt + that schedule's or suite's p90`;
   - later: reservations, host drain (not modelled today), prewarm installs (`PREWARM_LEAD_MS`, `schedules.service.ts:17`).
3. **Plan intervals:** for each fire `f` and picked device `d`: `[f, f + p90)` (and `[f, f + p50)` for the tail-risk split).
4. **Clash rule:** half-open overlap `a.start < b.end && b.start < a.end` on the same `(machineId, udid)`. Severity:
   - *hard* when `[f, f + p50)` overlaps the other booking's `[start, start + p50)`;
   - *tail* when the overlap exists only in either p50→p90 tail.
5. **Outputs:** `perFire[]`, `perDay[]` (day = start day in the schedule's zone), `clashingDevices`, `worst`, `score = clearDays / days`, `hostLoad[host][bucket30m]`.

## States and variants
- Measured / low-sample / default duration (n ≥ 5 / 1–4 / 0).
- Device unknown or offline: excluded from "clear", reported separately.
- DST change inside the horizon: the zone maths must match `zonedToUtc` (`cadence.ts:135-140`).

## Interactions
- The client runs `evaluate()` on every drag frame over cached bookings (cheap: ~6 devices × 14 fires × a few bookings).
- The server runs the same `evaluate()` on create and PATCH, and refuses with a structured 409.
- Bookings are refetched every 60 s while the modal is open.

## Data it needs / what we have
| Need | Have | File |
|---|---|---|
| Fire generation in a zone | yes (weekly, one time; interval) | `cadence.ts:142-177` |
| Clash check | start-to-start only, < 30 min, one device | `cadence.ts:180-191`, `schedules.service.ts:15, 55-70` |
| Run durations | `startedAt`, `endedAt`, `scheduleId` on runs; no index on `scheduleId` | `execution-run.model.ts:143, 166-167, 293` |
| Duration aggregates | mean only (analytics) | `analytics.service.ts:116, 162` |
| Per-host isolation key | `machineId` on devices and schedules | `device.model.ts:60`, `schedule.model.ts:12` |
| Multi-time / multi-device schedule | no | — |

## Copy
- Every message built from engine results must say which duration it used: "(p90, 89 min)" or "(estimate, 30 min)".

## Our status
**Partial.** Fire generation and a crude guard exist. Duration percentiles, interval overlap, multi-device evaluation and structured results are missing. The current guard can **pass real clashes** (a 90-min run starting 31 min after another) and **refuse harmless pairs** (two 5-min runs 20 min apart).

## Research
- Percentile methods (nearest-rank vs interpolation): https://en.wikipedia.org/wiki/Percentile
- Interval overlap and sweep-line merging (for the "All devices" lane and capacity buckets) are standard: sort by start, merge while `next.start < current.end`.
- Sharing code between the frontend and backend: the packages are independent (root CLAUDE.md). Either duplicate a small pure module with a shared test-vector JSON, or extract a tiny package (the owner already extracts packages; see the project ecosystem). Duplication with shared vectors is simpler now.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| E1 | `durationStats` + index (02-B1/B2/B3) | M | — | — |
| E2 | `evaluate(plan, bookings, tz)` pure module + 30 test vectors (JSON) | M | E1 | Midnight and DST edge cases |
| E3 | `collectBookings(devices, from, to)` (schedules × p90, active runs) | M | E1 | Query fan-out; batch by `machineId` |
| E4 | Swap the 409 guard to E2, structured error body; migration note: existing schedules may now be flagged (not disabled) | M | E2, E3 | Behaviour change for existing users |
| E5 | Frontend copy of `evaluate` driven by the same JSON vectors | S | E2 | Drift: CI runs the vectors on both |

## Acceptance checks
- The same JSON test vectors pass in backend (Vitest) and frontend (Vitest).
- 13:40 + p90 89 min vs another booking 14:00–15:00 on the same device → hard clash. On another device → no clash. Ending exactly at 15:09 vs a 15:09 start → no clash.
- A schedule with no runs evaluates with the default duration and reports `source: 'default'`.
- Saving through the API with a clash returns 409 with a `clashes[]` array, not only a sentence.
