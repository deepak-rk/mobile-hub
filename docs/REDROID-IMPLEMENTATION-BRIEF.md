# Redroid cloud proof — brief for Claude

Use this file as the only source for review, replan, analysis, and implementation.

**Your job**
1. Review the decisions and flag anything factually wrong for 2026.
2. Replan only if a constraint below is broken.
3. Analyse risk (kernel, runner size, cost, Appium isolation).
4. Implement **Phase 0 only** unless the human explicitly asks for Phase 1+.

Do not invent a Railway / Render / Fly / Cloud Run deploy. Those cannot run Redroid.

---

## 0. Goal

Prove that the official `redroid/redroid` image boots and answers `adb` on **free** infrastructure.

This is **not** a replacement for the Mac Studio Android AVDs. It is a density / cost experiment.

Later optional work (Phase 1–2): 4–8 Redroid instances on a **Linux ARM VM you control**, wired into the existing Appium isolation model.

---

## 1. Lab context (do not break this)

Host: Mac Studio, Apple Silicon, 64 GB, 16 logical cores.

Rebuild spec (`REBUILD-specification.txt`, 19 Aug 2026):

- 6 parallel sessions: **4 Android emulators + 2 iOS simulators**
- **One Appium process per device** (the whole point of the rebuild)
- Static ports only. Nothing allocated at runtime.

| Device | Platform | Appium | systemPort / WDA | MJPEG | ADB console |
|---|---|---|---|---|---|
| Pixel_7 | android | 4723 | 8201 | 9201 | 5554 |
| Pixel_9_Pro_XL | android | 4724 | 8202 | 9202 | 5556 |
| Pixel_10 | android | 4725 | 8203 | 9203 | 5558 |
| Pixel_10_Pro | android | 4726 | 8204 | 9204 | 5560 |
| iPhone_16e | ios | 4727 | 8101 | 9101 | — |
| SAM_17_Pro | ios | 4728 | 8102 | 9102 | — |

Source of truth for ports: `config/devices.json`.

Other spec rules that still apply if Redroid is ever attached:

- P1 isolate by process, not by lock
- P2 static allocation
- P8 prepare devices before any session
- `skipServerInstallation: true` after prep
- One session per Appium server
- Monitoring out of process
- macOS host scripts must be BSD, not GNU — **that applies to Studio scripts only**, not to the Ubuntu GitHub runner

Memory budget on the Studio today: 4 AVDs ≈ 14 GB (2 GB guest + ~1.5 GB QEMU each). That is why Redroid was investigated.

---

## 2. Decisions already made

Do not reopen these unless you have a 2026 counter-fact.

1. **Redroid is lighter than an official AVD only on Linux.**  
   AVD on the Studio: ~3.5–5.5 GB each (API 37 images can force 4 GB guest).  
   Redroid: ~0.7 GB idle, ~1.2–2.0 GB with an app + UiAutomator2.  
   Reason: Android userspace on the **host Linux kernel** via `binder` / `ashmem` or `memfd`. No QEMU, no second kernel.

2. **Waydroid is the wrong shape.** One LXC desktop session, wants Wayland. Not a 4-slot Appium farm.

3. **Redroid / Waydroid do not run on macOS or Windows Docker Desktop.**  
   Docker on Mac/Windows is a hidden Linux VM (LinuxKit / WSL2). That guest kernel does not ship `binder_linux`. `--privileged` cannot invent a kernel module.  
   Stock Microsoft WSL2 kernel also lacks binderfs unless you rebuild it.

4. **There is no Redroid for iOS.**  
   iOS Simulator already shares the Darwin kernel (that is the light path). It only exists on macOS. Corellium is a paid ARM hypervisor, not a container. QEMU-t8030 / Inferno is research (iOS 14 class), not Appium.

5. **Free “container” PaaS cannot run Redroid.**  
   Railway, Render, Fly Machines, Cloud Run, Koyeb, Hugging Face Spaces, Colab: no host `modprobe`, no usable `--privileged` + binder. Image pulls, boot dies on `/dev/binder`.

6. **Free path that works is a Linux VM you control, or GitHub Actions x86.**  
   - GitHub Actions `ubuntu-latest` **x86**: `$0` smoke test. Log-only. VM dies at job end.  
   - Oracle Always Free Ampere A1: **2 OCPU / 12 GB** after the June 2026 cut. 1–2 instances. Capacity lottery. Use `_64only` images.  
   - AWS `t4g.small`: 750 compute hours/mo free through **31 Dec 2026**, but disk + public IPv4 ≈ **$4–7/mo**.

