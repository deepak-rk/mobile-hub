# 03 — Section header with legend and sort keys

## Purpose
Group the list (hub vs agents) and put the list's controls and legend on the same line as the group title, so they cost no extra vertical space.

## Anatomy
Two instances in 191812 (zoomed):
1. "● HUB": small blue dot, uppercase letter-spaced label in blue, semibold, then a 1 px hairline running across the full width.
2. At the far right of the HUB rule: "Thresholds · <70 · 70–90 · >90" — "Thresholds" in grey italic, then each band in its own colour: "<70" green, "70–90" amber, ">90" red. This is the legend for the metric bars (06).
3. "● AGENTS · 14": green dot, uppercase green label, count after a middle dot, hairline.
4. At the right of the AGENTS rule: "4/14 online" (grey italic), then four sort keys in uppercase bold: "NAME", "DEVICES", "APPIUM", "HEARTBEAT ↑". The active key is blue with an arrow; inactive keys are white/grey.
5. Versions tab reuses the pattern: "● CODE VERSIONS" … "<branch> @ <sha>" (mono, italic) + "Sync all agents" button; "● APPIUM FARM VERSIONS" … "<branch> @ <sha>" + "Sync all farms" (191814). Proxy tab: "● EMULATOR PROXY" + an amber "CHECK" pill right after the title, and "per host · 5 hosts" + "Re-check" at the right (191820).

## States and variants
- Sort by heartbeat ascending — SEEN (191812). Other keys and descending — INFERRED.
- Section with an aggregate state pill (Proxy "CHECK") — SEEN (191820). The pill is the worst child state rolled up.
- The dot colour matches the label (blue hub, green agents); whether it turns amber/red when the group is unhealthy — not visible ("AGENTS" stays green with 10/14 stale, so probably fixed).

## Interactions
- Sort keys are click targets; clicking the active key presumably flips the direction — INFERRED.
- Legend is static text.

## Data it needs
- Sort by name (`hostname`), devices (count per host, see 02), Appium (roll-up, see 05), heartbeat (`lastHeartbeatAt`). All available or derivable.
- Thresholds: the reference hard-codes 70 / 90. Ours should come from config if made configurable at all — but per the root rule (no speculative knobs) fixed 70/90 is fine for v1.

## Copy
- Group label uppercase, count after a middle dot.
- Legend states the rule in the fewest characters: "Thresholds · <70 · 70–90 · >90".
- Online count as a fraction in the same line as the sort keys.

## Our status
**Missing.** `HostsPage.tsx` renders hub and hosts with no section headers, no sort and no legend (lines 186-254). `Readout` is the only summary. No sort order is applied in the list route either (`hosts.routes.ts:115-132`; `listHosts()` order).

## Research
- Sortable column/keys: APG sortable table example (https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/) — use real `<button>`s and expose the state with `aria-sort` on table headers, or, for a list, `aria-pressed` plus visible arrow and text ("sorted by heartbeat, oldest first").
- A legend placed next to what it explains beats a tooltip; it also satisfies "colour not the only signal" only if the bars also show the number (they do).
- Rolling the worst child state up to the section header is a well-used pattern (status pages, CI pipeline headers). Order: error > warning > unknown > ok.

## Realistic build plan
1. FE — `SectionHeader` (title, count, right slot) as a small local component in `features/hosts/components`. **S**.
2. FE — sort keys for the host list (name / devices / Appium / heartbeat), stored in the URL. Default: problems first (offline, then Appium down, then name). **S**. Dep: 02 task 1 for devices/Appium.
3. FE — thresholds legend next to the agents header; shares the constants used by the bars (06). **S**.
4. Tests: sort comparator (unknown values last, stable). **S**.

## Acceptance checks
- Clicking a sort key reorders the list and the state is announced and visible without colour.
- Hosts with unknown values (no devices reported, no Appium check) sort last, not first as zeros.
- The legend's numbers are the same constants the bars use (one source).
