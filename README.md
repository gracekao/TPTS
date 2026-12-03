# TPTS

Thermal & Power Tuning System for Android device thermal management, stress testing, and power optimization.

## Download

1. Open the [latest TPTS Release](https://github.com/gracekao/TPTS/releases/latest).
2. Download `TPTS-<version>-full.zip`. It contains everything for Windows, Linux, and Android local mode, including the Geekbench 7 package and `adb`. No other installs or downloads are needed.
3. Extract it. You get one `TPTS` folder.

## End User Quick Start

### Windows

1. Double-click `TPTS\start.bat` — it starts the local dashboard and opens `http://localhost:8080`.
2. Enter the Android target IP (for example, `10.225.75.45:5555`) and click **Establish ADB Link**.
3. When the status changes to `[Connected]`, use **Live Monitor** for real-time temperatures, package power, and fan speed. To view IA or GT power, select **IA Power** and/or **GT Power** in the metric list. Click **Start Monitoring** to draw the live charts and enable CSV logging. IA/GT readings require a supported Intel RAPL domain; a GT reading of `0 W` can mean no GT energy change during that sample.
4. Open **Manual Tune** to set:
	- **CPU Power Limits**: PL1 and PL2. Device values load as the starting defaults; **Now** shows the effective limit. PL4 is not changed.
	- **Fan Control**: TPTS checks the active Thermal HAL fan bindings first. Enter duty (%) for a supported HAL fan, or RPM for the EC fallback, then press **Set Fan** to lock it. **Back to Automatic** releases the lock. HAL RPM estimates are not calibrated RPM targets.
	- **Apply & Verify**: checks the held setting under load and automatically checks the device's network each time. Online runs WebGL Aquarium + stressapptest; offline runs stressapptest. Both workloads are selected by default on the Stress page and remain selected regardless of network status. A pass keeps the fan setting; failure or stopping restores the last verified setting, or automatic control. Unverified HAL settings expire after 30 minutes even if the dashboard disconnects.
	- **Thermal HAL JSON**: edit the active configuration to tune the automatic curve. Saving or restoring JSON releases a TPTS HAL fan lock. Applying JSON requires root and suitable SELinux permissions; TPTS does not disable SELinux.
5. Open **Stress & Auto Tune** and follow the three steps:
	- **1 Workload**: choose **Stress Workloads** (`stressapptest` and/or WebGL Aquarium with 1 to 30,000 fish, plus a duration) or **Geekbench 7** (CPU/GPU benchmark only, `--no-upload`, no duration; telemetry continues until it completes). Before starting, TPTS closes Chrome and Settings, returns Android to its launcher, and clears background app processes. WebGL Aquarium runs Chrome in fullscreen and restores system bars when complete.
	- **2 Auto Tune Limits** (optional): temperature limits, SoC averaging period, PL1 step, minimum PL1, recovery hold (default 90 seconds), and run count (default 5, configurable from 1 to 20). Auto Tune starts from the lower of the Manual Tune PL1 input and a fresh effective **Now** value, then applies that starting limit before run 1.
	- **3 Run**: **Start Stress Test** runs the workload only. **Start Auto Tune** repeats it, starting each run at the preceding run's final PL1, with cooling between runs. Auto Tune restores the pre-session PL1 when it finishes; the recommendation is not kept unless you choose **Apply to Device**. Before starting, confirm that the controlling computer or Android device will stay awake and the TPTS page will remain open; TPTS does not prevent sleep automatically. It recommends the lowest end-of-run PL1 and reports whether tuning settled. Download the result or review a tuned Thermal HAL power-cap JSON; JSON is not saved until you explicitly save it. Ruby's fan-only JSON has no power-cap device to tune. Auto Tune controls are hidden in Geekbench mode.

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
- Prebuilt backend binaries (`proxy/tpts_backend.exe`, `proxy/tpts_backend_linux_amd64`, `proxy/tpts_backend_android_arm64`)
- `adb` for Windows (`proxy/adb.exe`) and Linux (`proxy/adb`)
- Geekbench 7 package (`stress_apk/Geekbench-7.0.0-Android-Corporate/`)

If you use the source ZIP instead of the full package, `stress_apk/` and `proxy/adb` are missing. On Windows, TPTS downloads Geekbench automatically the first time you select the **Geekbench 7** mode. On Linux or Android, extract the [Geekbench ZIP](https://github.com/gracekao/TPTS/releases/download/geekbench-7.0.0/Geekbench-7.0.0-Android-Corporate.zip) under `stress_apk/` yourself.

## Notes

- Log files under `logs/` are not uploaded to repository.
- Go source/module files are not included for end users.

## Technical Documentation

For architecture and register mapping details, see `TPTS.md`.