7. **4–8 Appium-loaded Redroids do not fit on free tier.**

   | Slots | RAM | vCPU | Oracle 2/12 | t4g.small 2/2 | Realistic box |
   |---|---|---|---|---|---|
   | 1 | 4 GB | 2 | Yes | Barely | GHA or Oracle |
   | 4 | 8–10 GB | 4–8 | Idle maybe; parallel Appium no | No | Hetzner CAX31 8C/16G ≈ €21–25/mo |
   | 8 | 16–20 GB | 8–16 | No | No | CAX41 16C/32G ≈ €41–48/mo or RK3588 board |

8. **Multi-instance ADB host ports must be odd:** `5555, 5557, 5559, 5561…`  
   `adb` scans odd ports in the emulator range. Mapping the second container to `5556` makes it invisible.

9. **Never publish 5555/tcp to `0.0.0.0`.** ADB on a public IP can compromise the container and the host. Bind `127.0.0.1` and SSH-forward.

10. **On an x86 GitHub runner the guest ABI is `x86_64`, not `arm64-v8a`.** ARM-only APKs will fail without a native-bridge image. Do not treat a green GHA job as “Pixel farm works.”

---

## 3. What you should implement first (Phase 0)

Create a **public** GitHub repository containing exactly one workflow file.

- Trigger: `workflow_dispatch` only. No `push`, no cron.
- Input: `instances` = `1` or `4`.
- Runner: `ubuntu-latest` (x86). **Never** `ubuntu-24.04-arm`, **never** `ubuntu-slim`.
- Public repo runner size: 4 vCPU / 16 GB / 14 GB disk, unlimited minutes.
- Private repo runner size: 2 vCPU / 8 GB, 2,000 minutes/month on GitHub Free, then ~$0.006/min Linux. If the repo is private, default `instances` to `1` and do not promise 4.

This job is a **log-only proof**. Nobody can `adb` / `scrcpy` / Appium into it from the Mac Studio. The VM is destroyed when the job ends.

---

## 4. File to create

Path:

```text
.github/workflows/redroid-smoke.yml
```

Use this YAML verbatim. Change it only if the 2026 runner image is missing `linux-modules-extra` or `binder_linux`, and document the change.

```yaml
name: redroid-smoke

on:
  workflow_dispatch:
    inputs:
      instances:
        description: "1 or 4 Redroid containers"
        required: true
        default: "1"
        type: choice
        options:
          - "1"
          - "4"

jobs:
  smoke:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - name: Host kernel (must be x86_64)
        run: |
          set -eux
          uname -m
          echo "binderfs:"
          grep binder /proc/filesystems || true

      - name: Load binder / ashmem
        run: |
          set -eux
          sudo apt-get update
          sudo apt-get install -y linux-modules-extra-$(uname -r) android-sdk-platform-tools
          sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"
          sudo modprobe ashmem_linux || true
          lsmod | grep -E 'binder|ashmem' || true
          grep binder /proc/filesystems

      - name: Start Redroid
        run: |
          set -eux
          N="${{ inputs.instances }}"
          IMAGE=redroid/redroid:12.0.0_64only-latest
          start_one() {
            local name="$1" hostport="$2"
            sudo docker run -d --name "$name" --privileged --pull always \
              -p "127.0.0.1:${hostport}:5555" \
              "$IMAGE" \
              androidboot.redroid_width=720 \
              androidboot.redroid_height=1280 \
              androidboot.redroid_dpi=320 \
              androidboot.redroid_gpu_mode=guest \
              androidboot.use_memfd=1
          }
          start_one redroid1 5555
          if [ "$N" = "4" ]; then
            start_one redroid2 5557
            start_one redroid3 5559
            start_one redroid4 5561
          fi
          sudo docker ps

      - name: Wait for ADB
        run: |
          set -eu
          N="${{ inputs.instances }}"
          PORTS="5555"
          [ "$N" = "4" ] && PORTS="5555 5557 5559 5561"
          idx=1
          for port in $PORTS; do
            ok=0
            for i in $(seq 1 36); do
              adb connect "127.0.0.1:${port}" >/dev/null 2>&1 || true
              if adb devices | grep -q "127.0.0.1:${port}[[:space:]]*device"; then
                echo "UP ${port}"
                ok=1
                break
              fi
              sleep 5
            done
            if [ "$ok" != "1" ]; then
              echo "FAILED ${port}"
              adb devices
              sudo docker logs "redroid${idx}" | tail -80
              exit 1
            fi
            idx=$((idx + 1))
          done

      - name: Props
        run: |
          set -eu
          N="${{ inputs.instances }}"
          PORTS="5555"
          [ "$N" = "4" ] && PORTS="5555 5557 5559 5561"
          adb devices
          for port in $PORTS; do
            echo "===== ${port} ====="
            adb -s "127.0.0.1:${port}" shell getprop ro.build.version.release
            adb -s "127.0.0.1:${port}" shell getprop ro.product.cpu.abi
            adb -s "127.0.0.1:${port}" shell getprop ro.hardware
          done

      - name: Logs on failure
        if: failure()
        run: |
          sudo docker ps -a
          for c in redroid1 redroid2 redroid3 redroid4; do
            echo "===== logs ${c} ====="
            sudo docker logs "$c" 2>/dev/null | tail -100 || true
          done
```

