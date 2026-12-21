# TPTS v1.0 - Technical Documentation

Thermal & Power Tuning System for Android device thermal management, stress testing, and power optimization.

> End-user quick start is in `README.md`.

## Quick Start (Windows, Technical)

1. **Run TPTS**: Double-click `start.bat`.
   - Starts the local backend server and opens the dashboard at `http://localhost:8080`.
   - This starts the dashboard only; it does not yet connect an Android device.

2. **Connect Device**:
   - Enter the device IP in the **Device Connection** panel.
   - Click **Establish ADB Link**.
   - The Go backend prepares `iotools` and the MSR device node.
        - Wait for status `[Connected]`, then open **Manual Tune** to load the real PL1/PL2 defaults. PL4 is not changed.

3. **Pre-Test Setup**:
   - Verify device connection status shows `[Connected]` (system ready for tuning & monitoring)
        - On connection, TPTS runs `svc power stayon true`; it repeats the command and waits for success before Auto Tune. This keeps Android awake only while connected to external power, so leave the test device on AC. The setting persists after TPTS disconnects; restore Android's default with `svc power stayon false`.

4. **Tune or Test**:
        - Use **Live Monitor** to view real-time temperature, power, fan, and selected thermal-zone metrics.
          During Stress Test or Auto Tune, **Live** and **Auto Tune** remain accessible and metric checkboxes can be changed without changing the test. If monitoring was not already running when the test started, CSV columns remain fixed to the initial selection; later changes affect the display only.
        - Use **Manual Tune** to change PL1/PL2, lock or release the fan, or edit the thermal HAL JSON. **Apply & Verify** checks the held setting and displays a **Run Result**. Verify checks network access each time: online runs Aquarium + stressapptest; offline runs stressapptest. Both workloads are selected by default on the Stress page and are not unchecked based on connectivity. Default Verify duration is 60 seconds.
        - Use **Stress & Auto Tune**: step 1 selects the workload, step 2 sets the optional Auto Tune limits, step 3 has **Start Stress Test** (workload only) and **Start Auto Tune** (Geekbench baseline, PL1 MAX search, and throttle profile).
        - Before a stress test, TPTS closes Chrome and Settings, returns to the Android launcher, and clears background app processes.
        - WebGL Aquarium runs Chrome in fullscreen; system bars are restored when the test completes or is stopped.
        - **WebGL Aquarium** is served from the device-local TPTS server and runs offline in Chrome at 60 FPS with a 1024 × 1024 canvas; choose 1 to 30,000 fish.
        - Click **Start Stress Test** and review Temperature, Power, and Throttle Status for the selected duration.
        - To benchmark, switch the Workload mode to **Geekbench 7**, choose the CPU/GPU benchmark, and click **Start Geekbench**. Geekbench runs alone (other stress workloads are disabled; the backend also enforces this), and telemetry records until it completes.

## Quick Start (Linux, Technical)

1. Extract the full release ZIP and run `bash start.sh`.
        - `start.sh` restores exec bits (some unzip tools drop them), starts `proxy/tpts_backend_linux_amd64` with `nohup`, waits for `/healthz`, and writes `logs/backend.log`.
        - The backend uses `proxy/adb` when present, otherwise `adb` on `PATH`.
2. In dashboard, set device target IP (for example `10.225.75.45:5555`) and click **Establish ADB Link**.

## Quick Start (Android Local Device, Technical)

1. Copy the extracted `TPTS` folder to the device, for example `adb push TPTS /data/local/tmp/`.
2. Start local backend on Android:
        - `sh /data/local/tmp/TPTS/start_android.sh`
        - If run from another location (such as noexec `/sdcard`), the script first copies the folder to `/data/local/tmp/TPTS` (falling back to `su 0`) and re-runs from there.
        - The script starts the backend that matches the device CPU (`uname -m`): `proxy/tpts_backend_linux_amd64` on x86_64, `proxy/tpts_backend_android_arm64` otherwise. Connecting from Windows or Linux pushes the same choice to the device by `ro.product.cpu.abi`, and reports in the System Log when that backend does not start.
        - The backend runs under `nohup` (log: `logs/backend.log`), so it keeps running after `adb shell` exits.
