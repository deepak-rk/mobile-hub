# 10 — Emulator proxy audit

## Purpose
In a lab where devices must reach the network through a corporate proxy, show per host whether the upstream proxy is reachable and per Android emulator whether its HTTP proxy setting is present — and fix a missing one in one click. A missing proxy setting makes every test on that emulator fail on network calls, which looks like an app bug.

## Anatomy
(191820)
1. Section header "● EMULATOR PROXY" + an amber outlined pill "CHECK" (the aggregate state: worst child); hairline; right side "per host · 5 hosts" (grey italic) and an outline button with refresh icon "Re-check".
2. Table, bordered container. Columns: "Host", the proxy client's name (a vendor name in the reference), "Android devices", "State", and an unlabelled last column (actions/notes, right-aligned).
3. Host rows:
   1. Chevron (right = collapsed; the hub row is expanded — the pointer covers its chevron). Status dot (amber for the hub, green for OK hosts, grey for off), host name bold, a small grey tag "HUB" for the hub; for agents, mono IP after the name.
   2. Probe cell: shield-check icon + "reachable · probe 200" in green (hub); agents show "reachable" (no code); off hosts show a crossed-shield icon + "not configured" in grey.
   3. Android devices: phone icon + "3/4 ok" (hub, expanded) or a bare count "3", "6".
   4. State pill: "CHECK" amber filled, "OK" green, "OFF" grey; uppercase, small.
   5. Last column on off hosts: right-aligned grey italic reason "no <proxy client> running on this host".
4. Child rows under the expanded hub, indented:
   1. Small dot (green / red), device model name (bold) + emulator serial in mono.
   2. Proxy value in mono "10.0.2.2:10000" (10.0.2.2 is the emulator's alias for the host machine's loopback) or "—" when missing.
   3. "set 12/1/2026" — date only, US format, no time.
   4. State "OK" green or "MISSING" **red filled** (strongest emphasis on the page).
   5. A filled blue "Fix" button on the MISSING row only, far right.
5. The MISSING row still shows "set 12/1/2026" — the setting was applied once and later lost (emulator wipe or cold boot without persistence). That is the real failure mode this screen catches.
6. Only 5 hosts listed: the hub and the 4 online agents. Offline hosts are left out, with no note.

## States and variants
- Aggregate CHECK — SEEN. OK / OFF aggregates — INFERRED.
- Host OK, CHECK, OFF — SEEN. Host probe failing (proxy client installed but upstream unreachable) — INFERRED; would need its own red state.
- Device OK, MISSING — SEEN. Device with a *wrong* value (set to another address) — INFERRED; should be its own state ("differs"), not OK.
- Fix in progress / failed — INFERRED.
- Expanded / collapsed — SEEN.

## Interactions
- Chevron expands a host to its emulators (only Android emulators; physical devices and iOS do not appear).
- "Re-check" re-runs the probes for all hosts.
- "Fix" sets the proxy on that emulator (presumably `adb shell settings put global http_proxy <host>:<port>`).
- Status dot meaning: the dot follows the **proxy state**, not host liveness — an online host that is "not configured" gets a grey dot. Easy to misread next to the Fleet tab where dots mean liveness.

## Data it needs
- Config: whether the lab uses a proxy at all, the expected device-side value (`host:port` as seen from the emulator), and a probe URL. **Nothing in our config today** (`backend/src/config/org-config.schema.ts` has no proxy section; the only proxy handling is passing `HTTP(S)_PROXY` through the installer env, `backend/src/agent/release-install.ts:101`).
- Per device: current `settings get global http_proxy`, when it was last set and by whom — new fields on `Device` (e.g. `proxy: { value, expected, checkedAt, setAt }`).
- Per host: probe result (HTTP status + latency) — new field on `Host`.
- Fix: a new device action `kind: 'set_proxy'` in `backend/src/common/device-actions.ts` (the discriminated union at line 30 already carries `appearance`, `font_scale`, `location` — same shape of work).

## Copy
- Header: "Emulator proxy · 1 host needs attention".
- Device row: "Proxy 10.0.2.2:10000 · set 1 Dec, 14:03" (locale date, with time).
- Missing: "Missing — tests will fail on network calls" + "Set proxy".
- Off host: "Proxy not used on this host" rather than naming a vendor client.
- Offline hosts: list them as "offline — not checked", don't drop them.

## Our status
**Missing.** No proxy config, no audit, no fix action. Accountability row: "Per-emulator HTTP proxy audit per host … 'G' … Only matters where emulators sit behind a proxy; config-driven when built; plan 11.1, low" (`docs/accountability-2026-11.html:394`). The device page's connection panel in the reference also shows the proxy line (prior notes, Devices area) — not ours either.

## Research
- Android emulator networking: 10.0.2.2 is the host loopback alias; `-http-proxy` at launch or `settings put global http_proxy` at runtime (https://developer.android.com/studio/run/emulator-networking, https://developer.android.com/studio/run/emulator-commandline). A `-http-proxy` launch flag survives cold boots, which removes the "MISSING after wipe" failure at the source — prefer it where we start the emulator.
- Expandable rows: APG treegrid is heavy; a disclosure button per host row (`aria-expanded`, `aria-controls`) over a nested list is simpler and accessible (https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/).
- Aggregate state in the header: same roll-up rule as 03 (error > warning > unknown > ok).
- Fix buttons on rows: name them with the target ("Set proxy on <device>") for screen readers.

## Realistic build plan
1. Config — `devices.android.proxy: { value, probeUrl }` in `mobilehub.org.yaml` schema, off by default; the Proxy tab hidden when unset. **S**.
2. Agent — read `settings get global http_proxy` during device discovery (Android only) and report it in the device sync; probe the upstream from the host on a slow interval. **M**. Risk: physical devices on Wi-Fi need a different value; scope to emulators first.
3. BE — store per-device proxy state + per-host probe; compute OK / missing / differs / unknown. **S**.
4. BE+agent — `set_proxy` device action, admin/operator only, value taken from config, never from the request. **S**.
5. Agent — when the agent launches emulators itself, pass `-http-proxy` so the setting survives restarts. **S**. Dep: our emulator launcher path.
6. FE — Proxy tab: host rows with disclosure, device rows, Set proxy, Re-check. **M**.
7. Tests: value parsing (`:0`, `null`, empty), differs vs missing, action refuses a request-supplied value. **S**.

## Acceptance checks
- With no proxy configured, the tab does not appear.
- An emulator whose setting was cleared shows "Missing" within one sync, and "Set proxy" fixes it and the row turns OK on the next read-back (not optimistically).
- A device with a different value shows "Differs", not OK.
- Offline hosts appear as "not checked".
- The Set proxy request body cannot choose the proxy value.