Optional tiny README in the same repo (not required for Phase 0):

```markdown
# redroid-smoke

Actions → redroid-smoke → Run workflow → instances = 1 first.

Must stay on ubuntu-latest (x86). ARM runners have no binder.
```

---

## 5. How to run / pass / fail

1. Push the workflow to `main`.
2. GitHub UI → Actions → **redroid-smoke** → **Run workflow**.
3. First run: `instances = 1`.
4. Wait 3–8 minutes (image pull dominates).
5. Only if that is green, run `instances = 4`.

### Pass

```text
UP 5555
List of devices attached
127.0.0.1:5555    device
```

and a release string plus `x86_64` ABI.

For 4: `UP 5555` `UP 5557` `UP 5559` `UP 5561`.

### Fail table

| Log | Cause | Fix |
|---|---|---|
| `Module binder_linux not found` | ARM or slim runner | Force `runs-on: ubuntu-latest` |
| `Binder driver '/dev/binder' could not be opened` | Module not loaded | Keep `linux-modules-extra` + `modprobe` steps |
| Never `UP 5555`, timeout | Boot hang / crash | Read “Logs on failure” |
| `abi = x86_64` and ARM APK install fails | Expected on this runner | Not a Phase 0 failure |
| 3rd/4th container `offline` on private repo | 2 vCPU / 8 GB too small | Use public repo or `instances=1` |

---

## 6. Out of scope for Phase 0

Do not implement any of this unless asked:

- SSH / scrcpy from the Mac Studio into GitHub Actions
- Persistent farm
- Appium / UiAutomator2 on the runner
- Play Store / GApps / Magisk
- Pixel skins, Play Integrity
- iOS anything
- Oracle / AWS / Hetzner provisioning
- Changing `devices.json` on the Studio
- Cron

---

## 7. If Phase 0 passes — next options (do not implement yet)

### Phase 1 — one always-on Linux VM, one Redroid

Oracle Always Free A1 if capacity exists: Ubuntu 24.04 aarch64, `VM.Standard.A1.Flex`, **2 OCPU / 12 GB**, SSH 22 from the operator IP only, ADB bound to `127.0.0.1:5555`.

```bash
sudo apt update
sudo apt install -y docker.io android-sdk-platform-tools linux-modules-extra-$(uname -r)
sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"
sudo modprobe ashmem_linux || true
sudo docker run -d --name redroid --privileged --restart unless-stopped --pull always \
  -v ~/redroid-data:/data \
  -p 127.0.0.1:5555:5555 \
  redroid/redroid:14.0.0_64only-latest
```

Studio tunnel:

```bash
ssh -N -L 5555:127.0.0.1:5555 ubuntu@<VM_IP>
adb connect 127.0.0.1:5555
```

On Ampere / Graviton / CAX always use `_64only`. Mixed images have panicked 64-bit-only ARM hosts.

### Phase 2 — 4 slots on a paid box (CAX31 class)

`docker-compose.yml` on the VM. Odd ports. Separate `/data`. Localhost bind.