3. The script opens `http://127.0.0.1:8080` in the device browser.
4. In dashboard target input, enter `local`, then click **Establish ADB Link**.

Windows fallback: if `stress_apk/` is missing, selecting the **Geekbench 7** mode runs `download_geekbench.bat`, which downloads the public Release asset with the built-in `curl.exe` (no GitHub CLI or sign-in needed).

### Cross-Platform Runtime Rules

- **Windows/Linux host mode**: backend uses ADB to connect and control Android target device.
- **Android local mode**: backend executes local shell commands directly on the same device (no ADB hop).
- **Android local stress tests**: TPTS closes Chrome for a clean workload run, then closes all workload tabs and reopens `http://127.0.0.1:8080` when the test finishes or is stopped.
- UI is the same `app/index.html`; it must be opened through backend server, not by opening file directly.

### Tuning Default Value Load and Reset

- After device connection, the UI auto-runs `iotools` reads from the device. On the first successful read, it saves the complete original `0x610` and `0x601` values to `/data/local/tmp/tpts_power_limit_defaults` on the device.
- This device-side baseline remains available after an ADB disconnect or dashboard reconnection. **Reset to System Default** restores the saved `0x610` and PL1/PL2 MMIO values without a reboot; it does not write `0x601` or PL4.
- Register decode mapping:
  - **MSR 0x610** bits **[0:14]** ➔ **PL1**
  - **MSR 0x610** bits **[32:46]** ➔ **PL2**
        - **MSR 0x601** bits **[12:0]** ➔ **PL4**
- PL1/PL2 parsed values are shown beside each input. The PL4 read remains internal for compatibility; there is no PL4 input or write.

#### Power limit setting vs Now

Each **PLx Setting** row in Thermal Tune shows two values:

- **Input box**: the value **Apply Power Limits** writes. It starts at the saved system default and changes only when you edit it, apply it, or Auto Tune adjusts PL1.
- **Now: X W** (right side, also the PL1/PL2 cards): the value the device is enforcing now. On devices that expose `/sys/class/powercap/intel-rapl-mmio:0`, this is **min(MSR, MMIO)**; otherwise it is the MSR `0x610` value.

**Apply Power Limits** writes PL1/PL2 to MSR `0x610` and, when available, `intel-rapl-mmio:0/constraint_0/1_power_limit_uw`. Reset restores these limits only. PL4 is never written. The CPU enforces the lower of MSR and MMIO; Thermal HAL can still lower PL1 through a bound power-cap device.

`Now: 15 W (limited)` in amber means the device is below the value TPTS last applied (or the saved default if nothing was applied), so another controller lowered it. On Android desktop devices this is usually the thermal HAL: for example, on `10.225.75.53` (lapis), `init.lapis.rc` sets PL1 to 25 W at boot, and `/vendor/etc/thermal/lapis/thermal_info_config.json` defines a `package-0` power-cap cooling device (25 W down to 13 W in 0.5 W steps) bound to virtual sensors such as `VIRTUAL-SKIN-PL1` and `VIRTUAL-TOP-SOC`. During a stress test it lowered PL1 to 15 W and restored 25 W after cool-down. The firmware MMIO limit (`intel-rapl-mmio:0`) stays at 25 W; the CPU uses the lower of the two. Results recorded in this state include the thermal HAL's throttling; to test with a fixed PL1, change the thermal configuration first.

### Thermal Tune Fine-Tune Rules

Thermal Tune uses the following user-defined limits:

