# 06 — Metric bars with threshold colours

## Purpose
Make the overloaded resource on any host jump out of a page of hosts, without reading numbers.

## Anatomy
Per host, four stacked rows (191812, zoomed), each:
1. Label left, uppercase bold, fixed width: "CPU", "RAM", "DISK", "NET".
2. Thin bar (~4 px), rounded, dark track spanning ~220 px; fill colour by threshold band.
3. Value right-aligned, bold, small, in the band colour: "35%", "25 GB / 32 GB" (wraps "GB" onto a second line when narrow), "481 GB / 926 GB".
4. NET row: empty track, and on the right a short network label in grey instead of a number. No fill ever seen.
- Legend for the bands lives in the section header: "<70" green, "70–90" amber, ">90" red (03).

## States and variants
- Below 70 % — green fill + green value — SEEN (most bars).
- 70–90 % — orange fill + orange value — SEEN (RAM 25/32 GB ≈ 78 %, 191812 row 1).
- Above 90 % — red — INFERRED from the legend.
- Unknown — empty track + "—" — SEEN (hub DISK).
- Not measured (NET) — empty track + a label — SEEN. Misleading: looks like 0 % with a caption.
- Note: DISK colours by **used** fraction (481/926 = 52 % green). The value shows used / total; whether the first number is used or free is ambiguous in the copy. (126 GB "used" on one host and 585 on another both green — consistent with used.)

## Interactions
- None visible; a hover tooltip with the exact percentage and sample time would be the expected addition — INFERRED.

## Data it needs
- `diagnostics.cpuPercent`, `cpuCount`, `memTotalBytes`, `memFreeBytes`, `diskTotalBytes`, `diskFreeBytes` — all present (`backend/src/modules/hosts/host.model.ts` `IHostDiagnostics`). Each field may be null (lesson: null is not 0).
- Network throughput: not collected. Don't add a NET row until it is.
- Memory "free" on macOS: `os.freemem()` undercounts usable memory and would make most Macs look 80–95 % full, which would paint every macOS host amber/red. We already avoid this: the agent reads available memory from `vm_stat` (free + inactive + speculative + purgeable) and falls back to `os.freemem()` only on failure (`backend/src/agent/diagnostics.ts:45-75`). Keep that in mind if the fallback fires — a host reporting via the fallback should not be toned.

## Copy
- "CPU 35 %", "RAM 25 / 32 GB", "Disk 481 / 926 GB used" — say "used" or "free" once.
- Unknown: "not reported".

## Our status
**Partial.** `DiagnosticsPanel` (`frontend/src/features/hosts/pages/HostsPage.tsx:63-96`) draws CPU, memory and disk with `ProgressBar` and a label; disk is shown as used % with a "free of" label (`HostsPage.tsx:67-70, 88-93`), memory via `memoryUse` (`lib/hostMetrics.ts`). No threshold tone is passed — every bar is the same colour. `ProgressBar` already accepts `tone` (used in `frontend/src/features/analytics/pages/AnalyticsPage.tsx:96`), so this is a small change. Null fields are already skipped, not drawn as 0.

## Research
- Grafana thresholds model: base colour + ordered steps, value coloured by the step it falls in (https://grafana.com/docs/grafana/latest/panels-visualizations/configure-thresholds/). 70/90 is a common default for utilisation.
- Colour is not the only signal (WCAG 2.2 SC 1.4.1): the number is always printed; add an icon or the word "high" at the red band for colour-blind users (red/green is the commonest confusion).
- Non-text contrast ≥ 3:1 for the bar fill against its track (SC 1.4.11, https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). 4 px bars at low contrast fail easily on dark themes.
- Expose each bar as `role="meter"` with `aria-valuenow/min/max` and `aria-valuetext="RAM 78 %, high"` (https://www.w3.org/TR/wai-aria-1.2/#meter).

## Realistic build plan
1. FE — `thresholdTone(percent)` in `features/hosts/lib/hostMetrics.ts` (70/90, returns `success|warning|danger`), used by CPU, memory, disk bars on hub and agents; legend constants exported from the same file. **S**.
2. FE — value text coloured with the same tone and a "high" word in the danger band. **S**.
3. Agent (optional) — report which memory source was used (`vm_stat` or fallback) so the UI can skip the tone when the fallback fired. **S**.
4. Tests: tone boundaries (69.9, 70, 90, 90.1), null input. **S**.

## Acceptance checks
- A host at 78 % memory shows an amber bar and amber value; 95 % shows red and the word "high".
- A null field renders "not reported" and no bar.
- An idle macOS host is not red on memory.
- The bar fill meets 3:1 against its track in both themes.