```yaml
services:
  d1:
    image: redroid/redroid:14.0.0_64only-latest
    privileged: true
    restart: unless-stopped
    ports: ["127.0.0.1:5555:5555"]
    volumes: ["./data1:/data"]
    command:
      - androidboot.redroid_width=720
      - androidboot.redroid_height=1280
      - androidboot.redroid_dpi=320
      - androidboot.redroid_gpu_mode=guest
      - androidboot.use_memfd=1
  d2:
    image: redroid/redroid:14.0.0_64only-latest
    privileged: true
    restart: unless-stopped
    ports: ["127.0.0.1:5557:5555"]
    volumes: ["./data2:/data"]
    command: ["androidboot.redroid_width=720","androidboot.redroid_height=1280","androidboot.redroid_dpi=320","androidboot.redroid_gpu_mode=guest","androidboot.use_memfd=1"]
  d3:
    image: redroid/redroid:14.0.0_64only-latest
    privileged: true
    restart: unless-stopped
    ports: ["127.0.0.1:5559:5555"]
    volumes: ["./data3:/data"]
    command: ["androidboot.redroid_width=720","androidboot.redroid_height=1280","androidboot.redroid_dpi=320","androidboot.redroid_gpu_mode=guest","androidboot.use_memfd=1"]
  d4:
    image: redroid/redroid:14.0.0_64only-latest
    privileged: true
    restart: unless-stopped
    ports: ["127.0.0.1:5561:5555"]
    volumes: ["./data4:/data"]
    command: ["androidboot.redroid_width=720","androidboot.redroid_height=1280","androidboot.redroid_dpi=320","androidboot.redroid_gpu_mode=guest","androidboot.use_memfd=1"]
```

If attaching these to the Studio farm later, **add new rows** in `devices.json`. Do not steal Pixel AVD ADB console ports `5554/5556/5558/5560`. Suggested extra Android rows:

| Device | Appium | systemPort | MJPEG | ADB udid |
|---|---|---|---|---|
| Redroid_1 | 4729 | 8205 | 9205 | 127.0.0.1:5555 |
| Redroid_2 | 4730 | 8206 | 9206 | 127.0.0.1:5557 |
| Redroid_3 | 4731 | 8207 | 9207 | 127.0.0.1:5559 |
| Redroid_4 | 4732 | 8208 | 9208 | 127.0.0.1:5561 |

Still one Appium process per device. Still prepare before session. Still `skipServerInstallation` after UA2 is pushed once.

SSH tunnel all four ports. Enable binderfs on the host if container 5+ cannot open `/dev/binder` (`grep binder /proc/filesystems` should show `nodev binder`).

### Phase 3 — 8 slots

Same pattern, ports `5563 5565 5567 5569`. Needs CAX41 or an RK3588 8C/16G+ board. Not Oracle Always Free.

---

## 8. Cost snapshot (2026-09)

| Path | Compute | Realistic monthly | Persistence |
|---|---|---|---|
| GHA public + `ubuntu-latest` | $0 | $0 | Job only |
| GHA private Free | 2,000 min | $0 until cap | Job only |
| Oracle A1 2/12 | $0 if sized correctly | $0 + capacity risk | Always-on 1–2 slots |
| AWS t4g.small | $0 compute to 2026-12-31 | ~$5–7 disk+IPv4 | 1 slot |
| Hetzner CAX31 | paid | ~€21–25 | 4 slots |
| Hetzner CAX41 | paid | ~€41–48 | 8 slots |

---

## 9. Claude instructions

1. Review section 2. If a runner image or Oracle limit changed after 5 Sep 2026, patch the workflow and say what changed.
2. Do not “simplify” by deploying to a container PaaS.
3. Do not merge four Redroids onto one Appium process. That is the failure mode the rebuild exists to kill.
4. Do not replace Pixel AVDs or iOS simulators on the Studio as part of Phase 0.
5. Implement section 4 (the workflow file). Optionally add the three-line README.
6. Stop. Report:
   - repo path / branch
   - how to click Run workflow
   - what a green log looks like
   - whether the repo is public (4-instance viable) or private (1-instance only)
7. Wait for the human before Phase 1.

---

## 10. Do not list

- `runs-on: ubuntu-24.04-arm`
- `runs-on: ubuntu-slim`
- cron / `schedule:`
- `-p 5555:5555` without `127.0.0.1:`
- host port `5556` for a second container
- one Appium for N Redroids
- Redroid inside Docker Desktop on the Mac Studio
- “iOS Redroid”
- 4–8 instances on Oracle Always Free
- treating GHA `x86_64` as a Pixel 10 substitute
