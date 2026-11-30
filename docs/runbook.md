# Runbook: symptom → check → fix

For an operator with the lab in front of them. Each entry is a symptom someone actually saw, the one check that tells the causes apart, and the fix. Log lines are quoted as the hub or agent prints them.

## Devices

| Symptom | Check | Cause → fix |
|---|---|---|
| A device shows **offline** but is plugged in | Hosts page: is its host's heartbeat strip red for the last minutes? | Host stopped heartbeating → restart the agent on that host (`npm run agent`). Strip green but device offline → `adb devices` on the host; `unauthorized` means the phone's USB-debugging prompt was not accepted. |
| Device card says **apps unknown** | Is the device offline? | Offline devices never report installs; it is not "nothing installed". |
| **Appium not answering** on the card | Device card Appium line, then `curl http://<host>:<port>/status` on the host | Port held by an orphaned Appium → stop it, or clear the device's `appiumPort`. Driver missing → `appium driver install uiautomator2`. |
| Card health line says **stale** | Agent log for `health of <udid> failed` | adb cannot reach the device → Reconnect adb (device page) or replug. |
| A device stays **In use** after its run finished | Device card claim line names the run; is that run finished? | The hub stopped between the run ending and releasing the device → the lock sweep releases it within a minute of the hub running again (hub log: `Released 1 device lock(s) held for runs that had already ended`). |
| **Device busy** (409 `DEVICE_BUSY`) on an install | Device card claim line | A run or another person holds it → wait, or ask them to release. Installs take the lock by design. |
| Screenshot fails "did not return a PNG" | Is the screen off or a secure window (password, payment) showing? | Wake the screen (Power) or leave the secure screen; Android blocks capture of secure windows. |

## Hosts and agents

| Symptom | Check | Cause → fix |
|---|---|---|
| Agent prints **`MACHINE_ID_CONFLICT`** (409) | Hosts page: the host card shows the conflict and the other hostname | Two machines share an id → give one its own `MACHINE_ID`, or stop the agent on the other machine. |
| Agent prints **`AGENT_BLOCKED`** (403) | Hosts page: host shows Blocked | An admin removed the host → unblock it on the Hosts page if it should return. |
| Header shows **N hosts · M stale** with M > 0 | Hosts page heartbeat strips | Missed minutes at one time on every host → hub or network outage; on one host only → that agent. |
| Agent warns **Protocol mismatch** | Hosts page version notice | Agent and hub from different releases → update the older side. |
| Two agents fight over one host | `~/.mobile-hub-agent/` lock file | A second agent with the same `MACHINE_ID` refuses to start; stop the duplicate. |
| Hosts → Agent releases: a host stays **behind** the rollout | Its `<root>/launcher.log`; `<root>/bad.json` | A run was in flight (it moves once idle); the install failed (log says why, often npm or network); or the release died within 2 min of starting and was rolled back (named in `bad.json`, never retried on that host) → fix and pack a new release. |

### An iOS host (macOS)

An agent on a Mac finds iOS devices on its own (`AGENT_DISCOVERY` unset; `ios` for iOS only, `adb` for Android only). It needs Xcode 15 or newer and its command-line tools (`xcode-select -p` prints a path).

- **Simulators:** only booted ones are reported (`xcrun simctl boot <udid>`). A build for a simulator is a zipped `.app` or an `.ipa` built for the simulator.
- **Physical devices:** paired with this Mac (trust it once over USB), Developer Mode on (Settings → Privacy & Security), and either on USB or on the same network. A device missing any of these is not reported. The `.ipa` must be signed for that device (development or ad hoc profile listing its UDID); otherwise the install fails with the reason from `devicectl`.

### Installing an agent, and rolling out new ones

1. On the hub (or CI): `node scripts/pack-agent.mjs --out <dir>` builds a release tarball and records its SHA256 and size in `<dir>/manifest.json`. Set `AGENT_RELEASES_DIR=<dir>` on the hub.
2. On a new host (Node 22 and npm installed; it needs the npm registry, and GitHub for the git dependencies): download `<hub>/api/agent-releases/install-agent.js`, then `AGENT_TOKEN=<an agent credential> node install-agent.js --hub <hub url> --root <dir> [--service]`. It verifies the tarball against the manifest's SHA256 and size before unpacking, installs into `<root>/releases/<version>/`, points `<root>/current.json` at it and writes `<root>/.env`. Add `MACHINE_ID` and other agent settings to that `.env`.
3. Run `node <root>/launcher.js`, or with `--service` use the printed command to start it at login (systemd user unit, launchd agent, or a Windows logon task; written, never activated by the installer).
4. To roll out: Hosts → Agent releases → pick a release, or **sync all** for the newest. Each idle host's agent downloads it, verifies it, installs it beside the running one and restarts into it on a 2 minute trial; if it exits in that time the launcher puts the previous release back.

## Runs

| Symptom | Check | Cause → fix |
|---|---|---|
| Run failed **dependency install failed** | Run log, install stage | `ETARGET` is retried once automatically (stale registry metadata); a second failure is real → check the lockfile and registry access. |
| Run failed **no tests matched** | Run's suite / tag | The selection matched nothing on that branch → check the tag or feature path exists on the branch. |
| Run failed **hub restarted** | Hub log for `SIGTERM received` (parent pid, uptime) | The hub restarted mid-run (deploy, `tsx watch` reload in development) → rerun; results already written were kept. |
| Run **queued** for a long time | Run list "#n waiting for device" | The device is held → it starts when released; a device offline more than a few minutes fails the run instead. |
| Run stuck **running** far past its time | `EXECUTION_MAX_RUN_MINUTES` | The run is killed at the limit (`run_timeout`); raise the limit only for genuinely long suites. |
| Schedule did not fire | Schedules tab: last outcome | `skipped` means the previous fire was still queued or running; `failed` shows the reason; nothing means the scheduler is off (`SCHEDULER_ENABLED=false`) or the execution module is disabled. |

## Builds and downloads

| Symptom | Check | Cause → fix |
|---|---|---|
| Install stuck at **downloading** on a slow link | Agent log for `Download retry` | Downloads resume from the partial file and retry with backoff; a stall of 60 s triggers a retry. Persistent failure → check the host can reach the hub (or the build's origin). |
| Build marked **corrupt** | Builds page | Size or checksum did not match → refetch the build; the source served a truncated file. |

## Hub

| Symptom | Check | Cause → fix |
|---|---|---|
| Pages show **Can't reach the hub** | `curl http://<hub>:3000/api/health` | Hub down or proxy misrouting → start the hub; behind a proxy, see `deployment.md` § Behind a reverse proxy. |
| Live logs or progress **freeze** behind a proxy | Proxy config | Response buffering on → disable it for `/api`, allow WebSocket upgrade on `/ws`. |
| Production boot refuses with a secret error | Hub log | A placeholder `JWT_SECRET` or agent token → set real values (never commit them). |
