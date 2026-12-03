# Reference farm — component research (2026-12-03)

A component-by-component study of a reference device farm, from 64 photographs of its running screens, checked against this repo's code. 103 component files in 8 areas. Architecture, behaviour and design only: no organisation, host, product, app or people names.

## How to read it

| Folder | Area | Photos | Components |
|---|---|---|---|
| [01-devices-and-live-view](01-devices-and-live-view/README.md) | Devices, live view and the app shell | 7 | 17 |
| [02-fleet](02-fleet/README.md) | Fleet: hosts, versions, proxy, agent logs, deploy | 7 | 12 |
| [03-builds](03-builds/README.md) | Builds: catalogue, list, detail, install | 6 | 10 |
| [04-execution-live](04-execution-live/README.md) | Execution while a run is live | 16 | 12 |
| [05-run-results](05-run-results/README.md) | A finished (failed) run: scenarios, log, replay | 6 | 13 |
| [06-scheduler](06-scheduler/README.md) | Scheduler: list, detail, past fires, edit | 7 | 13 |
| [07-scheduling-assistant](07-scheduling-assistant/README.md) | Scheduling assistant: all four modes | 11 | 13 |
| [08-runner](08-runner/README.md) | Runner: saved executions and their summary | 4 | 13 |

Each folder has a `README.md` (index and build order) and one file per component with the same sections: purpose, anatomy (every element), states (each marked SEEN in a photo or INFERRED), interactions, data, copy, our status with file references, research, a build plan in small sized tickets, and acceptance checks.

## How far to trust it

- **Photos.** Every photo was read by the area's researcher. States that no photo shows are marked INFERRED. The scheduling assistant's red clash banner is the main one: the owner described it; every photo shows the clear state.
- **Code claims.** Each file cites `file:line`. Twelve claims were re-checked by hand after the research (listed under "Defects in our own code" below); all twelve held.
- **Web links.** 170 links are cited. Most were written from memory, not read, by the researchers. All were then fetched once on 2026-12-03: 164 resolved, 3 were dead and were fixed or removed, 1 blocks automated fetches, 2 are placeholders. Resolving is not the same as supporting the sentence next to it: treat a link as a pointer to read, not as proof.
- **Sizes** (S/M/L) are estimates by the researcher, not commitments.

## Defects in our own code found on the way (verified)

| # | Defect | Where |
|---|---|---|
| 1 | The Scenarios panel is empty for the whole of a live run: it reads a folder that is filled only when the suite ends | `execution.routes.ts` `/:id/scenarios` |
| 2 | The log viewer loads a finished run's whole log as one block: no line numbers, no paging | `LogViewer.tsx`, `useRunLog` |
| 3 | Cinema frames stop after 10 minutes at the defaults (every 5 s, cap 120) | `env.ts:70-71` |
| 4 | The schedule clash check compares start times only (30 min): it passes a long run that overlaps and refuses two short ones that do not | `schedules.service.ts:15` |
| 5 | The status board is one tree per project, platform and variant: two saved executions would overwrite each other | `scenario-state.model.ts:73` |
| 6 | The Devices page does not refresh on its own | `DevicesPage.tsx:256` |
| 7 | Deleting a schedule has no confirmation | `SchedulesPage.tsx:114` |
| 8 | "Broken" is drawn teal; the comment beside it says amber | `RunDetailPage.tsx:76-80` |
| 9 | The agent writes no log file (its output goes to whatever started it), yet the rollout panel points admins at "its agent log" | `agent-launcher.ts:111` |
| 10 | The installed-apps view shows the version code only; the agent never collects the version name | `agent/device-actions.ts` |
| 11 | A run needs exactly one device; "run all platforms x variants" has nowhere to get devices from | `execution.routes.ts:58-60` |
| 12 | A weekly schedule holds one time of day; the reference fires most schedules twice a day | `schedules/cadence.ts` |

## Cheap wins (data we already hold)

- Threshold colours on the CPU / RAM / disk bars; device count and Appium state per host.
- Host filter, search and sort on Devices (the API already takes a host filter).
- Build number, branch and commit title on the build table (stored in provenance).
- Auto-refresh on Devices; a confirmation on schedule delete; the right colour for "broken".

## Largest pieces of work

1. **Scheduler model**: several times a day, several targets per schedule, a record per fire. Everything on the scheduler and assistant screens needs it.
2. **Duration and clash engine**: measured p50 / p90 per schedule, interval overlap instead of start-time distance, a structured refusal. Then the verdict banner, forecast, timeline, suggestions.
3. **Live step events** from the test runner, so a running scenario shows its steps; with it, the Scenarios panel during a run and cinema synced to scenarios.
4. **Log with line numbers and paging**, then the jump from a failure to its line.
5. **Saved executions** with their own status tree.

## Do not copy from the reference

It has real flaws, recorded in each area's README. The main ones: a green "agents online" tile while most agents are stale; a forecast that counts a fire time already past; a progress bar that disagrees with its own label; staleness in raw minutes; a cron reading that drops one of two fire times; "off" and "never read" drawn the same in the flag and permission editors; a permanent direct link behind the install QR code; a production badge in green.

## Decisions for the owner

1. Schedules as a **list of times** (small, no dependency) or **full cron** (needs a library)? Both researchers who looked at it recommend the list.
2. An amber **"tail risk"** state on the verdict banner (starts clean, may overlap if the run is slow), or only clear and clash?
3. The clear-state banner colour: the photos show green; confirm if the live app differs.
4. Tightening the clash check will refuse some schedules that pass today. Accept that as a behaviour change?
