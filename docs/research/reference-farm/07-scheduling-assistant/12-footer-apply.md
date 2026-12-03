# 12 — Footer (proposed summary, Cancel, Apply to schedule)

Photos: 192306, 192356, 192405, 192417.

## Purpose
States in one line what will be saved, and is the only place where the proposal is committed.

## Anatomy
1. **Left:** "**Proposed** 13:40 · 22:40 · 6 devices" (192306). After a move it reads "Proposed 09:45 · 22:45 · 6 devices" (192356). "Proposed" is regular weight, the times are bold monospace, and "6 devices" is regular.
2. **Right:** "**Cancel**" (outline button, white text) and "**Apply to schedule**" (solid blue primary, white text).
3. A rule separates the footer from the body. The footer is present in every mode (SEEN in Ask, 192417).
4. Apply looks enabled even when proposed = saved (192306). There is no "nothing changed" state.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Proposal = saved | Apply enabled (reference) | SEEN 192306 |
| Proposal changed | new times | SEEN 192356 |
| **Proposal clashes** | INFERRED (owner): Apply **disabled** with an inline reason in red text + ⚠: "Resolve 3 clashes to apply" (or "Show fixes"); the summary adds "· 3 clash" |
| Tail risk only | INFERRED: Apply enabled; amber note "May overlap after p50 on 3 days" |
| Unchanged | INFERRED (ours): Apply disabled, "No changes" |
| Saving | INFERRED: "Applying…" |
| Server refused (409 race: someone else booked meanwhile) | INFERRED: the banner flips to red with the server's clash list; the toast says "Another schedule took 13:30 while you were editing" |
| Saved | INFERRED: modal closes; the schedule detail shows the new times and the next fire |

## Interactions
- Cancel: close and discard (confirm if changed; see 01).
- Apply: PATCH the schedule (times, days, devices). The server re-checks with the same engine (13) and returns a structured 409 on a clash.

## Data it needs
- Proposal `{ times[], days[], picks[] }` → `PATCH /api/schedules/:id` (route: `backend/src/modules/schedules/schedules.routes.ts:44-50`; allow-list `.strict()` at line 30).
- With multi-target schedules the patch body changes shape. This is a **public route change** and needs a PR note (root CLAUDE.md).

## Copy
- "Proposed {times} · {n} devices". In red: "Resolve {k} clashes to apply."

## Our status
**Partial.** `ScheduleDialog.tsx` has Cancel / "Save schedule" (lines 72-77) and shows the server error text. There is no proposal summary and no pre-check.

## Research
- Disabled buttons need a visible reason nearby. A disabled button alone fails users who cannot hover. (No link: the page first cited for this did not resolve; the point stands on WCAG 3.3.1 and common practice.)
- Use `aria-disabled="true"` + `aria-describedby` → the reason text, so the button stays focusable and the reason is read out.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | PATCH accepts multi-time cadence + picks; structured 409 | M | 05-B1, 02-B5, 03-B2 | Public API change |
| F1 | Footer with summary, reasoned disabled state, 409-race handling (refetch bookings, show the server's clashes) | S | B1, 03 | — |

## Acceptance checks
- With an unchanged proposal, Apply is disabled and reads "No changes" (our choice; the reference does not do this).
- In red, Apply is `aria-disabled` and focusable, and a screen reader reads "Resolve 3 clashes to apply".
- If the server returns 409 after a race, the modal stays open, the banner shows the server's clashes, and nothing is half-saved.