- **SOC Temperature Limit**: the SOC temperature is averaged over the configured **SOC Averaging Period**, which defaults to 5 seconds. PL1 reduction starts when this average exceeds the SOC limit.
- **TSR0 Temperature Limit**: TSR0 uses its current reading. PL1 reduction starts when the reading exceeds the TSR0 limit.
- **TSR1 Temperature Limit**: TSR1 uses its current reading. PL1 reduction starts when the reading exceeds the TSR1 limit.

Until a value is typed, each limit defaults to 5 °C below the limit the connected device reports: TjMax (MSR `0x1A2`) for the SoC, and for TSR0 and TSR1 the zone's lowest passive trip point in `/sys/class/thermal`, or its lowest hot trip when it has no passive one. A 100 °C TjMax gives an SoC limit of 95 °C. These are starting points taken from firmware settings, not component ratings. For a sensor the device reports no limit for, the default is what the loaded Thermal HAL JSON sets for that zone (`x86_pkg_temp`, `TSR0`, `TSR1`, read directly or through virtual sensors that pass it on): the target temperature of the PID that lowers PL1, or without one the first threshold of a sensor that drives no other cooling device. Fan curves are ignored. Without either, the built-in default stays (SoC 85 °C, TSR0/TSR1 60 °C). The line under the limits names the source of each default.

Auto Tune preserves the selected fan control. It uses the configured SOC average while TSR0/TSR1, TCC, and PROCHOT remain immediate inputs. While any of them is at its limit, PL1 drops 0.25 W per step interval: 3 seconds when finding PL1 MAX and 5 seconds in the throttle profile. PL1 does not recover within a step and does not go below the step's lowest PL1; there the step keeps running and the result reports the time spent at a limit.

Auto Tune runs a fixed plan with a 15-minute cooldown between steps:

1. **Baseline Geekbench**: Geekbench 7 Single-Core, Multi-Core, and OpenCL at the system PL1/PL2, never uploaded. The scores are saved on the device in `/data/local/tmp/tpts_geekbench_baseline.json` and reused by later runs when the system PL1/PL2 are unchanged; **Re-run Geekbench baseline** measures them again.
2. **Find PL1 MAX**: the selected stress workload for 30 minutes. It starts at the lower of the Manual Tune PL1 input and a fresh effective `Now` reading, but not below the system PL1, which is PL1 MIN. With the system PL1 as the start there is nothing to step through, so the step only observes; apply a higher PL1 in Manual Tune first to search above it. PL1 MAX is the PL1 in effect at the end when the average Package Power of the last 5 minutes is within 0.5 W of it; otherwise it is that average, rounded down to 0.25 W. It is settled only when the last 5 minutes had no PL1 reduction and no limit reached.
3. **Geekbench at PL1 MAX**: the same benchmark with PL1 MAX applied, compared with the baseline.
4. **Throttle profile**: the workload for 30 minutes from PL1 MAX down to PL1 MIN.

At normal completion, an error, or user stop, TPTS restores the Manual Tune PL1/PL2 inputs that were present before the session. PL1 MAX is not retained unless **Apply to Device** is pressed. A workload that ends early, a Geekbench run without Single-Core and Multi-Core scores, or a step that does not finish in time ends the plan with the reason.

Auto Tune is driven by the Windows/Linux dashboard, so the page must stay open and the host awake for about two hours; it is not available in Android Local Mode. TPTS runs `svc power stayon true` before Auto Tune and requires the command to succeed. The device must remain connected to AC; sleep or reboot can still interrupt the workload. The stay-on setting remains enabled after TPTS disconnects and can be reverted with `svc power stayon false`. A run that an earlier TPTS version started on the Android backend is still reported on reconnect and can be stopped there.

After a host-driven Auto Tune finishes or stops, **Print / Save PDF** opens a report containing the result, phase timeline, and full-run temperature, package power / PL1, CPU frequency, fan and limit-event charts. Select **Save as PDF** in the browser print dialog. Samples are retained separately from the one-hour live CSV buffer until the page is reloaded or a new Auto Tune starts. Missing samples appear as gaps; unavailable sensor readings are not plotted, and the latest received value may be stale if a sensor stops reporting.

