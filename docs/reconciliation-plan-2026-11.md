# Reconciliation plan — learnings from a production device farm (2026-11-21, rev 2)

**Source.** A 6-page architecture reverse-engineered from a production mobile device farm in this same domain: ~1,090 non-merge commits over four months, 76 numbered lessons, a 15-row critical-failures ledger, fix-on-fix chains, replacement chains, an adoption timeline and an open-issues list. **Only architecture and lessons are carried in** — no organisation, host, repository, product, brand or people names.

**Mockups.** `docs/ui/mockups/earlier/before-after.html`.

**Revision 2.** Rev 1 was written from a half-resolution read of the photos with four of six pages upside down. It got the gist and missed most of the detail. Rev 2 comes from a verbatim transcription of every box (54 native-resolution tiles), cross-checked against this repo's code. §0 records what rev 1 got wrong.

---

## 0. What rev 1 missed or got wrong

| Rev 1 said / omitted | Reality |
|---|---|
| "Runner env is ad-hoc" | Wrong. `run-environment.ts` already injected `APPIUM_HOST/PORT/BASE_URL`, `DEVICE_UDID`, `PLATFORM`, `PLATFORM_VERSION`. The real gaps were narrower: **no base path**, **configured env overrode per-run values**, no `AUTOMATION_NAME`/`RUN_ID`. |
| Listed farm "rules" as advice to adopt later | 13 of them were **live bugs in this code**, found by checking each against the source. All fixed in `e2d4507` (§2). |
| Omitted the failure ledger's lesson that *outcomes are the hardest thing to keep correct* | The farm's outcome ("pass") was destroyed by four separate writers over three months (§1). This repo had three of the four. |
| Omitted concurrency guards, cache atomicity, zero-test detection, run timeouts, stale-results clearing, raw-results persistence, emulator boot gating, debounced device eviction | All present here as bugs or gaps — §2, §4. |
| Omitted the "a fix that was not the last fix" chains | Six documented chains (TLS override, results copy, health timeouts, CPU metric, log transport, device identity). Each teaches "verify the fix against the real failure, not the symptom". §5. |
| Proposed "one app per deployment" without noting the farm itself is mid-way to multi-project | The farm has multi-project design docs (last week of its history) and multi-entity execution groups. The decision stands, but the model must keep `app.id` stamped on every run/build so multi-app is additive later (§6). |
| Did not separate what this repo already does *better* | §7 — auth/RBAC, per-agent credentials, compound device identity from the first schema, shared-capture streaming. |

---

## 1. The central lesson: keeping a recorded outcome correct

The farm's ledger shows a single "pass" being turned into a "fail" by four different writers, each found and fenced separately:

