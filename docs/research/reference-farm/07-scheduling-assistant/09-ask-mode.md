# 09 — Ask mode ("plain English")

Photos: 192417, 192419, 192421.

## Purpose
Lets a user state the *constraint* ("weekdays after 6pm, finish by 10pm") instead of hunting for a time. The assistant then places each run and swaps devices to satisfy it.

## Anatomy
1. **Card** in the centre column (replaces the grid). Header "**Describe when it should run**", bold.
2. **Input:** full-width single-line text field, dark fill, thin light border, placeholder "**e.g. weekdays after 6pm, finish by 10pm**".
3. **"Plan it"** button to the right of the input: filled light-blue, white text (looks pale or disabled-ish in 192419 and 192421; it may be disabled while the input is empty, INFERRED).
4. **Example chips** under the input: small rounded **outline** chips, regular text: "weekdays", "off-hours", "weekdays after 6pm finish by 10pm", "morning", "business hours".
5. **Vocabulary line** (regular, smaller): "**Understands:** after / before / finish by a time, off-hours, morning, business hours, weekdays. Each run is placed on its own; devices are swapped when that helps."
6. The rest of the centre area is **empty** (no result area, no history) in the photos. Header, verdict, side panels and footer remain.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Empty input | placeholder, Plan it pale | SEEN 192417 |
| Chip clicked | INFERRED: fills the input (or runs it directly) |
| Planned | INFERRED: a result card "Understood: Mon–Fri · start ≥ 18:00 · end (p90) ≤ 22:00 → proposed 18:05 on 6 devices, 5/5 days clear" + "Show on grid" |
| Not understood | INFERRED: "Couldn't read 'after lunch'. I understand: …" (repeat the vocabulary), keep the input text |
| Impossible | INFERRED: "No time on weekdays between 18:00 and 22:00 fits a p90 of 89 min on free devices. The closest: 20:31–22:00 clears 3 of 5 days." |

## Interactions
- Enter or Plan it parses the text. The result updates the **proposal** (not the saved schedule), just like Fix it.
- The parse result should be shown back as structured constraints the user can see and edit. This lets the user catch misreadings.

## Notes on tension in the reference
- "Each run is placed on its own" contradicts the Grid caption "Runs share one minute (cron)". With cron, runs cannot be fully independent. If we move to `at: string[]` (05), the two statements agree.
- "weekdays" changes the **days** of the cadence, not only the time. The header's recurrence must then change too (02).

## Data it needs
- A small rule-based parser: tokens → `{ days?: number[], startAfter?, startBefore?, finishBy?, window?: 'morning'|'business'|'off-hours' }`. Window definitions (for example business 09:00-18:00) should come from org config (`mobilehub.org.yaml`), since "business hours" differs per organisation (project rule: config-driven).
- Then constrained search: the same engine as suggestions (13), with `finishBy` checked against **p90**.

## Copy
- Keep the honest "Understands: …" line. It states the limits up front instead of pretending to understand anything.
- Placeholder and chips are examples of the vocabulary. Each chip should be parseable.

## Our status
**Missing.** The plan already puts it last in the build order (`docs/reconciliation-plan-2026-11.md` §11.5 item 20: "plain-language input last").

## Research
- Rule-based parsing is the right choice here: a closed vocabulary, deterministic and testable, with no LLM dependency. Show the parsed interpretation back (the "echo" pattern used by search query builders and by Google Calendar's quick-add, which shows the event before saving).
- Accessibility: the result or error goes in a polite live region. Chips are `<button>`s. The vocabulary line is linked with `aria-describedby` to the input.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Org config: named windows (`morning`, `business`, `off-hours`) with defaults | S | — | Schema change in `ConfigService`; doc it |
| F1 | Parser (pure TS, table-driven tests for every chip + 20 phrasings) | M | B1 | Scope creep: keep the vocabulary closed |
| F2 | Ask card + echo of the parsed constraints + error with vocabulary + "Show on grid" | S | F1, 07-B1 (search) | — |

## Acceptance checks
- Every example chip parses to a non-empty constraint set and produces a proposal.
- "weekdays after 6pm, finish by 10pm" gives days Mon–Fri, start ≥ 18:00, and start + p90 ≤ 22:00 for every fire.
- An unparseable phrase keeps the input text, shows what is understood, and changes nothing in the proposal.
- Plan it never saves. Apply is still required.