Results list each step, PL1 MAX, the Geekbench change, and a Thermal HAL reference (power range and time at a limit). **Apply to Device** writes PL1 MAX. **Review Tuned JSON** opens a tuned Thermal HAL JSON in the editor without saving it:

- When PL1 MAX is above the system PL1, it writes the Thermal HAL's stepwise throttle from the User Guide ("Dynamic cooling device control") for the SoC, TSR0, and TSR1 limits. The power-cap device's `State2Power` becomes PL1 MAX down to PL1 MIN in 0.25 W entries. Each sensor's PID gets `S_Power` = `MaxAllocPower` = PL1 MAX, `MinAllocPower` = PL1 MIN, `K_Po` = `K_Pu` = the whole range per degree, and zero integral and derivative terms; its `PassiveDelay` becomes 5 seconds, and `MaxThrottleStep` and `MaxReleaseStep` become 1, so PL1 moves one entry every 5 seconds. A sensor that already lowers PL1 for the zone is updated in its own units and keeps the distance of its earlier threshold; a missing one is added with an earlier threshold 5 C below the limit. Other sensors bound to the same device are listed because they now move through the new entries.
- Otherwise it only caps existing PowerCap state tables and related PID power allocations at PL1 MAX.

Devices without PowerCap cooling devices, including Ruby's fan-only JSON, receive no tuned JSON. When the result needs no change, the result panel says why and **Review Tuned JSON** opens the device's JSON as it is. Download is available without applying. Auto Tune controls are hidden in Geekbench mode.

Fan control is represented through thermal HAL cooling-device votes such as `CdevRequest`, `BindedCdevInfo`, and `LimitInfo`; these values are cooling-device states, not direct fan RPM values. The actual fan behavior depends on the device's thermal driver and `WritePath` mapping.

### Fan governor

On connect, TPTS reads both the EC view (`ectool pwmgetnumfans` / `pwmgetfanrpm`) and the thermal HAL view (`/dev/thermal/cdev-by-name/TFN*/{cur_state,max_state}`, plus how many `CdevRequest` entries in the active `thermal_info_config.json` bind a `TFN*` device). The Fan Control heading in Manual Tune shows the result:

- **Thermal HAL · TFN1**: requires active TFN bindings and a multi-state cooling device (`max_state > 1`). Duty is `cur_state × 100 / max_state` percent. **Set Fan** adds a constant cooling vote and ceilings on the other bindings to hold the chosen state exactly, suspending the automatic curve for that fan. RPM hints are measured or firmware-table estimates, not exact RPM targets. TPTS never writes `cur_state` directly; `ectool` reads RPM only on this path.
- **EC · N fans**: when HAL cannot control a multi-state fan, **Set Fan** writes each positive integer RPM using `ectool pwmsetfanrpm <RPM> <IDX>`. **Back to Automatic** sends `ectool autofanctrl`. This path is implemented but has not been hardware-validated in this feature round.

An unverified HAL setting has a 30-minute device-side watchdog. Verify re-arms it for the test duration plus startup allowance. A pass keeps the lock until release or reboot; failure or stopping restores the last verified setting, or automatic control. EC settings have no device-side expiry. JSON save/restore releases a HAL lock. JSON deployment uses root and does not switch SELinux to Permissive; the file must have a label HAL is permitted to read.

The Fan Speed card shows EC RPM per fan plus the HAL duty per `TFN*` device; CSV exports add a `<TFN>_duty_pct` column next to the RPM columns.

### Run Result (Verify / Stress Test)

Every stress run (from **Apply & Verify** in Manual Tune or **Start Stress Test** on the Stress page; not Auto Tune or Geekbench) records one sample per second and, when the workload finishes or is stopped, fills the **Run Result** panel in the main column with an applied-vs-observed comparison:

