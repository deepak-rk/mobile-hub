# 03 · Branch picker with refresh

Photos: 192437 (empty), 192442 (filled in edit mode).

## Purpose

Pick the automation repo branch the execution runs, from the real list on the remote, and refresh that list when a branch was just pushed.

## Anatomy

1. Label "Branch" bold white + red asterisk.
2. **Refresh icon** on the label line, right-aligned over the end of the control: blue circular arrows, no text, no visible border. (192437, 192442)
3. Control: outlined dark input with a chevron at the right.
   - Empty: placeholder "Search 30 branches..." (count of branches currently cached). It is a searchable select (combobox), not a plain select. (192437)
   - Filled: branch name in bold white, truncated to one line in the field (a long branch shows fully in the table instead). (192442)
4. No helper text below.

## States and variants

| State | Look | Seen |
| --- | --- | --- |
| Empty with N known branches | "Search N branches..." | SEEN 192437 |
| Selected | branch name, bold | SEEN 192442 |
| Refreshing | icon spins, probably | INFERRED |
| Remote unreachable / no branches | not visible | INFERRED |
| Branch deleted on the remote after save | not visible; matters for saved definitions | INFERRED risk |

## Interactions

- Click/typing filters the list; Enter selects (inferred combobox).
- Refresh re-reads branches from the remote and updates the count in the placeholder (inferred).

## Data it needs

Branch list per project's automation repo. Ours: `discoverBranches(repoUrl, { refresh })` with an in-memory cache (`backend/src/modules/execution/branches.service.ts:39`), served at `GET /api/execution/projects/:projectId/branches?refresh=1` (`backend/src/modules/execution/execution.routes.ts:238-253`). Also returns `defaultBranch`.

## Copy

"Search N branches..." puts the size of the list in the placeholder. Ours today: "Reading branches from the remote…", "No branches found — type one." (`TriggerRunForm.tsx:105-108`).

## Our status: **Partial**

- Backend refresh: **Present** (`execution.routes.ts:240`, passes `refresh`).
- Frontend: `useBranches` never sends `refresh` and caches 5 min (`frontend/src/features/execution/api/execution.api.ts:169-181`); there is no refresh button. The form uses a native select when branches exist (`TriggerRunForm.tsx:386-397`), so no type-to-search beyond the browser's first-letter jump. With hundreds of branches that is slow.

## Research

- ARIA APG combobox with listbox popup for searchable selects: https://www.w3.org/WAI/ARIA/apg/patterns/combobox/ . Use a `datalist` or an accessible combobox; announce result count.
- An icon-only refresh button needs an accessible name ("Refresh branches") and a visible tooltip; icon-only controls must meet 24×24 px target size (WCAG 2.2 SC 2.5.8, https://www.w3.org/TR/WCAG22/#target-size-minimum).
- Spinner should respect `prefers-reduced-motion`.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Frontend: `useBranches(project, { refresh })` mutation that calls `?refresh=1` and writes the query cache | S | — | rate of `git ls-remote` if spammed; disable while in flight |
| 2 | Frontend: searchable branch combobox (shared with trigger form), count in placeholder, icon button "Refresh branches" | M | 1 | new dependency temptation; a `<input list>` + `<datalist>` covers it |
| 3 | Saved execution: on run, if the saved branch no longer exists, fail fast with a clear message (the checkout already validates; surface it on the row) | S | [09](09-edit-execution.md) | |

## Acceptance checks

- Pressing refresh calls the endpoint with `refresh=1` once, the icon shows busy, the count updates.
- Typing filters branches case-insensitively; keyboard alone can open, filter, select.
- When the remote cannot be read, the field still accepts a typed branch and shows the reason.
