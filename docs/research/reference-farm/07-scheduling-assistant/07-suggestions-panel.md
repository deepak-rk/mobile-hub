# 07 — Suggestions panel (move / swap cards, Preview, Fix it)

Photos: 192306, 192312 (close-up), 192356, 192405, 192419, 192421.

## Purpose
Turns a red verdict into a one-click fix. It proposes the **smallest change that clears the most days**: move a fire, swap a device, or both. The user can preview a fix before taking it.

## Anatomy
1. **Card** in the right column, top. Header: white sparkle icon + "**Suggestions**", bold.
2. **Explainer** (regular white): "Each fire is moved on its own, devices are swapped, or both — whatever clears the most days with the smallest change. Saved: **13:40 · 22:40** (7/7 clear)". The times are bold monospace. The parenthesis states the *saved* plan's score as a baseline.
3. **Suggestion card** (inner rounded card, thin border):
   1. **Kind pill** (top-left): "**SWAP DEVICES**". Light-cyan fill, dark-blue text, upper case, wide letter-spacing.
   2. **Score pill** (top-right): "**7/7 CLEAR**". Bright-green fill, dark-green upper-case text.
   3. **Fire lines** (one per fire), bold monospace time, then regular text: "13:40 → 15:09 · no change", "22:40 → 00:09 · no change". **Note:** "13:40 → 15:09" is **start → end at p90** (13:40 + 89 min). It is **not** a move. "no change" says the fire time stays. The prior notes read this as a move.
   4. **Swap line:** platform glyph, then "<variant> <device> (<host>) → <other device> (<host>)", truncated with "…". The swap goes from the busiest host (35% booked in Capacity) to an idle one (0% booked). So in the clear state this suggestion is about **load spread**, not clashes.
   5. **Buttons:** "**Preview**" (outline, white text) and "**Fix it**" (filled light-blue, white text; it looks pale or low-contrast in the photos).
4. Only **one** card is visible in every photo.

## Important observations
- A suggestion card shows **even when the verdict is clear** (7/7 clear). The panel never shows "nothing to do"; it offers load balancing.
- **Suggestions do not follow the proposal.** After the fires were dragged to 09:45/22:45 (192356), the card still lists "13:40 → 15:09" and "22:40 → 00:09". It is computed against the *saved* plan, or it was not recomputed. Either way it is confusing. For us: suggestions should be computed against the **current proposal**, with the saved baseline in the explainer line.
- "Fix it" text on the light-blue fill has poor contrast in the photos. Avoid this.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Clear, balancing suggestion | SWAP DEVICES + 7/7 CLEAR (green) | SEEN |
| **Conflict, fixes available** | INFERRED (owner). Up to 3 cards, ranked. Kinds: **MOVE FIRE** ("13:40 → 14:25 · +45 min"), **SWAP DEVICES** ("<device> (<host>) → <device> (<host>)"), **MOVE + SWAP**. Score pill "**7/7 CLEAR**" green when it clears everything, "**5/7 CLEAR**" amber when partial. The top card gets a "Best" tag. The panel header reads "**Suggestions · 3 fixes**" and the explainer adds "Now: 3/7 clear". |
| Conflict, nothing clears fully | INFERRED: best partial card(s) + honest line "No single change clears every day. The best clears 5 of 7." |
| No fix found | INFERRED: "No move within ±3 h or swap on a matching device clears this. Try another day or fewer devices." |
| Previewing | INFERRED: the card gets a highlighted border, "Preview" becomes "Stop preview", and the grid shows the suggestion as dashed outlines in a distinct colour; the verdict shows the would-be result labelled "Preview" |
| After "Fix it" | INFERRED: the proposal is updated (not saved); the card disappears or turns to "Applied to proposal · Undo"; Apply is still needed |
| Computing | INFERRED: skeleton card |

## Interactions
- **Preview:** a temporary overlay; nothing changes in the proposal. Esc or a second click ends it.
- **Fix it:** writes the suggestion into the **proposal** (times and/or picks). The footer and verdict update. It does **not** save. The user still presses "Apply to schedule" (12). Offer Undo.
- In the red state, the banner's "Show fixes →" moves focus to the first card.

## Data it needs
- Engine search (13): candidate moves (±5-min steps within a window, for example ±3 h, honouring the cron rule if kept) × candidate swaps (same platform, same variant allowed, available, not drained), scored by `(daysCleared desc, minutesMoved + swapPenalty asc, hostLoadSpread asc)`.
- The swap target's eligibility: platform match, OS within the project's supported range if configured, app or build installable, host online.
- **Missing:** everything. There is no search, no multi-device model, no host load.

## Copy
- Explainer: "Each fire is moved on its own, devices are swapped, or both, whichever clears the most days with the smallest change. Now: {score}. Saved: {times} ({score})."
- Fire lines: "{start} → {end at p90} · no change" when unchanged; "{old} → **{new}** · {±min}" when moved. Use one form per meaning: the reference reuses "→" for both *duration span* and *move*, which is ambiguous. Use "13:40–15:09" for a span and "13:40 → 14:25" for a move.

## Our status
**Missing.**

## Research
- Outlook "AutoPick" (next/previous slot where all are free) and the older "Suggested Times" pane (ranked by how many attendees are free) work the same way: rank by coverage, then closeness. https://support.microsoft.com/office/use-the-scheduling-assistant-and-room-finder-for-meetings-in-outlook-2e00ac07-cef1-47c8-9b99-77372434d3fa
- Google Calendar "Suggested times": https://support.google.com/calendar/answer/6294878
- Preview-then-commit with Undo beats a confirmation dialog for reversible changes (NN/g, "Confirmation dialogs"): https://www.nngroup.com/articles/confirmation-dialog/
- Accessibility: each card is a `group` with the kind and score in its accessible name ("Swap devices, clears 7 of 7 days"). Fix it announces the new verdict through the banner's status region.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | `suggest(plan, bookings, candidates)` pure search: move-only, swap-only, move+swap; bounded (±3 h, 5-min step, top 3) | M | 13 | Combinatorial growth with several fires and devices: greedy per fire, then per device; cap work at about 50 ms |
| B2 | Device eligibility for swaps (platform, variant support, online, not drained) | S | — | Variant and platform rules live in project config (`assertVariantAllowed`, `schedules.service.ts:8`) |
| F1 | `SuggestionsPanel` (cards, pills with text, Preview overlay state, Fix it → proposal + Undo) | M | B1, 01-F2 | Preview vs proposal vs saved: three plans on one grid; the colours must stay distinguishable |
| T1 | Unit: a clash 10 min wide yields a MOVE suggestion of the minimal step; when no move clears it, a SWAP is proposed; ranking is deterministic | S | B1 | — |

## Acceptance checks
- Suggestions are recomputed for the **proposal** after every drop. The explainer shows both "Now" and "Saved" scores.
- In a red plan with one clashing device, the top card clears all days, and clicking Fix it turns the verdict green **without saving**. The saved times stay unchanged until Apply.
- Preview changes nothing permanent: ending it restores the previous proposal exactly.
- Score pills say "7/7 CLEAR" or "5/7 CLEAR" in text. Their colour is never the only distinction.