- **PL1**: `held` when `PBM_PL1` was observed, the last-third power average was within 1.5 W of the requested limit, and no thermal event was observed. A lower MSR or MMIO value is reported without assuming which controller changed it. `too short for PL1` is a heuristic for runs under 45 s; the actual time window depends on the device configuration.
- **PL2**: how many samples asserted `PBM_PL2` and the burst peak.
- **Temperature**: peak and the first `THERMAL`/`PROCHOT` sample.
- **Fan**: HAL lock verification requires at least 90% of last-third samples at the selected state with nonzero RPM. EC verification requires average RPM within 12% of the target. Keeping either setting also requires no THERMAL/PROCHOT samples in the last third; initial burst events are reported but do not alone fail the fan check. This is a workload-scoped check, not proof of thermal safety under all conditions.

The Stress page shows a `Testing with:` line (PL1/PL2, effective PL1, fan setting), and **Download Result JSON** saves the verdict, metrics, and samples. Apply & Verify checks reachability immediately before each run and automatically chooses Aquarium + stressapptest online or stressapptest offline. CPU/memory stress does not substitute for a GPU saturation test.

### Active Telemetry Sources

TPTS collects the following data from the connected Android device. Like PTAT, a single resident sampler on the device (`run_stressapp.sh --monitor`, run from the private copy `/data/local/tmp/tpts_monitor.sh`) takes one sample per second on a fixed schedule and streams it to the dashboard from connection until disconnect. The Live Data cards always update, whether or not **Start Monitoring** is pressed. The sampler is restarted after the device script is redeployed and stopped through `/data/local/tmp/tpts_monitor.pid` when the dashboard disconnects.

While **Start Monitoring** is active, the device appends every sample to `/data/local/tmp/tpts_monitor.csv` (about 400 bytes per second), and **Stop Monitoring** saves it as `logs/monitor_log_<timestamp>.csv`. The browser keeps only the last hour for **Export**, so long sessions do not grow browser memory.

Stress tests do not start a second sampler: `run_stressapp.sh <seconds> <0|1>` only drives the workload and writes the phase (`stress`, then `cooldown`) to `/data/local/tmp/tpts_phase`. Every CSV row has a `Phase` column (`idle`, `stress`, `cooldown`); rows in the `stress` phase are also copied to the stress log, saved as `logs/msr_log_<timestamp>.csv`. If monitoring was on before the test, the chart and the monitor log continue without a gap through the test and cool-down; otherwise charting stops when the test ends and the cards keep updating.

The dashboard and backend exchange a version string (`TPTS_APP_VERSION` / `tptsVersion`); a mismatch shows **Backend outdated - rerun start.bat**. Power uses the RAPL sampler in `device_tools/run_stressapp.sh`, with a separate monotonic `/proc/uptime` timestamp for each domain read, and is calculated from the measured elapsed milliseconds, not an assumed one-second interval.

RAPL samples remain unavailable on the first reading, when a source or energy unit changes, or when an energy counter resets. A decrease is treated as rollover only when the previous counter was in the top quarter of its range and the current counter is in the bottom quarter; sysfs uses `max_energy_range_uj`, while MSR uses the 32-bit counter range. Invalid Package Power samples display `-- W` and create a chart gap instead of reusing an old value. This detects anomalous readings but does not repair a device counter that repeatedly resets.

Some devices reset the package energy counter every few seconds (observed on `10.225.75.73`; both sysfs and MSR `0x611` drop to near zero while IA/GT counters keep counting). Package Power is therefore read about every 100 ms inside each one-second window; intervals that contain a reset are skipped, and power is the valid energy divided by the valid time. The status is `partial:<skipped>/<valid ms>` when intervals were skipped. On `10.225.75.23`, this method matched PTAT's `Power-Package Power` within about 3% on average over a synchronized 27-second idle comparison.

