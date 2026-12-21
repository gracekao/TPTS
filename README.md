# TPTS

Thermal & Power Tuning System for Android device thermal management, stress testing, and power optimization.

## Download

1. Open the [latest TPTS Release](https://github.com/gracekao/TPTS/releases/latest).
2. Download `TPTS-<version>-full.zip`. It contains everything for Windows, Linux, and Android local mode, including the Geekbench 7 package and `adb`. No other installs or downloads are needed.
3. Extract it. You get one `TPTS` folder.

### Check for updates

Click **Check for Updates** in the dashboard header to compare the installed files with the current GitHub `main` source ZIP. This downloads the archive temporarily; only the comparison runs locally, and no device data or local files are uploaded. An offline connection, GitHub access restrictions, or a failed download is reported as an error, not as an up-to-date result.

If files differ or are missing, **Download main ZIP** opens the source archive. Differences can also be caused by local edits; extra local files and files removed from GitHub are not checked. The source ZIP is not the full Release package and may not include dependencies such as Geekbench. Extract updates into a separate folder and preserve your logs and configuration. TPTS never replaces files or restarts a test automatically.

## End User Quick Start

### Windows

1. Double-click `TPTS\start.bat` — it starts the local dashboard and opens `http://localhost:8080`.
2. Enter the Android target IP (for example, `10.225.75.45:5555`) and click **Establish ADB Link**. TPTS enables Android **Stay awake while connected to power** on connect and checks it again before Auto Tune. Keep the device connected to AC during testing; the setting remains enabled until you run `svc power stayon false` on the device.
3. When the status changes to `[Connected]`, use **Live Monitor** for real-time temperatures, package power, and fan speed. To view IA or GT power, select **IA Power** and/or **GT Power** in the metric list. Click **Start Monitoring** to draw the live charts and enable CSV logging. IA/GT readings require a supported Intel RAPL domain; a GT reading of `0 W` can mean no GT energy change during that sample.
   During Stress Test or Auto Tune, switch between **Live** and **Auto Tune** to change displayed metrics without changing the test. When a test starts without monitoring already running, its CSV columns remain those selected at the start; later checkbox changes affect the display only.
   After an Auto Tune finishes or stops, **Print / Save PDF** opens a printable report with the result, phase timeline and full-run telemetry curves. Separate analyses for steps 1, 3, 5 and 7 show phase power curves, average and peak power, estimated energy and covered time. Reused baseline scores have no new power measurement. Energy uses trapezoidal integration over valid intervals of at most 5 seconds; gaps are not extrapolated. The report uses a centered document layout, A4 printing with 20 mm margins, and up to two charts per chart page. Long summaries wrap and can span pages. Choose **Save as PDF** in the print dialog. Data is held in the dashboard for the current run; keep it open until the report is saved. Missing samples appear as gaps.
4. Open **Manual Tune** to set:
	- **CPU Power Limits**: PL1 and PL2. Device values load as the starting defaults; **Now** shows the effective limit. PL4 is not changed.
	- **Fan Control**: TPTS checks the active Thermal HAL fan bindings first. Enter duty (%) for a supported HAL fan, or RPM for the EC fallback, then press **Set Fan** to lock it. **Back to Automatic** releases the lock. HAL RPM estimates are not calibrated RPM targets.
	- **Apply & Verify**: checks the held setting under load and automatically checks the device's network each time. Online runs WebGL Aquarium + stressapptest; offline runs stressapptest. Both workloads are selected by default on the Stress page and remain selected regardless of network status. A pass keeps the fan setting; failure or stopping restores the last verified setting, or automatic control. Unverified HAL settings expire after 30 minutes even if the dashboard disconnects.
	- **Thermal HAL JSON**: edit the active configuration to tune the automatic curve. Saving or restoring JSON releases a TPTS HAL fan lock. Applying JSON requires root and suitable SELinux permissions; TPTS does not disable SELinux.
5. Open **Stress & Auto Tune** and follow the three steps:
	- **1 Workload**: choose **Stress Workloads** (`stressapptest` and/or bundled offline WebGL Aquarium with 1 to 30,000 fish, plus a duration) or **Geekbench 7** (CPU/GPU benchmark only, `--no-upload`, no duration; telemetry continues until it completes). Aquarium runs from the device-local TPTS server; internet is not required. Before starting, TPTS closes Chrome and Settings, returns Android to its launcher, and clears background app processes. Aquarium runs Chrome in fullscreen and restores system bars when complete.
	- **2 Auto Tune Limits** (optional): SoC, TSR0, and TSR1 temperature limits and the SoC averaging period. The default limits are 5 °C below what the connected device reports: TjMax for the SoC and each zone's passive trip point for TSR0 and TSR1 (a 100 °C TjMax gives 95 °C). When the device reports none, the default comes from its Thermal HAL JSON: the target of the PID that lowers PL1 for that sensor, otherwise the sensor's first threshold. A value you type is kept. **Re-run Geekbench baseline** measures the baseline again instead of using the scores saved on the device.
	- **3 Run**: **Start Stress Test** runs the workload only. **Start Auto Tune** runs a fixed plan of about two hours from the Windows/Linux dashboard, which must stay open and awake: (1) Geekbench 7 Single-Core, Multi-Core, and OpenCL at the system PL1/PL2, skipped when scores for the same system PL1/PL2 are saved on the device in `/data/local/tmp/tpts_geekbench_baseline.json`; (2) the selected stress workload for 30 minutes to find **PL1 MAX**; (3) Geekbench again at PL1 MAX; (4) the workload for 30 minutes from PL1 MAX as a throttle profile. The device cools for 15 minutes between steps. PL1 only steps down, 0.25 W while a limit is reached (every 3 seconds when finding PL1 MAX, every 5 seconds in the profile), and never below the system PL1. To search above the system PL1, apply a higher PL1 in Manual Tune first. Auto Tune restores the pre-session PL1 when it ends; PL1 MAX is not kept unless you choose **Apply to Device**. Download the result or review a tuned Thermal HAL JSON: when PL1 MAX is above the system PL1, it sets up the Thermal HAL's stepwise throttle at the SoC, TSR0, and TSR1 limits (0.25 W every 5 seconds from PL1 MAX down to the system PL1); otherwise it only caps the HAL at PL1 MAX. JSON is not saved until you explicitly save it. Ruby's fan-only JSON has no power-cap device to tune. Keep the Android device connected to AC; TPTS checks stay-awake before starting. Auto Tune is not available in Android Local Mode or in Geekbench mode.

### Linux (x86_64)

1. In the extracted folder, run `bash start.sh`.
2. The dashboard opens at `http://localhost:8080` (open it manually if no browser starts).
3. Enter the Android target IP and click **Establish ADB Link**. The bundled `proxy/adb` is used; a system `adb` on `PATH` also works.

### Android Local Mode (no internet needed on the device)

TPTS runs on the device itself. Copy the extracted `TPTS` folder to the device, then run `start_android.sh` once:

- From a PC with `adb`:
	```
	adb push TPTS /data/local/tmp/
	adb shell sh /data/local/tmp/TPTS/start_android.sh
	```
- Or copy the folder to device storage (for example `/sdcard/Download/TPTS`) and run `sh /sdcard/Download/TPTS/start_android.sh` from a device shell. Shared storage cannot run programs, so the script copies itself to `/data/local/tmp/TPTS` (using `su` if needed) and starts from there.

Then:

1. The dashboard opens at `http://127.0.0.1:8080` in the device browser.
2. Enter `local` as the target and click **Establish ADB Link**.
3. When a local stress test ends or is stopped, TPTS closes browser workload tabs and reopens this local dashboard automatically.

## What Is Included

- Frontend UI (`app/`)
- Device scripts/tools (`device_tools/`)
- Prebuilt backend binaries (`proxy/tpts_backend.exe`, `proxy/tpts_backend_linux_amd64`, `proxy/tpts_backend_android_arm64`). On the Android device itself, x86_64 devices run `tpts_backend_linux_amd64` and arm64 devices run `tpts_backend_android_arm64`; TPTS picks the one that matches the device.
- `adb` for Windows (`proxy/adb.exe`) and Linux (`proxy/adb`)
- Geekbench 7 package (`stress_apk/Geekbench-7.0.0-Android-Corporate/`)

If you use the source ZIP instead of the full package, `stress_apk/` and `proxy/adb` are missing. On Windows, TPTS downloads Geekbench automatically the first time you select the **Geekbench 7** mode. On Linux or Android, extract the [Geekbench ZIP](https://github.com/gracekao/TPTS/releases/download/geekbench-7.0.0/Geekbench-7.0.0-Android-Corporate.zip) under `stress_apk/` yourself.

## Notes

- Log files under `logs/` are not uploaded to repository.
- Go source/module files are not included for end users.

## Technical Documentation

For architecture and register mapping details, see `TPTS.md`.