1. **Cleanup deleted the results** before they were read (results lived inside the per-run checkout).
2. **A reporting error skipped the status update** (the update sat inside the report's try block).
3. **Restart recovery marked every interrupted run failed** — including runs whose results were already on disk.
4. **A duplicate worker** re-ran a finished run; its setup failure overwrote the real pass.

Its fix set is now: results persisted first · status update always runs · repair from saved results · atomic claim · late-failure guard. This repo had (1)-equivalent (raw results never persisted), (3)-equivalent (blanket recovery, no repair path), and the precondition for (4) (non-atomic writes) — fixed in §2 except the repair path, which is Phase 2.

---

## 2. Bugs fixed in this pass (commit `e2d4507`, 428 tests, each with a regression test)

| # | Farm lesson / incident | Bug here | Fix |
|---|---|---|---|
| 1 | Duplicate worker overwrote a pass (critical) | Status writes were read-modify-`save()`; a cancel racing the dispatcher was lost while the run executed; a late failure could overwrite a pass | Atomic `queued→preparing` claim; conditional cancel; `setStatus` refuses to leave a terminal status and unmarks the path so a later `save()` cannot replay a stale copy |
| 2 | Zero-test detection | Exit 0 with zero tests → `passed` | Results dir present but empty → failed (precondition) |
| 3 | Results deleted with the checkout (critical) | Raw `allure-results` read in place, then deleted | Copied **whole** (attachments too — the farm's narrower copy lost steps and screenshots) to durable artifacts before anything else in cleanup |
| 4 | Wrong results shown | Results already in the checkout counted as this run's | Results/report dirs cleared before execute |
| 5 | Cleanup poisoned the npm cache (critical) | Direct copy into the final dir; hit = "dir exists" | Temp dir + completion marker + rename; unmarked dir = miss, replaced |
| 6 | Max run duration + stale-run sweep | No timeout on the test command | `EXECUTION_MAX_RUN_MINUTES` (120) |
| 7 | Agent offline → fail fast | Runs on a long-offline device queued forever or died slowly at Appium startup | Fail as precondition after 2 min offline, at trigger and in the dispatcher |
| 8 | Install job queued > 3 min with agent offline → fail | Queued install/uninstall targets waited forever | Failed with reason when the host has been offline > 3 min |
| 9 | Cancel semantics | Cancelling a run not executing in this process did nothing and leaked | Ownership tracked; an orphan is cancelled directly |
| 10 | Devices vanished on one failed probe (lesson 56) | One failed `getprop` dropped the device → hub marked it offline **and released its lock under a running execution** | Last-good record; 2-poll eviction grace; emulators only after `sys.boot_completed=1`, sticky |
| 11 | Global base-path cache 404'd every remote run (critical) | `/wd/hub` resolved for health checks, dropped before the runner | Path carried on the endpoint; `APPIUM_PATH` + full `APPIUM_BASE_URL` injected |
| 12 | Workspace env kept a hardcoded remote host (lesson 21) | Org-wide configured env overrode per-run `APPIUM_HOST`/`DEVICE_UDID`/`PLATFORM` | Per-run values always win; `AUTOMATION_NAME`, `RUN_ID` added |
| 13 | Credentials in example env (security) | Placeholder `JWT_SECRET`/`AGENT_TOKEN` passed length checks → a verbatim copy ran production with a public signing key | Refused in production |
| 14 | ~98 % of the log was access logs | Agent heartbeat/sync/frames/progress at `info` (~800k lines measured) | Agent routes log at `warn` |

Not live-verified: Docker/Mongo was down this session. First thing once it is back (§8).

---

## 3. Model & config corrections (decided; Phase 1)

1. **One app per deployment.** Trigger form has no project picker. The `/execution/projects` endpoint stops folding run-history strings into the selectable list (that is the source of the "multiple projects" seen in the form). **Done (2026-11-22):** the form offers declared projects only and shows a single one read-only. Deviation: the endpoint still lists history names, because the analytics filter needs them for past runs; the form filters instead.
2. **Platform is a run input**, not a project property. An app declares `platforms: [android, ios]`; build and device lists follow the run's platform. **Done (2026-11-22):** `platforms` (legacy `platform` still read); the device picker filters by it and a trigger on another platform is a 400 `PLATFORM_NOT_SUPPORTED`. The form has no build picker, so there is no build list to filter yet.
3. **Variant** (the farm's "entity") as an optional run dimension: `variants:` in app config → picker + `VARIANT` env. The farm also derives tags from it and groups executions by platform × variant — adopt both when the runner status tree lands. **Done (2026-11-22)** except the derived tags and grouping (Phase 3): picker, `VARIANT` env, stored on the run, copied by rerun; required when declared, rejected when not.
4. **Config split**: org file = platform concerns; app file = the app, its platforms, variants, automation repo, runner env. Per-host Appium wiring leaves YAML (agent env; the hub stores the reported endpoint per device — already does). **Done 2026-11-28** (owner answered the three questions): `projects:` belongs in `mobilehub.project.yaml` (still loads from the org file this release, with a warning); `build:` is allowed in the app file (each app has its own build source); the hub's Appium host is `HUB_APPIUM_HOST` (YAML `appium.host` still applies this release, with a warning). Example files moved accordingly.
5. ~~`framework` → `runner` + `framework`~~ **Done** (legacy `framework: appium` still loads as wdio + cucumber); driver derived from platform (done in the env).
6. ~~Remove the dead `envFile` key~~ **Done** (now a config error, not silently ignored).
7. **Seed config from code, prove it with a golden diff** (farm lesson 72: config written from summaries had ~30 wrong values). Any example YAML in this change is copied from the schema with file:line references and checked by a test that loads it. **Partly done:** both example files load through the real loader in a test.

---

## 4. Capabilities to build (phased)

### Phase 2 — execution correctness (what remains after §2)
- **Repair from saved results** (`resync`): rebuild a run's outcome from its persisted raw results; restart recovery uses it instead of a blanket "failed" when results exist. Repair only — never fails anything for absence. **Done 2026-11-22:** restart recovery uses it (already-failed tests stay `test`/`test_assertion`; a run is never called passed after a restart), and `POST /api/execution/:id/resync` re-derives a finished run (live-checked).
- **errorClass** taxonomy: `device_offline · install_failed · test_assertion · network_timeout · appium_session · build_missing · cancelled · unknown` (keep `failureKind` as the attributable/non-attributable projection). **Done 2026-11-22.** Deviation: five classes added because real failure points had no home and would all read `unknown` — `checkout_failed`, `dependency_install_failed`, `no_tests_matched`, `run_timeout`, `hub_restarted`. `install_failed` is produced by the app preflight stage (added 2026-11-22).
- **App preflight** stage: is the bundle on the device? else wait for any in-flight install on that device → download + install → re-verify. Fail-fast `install_failed`/`build_missing`. Resolve the device by host + udid. **Done 2026-11-22** (`app-preflight.ts`, stage `app_preflight`, class `install_failed`). Deviation: "on the device" is read from the hub's install history, not from the device (the hub has no adb to it); an app removed by hand still reads as installed, and the runner's `app` capability stays the backstop.
- **Prep semaphore**: bound concurrent dependency installs per hub (farm: 3; parallel npm installs peak 1.5–3 GB RSS each). **Done 2026-11-22** (`EXECUTION_PREP_CONCURRENCY`, default 3; waiting is logged and cancellable).
- **Bare repo + worktree per run** with a fetch mutex and stale `.git/*.lock` cleanup; boot prune of orphaned worktrees keeps logs and results. **Done 2026-11-22** (`repo-checkout.ts`; branch now validated at trigger; live-checked).
- **Stage model**: add the result-collection/release stage already recorded as REIMPLEMENT. **Done 2026-11-22** (`collecting` stage; live run: 8 s of cleanup now visible).
- **Executor field** on every run (`{ kind: 'hub' | 'agent', machineId }`) for the scale path. **Done 2026-11-22** (`executor: {kind: hub, machineId: HUB_MACHINE_ID}`, default hostname).

### Phase 3 — execution visibility
- **Runner status tree**: execution group (platform × variant, shared group id) → suite → feature → scenario/outline row; each node `status, runId stamp, updatedAt, rerunHistory`. Writers and rules exactly as the farm learned them: **Built 2026-11-23** (`scenario-status/`; Board tab). Deviations: no suite level (a scenario is identified by feature + name; a suite is only a selector), node statuses `ready/scheduled/executing/completed/failed`; a run selected by tag or named suite marks nothing at schedule; its scenarios appear as each one finishes.
  - `markRunScenarios` (schedule / executing / prep failure) — `failed` never overwrites this run's completed/failed.
  - `updateFromResults` (run end) — newest result per name by stop time (retries), passed/skipped → completed, failed/broken → failed, leftover executing → failed.
  - resync — repair only.
  - live log parser — in-flight state from the run log; **never return a capped parse as final** (lesson 60). **Done 2026-11-24, from the results folder rather than the log** (`live-results.ts`): the reporter writes one result file per finished test, which is structured, where the log is not. Incremental, capped per poll, never final; and the final summary now says when it read only part of the files (`truncated`), so unread tests are not failed.
  - Bubble-up precedence: running → executing · scheduled/queued → scheduled · all ready → ready · all completed → completed · all failed → failed · else partial.
- Rerun failed-only, rerun with comment (history), bulk rerun/cancel, "clear stuck" (reset to ready). **Failed-only done 2026-11-23** (`rerun-selection.ts`; selection by feature file + exact scenario name; refused, not widened, when a failure cannot be pinned down; failed-only reruns left out of analytics outcome queries, kept in device utilization). Rerun comment done 2026-11-23 (`rerun.comment`). Bulk rerun/cancel done 2026-11-23 (`/bulk/rerun`, `/bulk/cancel`, a result per id). Clear stuck done 2026-11-23 (`POST /status-tree/clear-stuck`). Duplicate detection done 2026-11-23 (409 `DUPLICATE_RUN`, `allowDuplicate`).
- Combined per-execution report: merge + dedupe by history id; failure evidence = screenshot of the **failing step**, not the first image (lesson 61). **Failure evidence done 2026-11-22** (`failureEvidenceOf`, `GET /:id/evidence/:file`, Failed tests list); combined results done 2026-11-23 (`GET /:id/combined`, newest result per test across the rerun chain); **merged Allure done 2026-11-30**: the chain's raw results as one zip, and a merged HTML report built on the hub when `ALLURE_CLI` is set.
- Count summaries always include broken and total (lesson 65). **Done 2026-11-22** (total now visible on the run page).

### Phase 4 — device interaction & device config
- Remote control (tap/swipe/type, home/back/rotate), screenshot, reboot, reconnect, wipe/reset — agent-pulled jobs. **Remote control done 2026-11-24** (Android: keys, tap/swipe in screen fractions mapped by the agent from the current display size, typing, rotate confirmed from the display, reboot; agent long-poll, ~0.5 s per action). **Screenshot, reconnect and clear-app-data done 2026-11-29** (same job pipeline: a screenshot is a PNG the agent uploads to its job, refused unless it is a PNG for that job's own claimed screenshot job, once; served only to signed-in users; swept with the jobs after 24 h. Reconnect waits for `get-state` = device. Clear app data reads `pm clear`'s answer, since an unknown package still exits 0 on older Android). A full emulator wipe needs a restart with `-wipe-data` and is not a running-device action.
- **Device-config jobs**: durable Mongo record (queued → running → succeeded | failed | timed-out | interrupted, 24 h TTL), late results accepted, result route keyed on the durable id (lessons 42–44); `dryRun`, Idempotency-Key, refuse production environments. **Job record built 2026-11-24** (`DeviceJob`, used by remote control: states, TTL, late results, id-keyed result route, dryRun, Idempotency-Key). Refuse-production waits for the config jobs it applies to.
- **One busy-lock key for one phone** across app-setup, device-config, install and execution — derived from the resolved owner (lesson 41: two guards keyed differently never saw each other). Partly 2026-11-24: device actions require the requester to hold the phone's lock (the same lock a run takes) and refuse during an install; installs themselves still take no lock.
- Post-install setup: permissions and env flags. Device tooling quirks to design in from the start:
  - `pm grant` of an undeclared permission exits 0 and does nothing → **read state back** (`dumpsys package`) (lesson 36).
  - Some permission classes cannot be granted → `skipped`, not `failed` (lesson 39).
  - `pm list packages x` is a prefix match → compare the exact line; substring ≠ identity (lesson 29).
  - simulator privacy/plist: correct on disk ≠ reloaded — the shell must restart (lesson 64).
  - `adb screenrecord`: one per physical device → shared bus.
- Device state (simulator): appearance, orientation, text size, location, biometrics.

### Phase 5 — fleet & ops
- Agent registry with `blocked` tombstone; deregistration survives the next heartbeat. **Done 2026-11-24** (`Host.blocked`; block/unblock routes; heartbeat, device sync and job poll refused with 403 `AGENT_BLOCKED`; everything the host held released at once).
- **Machine identity**: `MACHINE_ID` env → OS machine id → persisted file → hostname hash, same algorithm on hub and agent. **Done 2026-11-28, differently** (`agent/machine-identity.ts`): MACHINE_ID, else the id persisted on first start (the hostname). Not the OS id: ids stay readable and existing hosts keep theirs. The OS id is sent hashed as a fingerprint; a second machine using a live host's id gets 409 `MACHINE_ID_CONFLICT`. The hub's own id is unchanged.
- **Single-instance guard keyed on identity, never on a port** (lesson 40: a port fallback defeated it and two agents at different commits fought). **Agent done 2026-11-24** (`agent/instance-lock.ts`, a lock file per MACHINE_ID holding the pid). Not covered: the hub, and two hosts given the same id.
- Heartbeat payload with `protocolVersion`, system metrics (sample CPU twice — a single sample is a since-boot average), capabilities, and a pushed device-health snapshot (served from the snapshot, not live probes through proxies). **Partly done 2026-11-28:** `protocolVersion` both ways (mismatch warned by the agent, flagged on the Hosts page); CPU from two samples, cores, memory. Still to do: capabilities beyond today's, the pushed device-health snapshot. **Both done 2026-11-29:** toolchain in the heartbeat (`agent/toolchain.ts`); device health pushed with the device sync (`agent/device-health.ts`, about once a minute per Android device, unreadable fields null) and served from `device.health`, never probed live.
- Fleet view: per-agent version vs hub, RAM/CPU/disk bars, the hub shown as a host not an agent. **Done 2026-11-29** (`GET /api/hosts/hub`, `hubVersion` on the host list, version notice; deploy history waits for a deploy mechanism).
- Scheduler: 60 s tick behind a **server** flag (a client flag leaves the timer firing — lesson 57); each fire claimed by atomically advancing `nextRunAt`; self-contained targets re-derived on edit (lesson 68); conflict guard (same device within 30 min → 409); update allow-list (never `$set` a raw body); pre-warm the app 30 min ahead, skip busy devices. **Done 2026-11-29** (`modules/schedules/`): `SCHEDULER_ENABLED` + the execution toggle, read per tick; claim by conditional update on the current `nextRunAt` (two racing ticks fire once); fires missed while the hub was down are skipped, not replayed; interval or weekdays-at-time in an IANA zone; target re-validated on edit and commands resolved at each fire; 409 `SCHEDULE_CONFLICT` within 30 min on one device over the next week; `.strict()` allow-list for edits; pre-warm installs the build once per fire and skips offline, busy or already-installed devices; outcome recorded per fire (started/queued/skipped/failed).
- Notifications (run completed/failed, device offline/busy/released) and an activity log. **Anything a progress panel shows must have its own job record** (lesson 52); never coerce "no measurement" to 0 % (lesson 53). **Done 2026-11-29** (`modules/activity/`): one durable record per event (unique dedupe key), written best-effort by the code that makes the change (run end in `setStatus`, device sync, lock and release, lock expiry, stale-host sweep, failed schedule fire); routine events (locks) are logged but not counted; unread is per user since a "seen" mark that only moves forward; header bell + Activity page; 30-day TTL.
- Resumable build downloads (Range, retries, stall window) on agents; a verify that fails or returns empty is **unknown**, never "not installed" — never delete install records on absence of evidence. **Downloads done 2026-11-29** (`agent/resumable-download.ts`, both via-hub and direct-from-origin; the hub's artifact route serves `Range` with 206/416): a retry asks for the bytes after the `.part`, a 200 restarts, a 416 drops the part; 60 s stall window instead of the 5-min total timeout that killed large builds; backoff retries; a part left after the last retry is kept for the next attempt. Verify was already right: a check that cannot run is unknown (done with a warning), and nothing deletes install records; a clean `pm path` with no output stays evidence the package is absent.

---

## 5. Fix-on-fix chains — the meta-lesson

| Area | First fix | Why it was not the last |
|---|---|---|
| Heartbeat transport | Disable keep-alive / custom agent for "socket hang up" | Replaced the enterprise TLS agent → every heartbeat failed cert checks for 25 days |
| Results copy | Persist before cleanup | Then narrowed to result JSON only → lost steps and screenshots |
| Health timeouts | Raise timeouts | Reverted to fast-fail; real fix: serve a pushed snapshot |
| CPU metric | `top` idle % | That is a since-boot average → sample twice |
| Log transport | SSE | Proxy buffering showed "0 lines" → flush hack → REST tail |
| Device identity | udid → udid+host → udid+machineId → cache keys → preflight lookups | Legacy unique index still colliding |

Rule: a fix is verified against the **failure it addresses, reproduced**, not against the symptom disappearing. Most of this repo's own last nine bugs were the same shape (`docs/LESSONS.md`).

---

## 6. Decisions (2026-11-21)

1. **One app per deployment.** Stamp `app.id` on every run/build so multi-app stays additive (the farm itself is starting multi-project).
2. **Variant as an optional run dimension**, added in Phase 1.
3. **Runners on the hub**, scale path recorded: `executor` on every run from day one; per-executor prep semaphore; move to agent execution when the hub's concurrent-run ceiling or the hub→agent Appium network path is the bottleneck, via the existing pull model.
4. **Model first, then features**, each phase live-verified on real hardware.

## 7. Keep — where this repo is already ahead

- Real end-user auth and viewer/operator/admin RBAC (the farm has none; it is its top open risk).
- Per-agent revocable credentials (the farm uses one shared secret).
- Compound `{machineId, udid}` uniqueness from the first schema (the farm still carries a legacy bare-udid index).
- Shared-capture streaming, agent-local capture, JPEG, backpressure.
- Durable artifacts split from the ephemeral workspace; boot orphan recovery for runs, builds and stream sessions.

## 8. Next actions

1. **Live-verify §2** once Docker is back: a real run (claim, results persisted, zero-test path with a non-matching tag), a cache snapshot interrupted mid-copy, an `adb` blip during a run (lock must survive), a placeholder-secret production boot (must refuse).
2. Phase 1 (§3), ending with a real Android run from the new trigger form.
3. Rules from the farm already enforced by this pass go into `backend/CLAUDE.md` once Phase 1 lands (atomic transitions; never overwrite a terminal outcome; unknown ≠ none; temp + rename for shared caches; per-run env always wins).

---

## 9. Gaps found by the accountability pass (`docs/accountability-2026-11.html`)

Items that apply here but were in neither this plan nor the code. Ordered by risk.

**Correctness / safety**
1. ~~Installs skip the device lock~~ **Done 2026-11-28** (owner decided: installs take the lock). Each free target is locked for the install (`install:<runId>`), all or nothing; released on done/error, renewed by progress, swept when a target ends any other way. A device held by a test run (other than that run's own app preflight), by someone else, or by another install is refused with 409 `DEVICE_BUSY`. Uninstalls still take no lock.
2. ~~Feature switches do not stop server timers~~ **Done `4359c4f`.** The toggles were never read at all; routes and timers now honour them; `98b48b3` hides switched-off modules in the frontend too.
3. ~~`AGENT_APPIUM_HOST` loopback default~~ **Done `4359c4f`:** a loopback report from a remote request uses its source address.
4. ~~CSP is disabled~~ **Done `50a2bd7`** (per-route policies); `33841d9` lets the sandboxed report fetch its own data in production.
5. ~~No CI workflow~~ **Done `88f19e9`** (backend on ubuntu + windows, frontend); green on every push since `3f90f0c`.

**Execution**
6. npm install: one ETARGET retry (**done 2026-11-29**: once, only for ETARGET / "No matching version found", logged), fetch timeouts; load check that invalidates a bad cache entry; seed from the nearest complete entry on a miss. **Corrected 2026-11-30:** the cache is moved into a run and back by rename instead of copied (a copy took 37 to 50 s on Windows, longer than the install), and on an exact hit `npm ci` is skipped, since the key covers package.json, the lockfile, platform and Node. Live: restore 0.3 s, install skipped, whole run about 50 s (was 110 to 220 s). The earlier "skip the cache under `npm ci`" fix had left every run installing cold.
7. Shared (server-side) execution presets — per-browser presets exist; test impact from git diff; CSV export; artifacts zip; KPI gauges. **Artifacts zip done 2026-11-30** (`GET /:id/artifacts.zip`, streamed, no new dependency). **Shared presets done 2026-11-30** (`/api/presets`, keyed by name; browser presets uploaded once, kept locally if that fails). **CSV export done 2026-11-29** (`GET /api/execution/export.csv`, list filters, formula-safe cells; History tab link). **Analytics CSV done 2026-11-30** (`GET /api/analytics/export.csv?report=`). **Test impact and KPI meters done 2026-11-30** (`/projects/:id/impact`; Today meter list on the Trigger tab).

**Devices / fleet**
8. Stream concurrency cap and staggered capture starts. **Done 2026-11-29:** the per-host cap already existed (`ANDROID_STREAM_CAP`, iOS simulator cap 8); capture starts on one host are now spaced by `STREAM_START_STAGGER_MS` (default 750), in request order, and a second viewer arriving during the wait joins the same capture.
9. verify-requests (list installed bundles from the agent, unknown ≠ none). **Done 2026-11-29** (`list_packages`, a read-only device job: no lock, allowed during a run; up to 64 KB of JSON; a failure reads as unknown).
10. Agent build pre-staging; device-health page. **Pre-staging done 2026-11-29** (heartbeat reply lists, per app installed on the host in the last 14 days, its newest ready build, at most 3; the agent caches each once per run in the background; `AGENT_PRESTAGE_BUILDS`). Device health is on the card and table; a dedicated page is not built. (A multi-device view already exists.)
11. Agent service install, self-update/deploy with rollback, SHA256 tarball installer; physical iOS install target. **Done 2026-11-30** (iOS built and unit-tested, awaiting a Mac to run on: `sources/ios-discovery.ts`, `ios-installer.ts`): `scripts/pack-agent.mjs`, `install-agent.js` (SHA256 + size, `current.json` by atomic rename), `launcher.js` (trial + rollback + bad list), heartbeat offers the admin's rollout to idle hosts, service definitions for systemd/launchd/Windows; see the runbook.
12. Log the source of SIGTERM. **Done 2026-11-29** (Node cannot see the sender; the shutdown log carries parent pid, uptime, and whether systemd or PM2 launched it).

**Docs / process**
13. Reverse-proxy note: SSE must not be buffered (`X-Accel-Buffering: no`). **Done 2026-11-29** (`docs/deployment.md` § Behind a reverse proxy).
14. Symptom → check → fix and log-line → cause runbooks. **Done 2026-11-29** (`docs/runbook.md`).
15. Add "review by feature, by artefact, by user journey" to `docs/SELF_REVIEW.md` (Lesson 73). **Done 2026-11-29** (§2a).
16. Frontend: lazy routes (**done 2026-11-29**: viewers, run detail and analytics are split out; analytics alone was 398 kB); runtime override for client feature flags (Lesson 59). **Override done 2026-11-30** (`?features=analytics:off`, per browser, with a banner).

**Found by the 2026-11-22 verification and device-level pass — all done:** suites follow the chosen branch (`f137197`), the form starts on the remote default branch (`b69330d`), branch checkouts are de-duplicated and pruned (`8e5d68d`); trigger picker and presets keyed by host (`a0e7afc`); install notes shown as "Done with warning" (`f137197`, tested `495e794`); cancel during cache restore (`ecc6324`); `stop.mjs` orphan watchers (`acd8c4a`); backend healthcheck (`361e234`); emulator stability (`16a7aed`).

The Unverified rows were all resolved by a code check (`3466d8c`).

---

## 10. Gaps found by reading the reference farm's own screens (2026-11-29)

**Source.** 14 photographs of the reference farm's running UI (Devices in both themes, Infrastructure, Execution current + history, a run detail). Earlier revisions of this plan were built from its *architecture* pages; this section is built from the *product*. Same rule as §0: architecture and lessons only — no organisation, host, product, brand, entity or people names are carried in. Screens rendered in `docs/ui/mockups/`.

Three of these are features with no equivalent anywhere in this plan or in `docs/accountability-2026-11.html`. The rest are presentation contracts worth copying, or data we already hold and do not surface.

### 10.1 Absent from both the plan and the code

| # | What the reference has | Why it matters here | Where it lands |
|---|---|---|---|
| 1 | **A "cinema" tab on run detail** — a fourth tab beside Overview / Scenarios / Log, replaying a run visually | We built failure evidence (one screenshot of the failing step, §4 Phase 3). Cinema is the larger idea: the run as a sequence. Our shared-capture streaming already produces frames; nothing retains them per run | **Done 2026-11-30**: frames every 5 s during the run (cap 120, Android), stored with the run; Cinema panel |
| 2 | **In-product guided tours recorded from the real app** — a step list with per-step durations, step tooltips over live UI, keyboard stepping, a notes toggle | This is how the farm onboards. For an open-source tool whose adoption depends on a stranger understanding it in five minutes, it is arguably a headline feature, not a nicety | **Done 2026-11-30** (owner: yes): getting-started tour over the live UI, keyboard, notes, seen-once (`features/tour/`) |
| 3 | **Per-device run-health strip** — the last N run outcomes as dots on the device card | We store every run with its device. We have never surfaced "is this device flaky" at the point where someone picks a device. One query, large payoff | New — small, Phase 2/3 |

**Done 2026-11-30:** the reference's Scenarios tab, as a Scenarios panel on run detail (`GET /api/execution/:id/scenarios` from the kept raw results: steps with time each, nested commands, failing step and error, tags, parameters, screenshots), and an HTML Allure report built for every run that writes raw results.

**Done 2026-12-02 (Critical 9, hub half):** a second hub on the same database is refused at boot by a lease (`modules/hosts/hub-lease.ts`), before boot recovery could fail the first hub's runs.

### 10.2 Data we already hold and do not show

| # | Reference behaviour | What we have | Gap |
|---|---|---|---|
| 4 | Installed apps shown as icons + count on the device card | Install history per `{machineId, udid}` | Surface it on the card, so "which build is on this phone" is answered before claiming it |
| 5 | Run list shows a **stacked pass/fail bar** per run, plus a **failure-reason column** | `summarizeAllureResults` counts total/passed/failed/broken/skipped; `errorClass` on every failure | Presentation only. Show the bar, and show `errorClass` + message rather than a bare status |
| 6 | A **Source** column distinguishing where a run came from | `triggeredBy` and `executor` exist | We cannot currently say *manual vs schedule vs rerun vs API* in one column. Derive a `source` projection |
| 7 | Appium reachability reported as **latency in ms**, not just up/down | `/hosts/appium-ready` returns a boolean | Record the probe round-trip; "ok · 81 ms" and "ok · 1900 ms" are different operational facts |
| 8 | Agent capability chips naming the **toolchain** (Xcode version, XCUITest, ADB, device-bridge, installed iOS runtimes) | §4 Phase 5 says "capabilities beyond today's" without naming them | This is the list. Adopt it verbatim as the capability payload |

### 10.3 Presentation contracts worth copying

9. **Status summary tiles with a left colour bar** on every list page (Devices: available / in use / offline; Execution: running / queued / passed / failed), each carrying a count, a coloured label and a one-line caption. Consistent across pages.
10. **Sections grouped by state with counts** (`AVAILABLE · 26`) rather than one flat list with a status column.
11. **A state guide** pairing every state with the action it implies ("Available → install a build or view live", "Offline → reconnect or reboot"). Cheap, and the only on-screen thing that tells a new user what to *do*.
12. **A four-segment stage strip per running run**, each segment carrying its own measurement, with the in-flight segment marked. Our stage model is richer than the reference's (we have `app_preflight` and `collecting`); the strip must flex to six segments without becoming a smear. **Done 2026-11-30** (`components/StageStrip.tsx`, on every live run in the list).
13. **An inline live-log tail** (last few lines) on each running run in the list, so the list answers "is it moving" without opening the run.
14. **A 60-minute heartbeat histogram per host.** The single highest-value component observed. A dead agent reads as a run of broken ticks, an intermittent one as a speckled strip — *when* it broke, not just that it is down. Needs rolling heartbeat retention per host, which §4 Phase 5 does not currently ask for.
15. **Grid / Table / Multi-view** as one three-way switch on Devices. We have a multi-device view; it is not reachable as a peer of the list.
16. **A persistent fleet-health indicator in the header** (`12/12 agents stale`) alongside the environment badge. We have the activity module; we do not have an always-visible "is the lab healthy" signal.
17. **Short run ids as the primary handle** (`84185`) with the full id available but not shown.
18. **Code-version and toolchain-version tables with a "sync all" action.** (Corrected 2026-12-03: ours is one release for the whole fleet; there is no per-host "sync now", no step progress and no live log.) **Done 2026-11-30**: code versions in Hosts → Agent releases (sync all); toolchain versions in Hosts → Fleet toolchain (drift from the fleet majority marked; no sync, the hub cannot install SDKs). This is the UI for the agent self-update / deploy gap already recorded in §9 items 11 and in the accountability page as `Agent self-update`, `Tarball installer`, `deploy-requests`. Worth noting the reference has the *screen* and not the mechanism either — both tables render "no agents have reported version info yet".

**Done 2026-11-30:** item 9 is met by the readout row (`docs/ui/direction-plan.md` replaces hero tiles with it); items 10 and 11 (Devices grouped by state, each with the action it implies); item 13 (log tail under each started run).

**Done 2026-11-29:** items 3 (run-health strip), 4 (installed builds on the card; both from one `GET /api/devices/overview`), 5 (result bar + failure reason), 6 (`source` on every new run: manual / schedule / rerun) and 17 (short run ids).

**Done 2026-11-29:** items 7 (Appium latency per device), 8 (toolchain chips: adb, emulator, Appium and drivers, Xcode, iOS runtimes), 14 (60-minute heartbeat strip per host) and 16 (agents online in the header).

### 10.4 What the screens confirm we already got right

- A run showing **"started 2397m ago" while still `Running`** is a 40-hour run nothing reaped. `EXECUTION_MAX_RUN_MINUTES` (§2 item 6) is the fix, and the reference is live evidence of the failure it prevents.
- **"12/12 agents stale"** with every agent quiet: the ghost-reaper and stale-host sweep (§2 item 10, `markStaleHostsOffline`) address exactly this.
- **"Sign in · soon"** in the header: the farm still has no end-user auth. §7's claim that our auth/RBAC is ahead is confirmed from its own UI.
- The reference runs **both themes**. Our `tokens.css` already does; the badge-contrast fix (`9437379`) means ours passes in both, which the reference's amber-on-cream chips would not.

### 10.5 Open question for the owner

**Answered 2026-11-30: yes.** Variant is a top-level filter on Execution and a badge on every run row.


The reference exposes **entity** (its name for our `variant`) as a top-level filter on Execution and as a badge on every run row. §3 item 3 added `variants:` as an optional run dimension but deliberately deferred grouping to Phase 3. The screens suggest variant is not an optional extra there — it is the primary way runs are organised. Worth deciding whether variant becomes a first-class filter before Phase 3.

---

## 11. Second, full pass over the reference screens (2026-12-03)

**Source.** 64 photographs of the reference farm, every screen this time: device live view (capabilities, installed apps, app setup, permissions), fleet (hosts, versions, proxy, agent logs, deploy progress), builds (catalogue, list, detail, contributors, changelog), execution (current runs, run detail in every state, cinema live and replay), scheduler (list, detail, past fires, edit, the scheduling assistant in all four modes) and the runner (saved executions and their summary). Features only; no organisation, host, product, entity or people names. Each item is a row on page 8 of `docs/accountability-2026-11.html` (45 rows: 1 fixed, 17 present or partly present, 25 gaps, 2 not applicable). Checked against the code, not against memory.

What this pass found that §10 did not: the reference's scheduler and runner are much larger than ours, and its run detail is live at the step level. Most of the rest we already have.

### 11.1 Devices
1. **Console tab** — the device log streaming on the live view. A read-only device job; same pipeline as `list_packages`.
2. **Permission editor per device** — every runtime permission as grant / revoke, the current state read back from the device, only the ones picked are changed, edits behind an explicit unlock. Today permissions are granted only at install, from config.
3. Stream mode and FPS / latency on the viewer (small).
4. Per-emulator proxy audit with a fix action (only for labs behind a proxy; low).

### 11.2 Fleet
5. **Agent logs from the hub** — a capped, masked, read-only tail per source (agent, Appium, errors). Logs never leave the host today, which is the first thing support asks for.
6. **Drain** — stop new work on a host without blocking it.
7. Deploy progress: steps, countdown and live log for a release rollout (the rollout itself is built).

### 11.3 Builds
8. **Show the build metadata we already store**: build number, branch, commit title, build type; search; relative / absolute dates. Data is in `provenance`; presentation only.
9. Catalogue totals (count, disk) and a Downloaded view.
10. Contributors, team breakdown and a commit changelog between builds — needs the commit range from the source control host.
11. QR / link install to a physical device outside the lab — signed, short-lived link only.

### 11.4 Run detail
12. **Live step detail**: the running scenario and its steps as they happen. Needs the runner to report steps before a test ends (a reporter hook or the log), not just finished result files.
13. **Progress as scenarios** "N of about M", M from the last comparable run, labelled as an estimate.
14. **Error → exact log line**: the scenario error links to its line; the log viewer jumps to the failure, shows the line count, loads older pages from the end.
15. **Cinema synced to scenarios**: the current scenario and steps beside the frame, previous / next scenario, fullscreen, keyboard, resume live.
16. Install sub-step progress.

### 11.5 Scheduler (largest gap)
17. **Several targets per schedule**, one fire launching all of them; a **fire record** with its runs, pass rate and a bar across them (past fires).
18. Run now, Prewarm now, Duplicate; owner shown as Triggered by.
19. Cron with a reading in words, presets, jitter, pause until.
20. **Scheduling assistant**: measured p50 / p90 per schedule from its history, a 7-day forecast through p90, a per-device timeline, suggestions (move a fire, swap a device) with preview and apply, device picks explained, a per-host capacity view. Build order: forecast (read-only, uses data we hold) → timeline → suggestions → capacity → plain-language input last.

### 11.6 Runner
21. **Saved executions**: a named, editable definition (branch, suite, variants, tags, platforms) run again as Run N, edits apply from the next run. Builds on shared presets and variant groups.
22. Execution summary: progress, not-run count, per-platform and per-variant pass-through.

### 11.7 Confirmed by this pass
- Remote control: the reference ships it switched off with a target date; ours works on Android.
- Agent onboarding: the reference shows Add agent as coming soon; we have per-agent credentials.
- The reference marks unfinished features as "coming soon, depends on X" instead of showing zeros — the same rule as lesson 53 (no measurement is not 0).
- A stage table with the error on the failing stage, a run-level error banner, and broken counted apart from failed: all already here.

### 11.8 Component research and corrections (2026-12-03)

The pass above listed features. It did not record states, emphasis or the small things (a pill that appears in one state only, a caption, a disabled button), and it got some details wrong. Each area was then studied component by component: `docs/research/reference-farm/` (8 areas, one file per component; its README says how far each kind of claim can be trusted).

**Corrections to 11.1–11.7**
- "Pass-through" on the runner summary means *ran*, not *passed*; the gauge is progress, not pass rate. The STATUS column counts scenarios, not runs.
- "Select all (15 of 19)" on build detail is the devices on agent hosts, not "compatible devices".
- "13:40 → 15:09 · no change" in a suggestion is the run's start to its p90 end, not a move; the suggestion card also appears when everything is clear (it spreads load).
- Our installed-apps view shows the version code only. Our cinema is a panel, not a tab. Our agent rollout is fleet-wide, not per host.

**Defects in our own code found by the research (each verified, each a row on accountability page 8):** the Scenarios panel is empty during a live run; the log viewer loads a whole log as one block; cinema frames stop after 10 minutes; the schedule clash check compares start times only; the Devices page does not refresh itself; schedule delete has no confirmation; "broken" is teal, not amber; the agent writes no log file; a weekly schedule holds one time of day; the status board is per project, so saved executions would collide.

**Order of work** (replaces the order implied above): small defects first (refresh, confirmation, colour, Scenarios during a run), then the scheduler model (several times, several targets, a fire record), then the duration and clash engine with the verdict banner, then live step events, then the log with line numbers.