`RAPL_SAMPLE` diagnostics record each domain's source, raw energy before/after, monotonic timestamps, counter range, unit, and status. These fields are included in the stress CSV and in dashboard CSV exports for selected power metrics. Enable Telemetry Debug Log to also inspect them in System Log. Reconnect the device after updating the app so the backend deploys the matching script and restarts the sampler.

| Dashboard data | Primary source | Fallback / calculation | Unit | Used by |
| --- | --- | --- | --- | --- |
| Package Power | `/sys/class/powercap/intel-rapl/intel-rapl:0/energy_uj` | Delta between samples. If unavailable: MSR `0x611` (package energy status) using energy unit from MSR `0x606`. | mW / W | Package Power card, live power chart, CSV log |
| IA / GT Power | Live Monitor and stress sampling read RAPL child domains named `core`/`pp0` and `gt`/`graphics`/`pp1`; if a domain is unavailable, they read MSR `0x639` (IA/PP0) or `0x641` (GT/PP1), using the energy unit from `0x606`. | Unavailable (`-- W`) when neither source exposes the domain. `uncore` is not assumed to be GT. These domains do not necessarily sum to Package Power. | W | Optional IA / GT cards and power chart |
| SoC Temp | Thermal zone whose `type` is `x86_pkg_temp` | `thermal_zone0/temp`, then package DTS from MSR `0x1B1` as TjMax − bits `[22:16]`, with TjMax from MSR `0x1A2` bits `[23:16]` (same registers PTAT uses as `MSR_PACKAGE_TEMP` / `MSR_TEMPERATURE_TARGET`); final safety value is 42 C when no usable source exists. | C | SoC Temp card, temperature chart, CSV log |
| Thermal-zone temperatures | `/sys/class/thermal/thermal_zone*/temp` and matching `type` | None; zones are shown when readable. Raw values above 1000 are converted from millidegrees C for display. | C | Optional thermal-zone cards and temperature chart |
| CPU frequency | Effective (busy) frequency per core = TSC rate × ΔAPERF (MSR `0xE8`) / ΔMPERF (MSR `0xE7`) over each one-second sample, the same definition as PTAT `Effective Frequency (UCC/UCR)`. The TSC rate is calibrated from MSR `0x10` against uptime after 5 seconds (MSR `0xCE` ratio × 100 MHz before that). The card shows CPU0; logs also record every core. | `scaling_cur_freq` (a few-millisecond snapshot) only when MSR counters are unavailable; a core that stayed idle for the whole second is `NA`. | kHz / MHz, displayed as GHz | CPU Freq card, CSV `CPU_Freq_kHz` / `CPU_Eff_MHz_all` |
| Fan count and RPM | `ectool pwmgetnumfans` and `ectool pwmgetfanrpm` | `/sys/class/hwmon/hwmon*/fan*_input` | RPM | Fan cards and CSV log |
| Thermal HAL fan duty | `/dev/thermal/cdev-by-name/TFN*/cur_state` and `max_state` (sampler field `FAN_HAL`, e.g. `TFN1:25/50`) | `NA` when no TFN cooling device exists (EC governor) | cur_state, shown as % duty | Fan card, Fan Control governor, CSV `<TFN>_duty_pct` |
| MMIO power limits | `/sys/class/powercap/intel-rapl-mmio:0/constraint_0/1/2_power_limit_uw` (sampler field `MMIO_PL_UW`) | `NA` when absent | uW, shown as W | PL1/PL2 effective display and Apply/Reset; PL4 is read-only internally |
| PL1 / PL2 | MSR `0x610` | Bits `[0:14]` for PL1 and `[32:46]` for PL2; each raw unit is 1/2^N W, where N is MSR `0x606` bits `[3:0]` (0.125 W on tested PTL devices). PL values are not shown or written until the unit has been read. | W | Thermal Tune defaults and applied-limit display |
| PL4 | MSR `0x601` | Bits `[12:0]`, using the same `0x606` power unit. | W | Internal compatibility read only; no control or write |
| Thermal / PROCHOT / power-limit flags | MSR `0x1B1` (package thermal status) | Bit 0: thermal status, bit 2: PROCHOT, bit 10: power-limit status. Package scope, matching PTAT; CPU0-only `0x19C` is no longer used. | Boolean | Status lamps, Thermal Events, Auto Tune emergency guard |
| CPU Limit Reason | MSR `0x64F` (`MSR_CORE_PERF_LIMIT_REASONS`) | Bits 0–13 are current reasons, bits 16–29 are sticky logs; names follow PTAT `IA Clip Reason MSR` (`PROCHOT`, `THERMAL`, `RSR_LIMIT`, `RATL`, `VR_THERMALERT`, `VR_TDC`, `OTHER`, `PBM_PL1`, `PBM_PL2`, `MAX_TURBO_LIMIT`, `TURBO_ATTEN`). TPTS only reads the register and never clears logs. Live Monitor and stress sampling read `0x64F` on every CPU that has an MSR node, about every 100 ms inside each one-second sample window (about 1 ms per core read), and combine the results. When only `MAX_TURBO_LIMIT` / `TURBO_ATTEN` are present in the last second, Thermal Events shows `OK (at max turbo)` without a warning color; thermal reasons are red and other reasons are yellow. | Text | Thermal Events, live CSV `cpu_limit_reasons` / `cpu_limit_reasons_last_1s` / `cpu_limit_cores` / `cpu_limit_reasons_logged`, stress CSV `MSR_0x64F_all_cores` / `MSR_0x64F_active_last_1s` |
| Rest of Package Power | Package − IA − GT | Shown only when all three are valid. Values slightly below zero from timing differences are shown as 0 W; larger negatives are unavailable. Matched PTAT `Rest of Package Power` within about 1% on `10.225.75.23` at idle. | W | Optional card, power chart, CSV |
| Raw tuning registers | MSR `0x610`, `0x64F`, `0x6B0`, `0x1B1`, `0x1A2`, `0x606` | No fallback beyond zero placeholder when a read fails. | Hexadecimal | System Log and stress CSV |

#### Reading CPU Limit Reason

The text under **CPU Limit Reason** in Live Monitor can be selected and copied, or included in a screenshot. Click **What do these mean?** under it for a short summary.

- **Status (right side of the row)**: `OK` = no reason in the last second; `OK (at max turbo)` = only `MAX_TURBO_LIMIT` / `TURBO_ATTEN`, meaning the CPU is running as fast as allowed (normal, no warning color); otherwise the reasons are listed, red for thermal reasons and yellow for the rest.
- **Now**: reasons limiting CPU frequency at this sample, on any core. `Not limited` means no current limit. A CPU list such as `(CPU2)` appears only when cores report different values. Cores are read one after another about 1 ms apart, so a single listed CPU usually means the reason started or ended between those reads; on `10.225.75.23` the register is package-wide and all cores match when read at the same instant.
- **Last 1s**: every reason seen in the ~100 ms polls since the previous sample. It catches short events such as a brief `PBM_PL2` that **Now** misses, and each CSV row records when it happened. Events shorter than the poll interval can still appear only in **History**.
- **History (since boot, not current)**: reasons that occurred since boot or since another tool last cleared the register. They are not current; TPTS never clears them.
- **MSR 0x64F (all cores)**: raw value for analysis (OR of all cores). Bits 0–13 are current reasons, bits 16–29 are the History log for the same reasons (bit + 16).

Example: `Now: Not limited`, `History: PBM_PL2, MAX_TURBO_LIMIT` means the CPU is not limited now, but earlier it hit PL2 and the maximum turbo frequency, for example during a short burst. This is normal at low temperature.

Worked example:

```
CPU Limit Reason   OK (at max turbo)
Now: MAX_TURBO_LIMIT (CPU2)
Last 1s: MAX_TURBO_LIMIT
History (since boot, not current): THERMAL, PBM_PL2, MAX_TURBO_LIMIT
MSR 0x64F (all cores) 0x18021000
```

- `0x18021000` = bit 12 (`0x1000`, `MAX_TURBO_LIMIT` now) + bit 17 (`0x20000`, `THERMAL` log) + bit 27 (`0x8000000`, `PBM_PL2` log) + bit 28 (`0x10000000`, `MAX_TURBO_LIMIT` log).
- The CPU is currently only at its maximum turbo frequency, so the status is `OK (at max turbo)`.
- `(CPU2)`: CPU2 reported it at its read instant; the other cores were read just before or after the change.
- `THERMAL` and `PBM_PL2` in History happened earlier (for example during a stress test) and are not happening now. If `THERMAL` appears in **Now** or **Last 1s**, check temperature and cooling.

| Reason | Meaning | Usually a concern? |
| --- | --- | --- |
| `MAX_TURBO_LIMIT` | Reached the maximum allowed turbo frequency | No, common at idle or light load |
| `TURBO_ATTEN` | Turbo frequency changes were damped | No |
| `PBM_PL1` / `PBM_PL2` | Limited by package power limit PL1 / PL2 | Expected under load; check PL settings if performance is low |
| `THERMAL` / `PROCHOT` / `RATL` | Thermal limit or hot signal | Yes, check temperature and cooling |
| `VR_THERMALERT` / `VR_TDC` | Voltage regulator temperature or current limit | Yes, platform power delivery limit |
| `RSR_LIMIT` / `OTHER` | Residency-state or other platform limit | Investigate if it appears often |

## Architecture Overview

**Frontend** (`app/`: HTML/JS dashboard with WebSocket communication to Go backend)  
**Backend** (`proxy/main.go`: Go server source; outputs platform binaries) + **Tools** (`device_tools/`: stress/tuning tools) + **Logs** (`logs/`: MSR telemetry CSV files)

### System Flow: Establish ADB Link

```
【Web Click】 ➔ Emit 'connect' signal
        ↓
【Go Backend】 ➔ Execute 'adb connect' (physical network link)
        ↓
【Environment Init】 ➔ Push iotools + Mount msr.ko + Create /dev/cpu/0/msr channel
        ↓
【Hardware Query】 ➔ Read MSR registers (0x610 / 0x601) from device via iotools
        ↓
【Decode Display】 ➔ Decode bits [0:14] and [32:46] of 0x610 as PL1/PL2
        ↓
【Default Fill】 ➔ Tuning page fills initial PL1/PL2 defaults from device values
```

**Result**: System is now armed and ready for real-time power tuning & thermal monitoring

## Project Structure

```
TPTS/
├── start.bat              # Launcher - runs backend & opens dashboard
├── start.sh               # Linux launcher
├── start_android.sh       # Android launcher (local mode)
├── download_geekbench.bat # Windows fallback Geekbench download
├── TPTS.md                # Documentation
├── stress_apk/            # Geekbench 7 package (in full release ZIP)
├── app/
│   ├── index.html         # Dashboard UI
│   └── main.js            # Frontend logic & WebSocket handler
├── device_tools/
│   ├── iotools
│   └── run_stressapp.sh
├── logs/                  # MSR telemetry CSV logs
└── proxy/
    ├── adb.exe            # Android Debug Bridge (Windows)
    ├── adb                # Android Debug Bridge (Linux, full release ZIP only)
    ├── AdbWinApi.dll
    ├── AdbWinUsbApi.dll
        ├── tpts_backend.exe                 # Windows backend
        ├── tpts_backend_linux_amd64         # Linux backend; also the device backend on x86_64 Android
        └── tpts_backend_android_arm64       # Device backend on arm64 Android
```
