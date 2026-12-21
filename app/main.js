// =====================================================================
// TPTS WEB FRONTEND CORE - HIGH CONTRAST PRODUCTION (v14.5 - SYSFS MASTER)
// =====================================================================
const wsHost = window.location.host || '127.0.0.1:8080';
const wsProtocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
const socket = new WebSocket(`${wsProtocol}://${wsHost}/ws`);
// Must match tptsVersion in proxy/main.go.
const TPTS_APP_VERSION = '2026.12.21-2';
document.getElementById('update-version').textContent = `v${TPTS_APP_VERSION}`;
async function checkForUpdates() {
    const button = document.getElementById('update-check-button');
    const status = document.getElementById('update-status');
    const download = document.getElementById('update-download');
    button.disabled = true;
    download.hidden = true;
    status.textContent = 'Checking GitHub main ZIP...';
    try {
        if (window.location.protocol === 'file:') throw new Error('Open the dashboard from the TPTS backend to check for updates.');
        const response = await fetch('/api/update-check', {
            method: 'POST',
            headers: { 'X-TPTS-Update-Check': '1' },
            cache: 'no-store'
        });
        if (response.status === 404) throw new Error('Restart TPTS with the updated backend to use this feature.');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
        if (data.differentCount > 0) {
            status.textContent = `${data.differentCount} main file(s) differ or are missing. Local edits may also cause differences.`;
            status.title = data.examples.join('\n');
            download.hidden = false;
        } else {
            status.textContent = 'Current main files match. Extra local files are not checked.';
            status.title = '';
        }
    } catch (error) {
        status.textContent = `Update check failed: ${error.message}`;
        status.title = '';
    } finally {
        button.disabled = false;
    }
}
let backendVersionChecked = false;
// Per-second sampler output; kept out of the System Log during stress tests.
const TELEMETRY_STREAM_LINE = /^(TPTS_SAMPLE|TPTS_THERMAL_ZONE|RAPL_SAMPLE|CPU_LIMIT_SAMPLE)/;
const isAndroidRuntime = /Android/i.test(navigator.userAgent || '');
const isFileMode = window.location.protocol === 'file:';
const shouldAutoLocalMode = isAndroidRuntime || isFileMode;
let hasAutoConnectedLocal = false;

let isDeviceConnected = false;
let isPipelineRunning = false;
// The backend runs pipelines one at a time; end signals before this run's start line belong to the previous run.
let pipelineAwaitingStart = false;
let connectedDeviceTarget = '';
let pendingDeviceConnect = null;
let connectionTimeout = null;
let connectionAttemptTarget = '';
let monitorTimer = null;   
let monitoringElapsedTimer = null;
let monitoringStartedAt = null;
let lastMonitoringElapsedSeconds = 0;
let pipelineCountdownTimer = null;
let pipelineCountdownRemaining = 0;
let pipelineCountdownLabel = 'Countdown';
let wasMonitoringBeforePipeline = false; 
let hasSyncedTuningDefaults = false;
const tuningDefaults = { pl1: null, pl2: null, pl4: null };
const tuningDefaultRegisters = { msr610: null, msr601: null };
let tuningSyncInProgress = false;
let tuningSyncBuffer = '';
let tuningSyncRetries = 0;
let latestPackagePower = null;
let latestPl1 = null;
let latestPl2 = null;
let namedRaplActive = false;
let detectedFanCount = 0;
let detectedFanRpms = [];
let detectedFanDuty = [];
const fanDutyUserEdited = new Set();
let fanControlRenderedCount = -1;
// Thermal HAL fan cooling devices (/dev/thermal/cdev-by-name/TFN*): [{ name, cur, max }].
let halFanDevices = [];
// Number of CdevRequest bindings to TFN* in the active thermal_info_config.json (null = unknown).
let halFanBoundSensors = null;
// ACPI _FPS reference table per TFN device: [{ pct, rpm }] (coreboot fan_perf, often generic).
const halFanFpsTable = {};
// Measured duty% -> RPM points per TFN device, learned from steady-state samples.
const halFanCalibration = {};
const halFanCurHistory = {};
let latestSocTemp = null;
let latestTcc = 0;
let latestProchot = 0;
let latestPowerLimit = 0;
let latestTelemetryAt = 0;
const thermalZoneMetricKeys = new Map();
const thermalZoneColors = ['#f472b6', '#a3e635', '#818cf8', '#facc15', '#2dd4bf', '#fb7185', '#c084fc'];
let latestIaPower = null;
let latestGtPower = null;
let latestRestPower = null;
let latestLimitReasons = null;
let cpuLimitSampleSeen = false;
let msrPowerUnitWatts = null;
let msrTjMaxC = null;
let latestCpuFreqGhz = null;
let currentPowerLimitRegister = '';
let currentPowerLimit4Register = '';
// Device identity, resolved once after connect.
let deviceProductName = '';
let devicePlatformName = '';
// Full-session snapshot log (one row per sample tick) used by the Export CSV Log button; reset whenever monitoring (re)starts.
let telemetryLog = [];
let telemetryExportSelection = null;
// uncore energy counter updates slower than the 1s in-sample window, so GT is derived across samples
let lastUncoreEnergyUj = null;
let lastUncoreSampleMs = 0;
// Cards sample continuously after connect; curves only draw when charting is on (Start Monitoring button).
let chartingActive = false;
// Set by Start Monitoring; charting turns on at the next sample start so temperature and power stay aligned.
let chartingStartPending = false;
let telemetryHistoryReadyAt = 0;
let telemetryDebugEnabled = false;
let latestRaplSamples = {};
let awaitingRaplSampleEnd = false;
let pendingChartTemperature = null;
let pendingChartTimer = null;
let pendingStructuredTemperature = null;
let awaitingStructuredSampleEnd = false;
let thermalJsonPath = '';
let thermalJsonDefaultPath = '';
let thermalJsonDefaultText = '';
let thermalJsonLoadedText = '';
let thermalJsonLoadBuffer = '';
let thermalJsonLoading = false;
let thermalJsonApplyBuffer = '';
let thermalJsonApplying = false;
let thermalJsonEditorDismissed = false;
let pendingFanFloorVerify = null;
let pendingVerifyNetworkCheck = null;
let pendingVerifyStart = null;
let verifyPreparationControls = null;
let fanFloorRestoring = false;
// Fan value set in Manual Tune: 'pending' until an Apply & Verify run passes, then 'kept'. A failed run returns to `previous`.
let fanHold = null;
// Thermal HAL fan operation waiting for the backend: { type: 'set' | 'keep' | 'release', hold }.
let fanHoldOp = null;
let fanHoldExpiryTimer = null;
const FAN_HOLD_UNVERIFIED_SECONDS = 1800;
// JSON the user just saved; becomes the known device content once the backend confirms it.
let pendingThermalJsonSaveText = '';
// Whether the device reaches the WebGL Aquarium host (null until checked).
let deviceOnline = null;
// A fan hold left by an earlier session is adopted once per connection: it must be in the loaded JSON and,
// per the inventory, in the file the Thermal HAL is actually using (the loaded copy can outlive a reboot).
let loadedHalFanHold = null;
let halFanHoldOnDevice = null;
let fanHoldAdoptionDone = false;
let thermalJsonPreviewOnly = false;
let autoTuneDryRun = null;
let autoTuneResult = null;
let autoTuneReport = null;
// Auto Tune flow in progress: { phases, phaseIndex, pl1Min, pl1Max, ... }; autoTuneDryRun is its workload step in progress.
// A run owned by the Android backend is tracked as { localManaged: true }.
let autoTuneSession = null;
let localAutoTuneStatus = null;
let localAutoTuneStatusPollTimer = null;
let deviceAutoTuneStatusTarget = '';
let deviceAutoTuneStatusTimeout = null;
// Connecting holds the sampler back until the device runtime has had time to be pushed.
let liveMonitorEarliestStart = 0;
let pendingAutoTuneStayAwake = null;
let autoTuneStayAwakeRequestCounter = 0;
// Fixed Auto Tune plan. PL1 only steps down, and only while a limit is reached.
const AUTO_TUNE_PLAN = {
    workloadSeconds: 1800,
    cooldownSeconds: 900,
    stableWindowSeconds: 300,
    stepWatts: 0.25,
    searchStepSeconds: 3,
    profileStepSeconds: 5,
    // Stable power this close to the PL1 in effect means PL1 was the limiter, so that PL1 is PL1 MAX.
    pl1MatchWatts: 0.5,
    geekbench: { cpu: 'all', gpu: 'OpenCL' }
};
const AUTO_TUNE_BASELINE_PATH = '/data/local/tmp/tpts_geekbench_baseline.json';
const AUTO_TUNE_STEP_LABELS = { baseline: 'Baseline Geekbench', search: 'Find PL1 MAX', compare: 'Geekbench at PL1 MAX', profile: 'Throttle profile' };
let thermalTuneSamples = [];
let thermalTuneFirstSampleAt = null;
let thermalTunePeaks = {};
let thermalTuneLatest = {};
let thermalTuneTrigger = null;
let thermalTuneTriggered = false;
let thermalTuneAverages = {};
let thermalTuneLastAdjustmentAt = null;
// Current (or most recent) Geekbench run and completed runs of this session, newest first.
let geekbenchRun = null;
const geekbenchHistory = [];
let geekbenchPackageState = 'unchecked';
let geekbenchWasEnabled = false;

// 🌊【移動平均快取】：供 Canvas 繪圖平滑化使用
const filterWindow = [];
const WINDOW_SIZE = 4; 
const powerFilterWindow = [];
const POWER_FILTER_WINDOW_SIZE = 4;
const SAMPLE_INTERVAL_SECONDS = 1;
const HISTORY_SECONDS = 60;
// Browser export keeps the last hour; the complete record is the device-side monitor log.
const MAX_TELEMETRY_LOG_ROWS = 3600;

function normalizeTarget(value) {
    const raw = (value || '').trim();
    const lowered = raw.toLowerCase();
    if (!raw) return '';
    if (lowered === 'local' || lowered === 'localhost' || lowered === '127.0.0.1' || lowered === 'android' || lowered === 'device') {
        return 'local';
    }
    return raw.includes(':') ? raw : `${raw}:5555`;
}

function isLocalTarget(target) {
    return target === 'local';
}

const MAX_CONSOLE_LINES = 500;

// Caps stored log lines so the DOM text node can't grow unbounded over a long session
function trimConsoleLog(consoleBox) {
    if (!consoleBox) return;
    const lines = consoleBox.innerText.split('\n');
    if (lines.length > MAX_CONSOLE_LINES) {
        consoleBox.innerText = lines.slice(lines.length - MAX_CONSOLE_LINES).join('\n');
    }
}

function appendConsole(message) {
    const consoleBox = document.getElementById('console');
    if (!consoleBox) return;
    consoleBox.innerText += `${message}\n`;
    trimConsoleLog(consoleBox);
    consoleBox.scrollTop = consoleBox.scrollHeight;
}

function setTelemetryDebug(enabled) {
    telemetryDebugEnabled = Boolean(enabled);
    appendConsole(`[Telemetry Debug] ${telemetryDebugEnabled ? 'Enabled' : 'Disabled'}`);
}

function copyLog(btn) {
    const consoleBox = document.getElementById('console');
    if (!consoleBox) return;
    const text = consoleBox.innerText;
    const showDone = () => {
        if (!btn) return;
        const original = btn.innerText;
        btn.innerText = '✔ 已複製';
        setTimeout(() => { btn.innerText = original; }, 1200);
    };
    const fallbackCopy = () => {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(textarea);
        showDone();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(showDone).catch(fallbackCopy);
    } else {
        fallbackCopy();
    }
}

function switchSidebarTab(tabName, syncTuning = true) {
    document.querySelectorAll('[data-sidebar-tab]').forEach((button) => {
        const active = button.dataset.sidebarTab === tabName;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.sidebar-tab-content').forEach((content) => {
        content.hidden = content.id !== `sidebar-${tabName}`;
    });
    if (syncTuning && !isPipelineRunning && (tabName === 'tuning' || tabName === 'autotune') && isDeviceConnected) {
        clearTuningUserEditedFlags();
        requestTuningDefaults(true);
    }
    if (tabName === 'autotune') {
        syncAutoTuneStartHint();
        toggleStressWorkloadOptions();
    }
}

// The Auto Tune tab shows which PL1 it will start from, since the PL1 input lives in Manual Tune.
function syncAutoTuneStartHint() {
    const hintEl = document.getElementById('auto-tune-start-pl1');
    if (!hintEl) return;
    const inputPl1 = Number(document.getElementById('tune-pl1')?.value);
    const effectivePl1 = getAutoTuneStartingPl1();
    hintEl.innerText = Number.isFinite(effectivePl1) && effectivePl1 > 0 ? `${formatPowerWatts(effectivePl1)} W` : '-- W';
    hintEl.title = !Number.isFinite(inputPl1) || !Number.isFinite(effectivePl1) || Math.abs(effectivePl1 - inputPl1) < 0.001
        ? 'Using the Manual Tune PL1 input.'
        : `Using ${formatPowerWatts(effectivePl1)} W instead of the ${formatPowerWatts(inputPl1)} W Manual Tune input: the lower of input and effective Now, but not below the system PL1.`;
}

function getAutoTuneStartingPl1() {
    const inputPl1 = Number(document.getElementById('tune-pl1')?.value);
    if (!Number.isFinite(inputPl1) || inputPl1 <= 0) return null;
    // The system PL1 is Auto Tune's PL1 MIN, so it never starts below it.
    const atLeastSystemPl1 = (value) => Number.isFinite(tuningDefaults.pl1) ? Math.max(value, tuningDefaults.pl1) : value;
    const telemetryFresh = latestTelemetryAt > 0 && Date.now() - latestTelemetryAt <= 5000;
    if (!telemetryFresh || !Number.isFinite(latestPl1) || latestPl1 <= 0) return atLeastSystemPl1(inputPl1);
    const step = powerLimitStep();
    const effectiveNow = Number.isFinite(step) && step > 0
        ? Math.round(latestPl1 / step) * step
        : latestPl1;
    return atLeastSystemPl1(Math.min(inputPl1, effectiveNow));
}

function renderPowerLimitDefaultsHint() {
    const hintEl = document.getElementById('pl-defaults-hint');
    if (!hintEl) return;
    const values = [tuningDefaults.pl1, tuningDefaults.pl2];
    hintEl.innerText = values.every((value) => Number.isFinite(value)) ? `(${values.map(formatPowerWatts).join(' / ')} W)` : '';
}

function syncConnectionUi() {
    document.querySelectorAll('[data-requires-connection]:not(.sidebar-tab-content)').forEach((element) => {
        element.hidden = !isDeviceConnected;
    });
    const tabContents = document.querySelectorAll('.sidebar-tab-content');
    if (!isDeviceConnected) {
        tabContents.forEach((content) => { content.hidden = true; });
        return;
    }
    const hasVisibleTab = [...tabContents].some((content) => !content.hidden);
    if (!hasVisibleTab) switchSidebarTab('live');
    const note = document.getElementById('connection-ready-note');
    if (note) note.hidden = isDeviceConnected;
}

function captureTelemetryExportSelection() {
    const selectedMetrics = [];
    if (isMetricEnabled('soc-temp')) selectedMetrics.push({ header: 'temperature_c', value: (row) => row.temp });
    if (isMetricEnabled('cpu-freq')) selectedMetrics.push({ header: 'cpu_freq_ghz', value: (row) => row.cpuFreqGhz });
    if (isMetricEnabled('package-power')) selectedMetrics.push({ header: 'package_power_w', value: (row) => row.pkg });
    if (isMetricEnabled('ia-power')) selectedMetrics.push({ header: 'ia_power_w', value: (row) => row.ia });
    if (isMetricEnabled('gt-power')) selectedMetrics.push({ header: 'gt_power_w', value: (row) => row.gt });
    if (isMetricEnabled('rest-power')) selectedMetrics.push({ header: 'rest_of_package_power_w', value: (row) => row.rest });
    selectedMetrics.push({ header: 'cpu_limit_reasons', value: (row) => row.limitReasons?.active.join(';') });
    selectedMetrics.push({ header: 'cpu_limit_reasons_last_1s', value: (row) => row.limitReasons?.seen?.join(';') });
    selectedMetrics.push({ header: 'cpu_limit_cores', value: (row) => Object.entries(row.limitReasons?.cores || {}).map(([reason, cpus]) => `${reason}:${cpus.join('/')}`).join(';') });
    selectedMetrics.push({ header: 'cpu_limit_reasons_logged', value: (row) => row.limitReasons?.logged.join(';') });
    thermalZoneMetricKeys.forEach((zone) => {
        if (isMetricEnabled(zone.metricKey)) {
            selectedMetrics.push({ header: `${zone.label}_c`, value: (row) => row.thermalZones?.[zone.metricKey] });
        }
    });
    if (isMetricEnabled('fan')) selectedMetrics.push({ type: 'fan' });
    for (const [metric, domain] of [['package-power', 'package'], ['ia-power', 'ia'], ['gt-power', 'gt']]) {
        if (!isMetricEnabled(metric)) continue;
        for (const field of ['source', 'energy_before', 'energy_after', 'time_before_ms', 'time_after_ms', 'range', 'unit', 'status']) {
            selectedMetrics.push({ header: `${domain}_${field}`, value: (row) => row.rapl?.[domain]?.[field] });
        }
    }
    return selectedMetrics;
}

function exportTelemetryLog() {
    if (telemetryLog.length === 0) {
        alert('Start Monitoring to collect data first.');
        return;
    }
    const selectedMetrics = telemetryExportSelection ? telemetryExportSelection.slice() : captureTelemetryExportSelection();
    const fanMetricIndex = selectedMetrics.findIndex((metric) => metric.type === 'fan');
    if (fanMetricIndex >= 0) {
        const maxFans = telemetryLog.reduce((max, row) => Math.max(max, row.fans?.length || 0), 0);
        const fanColumns = Array.from({ length: maxFans }, (_, index) => ({ header: `fan${index}_rpm`, value: (row) => row.fans?.[index] }));
        const maxHalFans = telemetryLog.reduce((max, row) => Math.max(max, row.fanHalDuty?.length || 0), 0);
        const halNames = halFanDevices.map((device) => device.name);
        for (let index = 0; index < maxHalFans; index++) {
            fanColumns.push({ header: `${halNames[index] || `tfn${index}`}_duty_pct`, value: (row) => row.fanHalDuty?.[index] });
        }
        selectedMetrics.splice(fanMetricIndex, 1, ...fanColumns);
    }
    const header = ['sample', 'elapsed_s', 'timestamp', ...selectedMetrics.map((metric) => metric.header)];
    const rows = [header.join(',')];
    const startMs = telemetryLog[0].t;
    telemetryLog.forEach((r, index) => {
        const cells = [
            index + 1, Math.round((r.t - startMs) / 1000), new Date(r.t).toISOString(),
            ...selectedMetrics.map((metric) => metric.value(r) ?? '')
        ];
        rows.push(cells.join(','));
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tpts_telemetry_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
}

function isMetricEnabled(metric) {
    const input = document.querySelector(`[data-metric="${metric}"]`);
    return Boolean(input && input.checked);
}

function syncDashboardMetrics() {
    document.querySelectorAll('[data-metric-card]').forEach((card) => {
        card.hidden = !isMetricEnabled(card.dataset.metricCard);
    });
    const temperaturePanel = document.querySelector('[data-chart-panel="temperature"]');
    const temperatureMetrics = ['soc-temp', ...[...thermalZoneMetricKeys.values()].map((zone) => zone.metricKey)];
    if (temperaturePanel) temperaturePanel.hidden = !temperatureMetrics.some(isMetricEnabled);
    const powerMetrics = ['package-power', 'pl1-power', 'pl2-power', 'ia-power', 'gt-power', 'rest-power'];
    const powerPanel = document.querySelector('[data-chart-panel="power"]');
    if (powerPanel) powerPanel.hidden = !powerMetrics.some(isMetricEnabled);
    document.querySelectorAll('[data-power-legend]').forEach((legend) => {
        legend.hidden = !isMetricEnabled(legend.dataset.powerLegend);
    });
    renderTemperatureLegend();
    requestAnimationFrame(() => {
        if (temperaturePanel && !temperaturePanel.hidden) { resizeChartCanvas(); redrawChart(); }
        if (powerPanel && !powerPanel.hidden) { resizePowerChartCanvas(); redrawPowerChart(); }
    });
}

function renderTemperatureLegend() {
    const legend = document.getElementById('temperature-chart-legend');
    if (!legend) return;
    legend.replaceChildren();
    const series = [];
    if (isMetricEnabled('soc-temp')) series.push({ label: 'SoC', color: TEMP_CHART_COLOR });
    thermalZoneMetricKeys.forEach((zone) => {
        if (isMetricEnabled(zone.metricKey)) series.push({ label: zone.label, color: zone.color });
    });
    series.forEach(({ label, color }) => {
        const item = document.createElement('span');
        item.className = 'legend-item';
        item.style.color = color;
        item.innerText = label;
        legend.appendChild(item);
    });
}

function resetThermalZoneMetrics() {
    thermalZoneMetricKeys.clear();
    document.querySelectorAll('[data-thermal-zone]').forEach((element) => element.remove());
}

function renderThermalZoneMetric(zoneIndex, zoneType, rawTemperature) {
    const displayType = zoneType.replace(/_+$/, '');
    if (/^x86_pkg_temp$/i.test(displayType)) return;

    const metricKey = `thermal-zone-${zoneIndex}`;
    const safeType = displayType.replace(/[^a-zA-Z0-9_.-]/g, '_');
    let card = document.querySelector(`[data-metric-card="${metricKey}"]`);
    if (!card) {
        const color = thermalZoneColors[thermalZoneMetricKeys.size % thermalZoneColors.length];
        thermalZoneMetricKeys.set(zoneIndex, { metricKey, label: safeType, color, history: [] });
        const metricList = document.getElementById('live-metric-options');
        const metricCards = document.getElementById('live-metric-cards');
        if (!metricList || !metricCards) return;

        const option = document.createElement('label');
        option.className = 'check-row';
        option.dataset.thermalZone = zoneIndex;
        option.innerHTML = `<input type="checkbox" data-metric="${metricKey}"> ${safeType}`;
        const input = option.querySelector('input');
        if (input) input.addEventListener('change', syncDashboardMetrics);
        metricList.appendChild(option);

        card = document.createElement('div');
        card.className = 'metric';
        card.dataset.metricCard = metricKey;
        card.dataset.thermalZone = zoneIndex;
        card.style.setProperty('--accent', color);
        card.hidden = true;
        card.innerHTML = `<span class="metric-label">${safeType}</span><strong class="metric-value">-- °C</strong>`;
        metricCards.appendChild(card);
        renderTemperatureLegend();
    }

    const temperature = rawTemperature > 1000 ? rawTemperature / 1000 : rawTemperature;
    const value = card.querySelector('.metric-value');
    if (value) value.innerText = `${formatTemperatureCelsius(temperature)} °C`;
    updateThermalZoneChart(metricKey, temperature);
}

// 'thermal-hal' only when the active Thermal HAL JSON drives a multi-state TFN* cooling device; otherwise the EC owns the fan.
function fanGovernor() {
    if (halFanBoundSensors > 0 && halFanDevices.length > 0) return 'thermal-hal';
    return detectedFanCount > 0 ? 'ec' : 'none';
}

function halFanStepPercent(device) {
    return device && device.max > 0 ? 100 / device.max : null;
}

function halFanDutyPercent(device) {
    const step = halFanStepPercent(device);
    return step !== null && Number.isFinite(device.cur) ? Math.round(device.cur * step) : null;
}

// Duty->RPM curve: measured points override the _FPS reference within +/-5 % duty; (0,0) is implicit.
function halFanCurve(device) {
    const points = [{ pct: 0, rpm: 0 }];
    (halFanFpsTable[device.name] || []).forEach((point) => { if (point.pct > 0) points.push({ ...point }); });
    const measured = halFanCalibration[device.name];
    if (measured) {
        for (const [pct, rpm] of measured) {
            for (let index = points.length - 1; index > 0; index--) {
                if (Math.abs(points[index].pct - pct) <= 5) points.splice(index, 1);
            }
            points.push({ pct, rpm });
        }
    }
    points.sort((a, b) => a.pct - b.pct);
    return points;
}

function halFanDutyToRpm(device, pct) {
    const points = halFanCurve(device);
    if (points.length < 2) return Math.round(pct * 60);
    for (let index = 1; index < points.length; index++) {
        const a = points[index - 1];
        const b = points[index];
        if (pct <= b.pct) return Math.round(a.rpm + (pct - a.pct) / Math.max(1, b.pct - a.pct) * (b.rpm - a.rpm));
    }
    const a = points[points.length - 2];
    const b = points[points.length - 1];
    return Math.round(b.rpm + (pct - b.pct) * (b.rpm - a.rpm) / Math.max(1, b.pct - a.pct));
}

// Learn the real duty->RPM curve: a point is kept once cur_state held for 3 samples (fan spun up).
function updateHalFanCalibration() {
    halFanDevices.forEach((device, index) => {
        const rpm = detectedFanRpms[index];
        const history = halFanCurHistory[device.name] || (halFanCurHistory[device.name] = []);
        history.push(device.cur);
        if (history.length > 3) history.shift();
        const duty = halFanDutyPercent(device);
        if (history.length === 3 && history.every((value) => value === device.cur) && duty > 0 && Number.isFinite(rpm) && rpm > 0) {
            (halFanCalibration[device.name] || (halFanCalibration[device.name] = new Map())).set(duty, rpm);
        }
    });
    updateHalFanInputHints();
}

function halFanTargetFromDuty(device, duty) {
    const step = halFanStepPercent(device);
    if (!step || !Number.isFinite(duty) || duty < 0 || duty > 100) return null;
    const state = Math.round(duty / step);
    return { state, duty: Math.round(state * step) };
}

function updateHalFanInputHints() {
    document.querySelectorAll('#fan-rpm-rows input[data-hal-cdev]').forEach((input) => {
        const device = halFanDevices.find((item) => item.name === input.dataset.halCdev);
        const hint = input.parentElement?.querySelector('.fan-duty-hint');
        if (!device || !hint) return;
        const target = halFanTargetFromDuty(device, parseFloat(input.value));
        if (!target) { hint.textContent = ''; return; }
        const calibration = halFanCalibration[device.name];
        const source = calibration?.has(target.duty) ? 'measured on this device' : calibration?.size ? 'estimate' : 'estimate from the firmware table';
        hint.textContent = `cur_state ${target.state}/${device.max} \u2248 ${halFanDutyToRpm(device, target.duty)} RPM (${source})`;
    });
}

// Parses "TFN1:25/50,TFN2:0/50" (or NA) from the sampler / inventory output. On/off-only devices (max_state 1) are not fans TPTS can set.
function applyHalFanReport(text) {
    const devices = [];
    if (text && text !== 'NA') {
        for (const part of text.split(',')) {
            const match = part.match(/^([A-Za-z0-9_-]+):(\d+)\/(\d+)$/);
            if (match && parseInt(match[3], 10) > 1) devices.push({ name: match[1], cur: parseInt(match[2], 10), max: parseInt(match[3], 10) });
        }
    }
    const previousGovernor = fanGovernor();
    const namesChanged = devices.length !== halFanDevices.length || devices.some((device, index) => device.name !== halFanDevices[index]?.name || device.max !== halFanDevices[index]?.max);
    halFanDevices = devices;
    if (namesChanged || previousGovernor !== fanGovernor()) {
        fanControlRenderedCount = -1;
        syncFanControlInputs();
    }
    renderFanSpeeds();
}

function renderFanSpeeds() {
    const fanEl = document.getElementById('v-fan');
    if (!fanEl) return;
    if (detectedFanCount <= 0 && halFanDevices.length === 0) {
        fanEl.innerText = 'No Fan';
        fanEl.title = '';
        return;
    }
    const fanRpms = Array.from({ length: detectedFanCount }, (_, index) => detectedFanRpms[index] ?? null);
    const lines = fanRpms.map((rpm, index) => `F${index + 1}: ${rpm ?? '--'}`);
    const titles = fanRpms.map((rpm, index) => `Fan ${index}: ${rpm ?? '--'} RPM`);
    halFanDevices.forEach((device) => {
        const duty = halFanDutyPercent(device);
        lines.push(`${device.name}: ${duty ?? '--'}%`);
        titles.push(`Thermal HAL ${device.name}: cur_state ${device.cur}/${device.max} = ${duty ?? '--'}% duty`);
    });
    fanEl.innerText = lines.join('\n');
    fanEl.title = titles.join('\n');
    syncFanControlInputs();
    renderFanStatus();
}

// Bit layout of MSR_CORE_PERF_LIMIT_REASONS (0x64F), matching SDM Table 2-39 and PTAT naming.
const CORE_LIMIT_REASON_BITS = [
    [0, 'PROCHOT'], [1, 'THERMAL'], [4, 'RSR_LIMIT'], [5, 'RATL'], [6, 'VR_THERMALERT'], [7, 'VR_TDC'],
    [8, 'OTHER'], [10, 'PBM_PL1'], [11, 'PBM_PL2'], [12, 'MAX_TURBO_LIMIT'], [13, 'TURBO_ATTEN']
];
const THERMAL_LIMIT_REASONS = new Set(['PROCHOT', 'THERMAL', 'RATL', 'VR_THERMALERT']);
const INFO_LIMIT_REASONS = new Set(['MAX_TURBO_LIMIT', 'TURBO_ATTEN']);

function decodeCoreLimitReasons(hexValue) {
    if (!/^0x[0-9a-f]+$/i.test(hexValue || '')) return null;
    const value = Number(BigInt(hexValue) & 0xFFFFFFFFn);
    return {
        raw: hexValue,
        active: CORE_LIMIT_REASON_BITS.filter(([bit]) => (value >>> bit) & 1).map(([, name]) => name),
        logged: CORE_LIMIT_REASON_BITS.filter(([bit]) => (value >>> (bit + 16)) & 1).map(([, name]) => name)
    };
}

// NOW/SEEN/CORES are decimal; SEEN is every reason active during the device's ~100 ms polls since the previous sample.
function decodeCpuLimitSample(text) {
    const match = (text || '').match(/CPU_LIMIT_SAMPLE: NOW=(\d+) SEEN=(\d+) CORES=(\S*)/);
    if (!match) return null;
    const toHex = (value) => `0x${Number(value).toString(16).padStart(8, '0')}`;
    const sample = decodeCoreLimitReasons(toHex(match[1]));
    sample.seen = decodeCoreLimitReasons(toHex(match[2])).active;
    const cores = {};
    const values = new Set();
    for (const entry of match[3].split(',')) {
        const [cpu, value] = entry.split(':');
        if (!/^\d+$/.test(cpu || '') || !/^\d+$/.test(value || '')) continue;
        values.add(value);
        for (const reason of decodeCoreLimitReasons(toHex(value)).active) {
            if (!cores[reason]) cores[reason] = [];
            cores[reason].push(`CPU${cpu}`);
        }
    }
    // Some platforms report one package-wide value on every core; listing cores then adds noise.
    sample.cores = values.size > 1 ? cores : null;
    return sample;
}

function renderRestPower(patchHistory) {
    latestRestPower = null;
    if ([latestPackagePower, latestIaPower, latestGtPower].every(Number.isFinite)) {
        const rest = latestPackagePower - latestIaPower - latestGtPower;
        // Small negatives come from IA/GT and Package being sampled at slightly different instants.
        if (rest >= -0.05) latestRestPower = Math.round(Math.max(0, rest) * 100) / 100;
    }
    const restEl = document.getElementById('v-rest-power');
    if (restEl) restEl.innerText = latestRestPower === null ? '-- W' : `${latestRestPower.toFixed(2)} W`;
    if (patchHistory && restPowerHistory.length) restPowerHistory[restPowerHistory.length - 1] = latestRestPower;
}

function updateMonitorEvent(eventName, state, level = '') {
    const row = document.querySelector(`[data-event-row="${eventName}"]`);
    if (!row) return;
    row.classList.toggle('active', level === 'active');
    row.classList.toggle('warn', level === 'warn');
    const stateEl = row.querySelector('.event-state');
    if (stateEl) stateEl.innerText = state;
}

function updateMonitorEvents() {
    const temp = latestSocTemp;
    const fanReadings = detectedFanRpms.slice(0, detectedFanCount).filter((rpm) => Number.isFinite(rpm));
    const fanStalled = detectedFanCount > 0 && temp >= 70 && fanReadings.length >= detectedFanCount && fanReadings.every((rpm) => rpm <= 0);
    updateMonitorEvent('tcc', latestTcc ? 'ACTIVE' : 'OK', latestTcc ? 'active' : '');
    updateMonitorEvent('prochot', latestProchot ? 'ACTIVE' : 'OK', latestProchot ? 'active' : '');
    updateMonitorEvent('power', latestPowerLimit ? 'ACTIVE' : 'OK', latestPowerLimit ? 'active' : '');
    const limitReasons = latestLimitReasons?.active || [];
    const shownReasons = latestLimitReasons?.seen || limitReasons;
    const infoOnly = shownReasons.length > 0 && shownReasons.every((reason) => INFO_LIMIT_REASONS.has(reason));
    updateMonitorEvent('clip', !latestLimitReasons ? '--' : !shownReasons.length ? 'OK' : infoOnly ? 'OK (at max turbo)' : shownReasons.join(', '),
        shownReasons.some((reason) => THERMAL_LIMIT_REASONS.has(reason)) ? 'active' : shownReasons.length && !infoOnly ? 'warn' : '');
    const clipRow = document.querySelector('[data-event-row="clip"]');
    const clipDetail = document.getElementById('clip-detail');
    if (latestLimitReasons) {
        const cores = latestLimitReasons.cores;
        const withCores = (reason) => cores?.[reason] ? `${reason} (${cores[reason].join(', ')})` : reason;
        const lines = [`Now: ${limitReasons.map(withCores).join(', ') || 'Not limited'}`];
        if (latestLimitReasons.seen) lines.push(`Last 1s: ${latestLimitReasons.seen.join(', ') || 'None'}`);
        lines.push(`History (since boot, not current): ${latestLimitReasons.logged.join(', ') || 'None'}`);
        lines.push(`MSR 0x64F${latestLimitReasons.seen ? ' (all cores)' : ''} ${latestLimitReasons.raw}`);
        const detail = lines.join('\n');
        if (clipRow) clipRow.title = detail;
        if (clipDetail) clipDetail.textContent = detail;
    }
    if (clipDetail) clipDetail.hidden = !latestLimitReasons;
    const clipHelp = document.getElementById('clip-help');
    if (clipHelp) clipHelp.hidden = !latestLimitReasons;
    updateMonitorEvent('temperature', temp >= 92 ? 'CRITICAL' : temp >= 85 ? 'HIGH' : 'OK', temp >= 92 ? 'active' : temp >= 85 ? 'warn' : '');
    updateMonitorEvent('fan', fanStalled ? 'CHECK FAN' : detectedFanCount > 0 ? 'OK' : 'NOT DETECTED', fanStalled ? 'active' : detectedFanCount > 0 ? '' : 'warn');
    const telemetryAge = latestTelemetryAt ? Date.now() - latestTelemetryAt : Number.POSITIVE_INFINITY;
    updateMonitorEvent('telemetry', telemetryAge > 3000 ? 'STALE' : latestTelemetryAt ? 'LIVE' : 'WAITING', telemetryAge > 3000 ? 'warn' : '');
}

function preparePureWebMode() {
    if (!shouldAutoLocalMode) return;

    const ipEl = document.getElementById('ip');
    if (ipEl && !ipEl.value.trim()) {
        ipEl.value = 'local';
    } else if (ipEl) {
        ipEl.value = 'local';
    }

    const statusEl = document.getElementById('link-status');
    if (statusEl && !isDeviceConnected) {
        statusEl.innerText = '[Auto Local]';
        statusEl.style.color = '#ffaa00';
    }

    appendConsole('[TPTS] Pure web mode detected. Target set to local.');
}

function tryAutoConnectLocal() {
    if (!shouldAutoLocalMode || hasAutoConnectedLocal || isDeviceConnected) return;
    hasAutoConnectedLocal = true;

    const ipEl = document.getElementById('ip');
    if (ipEl) ipEl.value = 'local';
    appendConsole('[TPTS] Attempting automatic local connection...');
    connectDevice();
}

function parseMsrUnits(rawLog) {
    const unitMatch = rawLog.match(/MSR_606:\s*(0x[0-9a-fA-F]+)/i);
    if (unitMatch) msrPowerUnitWatts = 1 / 2 ** Number(BigInt(unitMatch[1]) & 0xFn);
    const targetMatch = rawLog.match(/MSR_1A2:\s*(0x[0-9a-fA-F]+)/i);
    if (targetMatch) {
        const tjMax = Number((BigInt(targetMatch[1]) >> 16n) & 0xFFn);
        if (tjMax > 0 && tjMax !== msrTjMaxC) {
            msrTjMaxC = tjMax;
            applyAutoTuneLimitDefaults();
        }
    }
}

function powerLimitStep() {
    return msrPowerUnitWatts ?? 0.125;
}

// Last PL values written by Apply Power Limits / Auto Tune; null means the device should be at its saved default.
let appliedPowerLimits = null;
// Firmware-side limits on intel-rapl-mmio:0 (W, null when the node is absent); the PMC enforces min(MSR, MMIO).
const latestMmioLimits = { pl1: null, pl2: null, pl4: null };
const latestMsrLimits = { pl1: null, pl2: null, pl4: null };
// MMIO defaults (uW strings) saved on the device next to the MSR defaults; restored by Reset.
const tuningDefaultMmio = { pl1: null, pl2: null, pl4: null };
const MMIO_RAPL_DIR = '/sys/class/powercap/intel-rapl-mmio:0';

function parseMmioLimitsField(text) {
    if (!text || text === 'NA') {
        latestMmioLimits.pl1 = latestMmioLimits.pl2 = latestMmioLimits.pl4 = null;
        return;
    }
    const parts = text.split('/');
    ['pl1', 'pl2', 'pl4'].forEach((key, index) => {
        latestMmioLimits[key] = /^\d+$/.test(parts[index] || '') ? parseInt(parts[index], 10) / 1e6 : null;
    });
}

function mmioWriteCommands(pl1, pl2) {
    return [['constraint_0', pl1], ['constraint_1', pl2]]
        .filter(([, watts]) => Number.isFinite(watts) && watts > 0)
        .map(([constraint, watts]) => `[ -e ${MMIO_RAPL_DIR}/${constraint}_power_limit_uw ] && echo ${Math.round(watts * 1e6)} > ${MMIO_RAPL_DIR}/${constraint}_power_limit_uw`)
        .join('; ');
}

const MMIO_ECHO_COMMAND = `m=; for c in 0 1 2; do v=$(cat ${MMIO_RAPL_DIR}/constraint_\${c}_power_limit_uw 2>/dev/null); m="\${m:+\$m/}\${v:-NA}"; done; echo MMIO_PL_UW: $m`;

function renderPowerLimitHint(id, key, msrWatts) {
    const el = document.getElementById(id);
    if (!el) return;
    latestMsrLimits[key] = msrWatts;
    const mmio = latestMmioLimits[key];
    const watts = Number.isFinite(mmio) ? Math.min(msrWatts, mmio) : msrWatts;
    const reference = appliedPowerLimits?.[key] ?? tuningDefaults[key];
    const limited = Number.isFinite(reference) && watts < reference - 0.01;
    el.innerText = `Now: ${formatPowerWatts(watts)} W${limited ? ' (limited)' : ''}`;
    el.classList.toggle('limited-hint', limited);
    const sources = Number.isFinite(mmio)
        ? `Effective = min(MSR ${formatPowerWatts(msrWatts)} W, MMIO ${formatPowerWatts(mmio)} W); the PMC enforces the lower one.`
        : 'Value the device is using now (MSR 0x610).';
    el.title = limited
        ? `The device is using ${formatPowerWatts(watts)} W, below the ${formatPowerWatts(reference)} W that TPTS applied or saved as the system default. Another controller lowered it, usually the Android thermal HAL power-cap cooling device. ${sources} See TPTS.md, "Power limit setting vs Now".`
        : sources;
    return watts;
}

function rerenderPowerLimitHints() {
    if (Number.isFinite(latestMsrLimits.pl1)) {
        latestPl1 = renderPowerLimitHint('v-pl1', 'pl1', latestMsrLimits.pl1);
        const card = document.getElementById('v-pl1-live');
        if (card) card.innerText = `${formatPowerWatts(latestPl1)} W`;
    }
    if (Number.isFinite(latestMsrLimits.pl2)) {
        latestPl2 = renderPowerLimitHint('v-pl2', 'pl2', latestMsrLimits.pl2);
        const card = document.getElementById('v-pl2-live');
        if (card) card.innerText = `${formatPowerWatts(latestPl2)} W`;
    }
    syncAutoTuneStartHint();
}

function decodeAndRenderPLFrom610(hex610) {
    if (!hex610 || !hex610.startsWith('0x')) return;
    currentPowerLimitRegister = hex610;
    if (!msrPowerUnitWatts) return;
    let hexStr = hex610.substring(2).padStart(16, '0');
    let low32 = hexStr.substring(8);
    let high32 = hexStr.substring(0, 8);

    let pl1_raw = parseInt(low32, 16) & 0x7FFF;      // bit 0:14
    let pl2_raw = parseInt(high32, 16) & 0x7FFF;     // bit 32:46
    let pl1_watts = pl1_raw * msrPowerUnitWatts;
    let pl2_watts = pl2_raw * msrPowerUnitWatts;

    const v610 = document.getElementById('v610');
    const pl1Effective = renderPowerLimitHint('v-pl1', 'pl1', pl1_watts);
    const pl2Effective = renderPowerLimitHint('v-pl2', 'pl2', pl2_watts);
    latestPl1 = pl1Effective;
    latestPl2 = pl2Effective;
    const pl1Card = document.getElementById('v-pl1-live');
    const pl2Card = document.getElementById('v-pl2-live');
    if (pl1Card) pl1Card.innerText = `${formatPowerWatts(pl1Effective)} W`;
    if (pl2Card) pl2Card.innerText = `${formatPowerWatts(pl2Effective)} W`;
    if (v610) v610.innerText = hex610;
    syncAutoTuneStartHint();

}

function decodeAndRenderPL4From601(hex601) {
    if (!hex601 || !hex601.startsWith('0x')) return;
    currentPowerLimit4Register = hex601;
    if (!msrPowerUnitWatts) return;
    let pl4_raw = parseInt(hex601, 16) & 0x1FFF;     // bit 0:12
    let pl4_watts = pl4_raw * msrPowerUnitWatts;

    renderPowerLimitHint('v-pl4', 'pl4', pl4_watts);
}

function sendAdb(args) {
    sendBackendCommand(args);
}

function sendBackendCommand(args, content = '') {
    if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'exec', args: args, content: content }));
    } else {
        const consoleBox = document.getElementById('console');
        if (consoleBox) { consoleBox.innerHTML += `\n❌ [Error] WebSocket disconnected!\n`; trimConsoleLog(consoleBox); }
    }
}

function setThermalJsonStatus(message, isError = false) {
    const statusEl = document.getElementById('thermal-json-status');
    if (!statusEl) return;
    statusEl.innerText = message;
    statusEl.style.color = isError ? '#ff6672' : '#8990aa';
}

function getCurrentTarget() {
    return normalizeTarget(document.getElementById('ip') ? document.getElementById('ip').value : '');
}

function loadThermalJsonConfig(showEditor = true) {
    if (!isDeviceConnected) return alert('Connect a device first.');
    const target = getCurrentTarget();
    if (!target) return alert('Enter a device IP or local.');
    if (showEditor) showThermalJsonWorkspace();
    setThermalJsonStatus('Loading thermal_info_config.json from device...');
    sendBackendCommand(['THERMAL_JSON_LOAD', target]);
}

function showThermalJsonWorkspace() {
    if (thermalJsonEditorDismissed) return;
    const workspace = document.getElementById('thermal-json-workspace');
    if (workspace) workspace.hidden = false;
}

function hideThermalJsonEditor() {
    thermalJsonEditorDismissed = true;
    const workspace = document.getElementById('thermal-json-workspace');
    if (workspace) workspace.hidden = true;
}

function openThermalJsonEditor(loadFromDevice = false) {
    thermalJsonEditorDismissed = false;
    showThermalJsonWorkspace();
    requestAnimationFrame(() => {
        document.getElementById('thermal-json-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('thermal-json-editor')?.focus();
    });
    if (loadFromDevice) loadThermalJsonConfig();
}

function validateThermalJsonEditor(format = true) {
    const editor = document.getElementById('thermal-json-editor');
    if (!editor || !editor.value.trim()) {
        setThermalJsonStatus('No JSON loaded.', true);
        return false;
    }
    try {
        const result = parseThermalJsonText(editor.value);
        const parsed = result.value;
        if (format) editor.value = JSON.stringify(parsed, null, 2);
        setThermalJsonStatus(result.normalized ? 'JSON is valid. Trailing commas were normalized.' : 'JSON is valid.');
        return true;
    } catch (error) {
        setThermalJsonStatus(`JSON error: ${describeJsonParseError(editor.value, error)}`, true);
        return false;
    }
}

function stripJsonTrailingCommas(text) {
    let output = '';
    let inString = false;
    let escaped = false;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (inString) {
            output += char;
            if (escaped) {
                escaped = false;
            } else if (char === '\\') {
                escaped = true;
            } else if (char === '"') {
                inString = false;
            }
            continue;
        }
        if (char === '"') {
            inString = true;
            output += char;
            continue;
        }
        if (char === ',') {
            let nextIndex = index + 1;
            while (nextIndex < text.length && /\s/.test(text[nextIndex])) nextIndex += 1;
            if (text[nextIndex] === '}' || text[nextIndex] === ']') continue;
        }
        output += char;
    }
    return output;
}

function parseThermalJsonText(text) {
    const cleaned = text.replace(/^\uFEFF/, '');
    try {
        return { value: JSON.parse(cleaned), normalized: false };
    } catch (strictError) {
        const normalized = stripJsonTrailingCommas(cleaned);
        if (normalized !== cleaned) {
            return { value: JSON.parse(normalized), normalized: true };
        }
        throw strictError;
    }
}

function describeJsonParseError(text, error) {
    const message = error && error.message ? error.message : String(error);
    const positionMatch = message.match(/position\s+(\d+)/i);
    if (!positionMatch) return message;
    const position = Number(positionMatch[1]);
    const before = text.slice(0, position);
    const line = before.split(/\r?\n/).length;
    const column = before.length - before.lastIndexOf('\n');
    return `${message} (line ${line}, column ${column})`;
}

function applyThermalJsonConfig() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (fanHoldBusy()) return alert('Wait for the fan operation to finish.');
    if (thermalJsonPreviewOnly) return alert('Load the full device JSON before saving.');
    const editor = document.getElementById('thermal-json-editor');
    const pathEl = document.getElementById('thermal-json-path');
    const target = getCurrentTarget();
    const path = pathEl ? pathEl.value.trim() : thermalJsonPath;
    if (!target) return alert('Enter a device IP or local.');
    if (!editor || !editor.value.trim()) return alert('Load or paste JSON first.');
    if (!path || path === 'Not loaded') return alert('Load the target file first.');
    if (!validateThermalJsonEditor(false)) return;
    let config;
    try { config = removeTemporaryHalFanFloors(parseThermalJsonText(editor.value).value); }
    catch (error) { return alert(`Thermal HAL JSON is invalid: ${error.message}`); }
    dropHalFanHold('Saving the Thermal HAL JSON');
    pendingThermalJsonSaveText = JSON.stringify(config);
    showThermalJsonWorkspace();
    setThermalJsonStatus('Saving JSON to /data/local/tmp and restarting thermal HAL...');
    sendBackendCommand(['THERMAL_JSON_APPLY', target, path], pendingThermalJsonSaveText);
}

function restoreThermalJsonDefault() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (fanHoldBusy()) return alert('Wait for the fan operation to finish.');
    const target = getCurrentTarget();
    const pathEl = document.getElementById('thermal-json-path');
    const path = pathEl ? pathEl.value.trim() : thermalJsonPath;
    if (!target) return alert('Enter a device IP or local.');
    if (!path || path === 'Not loaded') return alert('Load the target file first.');
    dropHalFanHold('Restoring the default Thermal HAL JSON');
    showThermalJsonWorkspace();
    setThermalJsonStatus('Restoring default thermal JSON and restarting thermal HAL...');
    sendBackendCommand(['THERMAL_JSON_RESTORE_DEFAULT', target, path]);
}

function processThermalJsonBackendOutput(rawLog) {
    if (rawLog.includes('TPTS_THERMAL_JSON_LOAD_BEGIN')) {
        thermalJsonLoading = true;
        thermalJsonLoadBuffer = '';
    }
    if (thermalJsonLoading) {
        thermalJsonLoadBuffer += rawLog;
        if (!rawLog.includes('TPTS_THERMAL_JSON_LOAD_END')) return true;
        thermalJsonLoading = false;
        const pathMatch = thermalJsonLoadBuffer.match(/TPTS_THERMAL_PATH:\s*([^\r\n]+)/);
        const defaultPathMatch = thermalJsonLoadBuffer.match(/TPTS_THERMAL_DEFAULT_PATH:\s*([^\r\n]+)/);
        const defaultCreatedMatch = thermalJsonLoadBuffer.match(/TPTS_THERMAL_DEFAULT_CREATED:\s*(\d+)/);
        const jsonMatch = thermalJsonLoadBuffer.match(/TPTS_THERMAL_JSON_BEGIN\r?\n([\s\S]*?)\r?\nTPTS_THERMAL_JSON_END/);
        if (pathMatch) {
            thermalJsonPath = pathMatch[1].trim();
            const pathEl = document.getElementById('thermal-json-path');
            if (pathEl) pathEl.value = thermalJsonPath;
        }
        if (defaultPathMatch) {
            thermalJsonDefaultPath = defaultPathMatch[1].trim();
            const defaultPathEl = document.getElementById('thermal-json-default-path');
            if (defaultPathEl) defaultPathEl.value = thermalJsonDefaultPath;
        }
        if (jsonMatch) {
            thermalJsonPreviewOnly = false;
            const editor = document.getElementById('thermal-json-editor');
            const jsonText = jsonMatch[1];
            let loadedNormalized = false;
            try {
                const result = parseThermalJsonText(jsonText);
                loadedNormalized = result.normalized;
                // The editor and the hold base always hold the user's JSON, without the fan value TPTS added.
                const deviceHold = JSON.parse(JSON.stringify(result.value));
                const heldTargets = readHalFanHoldTargets(deviceHold);
                const clean = removeTemporaryHalFanFloors(result.value);
                editor.value = JSON.stringify(clean, null, 2);
                thermalJsonLoadedText = JSON.stringify(clean);
                applyThermalJsonLimitDefaults(clean);
                if (!fanHoldAdoptionDone) loadedHalFanHold = heldTargets.length ? { targets: heldTargets, config: deviceHold } : null;
                adoptDeviceFanHold();
            } catch (error) {
                editor.value = jsonText;
                thermalJsonLoadedText = '';
            }
            const backupText = defaultCreatedMatch && defaultCreatedMatch[1] === '1' ? ' Default backup created.' : ' Default backup ready.';
            const normalizeText = loadedNormalized ? ' Trailing commas normalized.' : '';
            setThermalJsonStatus(`Loaded ${jsonText.length} bytes from device.${backupText}${normalizeText}`);
            appendConsole(`[Thermal JSON] Loaded ${thermalJsonPath || 'thermal_info_config.json'} from device.${backupText}${normalizeText}`);
        } else {
            setThermalJsonStatus('Load failed: JSON markers were not found.', true);
        }
        const defaultJsonMatch = thermalJsonLoadBuffer.match(/TPTS_THERMAL_DEFAULT_JSON_BEGIN\r?\n([\s\S]*?)\r?\nTPTS_THERMAL_DEFAULT_JSON_END/);
        if (defaultJsonMatch) thermalJsonDefaultText = defaultJsonMatch[1].trim();
        thermalJsonLoadBuffer = '';
        return true;
    }

    if (rawLog.includes('TPTS_THERMAL_APPLY_BEGIN')) {
        thermalJsonApplying = true;
        thermalJsonApplyBuffer = '';
    }
    if (thermalJsonApplying) {
        thermalJsonApplyBuffer += rawLog;
        if (!rawLog.includes('TPTS_THERMAL_APPLY_END')) return true;
        thermalJsonApplying = false;
        const verifyMatch = thermalJsonApplyBuffer.match(/TPTS_THERMAL_VERIFY_BEGIN\r?\n([\s\S]*?)\r?\nTPTS_THERMAL_VERIFY_END/);
        const verifyText = verifyMatch ? verifyMatch[1].trim() : '';
        const errorMatch = thermalJsonApplyBuffer.match(/TPTS_THERMAL_ERROR:\s*([^\r\n]+)/);
        const restartConfirmedMatch = thermalJsonApplyBuffer.match(/TPTS_THERMAL_RESTART_CONFIRMED=(\d)/);
        const svcMatch = thermalJsonApplyBuffer.match(/TPTS_THERMAL_SVC_BEGIN\r?\n([\s\S]*?)\r?\nTPTS_THERMAL_SVC_END/);
        const svcText = svcMatch ? svcMatch[1].trim() : '';
        const logcatMatch = thermalJsonApplyBuffer.match(/TPTS_THERMAL_LOGCAT_BEGIN\r?\n([\s\S]*?)\r?\nTPTS_THERMAL_LOGCAT_END/);
        const logcatText = logcatMatch ? logcatMatch[1].trim() : '';
        if (fanFloorRestoring && (thermalJsonApplyBuffer.includes('TPTS_THERMAL_FAN_FLOOR_RESTORE_DONE') || thermalJsonApplyBuffer.includes('TPTS_FAN_FLOOR_INACTIVE=1') || errorMatch)) {
            fanFloorRestoring = false;
            if (!isPipelineRunning) unlockVerifyPreparationControls();
            const button = document.getElementById('verify-start-button');
            if (button && !isPipelineRunning) { button.disabled = false; button.innerText = 'Apply & Verify'; }
            const status = document.getElementById('verify-status');
            if (status) status.innerText = errorMatch || (restartConfirmedMatch && restartConfirmedMatch[1] !== '1') ? 'fan restore failed' : 'fan restored';
        }
        if (fanHoldOp) finishFanHoldOp(thermalJsonApplyBuffer, Boolean(errorMatch), Boolean(restartConfirmedMatch && restartConfirmedMatch[1] === '1'));
        if (pendingFanFloorVerify) {
            const pending = pendingFanFloorVerify;
            pendingFanFloorVerify = null;
            clearTimeout(pending.timer);
            const button = document.getElementById('verify-start-button');
            if (button) button.disabled = false;
            if (pending.cancelled) {
                revertFanHold('Verify was stopped');
                if (!fanFloorRestoring) unlockVerifyPreparationControls();
                if (button) { button.innerText = 'Apply & Verify'; button.disabled = fanFloorRestoring; }
            } else if (!errorMatch && thermalJsonApplyBuffer.includes('TPTS_FAN_FLOOR_SENSOR_LOADED=1') && thermalJsonApplyBuffer.includes('TPTS_FAN_FLOOR_WATCHDOG=1') && isDeviceConnected && connectedDeviceTarget === pending.target) {
                scheduleVerifyStart(pending.workloads, pending.duration, pending.target);
            } else {
                revertFanHold('The Thermal HAL did not confirm the fan value, so Verify was not started');
                if (!fanFloorRestoring) unlockVerifyPreparationControls();
                const status = document.getElementById('verify-status');
                if (status) status.innerText = 'fan setup failed';
                if (button) { button.innerText = 'Apply & Verify'; button.disabled = fanFloorRestoring; }
            }
        }
        if (thermalJsonApplyBuffer.includes('TPTS_THERMAL_APPLY_DONE')) {
            const floorRestored = thermalJsonApplyBuffer.includes('TPTS_THERMAL_FAN_FLOOR_RESTORE_DONE');
            const restored = thermalJsonApplyBuffer.includes('TPTS_THERMAL_RESTORE_DEFAULT_DONE') || floorRestored;
            const contentMatched = thermalJsonApplyBuffer.includes('CONTENT_MATCH=1');
            const restartConfirmed = restartConfirmedMatch ? restartConfirmedMatch[1] === '1' : null;
            const statusPrefix = floorRestored ? 'Previous active configuration restored' : restored ? 'Default restored' : 'Applied';
            const restartText = restartConfirmed === null ? 'vendor.thermal-hal restart not verified.' : (restartConfirmed ? 'vendor.thermal-hal confirmed restarted (running -> stopped -> running).' : 'vendor.thermal-hal restart NOT confirmed (stop did not take effect).');
            setThermalJsonStatus(`${errorMatch ? `${errorMatch[1]} ` : ''}${statusPrefix}. ${contentMatched ? 'Target content verified.' : 'Check verification output.'} ${restartText}`, Boolean(errorMatch) || restartConfirmed === false);
            appendConsole(`[Thermal JSON] ${statusPrefix}. ${contentMatched ? 'Target content matches source.' : 'Content match was not confirmed.'} ${restartText}${errorMatch ? ` Error: ${errorMatch[1]}` : ''} ${verifyText || 'Mount verification returned no matching line.'}`);
            if (svcText) appendConsole(`[Thermal JSON] vendor.thermal-hal state:\n${svcText}`);
            if (logcatText) appendConsole(`[Thermal JSON] Recent logcat (pixel-thermal):\n${logcatText}`);
            if (pendingThermalJsonSaveText && contentMatched && !restored && !errorMatch) thermalJsonLoadedText = pendingThermalJsonSaveText;
            // Refresh the editor with what is now actually on device so it never shows stale content after a restore.
            if (restored && contentMatched) loadThermalJsonConfig(false);
        } else if (errorMatch) {
            setThermalJsonStatus(errorMatch[1], true);
            appendConsole(`[Thermal JSON] ${errorMatch[1]}`);
        } else if (thermalJsonApplyBuffer.includes('TPTS_FAN_FLOOR_INACTIVE=1')) {
            setThermalJsonStatus('No temporary fan floor is active.');
            appendConsole('[Thermal HAL] No temporary fan floor is active.');
        } else {
            setThermalJsonStatus('Apply finished without success marker. Check system log.', true);
            appendConsole('[Thermal JSON] Apply finished without success marker.');
        }
        pendingThermalJsonSaveText = '';
        thermalJsonApplyBuffer = '';
        return true;
    }

    const errorMatch = rawLog.match(/TPTS_THERMAL_ERROR:\s*([^\r\n]+)/);
    if (errorMatch) {
        setThermalJsonStatus(errorMatch[1], true);
        appendConsole(`[Thermal JSON] ${errorMatch[1]}`);
        return true;
    }
    return false;
}

function prefetchThermalJsonReference(target) {
    if (!target) return;
    sendBackendCommand(['THERMAL_JSON_LOAD', target]);
}

function formatPowerWatts(value) {
    const rounded = Math.round(value * 1000) / 1000;
    return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

function formatTemperatureCelsius(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return "0.0";
    return num.toFixed(1);
}

function normalizeHex(value) {
    if (!value) return null;
    const cleaned = `${value}`.trim().replace(/\s+/g, '');
    if (!cleaned) return null;
    if (/^0x[0-9a-fA-F]+$/.test(cleaned)) return cleaned;
    if (/^[0-9a-fA-F]+$/.test(cleaned)) return `0x${cleaned}`;
    return null;
}

function setTuningFieldDefault(fieldId, watts) {
    const inputEl = document.getElementById(fieldId);
    if (!inputEl || inputEl.dataset.userEdited === "1") return;
    inputEl.value = formatPowerWatts(watts);
}

function tryFinishTuningDefaultsSync() {
    if (tuningDefaults.pl1 === null || tuningDefaults.pl2 === null || tuningDefaults.pl4 === null) return;
    hasSyncedTuningDefaults = true;
}

function requestTuningDefaults(force = false) {
    if (!isDeviceConnected) return;
    if (!force && hasSyncedTuningDefaults) return;
    const ipInput = document.getElementById('ip');
    if (!ipInput) return;
    const target = normalizeTarget(ipInput.value);
    if (!target) return;
    const command = "su 0 sh -c 'v610=$(/data/local/tmp/iotools rdmsr 0 0x610 2>/dev/null); [ -z \"$v610\" ] && v610=$(/data/local/tmp/iotools rdmsr 0x610 2>/dev/null); v601=$(/data/local/tmp/iotools rdmsr 0 0x601 2>/dev/null); [ -z \"$v601\" ] && v601=$(/data/local/tmp/iotools rdmsr 0x601 2>/dev/null); defaults=/data/local/tmp/tpts_power_limit_defaults; created=0; case \"$v610\" in 0x[0-9A-Fa-f]*) valid610=1;; *) valid610=0;; esac; case \"$v601\" in 0x[0-9A-Fa-f]*) valid601=1;; *) valid601=0;; esac; if [ \"$valid610\" = 1 ] && [ \"$valid601\" = 1 ] && { [ ! -s \"$defaults\" ] || ! grep -q \"^MSR_610=0x[0-9A-Fa-f]\" \"$defaults\" || ! grep -q \"^MSR_601=0x[0-9A-Fa-f]\" \"$defaults\"; }; then printf \"MSR_610=%s\\nMSR_601=%s\\n\" \"$v610\" \"$v601\" > \"$defaults\"; created=1; fi; d610=$(sed -n \"s/^MSR_610=//p\" \"$defaults\" | head -n 1); d601=$(sed -n \"s/^MSR_601=//p\" \"$defaults\" | head -n 1); M=/sys/class/powercap/intel-rapl-mmio:0; m0=$(cat $M/constraint_0_power_limit_uw 2>/dev/null); m1=$(cat $M/constraint_1_power_limit_uw 2>/dev/null); m2=$(cat $M/constraint_2_power_limit_uw 2>/dev/null); if [ -n \"$m0\" ] && [ -s \"$defaults\" ] && ! grep -q \"^MMIO_PL1=\" \"$defaults\"; then printf \"MMIO_PL1=%s\\nMMIO_PL2=%s\\nMMIO_PL4=%s\\n\" \"$m0\" \"${m1:-NA}\" \"${m2:-NA}\" >> \"$defaults\"; fi; dm0=$(sed -n \"s/^MMIO_PL1=//p\" \"$defaults\" | head -n 1); dm1=$(sed -n \"s/^MMIO_PL2=//p\" \"$defaults\" | head -n 1); dm2=$(sed -n \"s/^MMIO_PL4=//p\" \"$defaults\" | head -n 1); echo TPTS_TUNING_SYNC_BEGIN; echo MSR_606: $(/data/local/tmp/iotools rdmsr 0 0x606 2>/dev/null); echo MSR_1A2: $(/data/local/tmp/iotools rdmsr 0 0x1A2 2>/dev/null); echo MSR_610: ${v610:-NA}; echo MSR_601: ${v601:-NA}; echo TPTS_DEFAULT_610: ${d610:-NA}; echo TPTS_DEFAULT_601: ${d601:-NA}; echo TPTS_DEFAULTS_CREATED: $created; echo MMIO_PL_UW: ${m0:-NA}/${m1:-NA}/${m2:-NA}; echo TPTS_DEFAULT_MMIO: ${dm0:-NA}/${dm1:-NA}/${dm2:-NA}; for z in /sys/class/thermal/thermal_zone*; do t=$(cat $z/type 2>/dev/null); case \"$t\" in TSR*) ;; *) continue;; esac; for p in $z/trip_point_*_type; do [ -e $p ] && echo TPTS_ZONE_TRIP: $t:$(cat $p 2>/dev/null):$(cat ${p%_type}_temp 2>/dev/null); done; done; echo TPTS_TUNING_SYNC_END'";
    if (isLocalTarget(target)) {
        sendAdb(['shell', command]);
    } else {
        sendAdb(['-s', target, 'shell', command]);
    }
}

function clearTuningUserEditedFlags() {
    ['tune-pl1', 'tune-pl2'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) delete el.dataset.userEdited;
    });
}

function resetTuningDefaultSyncState() {
    hasSyncedTuningDefaults = false;
    tuningSyncRetries = 0;
    tuningDefaults.pl1 = null;
    tuningDefaults.pl2 = null;
    tuningDefaults.pl4 = null;
    tuningDefaultRegisters.msr610 = null;
    tuningDefaultRegisters.msr601 = null;
    tuningDefaultMmio.pl1 = tuningDefaultMmio.pl2 = tuningDefaultMmio.pl4 = null;
    latestMmioLimits.pl1 = latestMmioLimits.pl2 = latestMmioLimits.pl4 = null;
    latestMsrLimits.pl1 = latestMsrLimits.pl2 = latestMsrLimits.pl4 = null;
    appliedPowerLimits = null;
    ['tune-pl1', 'tune-pl2'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) delete el.dataset.userEdited;
    });
    // Another device has its own limits; the defaults fall back until it reports them.
    msrTjMaxC = null;
    deviceZoneTrips = {};
    applyAutoTuneLimitDefaults();
}

function renderFanControlInputs() {
    const container = document.getElementById('fan-rpm-rows');
    if (!container) return;
    const governor = fanGovernor();
    const hintEl = document.getElementById('fan-count-hint');

    if (governor === 'thermal-hal') {
        const previousInputs = new Map([...container.querySelectorAll('input[data-hal-cdev]')].map((input) => [input.dataset.halCdev, input.value]));
        container.innerHTML = '';
        halFanDevices.forEach((device) => {
            const step = halFanStepPercent(device);
            const group = document.createElement('div');
            group.className = 'form-group';
            const label = document.createElement('label');
            label.textContent = `${device.name} duty (%)`;
            const input = document.createElement('input');
            input.type = 'number';
            input.min = String(step);
            input.max = '100';
            input.step = String(step);
            input.dataset.halCdev = device.name;
            input.value = previousInputs.get(device.name) ?? String(halFanDutyPercent(device) || 50);
            input.addEventListener('input', updateHalFanInputHints);
            const hint = document.createElement('small');
            hint.className = 'fan-duty-hint';
            group.append(label, input, hint);
            container.appendChild(group);
        });
        updateHalFanInputHints();
        container.hidden = false;
        renderFanStatus();
        if (hintEl) {
            const names = halFanDevices.map((device) => device.name).join('/');
            hintEl.innerText = `Thermal HAL · ${names}`;
            hintEl.title = `The active Thermal HAL JSON drives ${names} (${halFanBoundSensors} sensor binding(s)). Duty = cur_state × ${halFanStepPercent(halFanDevices[0])}%.`;
        }
        if (verifyPreparationControls) lockVerifyPreparationControls();
        return;
    }

    const existing = {};
    container.querySelectorAll('input[data-fan-idx]').forEach((el) => { existing[el.dataset.fanIdx] = el.value; });

    container.innerHTML = '';
    for (let index = 0; index < detectedFanCount; index++) {
        const group = document.createElement('div');
        group.className = 'form-group';
        const label = document.createElement('label');
        label.textContent = `F${index + 1} RPM`;
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.step = '100';
        input.dataset.fanIdx = String(index);
        const detectedRpm = detectedFanRpms[index];
        input.value = fanDutyUserEdited.has(index)
            ? (existing[index] ?? 3000)
            : (detectedRpm != null ? detectedRpm : (existing[index] ?? 3000));
        input.addEventListener('input', () => fanDutyUserEdited.add(index));
        group.appendChild(label);
        group.appendChild(input);
        container.appendChild(group);
    }
    container.hidden = governor === 'none';
    renderFanStatus();

    if (hintEl) {
        hintEl.innerText = detectedFanCount > 0 ? `EC (ectool) · ${detectedFanCount} fan${detectedFanCount === 1 ? '' : 's'}` : 'no fan detected';
        hintEl.title = detectedFanCount > 0 ? 'The active Thermal HAL JSON does not drive a multi-state TFN* cooling device on this device, so the EC owns the fan and TPTS sets it with ectool.' : '';
    }
    if (verifyPreparationControls) lockVerifyPreparationControls();
}

function halFanHoldDuty(target) {
    const device = halFanDevices.find((item) => item.name === target.name);
    return device ? Math.round(target.state * 100 / device.max) : null;
}

function fanHoldText(hold) {
    if (hold.governor !== 'thermal-hal') return `${hold.targets.map((target) => target.rpm).join(' / ')} RPM`;
    return hold.targets.map((target) => {
        const duty = halFanHoldDuty(target);
        return duty === null ? `${target.name} cur_state ${target.state}` : `${target.name} ${duty}%`;
    }).join(', ');
}

function renderFanStatus() {
    const statusEl = document.getElementById('fan-auto-hint');
    if (!statusEl) return;
    const governor = fanGovernor();
    if (!isPipelineRunning && !verifyPreparationControls) {
        ['fan-set-button', 'fan-auto-button'].forEach((id) => {
            const button = document.getElementById(id);
            if (button) button.disabled = !isDeviceConnected || governor === 'none';
        });
    }
    const liveRpms = detectedFanRpms.slice(0, detectedFanCount).filter((rpm) => Number.isFinite(rpm));
    const now = liveRpms.length ? `now ${liveRpms.join(' / ')} RPM` : 'no RPM reading';
    if (!isDeviceConnected) {
        statusEl.innerText = 'Connect a device to see what controls the fan.';
    } else if (governor === 'none') {
        statusEl.innerText = 'No fan was detected on this device.';
    } else if (fanHoldOp) {
        statusEl.innerText = fanHoldOp.type === 'release' ? 'Returning the fan to automatic control...'
            : fanHoldOp.type === 'keep' ? `Keeping ${fanHoldText(fanHoldOp.hold)}...` : `Setting ${fanHoldText(fanHoldOp.hold)}...`;
    } else if (!fanHold) {
        const duty = governor === 'thermal-hal' ? `${halFanDevices.map((device) => `${device.name} ${halFanDutyPercent(device) ?? '--'}%`).join(', ')}, ` : '';
        statusEl.innerText = `Automatic: the ${governor === 'thermal-hal' ? 'Thermal HAL' : 'EC'} controls the fan (${duty}${now}).`;
    } else if (fanHold.status === 'pending') {
        const fallback = fanHold.previous ? fanHoldText(fanHold.previous) : 'automatic control';
        const expiry = fanHold.governor === 'thermal-hal' ? `; otherwise the device returns to ${fallback} after ${FAN_HOLD_UNVERIFIED_SECONDS / 60} min` : '';
        statusEl.innerText = `Held at ${fanHoldText(fanHold)} (${now}), not verified yet. Run Apply & Verify to keep it${expiry}.`;
    } else {
        const until = fanHold.governor === 'thermal-hal' ? 'Back to Automatic or a reboot' : 'Back to Automatic, a reboot, or a suspend/resume';
        statusEl.innerText = `Held at ${fanHoldText(fanHold)} (${now}), verified. It stays until ${until}.`;
    }
}

function fanHoldBusy() {
    return Boolean(fanHoldOp || pendingFanFloorVerify || fanFloorRestoring || thermalJsonLoading || thermalJsonApplying);
}

function clearFanHoldExpiry() {
    if (fanHoldExpiryTimer !== null) clearTimeout(fanHoldExpiryTimer);
    fanHoldExpiryTimer = null;
}

// Mirrors the device-side watchdog that undoes an unverified Thermal HAL fan value.
function startFanHoldExpiry(hold) {
    clearFanHoldExpiry();
    fanHoldExpiryTimer = setTimeout(() => {
        fanHoldExpiryTimer = null;
        if (fanHold !== hold || hold.status !== 'pending') return;
        fanHold = hold.previous;
        appendConsole(`[Fan] ${fanHoldText(hold)} was not verified within ${FAN_HOLD_UNVERIFIED_SECONDS / 60} min; the device returned to the previous setting.`);
        renderFanStatus();
        renderRunSettingsSnapshot();
        requestFanInventory(getCurrentTarget());
    }, FAN_HOLD_UNVERIFIED_SECONDS * 1000);
}

function sendEcFanCommands(commands) {
    const target = getCurrentTarget();
    const command = `su 0 sh -c '${commands.join('; ')}; echo FAN_SET_DONE'`;
    sendAdb(isLocalTarget(target) ? ['shell', command] : ['-s', target, 'shell', command]);
}

function ecFanSetCommands(targets) {
    return targets.map((target) => `ectool pwmsetfanrpm ${target.rpm} ${target.index}`);
}

function setFanHold() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (isPipelineRunning) return alert('Stop the test before changing the fan.');
    if (fanHoldBusy()) return alert('Wait for the fan operation to finish.');
    const governor = fanGovernor();
    if (governor === 'none') return alert('No controllable fan detected.');
    // Only a verified value is a fallback; an unverified one is replaced.
    const previous = fanHold?.status === 'kept' ? fanHold : fanHold?.previous || null;
    if (governor === 'thermal-hal') {
        const targets = [];
        for (const device of halFanDevices) {
            const input = document.querySelector(`#fan-rpm-rows input[data-hal-cdev="${device.name}"]`);
            const target = halFanTargetFromDuty(device, parseFloat(input?.value));
            if (!target || target.state < 1) return alert(`${device.name}: set duty from ${halFanStepPercent(device)} to 100%.`);
            targets.push({ name: device.name, state: target.state });
        }
        if (!thermalJsonPath || !thermalJsonLoadedText) {
            sendBackendCommand(['THERMAL_JSON_LOAD', connectedDeviceTarget]);
            return alert('Loading fan settings. Try again shortly.');
        }
        let config = JSON.parse(thermalJsonLoadedText);
        try { targets.forEach((target) => { config = buildHalFanHoldConfig(config, target.name, target.state); }); }
        catch (error) { return alert(error.message); }
        const hold = { governor, targets, status: 'pending', previous, config, target: connectedDeviceTarget, path: thermalJsonPath };
        clearFanHoldExpiry();
        fanHoldOp = { type: 'set', hold };
        sendBackendCommand(['THERMAL_FAN_FLOOR_START', hold.target, hold.path, String(FAN_HOLD_UNVERIFIED_SECONDS)], JSON.stringify(config));
        appendConsole(`[Fan] Locking ${fanHoldText(hold)} through the Thermal HAL...`);
    } else {
        const targets = [];
        for (const input of document.querySelectorAll('#fan-rpm-rows input[data-fan-idx]')) {
            if (!/^[1-9]\d*$/.test(input.value.trim())) return alert('Enter a whole-number RPM above 0.');
            targets.push({ index: Number(input.dataset.fanIdx), rpm: Number(input.value.trim()) });
        }
        if (!targets.length) return alert('No fan detected yet.');
        fanHold = { governor, targets, status: 'pending', previous };
        sendEcFanCommands(ecFanSetCommands(targets));
        appendConsole(`[Fan] Set ${fanHoldText(fanHold)} with ectool. The EC no longer adjusts the fan by temperature until Back to Automatic.`);
    }
    renderFanStatus();
    renderRunSettingsSnapshot();
}

function releaseFanHold() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (isPipelineRunning) return alert('Stop the test before changing the fan.');
    if (fanHoldBusy()) return alert('Wait for the fan operation to finish.');
    const governor = fanHold?.governor || fanGovernor();
    if (governor === 'thermal-hal') {
        if (!fanHold) return appendConsole('[Fan] The Thermal HAL already controls the fan automatically.');
        const base = thermalJsonLoadedText ? JSON.parse(thermalJsonLoadedText) : removeTemporaryHalFanFloors(JSON.parse(JSON.stringify(fanHold.config)));
        clearFanHoldExpiry();
        fanHoldOp = { type: 'release', hold: fanHold };
        sendBackendCommand(['THERMAL_JSON_APPLY', fanHold.target, fanHold.path], JSON.stringify(base));
    } else if (governor === 'ec') {
        fanHold = null;
        sendEcFanCommands(['ectool autofanctrl']);
        appendConsole('[Fan] Returned the fan to EC automatic control (ectool autofanctrl).');
    }
    renderFanStatus();
    renderRunSettingsSnapshot();
}

function finishFanHoldOp(output, failed, restartConfirmed) {
    const { type, hold } = fanHoldOp;
    fanHoldOp = null;
    if (type === 'set') {
        if (!failed && output.includes('TPTS_FAN_FLOOR_SENSOR_LOADED=1') && output.includes('TPTS_FAN_FLOOR_WATCHDOG=1')) {
            fanHold = hold;
            startFanHoldExpiry(hold);
            appendConsole(`[Fan] ${fanHoldText(hold)} is locked. Run Apply & Verify to keep it.`);
        } else {
            fanHold = hold.previous;
            sendBackendCommand(['THERMAL_FAN_FLOOR_STOP', hold.target, hold.path]);
            appendConsole('[Fan] The Thermal HAL did not confirm the fan value; the previous setting was restored.');
        }
    } else {
        const applied = !failed && output.includes('CONTENT_MATCH=1') && restartConfirmed;
        if (type === 'keep' && applied) {
            hold.status = 'kept';
            appendConsole(`[Fan] ${fanHoldText(hold)} is now the kept setting.`);
        } else {
            fanHold = null;
            if (type === 'keep') appendConsole('[Fan] Keeping the verified fan value was not confirmed. Press Back to Automatic to return to a known state.');
            else appendConsole(applied ? '[Fan] The Thermal HAL controls the fan automatically again.' : '[Fan] Returning to automatic control was not confirmed; check the Thermal HAL JSON status.');
        }
    }
    if (type === 'keep' && !isPipelineRunning && !fanFloorRestoring) unlockVerifyPreparationControls();
    renderFanStatus();
    renderRunSettingsSnapshot();
    requestFanInventory(getCurrentTarget());
}

// Undo an unverified fan value: back to the last verified one, or to automatic control.
function revertFanHold(reason) {
    const hold = fanHold;
    if (!hold || hold.status !== 'pending') return null;
    clearFanHoldExpiry();
    fanHold = hold.previous;
    if (hold.governor === 'thermal-hal') {
        fanFloorRestoring = socket.readyState === 1;
        sendBackendCommand(['THERMAL_FAN_FLOOR_STOP', hold.target, hold.path]);
    } else {
        sendEcFanCommands(hold.previous ? ecFanSetCommands(hold.previous.targets) : ['ectool autofanctrl']);
    }
    const text = `${reason}: fan returned from ${fanHoldText(hold)} to ${hold.previous ? fanHoldText(hold.previous) : 'automatic control'}.`;
    appendConsole(`[Fan] ${text}`);
    renderFanStatus();
    renderRunSettingsSnapshot();
    return text;
}

// A manual JSON save or restore replaces the file that carries the Thermal HAL fan value.
function dropHalFanHold(action) {
    if (fanHold?.governor !== 'thermal-hal') return;
    fanHold = null;
    clearFanHoldExpiry();
    appendConsole(`[Fan] ${action} also released the fan value set by TPTS.`);
    renderFanStatus();
    renderRunSettingsSnapshot();
}

function syncFanControlInputs() {
    if (detectedFanCount === fanControlRenderedCount) return;
    fanControlRenderedCount = detectedFanCount;
    renderFanControlInputs();
}

function adoptDeviceFanHold() {
    if (fanHoldAdoptionDone || halFanHoldOnDevice === null || !thermalJsonLoadedText || !thermalJsonPath) return;
    fanHoldAdoptionDone = true;
    const found = loadedHalFanHold;
    loadedHalFanHold = null;
    if (!found || !halFanHoldOnDevice || fanHold || fanHoldOp) return;
    fanHold = { governor: 'thermal-hal', targets: found.targets, status: 'kept', previous: null, config: found.config, target: connectedDeviceTarget, path: thermalJsonPath };
    appendConsole(`[Fan] This device already holds ${fanHoldText(fanHold)} from an earlier TPTS session.`);
    renderFanStatus();
    renderRunSettingsSnapshot();
}

// Fan inventory: EC view (ectool) plus the Thermal HAL view (TFN* cooling devices and how many
// sensors in the active thermal_info_config.json bind them).
function requestFanInventory(target) {
    const resolved = normalizeTarget(target || (document.getElementById('ip') ? document.getElementById('ip').value : ''));
    if (!resolved) return;
    const halProbe = 'h=; for d in /dev/thermal/cdev-by-name/TFN*; do [ -e "$d/cur_state" ] && h="${h:+$h,}${d##*/}:$(cat $d/cur_state)/$(cat $d/max_state)"; done; echo "FAN_HAL: ${h:-NA}"; c=$(getprop vendor.thermal.config); [ -z "$c" ] && c=thermal_info_config.json; echo "FAN_HAL_BOUND: $(grep -c "CdevRequest.*TFN" /vendor/etc/$c 2>/dev/null)"; echo "FAN_HAL_HOLD: $(grep -c "VIRTUAL-TPTS-FAN-FLOOR-" /vendor/etc/$c 2>/dev/null)"; for d in /dev/thermal/cdev-by-name/TFN*; do [ -e "$d/cur_state" ] || continue; r=$(readlink -f $d); for a in /sys/bus/acpi/devices/*/physical_node/thermal_cooling; do [ "$(readlink -f $a 2>/dev/null)" = "$r" ] || continue; t=; for s in ${a%/physical_node/thermal_cooling}/state*; do [ -e "$s" ] && t="${t:+$t,}$(cut -d: -f1,3 $s | tr : =)"; done; echo "FAN_FPS: ${d##*/}=${t:-NA}"; done; done';
    const cmd = `su 0 sh -c 'echo TPTS_FAN_BEGIN; ectool pwmgetnumfans 2>&1; ectool pwmgetfanrpm 2>&1; ${halProbe}; echo TPTS_FAN_END'`;
    if (isLocalTarget(resolved)) {
        sendAdb(['shell', cmd]);
    } else {
        sendAdb(['-s', resolved, 'shell', cmd]);
    }
}

// Resolves product name and CPU platform string once after connecting.
function requestDeviceProfile(target) {
    const resolved = normalizeTarget(target || (document.getElementById('ip') ? document.getElementById('ip').value : ''));
    if (!resolved) return;
    const cmd = "su 0 sh -c 'echo TPTS_PRODUCT: $(getprop ro.product.product.name); echo TPTS_CPUMODEL: $(grep -m1 \"model name\" /proc/cpuinfo | sed \"s/.*: //\")'";
    if (isLocalTarget(resolved)) {
        sendAdb(['shell', cmd]);
    } else {
        sendAdb(['-s', resolved, 'shell', cmd]);
    }
}

function markDeviceConnected(target) {
    if (isDeviceConnected && connectedDeviceTarget === target) return false;
    isDeviceConnected = true;
    connectedDeviceTarget = target;
    connectionAttemptTarget = '';
    return true;
}

function connectDevice() {
    if (fanHoldBusy()) return alert('Wait for the fan operation to finish before switching devices.');
    let ipEl = document.getElementById('ip');
    if (!ipEl) return;
    const ip = normalizeTarget(ipEl.value);
    if (!ip) return alert('Enter a device IP or local.');
    ipEl.value = ip;
    if (isDeviceConnected && connectedDeviceTarget === ip) {
        alert('Already connected to this device.');
        return;
    }
    if (connectionAttemptTarget || pendingDeviceConnect) {
        appendConsole(`[TPTS] Connection to ${connectionAttemptTarget || pendingDeviceConnect.ip} is already in progress.`);
        return;
    }
    const previousTarget = connectedDeviceTarget;
    resetLiveDeviceState();

    if (isPipelineRunning) {
        pendingDeviceConnect = { ip, previousTarget };
        wasMonitoringBeforePipeline = false;
        appendConsole(`[TPTS] Stopping work on ${previousTarget || 'current device'} before switching to ${ip}...`);
        sendAdb(['STOP_PIPELINE']);
        return;
    }

    beginDeviceConnection(ip, previousTarget);
}

function beginDeviceConnection(ip, previousTarget = '') {
    connectedDeviceTarget = '';
    connectionAttemptTarget = ip;
    
    const consoleBox = document.getElementById('console');
    consoleBox.innerText = `[TPTS] [1/2] Resetting ADB interface. Disconnecting ${ip}...\n`;

    if (connectionTimeout !== null) clearTimeout(connectionTimeout);
    connectionTimeout = setTimeout(() => {
        connectionTimeout = null;
        if (connectionAttemptTarget === ip) connectionAttemptTarget = '';
        if (isDeviceConnected) return;
        const statusEl = document.getElementById('link-status');
        if (statusEl) {
            statusEl.innerText = '[Connection Failed]';
            statusEl.style.color = '#ff6672';
        }
        const statusDot = document.querySelector('.status-dot');
        if (statusDot) {
            statusDot.style.background = '#ff6672';
            statusDot.style.boxShadow = 'none';
        }
        appendConsole(`[TPTS] Connection to ${ip} timed out after 10 seconds.`);
    }, 10000);
    
    const targetsToDisconnect = [...new Set([previousTarget, ip].filter((target) => target && !isLocalTarget(target)))];
    if (targetsToDisconnect.length === 0) sendAdb(['disconnect', ip]);
    else targetsToDisconnect.forEach((target) => sendAdb(['disconnect', target]));

    setTimeout(() => {
        consoleBox.innerText += `[TPTS] [2/2] Re-establishing fresh connection link to ${ip}...\n`;
        trimConsoleLog(consoleBox);
        if (isLocalTarget(ip)) {
            sendAdb(['LOCAL_CONNECT']);
        } else {
            sendAdb(['connect', ip]);
        }
    }, 300);
}

function resetLiveDeviceState() {
    if (localAutoTuneStatusPollTimer !== null) clearInterval(localAutoTuneStatusPollTimer);
    localAutoTuneStatusPollTimer = null;
    localAutoTuneStatus = null;
    if (pendingAutoTuneStayAwake) {
        clearTimeout(pendingAutoTuneStayAwake.timeout);
        if (pendingAutoTuneStayAwake.button) {
            pendingAutoTuneStayAwake.button.disabled = false;
            pendingAutoTuneStayAwake.button.innerText = 'Start Auto Tune';
        }
        pendingAutoTuneStayAwake = null;
    }
    if (deviceAutoTuneStatusTimeout !== null) clearTimeout(deviceAutoTuneStatusTimeout);
    deviceAutoTuneStatusTimeout = null;
    deviceAutoTuneStatusTarget = '';
    if (pendingVerifyNetworkCheck) clearTimeout(pendingVerifyNetworkCheck.timer);
    pendingVerifyNetworkCheck = null;
    if (pendingVerifyStart) clearTimeout(pendingVerifyStart.timer);
    pendingVerifyStart = null;
    unlockVerifyPreparationControls();
    isDeviceConnected = false;
    thermalJsonPath = '';
    thermalJsonLoadedText = '';
    deviceProductName = '';
    devicePlatformName = '';
    if (chartingActive && connectedDeviceTarget) sendAdb(['MONITOR_LOG_STOP', connectedDeviceTarget]);
    stopLiveTelemetryLoop();
    chartingActive = false;
    chartingStartPending = false;
    stopMonitoringElapsedCounter();
    if (pendingChartTimer !== null) {
        clearTimeout(pendingChartTimer);
        pendingChartTimer = null;
    }
    pendingChartTemperature = null;
    pendingStructuredTemperature = null;
    awaitingStructuredSampleEnd = false;
    telemetryLog = [];
    telemetryExportSelection = null;
    resetTuningDefaultSyncState();
    resetThermalZoneMetrics();
    detectedFanCount = 0;
    detectedFanRpms = [];
    detectedFanDuty = [];
    halFanDevices = [];
    halFanBoundSensors = null;
    // The device keeps whatever fan value it has; only the dashboard's view of it is reset.
    fanHold = null;
    fanHoldOp = null;
    clearFanHoldExpiry();
    loadedHalFanHold = null;
    halFanHoldOnDevice = null;
    fanHoldAdoptionDone = false;
    deviceOnline = null;
    stopAutoTuneSession();
    Object.keys(halFanFpsTable).forEach((key) => delete halFanFpsTable[key]);
    Object.keys(halFanCalibration).forEach((key) => delete halFanCalibration[key]);
    Object.keys(halFanCurHistory).forEach((key) => delete halFanCurHistory[key]);
    fanControlRenderedCount = -1;
    currentPowerLimitRegister = '';
    currentPowerLimit4Register = '';
    autoTuneDryRun = null;
    autoTuneResult = null;
    resetThermalTuneTracking();
    syncConnectionUi();

    const statusEl = document.getElementById('link-status');
    if (statusEl) {
        statusEl.innerText = '[Connecting]';
        statusEl.style.color = '#ffaa00';
    }
    const statusDot = document.querySelector('.status-dot');
    if (statusDot) {
        statusDot.style.background = '#ffaa00';
        statusDot.style.boxShadow = 'none';
    }
    const platformEl = document.getElementById('v-platform');
    if (platformEl) platformEl.innerText = '--';
    const productEl = document.getElementById('v-product');
    if (productEl) productEl.innerText = '--';

    latestPackagePower = null;
    latestPl1 = null;
    latestPl2 = null;
    latestIaPower = null;
    latestGtPower = null;
    latestRestPower = null;
    latestLimitReasons = null;
    cpuLimitSampleSeen = false;
    latestSocTemp = null;
    latestCpuFreqGhz = null;
    latestTcc = 0;
    latestProchot = 0;
    latestPowerLimit = 0;
    clearTemperatureHistories();
    powerHistory.length = 0;
    pl1PowerHistory.length = 0;
    pl2PowerHistory.length = 0;
    iaPowerHistory.length = 0;
    gtPowerHistory.length = 0;
    restPowerHistory.length = 0;
    powerFilterWindow.length = 0;
    lastUncoreEnergyUj = null;
    lastUncoreSampleMs = 0;
    drawChartGrid();
    drawPowerChartGrid();
    ['v-temp', 'v-power', 'v-pl1-live', 'v-pl2-live', 'v-ia-power', 'v-gt-power', 'v-rest-power'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.innerText = id === 'v-fan' ? '--' : '-- W';
    });
    const tempElement = document.getElementById('v-temp');
    if (tempElement) tempElement.innerText = '-- °C';
    ['v-pl1', 'v-pl2'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.innerText = '-- W';
    });
    ['v610', 'v64f', 'v6b0'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.innerText = '0x00000000';
    });
    ['tune-pl1', 'tune-pl2'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.value = '';
    });
    geekbenchRun = null;
    geekbenchHistory.length = 0;
    const geekbenchPanel = document.getElementById('geekbench-result');
    if (geekbenchPanel) geekbenchPanel.hidden = true;
    const autoTunePanel = document.getElementById('auto-tune-result');
    if (autoTunePanel) autoTunePanel.hidden = true;
    updateMonitorEvents();
}

function applyPowerLimits() {
    if (!isDeviceConnected) return alert('Connect a device first.');

    const target = normalizeTarget(document.getElementById('ip') ? document.getElementById('ip').value : '');
    const pl1Input = document.getElementById('tune-pl1');
    const pl2Input = document.getElementById('tune-pl2');

    if (!target || !pl1Input || !pl2Input) return;

    const pl1 = parseFloat(pl1Input.value);
    const pl2 = parseFloat(pl2Input.value);

    if ([pl1, pl2].some((v) => Number.isNaN(v) || v <= 0)) {
        alert('PL1 and PL2 must be above 0.');
        return;
    }

    const unit = msrPowerUnitWatts;
    if (!unit) {
        alert('Power units not ready. Wait for device sync.');
        return;
    }
    const pl1Raw = Math.round(pl1 / unit) & 0x7FFF;
    const pl2Raw = Math.round(pl2 / unit) & 0x7FFF;

    const v610El = document.getElementById('v610');
    const base610Text = v610El ? v610El.innerText.trim() : currentPowerLimitRegister;
    if (!/^0x[0-9a-fA-F]+$/.test(base610Text)) {
        alert('MSR 0x610 is not ready. Reconnect or open Manual Tune.');
        return;
    }

    const base610 = BigInt(base610Text);
    const pl1Mask = 0x7FFFn;          // 0x610[14:0]
    const pl2Mask = 0x7FFFn << 32n;   // 0x610[46:32]
    const msr610Value = (base610 & ~pl1Mask & ~pl2Mask)
        | (BigInt(pl1Raw) & 0x7FFFn)
        | ((BigInt(pl2Raw) & 0x7FFFn) << 32n);
    const msr610 = msr610Value.toString(16);

    const mmioWrites = mmioWriteCommands(pl1, pl2);
    const cmd = `su 0 sh -c '${[`/data/local/tmp/iotools wrmsr 0 0x610 0x${msr610}`, mmioWrites, 'echo MSR_610: $(/data/local/tmp/iotools rdmsr 0 0x610)', MMIO_ECHO_COMMAND].filter(Boolean).join('; ')}'`;

    if (isLocalTarget(target)) {
        sendAdb(['shell', cmd]);
    } else {
        sendAdb(['-s', target, 'shell', cmd]);
    }

    const hasMmio = Number.isFinite(latestMmioLimits.pl1);
    if (hasMmio) {
        latestMmioLimits.pl1 = pl1;
        if (Number.isFinite(latestMmioLimits.pl2)) latestMmioLimits.pl2 = pl2;
    }
    const consoleBox = document.getElementById('console');
    if (consoleBox) {
        consoleBox.innerText += `[Tuning] Applied PL limits: PL1=${pl1}W, PL2=${pl2}W${hasMmio ? ' (MSR 0x610 and intel-rapl-mmio:0; the PMC uses the lower of the two)' : ''}\n`;
        trimConsoleLog(consoleBox);
        consoleBox.scrollTop = consoleBox.scrollHeight;
    }

    latestPl1 = pl1;
    latestPl2 = pl2;
    appliedPowerLimits = { pl1, pl2 };
    renderPowerLimitHint('v-pl1', 'pl1', pl1);
    renderPowerLimitHint('v-pl2', 'pl2', pl2);
    const pl1LiveEl = document.getElementById('v-pl1-live');
    const pl2LiveEl = document.getElementById('v-pl2-live');
    if (pl1LiveEl) pl1LiveEl.innerText = `${formatPowerWatts(pl1)} W`;
    if (pl2LiveEl) pl2LiveEl.innerText = `${formatPowerWatts(pl2)} W`;
    redrawPowerChart();
    return true;
}

function resetPowerLimitsToSystemDefault() {
    const { msr610 } = tuningDefaultRegisters;
    if (!msr610) {
        alert('Power defaults not ready. Wait for device sync.');
        return;
    }
    const target = normalizeTarget(document.getElementById('ip') ? document.getElementById('ip').value : '');
    if (!target) return;
    const mmioRestore = [['constraint_0', tuningDefaultMmio.pl1], ['constraint_1', tuningDefaultMmio.pl2]]
        .filter(([, uw]) => /^\d+$/.test(uw || ''))
        .map(([constraint, uw]) => `[ -e ${MMIO_RAPL_DIR}/${constraint}_power_limit_uw ] && echo ${uw} > ${MMIO_RAPL_DIR}/${constraint}_power_limit_uw`)
        .join('; ');
    const command = `su 0 sh -c '${[`/data/local/tmp/iotools wrmsr 0 0x610 ${msr610}`, mmioRestore, 'echo MSR_610: $(/data/local/tmp/iotools rdmsr 0 0x610)', MMIO_ECHO_COMMAND].filter(Boolean).join('; ')}'`;
    if (isLocalTarget(target)) {
        sendAdb(['shell', command]);
    } else {
        sendAdb(['-s', target, 'shell', command]);
    }
    ['pl1', 'pl2'].forEach((key) => {
        if (/^\d+$/.test(tuningDefaultMmio[key] || '') && Number.isFinite(latestMmioLimits[key])) latestMmioLimits[key] = parseInt(tuningDefaultMmio[key], 10) / 1e6;
    });
    currentPowerLimitRegister = msr610;
    appliedPowerLimits = null;
    // "Reset" must overwrite the editable inputs even if the user had previously typed custom values.
    ['tune-pl1', 'tune-pl2'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) delete el.dataset.userEdited;
    });
    const pl1Input = document.getElementById('tune-pl1');
    const pl2Input = document.getElementById('tune-pl2');
    if (pl1Input && tuningDefaults.pl1 !== null) pl1Input.value = formatPowerWatts(tuningDefaults.pl1);
    if (pl2Input && tuningDefaults.pl2 !== null) pl2Input.value = formatPowerWatts(tuningDefaults.pl2);
    const consoleBox = document.getElementById('console');
    if (consoleBox) appendConsole('[Tuning] Restored original PL1/PL2 register defaults.');
    requestTuningDefaults(true);
}

function renderPipelineCountdown() {
    const countdownEl = document.getElementById('pipeline-countdown');
    const verifyEl = document.getElementById('verify-status');
    if (verifyEl && verifyRun) verifyEl.innerText = pipelineCountdownRemaining > 0 ? `running \u00b7 ${pipelineCountdownRemaining}s left` : 'finalizing...';
    if (!countdownEl) return;
    if (pipelineCountdownRemaining <= 0) {
        countdownEl.innerText = 'Countdown: --';
        countdownEl.style.color = '#8a8a9e';
        return;
    }
    countdownEl.innerText = `${pipelineCountdownLabel}: ${pipelineCountdownRemaining}s`;
    countdownEl.style.color = '#00ffcc';
}

// ---- Verification run: compares what Manual Tune applied with what the device actually did ----
let verifyRun = null;

function describeFanSetting() {
    const governor = fanGovernor();
    if (!fanHold) return { mode: 'auto', governor, text: governor === 'thermal-hal' ? 'Automatic (Thermal HAL)' : governor === 'ec' ? 'Automatic (EC)' : 'Automatic' };
    const targets = fanHold.targets.map((target) => fanHold.governor === 'thermal-hal'
        ? { ...target, duty: halFanHoldDuty(target), max: halFanDevices.find((device) => device.name === target.name)?.max ?? null }
        : { ...target });
    return { mode: 'hold', governor: fanHold.governor, status: fanHold.status, targets, text: `Held at ${fanHoldText(fanHold)}${fanHold.status === 'pending' ? ' (not verified)' : ''}` };
}

function renderRunSettingsSnapshot() {
    const el = document.getElementById('run-settings-snapshot');
    if (!el) return;
    const pl = ['tune-pl1', 'tune-pl2'].map((id) => document.getElementById(id)?.value || '--');
    const effective = Number.isFinite(latestPl1) ? ` (effective PL1 now ${formatPowerWatts(latestPl1)} W)` : '';
    el.innerText = `Testing with: PL1 ${pl[0]} / PL2 ${pl[1]} W${effective} \u00b7 Fan: ${describeFanSetting().text}`;
}

function beginVerifyRun(workloads, durationSeconds, source) {
    verifyRun = {
        source,
        startedAt: Date.now(),
        duration: durationSeconds,
        workloads,
        applied: {
            pl1: Number(document.getElementById('tune-pl1')?.value),
            pl2: Number(document.getElementById('tune-pl2')?.value),
            mmioPl1: latestMmioLimits.pl1,
            fan: describeFanSetting()
        },
        samples: []
    };
    const verifyEl = document.getElementById('verify-status');
    if (verifyEl) verifyEl.innerText = 'starting...';
}

function recordVerifySample() {
    if (!verifyRun) return;
    verifyRun.samples.push({
        t: Math.round((Date.now() - verifyRun.startedAt) / 1000),
        pkg: latestPackagePower,
        temp: latestSocTemp,
        pl1Msr: latestMsrLimits.pl1,
        pl1Mmio: latestMmioLimits.pl1,
        pl1Effective: latestPl1,
        reasonsSeen: latestLimitReasons?.seen || latestLimitReasons?.active || [],
        tcc: latestTcc,
        prochot: latestProchot,
        fanRpm: detectedFanRpms.slice(0, Math.max(detectedFanCount, 1)),
        fanHal: halFanDevices.map((device) => ({ name: device.name, cur: device.cur, duty: halFanDutyPercent(device) }))
    });
}

function finishVerifyRun(aborted = false) {
    if (!verifyRun) return;
    const run = verifyRun;
    verifyRun = null;
    const verifyEl = document.getElementById('verify-status');
    const report = buildVerifyReport(run, aborted);
    // Verify decides the fate of an unverified fan value: a pass keeps it, anything else goes back.
    if (run.source === 'verify' && fanHold?.status === 'pending') {
        const hold = fanHold;
        if (!aborted && report.fanHoldPass) {
            clearFanHoldExpiry();
            if (hold.governor === 'thermal-hal') {
                fanHoldOp = { type: 'keep', hold };
                sendBackendCommand(['THERMAL_JSON_APPLY', hold.target, hold.path], JSON.stringify(hold.config));
            } else {
                hold.status = 'kept';
            }
            report.lines.push({ text: `Fan ${fanHoldText(hold)} passed and is kept as the new setting.`, cls: 'tune-ok' });
            renderFanStatus();
        } else {
            report.lines.push({ text: revertFanHold(aborted ? 'Verify was stopped' : `Verify did not pass (${report.fanHoldReason || 'no usable data'})`), cls: 'tune-warn' });
        }
    }
    if (verifyEl) verifyEl.innerText = fanFloorRestoring ? 'restoring fan...' : aborted ? 'stopped' : report.verdict;
    renderVerifyResult(run, report, aborted);
    appendConsole(`[Verify] ${aborted ? 'Stopped. ' : ''}${report.lines.map((item) => item.text).join(' | ')}`);
}

function buildVerifyReport(run, aborted) {
    const samples = run.samples.filter((sample) => Number.isFinite(sample.pkg));
    const lines = [];
    const push = (text, cls = '') => lines.push({ text, cls });
    const fmt = (value, digits = 1, suffix = '') => formatTuneValue(value, digits, suffix);
    const plateau = samples.slice(Math.floor(samples.length * 2 / 3));
    const plateauPower = average(plateau.map((sample) => sample.pkg));
    const peakPower = samples.length ? Math.max(...samples.map((sample) => sample.pkg)) : null;
    const temperatures = samples.map((sample) => sample.temp).filter(Number.isFinite);
    const peakTemp = temperatures.length ? Math.max(...temperatures) : null;
    const pl1Seen = samples.filter((sample) => sample.reasonsSeen.includes('PBM_PL1')).length;
    const pl2Seen = samples.filter((sample) => sample.reasonsSeen.includes('PBM_PL2')).length;
    const thermalSeen = samples.filter((sample) => sample.tcc || sample.prochot || sample.reasonsSeen.includes('THERMAL') || sample.reasonsSeen.includes('PROCHOT')).length;
    const applied = run.applied.pl1;
    const effectiveValues = samples.map((sample) => sample.pl1Effective).filter(Number.isFinite);
    const effectiveMin = effectiveValues.length ? Math.min(...effectiveValues) : null;
    const firstDrop = samples.find((sample) => Number.isFinite(sample.pl1Effective) && sample.pl1Effective < applied - 0.01);
    let verdict = aborted ? 'stopped' : 'done';

    push(`Workload: ${run.workloads.join(' + ')} \u00b7 ${run.duration}s \u00b7 ${samples.length} samples${aborted ? ' \u00b7 STOPPED EARLY' : ''}`, 'tune-muted');
    if (!samples.length) {
        push('No telemetry samples were captured during the run.', 'tune-warn');
        return { lines, verdict: 'no data' };
    }

    // PL1: did the applied value actually govern the plateau?
    const plateauText = `plateau ${fmt(plateauPower, 1, ' W')} (last third) \u00b7 peak ${fmt(peakPower, 1, ' W')}`;
    if (Number.isFinite(applied)) {
        if (firstDrop) {
            const byMmio = Number.isFinite(firstDrop.pl1Mmio) && firstDrop.pl1Mmio < applied - 0.01 && !(Number.isFinite(firstDrop.pl1Msr) && firstDrop.pl1Msr < applied - 0.01);
            const cause = byMmio ? 'intel-rapl-mmio:0 cap' : 'MSR limit reduction (controller not identified)';
            push(`PL1 ${fmt(applied, 3, ' W')} applied \u2192 ${cause} started lowering it at t+${firstDrop.t}s, down to ${fmt(effectiveMin, 3, ' W')} \u00b7 ${plateauText}`, 'tune-warn');
            verdict = `PL1 lowered to ${fmt(effectiveMin, 1, ' W')} (${byMmio ? 'MMIO' : 'MSR'})`;
        } else if (pl1Seen > 0 && Number.isFinite(plateauPower) && Math.abs(plateauPower - applied) <= 1.5 && thermalSeen === 0) {
            push(`PL1 ${fmt(applied, 3, ' W')} held \u2713 \u00b7 PBM_PL1 active in ${pl1Seen}/${samples.length} samples \u00b7 ${plateauText}`, 'tune-ok');
            verdict = `PL1 ${fmt(applied, 1, ' W')} held \u2713`;
        } else if (pl1Seen === 0 && run.duration < 45) {
            push(`PL1 ${fmt(applied, 3, ' W')} not reached: run shorter than the PL1 time window (~30\u201345 s) \u00b7 ${plateauText}`, 'tune-muted');
            verdict = 'too short for PL1';
        } else if (pl1Seen === 0) {
            push(`PL1 ${fmt(applied, 3, ' W')} never limited: workload peaked at ${fmt(peakPower, 1, ' W')} \u00b7 ${plateauText}`, 'tune-muted');
            verdict = `PL1 ${fmt(applied, 1, ' W')} limiting not observed`;
        } else {
            push(`PL1 ${fmt(applied, 3, ' W')} \u00b7 PBM_PL1 active in ${pl1Seen}/${samples.length} samples \u00b7 ${plateauText}`, 'tune-ok');
            verdict = `PL1 ${fmt(applied, 1, ' W')} active`;
        }
    }
    if (Number.isFinite(run.applied.pl2)) {
        push(`PL2 ${fmt(run.applied.pl2, 3, ' W')} \u00b7 PBM_PL2 active in ${pl2Seen}/${samples.length} samples \u00b7 burst peak ${fmt(peakPower, 1, ' W')}${peakPower < run.applied.pl2 - 1 ? ' (never reached)' : ''}`, pl2Seen ? 'tune-ok' : 'tune-muted');
    }
    const firstThermal = samples.find((sample) => sample.tcc || sample.prochot || sample.reasonsSeen.includes('THERMAL') || sample.reasonsSeen.includes('PROCHOT'));
    push(`Temperature peak ${fmt(peakTemp, 1, ' \u00b0C')}${thermalSeen ? ` \u00b7 THERMAL/PROCHOT in ${thermalSeen} samples (first at t+${firstThermal.t}s)` : ' \u00b7 no thermal throttling'}`, thermalSeen ? 'tune-warn' : 'tune-ok');

    // Fan: a held value should stay put; automatic shows what the governor did.
    const fan = run.applied.fan;
    const rpmSeries = plateau.map((sample) => sample.fanRpm[0]).filter(Number.isFinite);
    const rpmRange = rpmSeries.length ? `${Math.min(...rpmSeries)}\u2013${Math.max(...rpmSeries)} RPM` : 'no RPM data';
    const dutySeries = plateau.map((sample) => sample.fanHal[0]?.duty).filter(Number.isFinite);
    const dutyRange = dutySeries.length ? ` \u00b7 ${halFanDevices[0]?.name || 'TFN'} duty ${Math.min(...dutySeries)}\u2013${Math.max(...dutySeries)}%` : '';
    let fanHeld = null;
    if (fan.mode === 'hold' && fan.targets?.length) {
        const target = fan.targets[0];
        if (fan.governor === 'thermal-hal') {
            const states = plateau.map((sample) => sample.fanHal.find((item) => item.name === target.name)?.cur).filter(Number.isFinite);
            const heldSamples = states.filter((state) => state === target.state).length;
            fanHeld = states.length > 0 && heldSamples >= states.length * 0.9 && rpmSeries.some((rpm) => rpm > 0);
            push(`Fan ${target.name} locked at ${target.duty ?? '--'}% (cur_state ${target.state}) \u2192 observed ${rpmRange}${dutyRange} \u00b7 ${fanHeld ? 'held \u2713' : `held in ${heldSamples}/${states.length} samples`}`, fanHeld ? 'tune-ok' : 'tune-warn');
        } else {
            const avgRpm = average(rpmSeries);
            fanHeld = Number.isFinite(avgRpm) && target.rpm > 0 && Math.abs(avgRpm - target.rpm) / target.rpm <= 0.12;
            push(`Fan set to ${target.rpm} RPM (EC) \u2192 observed ${rpmRange} (avg ${fmt(avgRpm, 0)}) \u00b7 ${fanHeld ? 'held \u2713' : 'deviates more than 12%'}`, fanHeld ? 'tune-ok' : 'tune-warn');
        }
    } else {
        push(`Fan ${fan.text} \u2192 observed ${rpmRange}${dutyRange}`, 'tune-muted');
    }
    // An unverified fan value passes when it held and thermal throttling did not continue into the last third of the run.
    // Throttling during the initial PL2 burst alone happens with any fan setting, so it does not count.
    const plateauThermal = plateau.filter((sample) => sample.tcc || sample.prochot || sample.reasonsSeen.includes('THERMAL') || sample.reasonsSeen.includes('PROCHOT')).length;
    const fanHoldPass = fanHeld === null ? null : fanHeld && plateauThermal === 0;
    const fanHoldReason = fanHeld === null || fanHoldPass ? '' : !fanHeld ? 'the fan did not stay at the set value' : `thermal throttling continued in the last third of the run (${plateauThermal}/${plateau.length} samples)`;
    return { lines, verdict: aborted ? 'stopped (partial data)' : verdict, fanHoldPass, fanHoldReason, metrics: { plateauPower, peakPower, peakTemp, pl1Seen, pl2Seen, thermalSeen, plateauThermal, effectiveMin, firstDropAt: firstDrop?.t ?? null } };
}

function renderVerifyResult(run, report, aborted) {
    const reportButton = document.getElementById('auto-tune-report');
    if (reportButton) reportButton.hidden = true;
    const resultEl = document.getElementById('auto-tune-result');
    const summaryEl = document.getElementById('auto-tune-summary');
    const stateEl = document.getElementById('auto-tune-result-state');
    const titleEl = document.getElementById('auto-tune-result-title');
    const downloadEl = document.getElementById('auto-tune-download');
    if (!resultEl || !summaryEl || !stateEl) return;
    const startedText = new Date(run.startedAt).toLocaleString('en-US', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const html = [`<span class="tune-muted">${escapeHtml(`${run.source === 'verify' ? 'Verify' : 'Stress test'} \u00b7 ${startedText} \u00b7 applied PL1 ${run.applied.pl1} / PL2 ${run.applied.pl2} W \u00b7 Fan: ${run.applied.fan.text}`)}</span>`];
    report.lines.forEach((item) => html.push(item.cls ? `<span class="${item.cls}">${escapeHtml(item.text)}</span>` : escapeHtml(item.text)));
    if (titleEl) titleEl.innerText = run.source === 'verify' ? '\u2714 Verify Result' : '\u2699 Run Result';
    stateEl.innerText = aborted ? 'Stopped' : report.verdict;
    summaryEl.innerHTML = html.join('\n');
    resultEl.hidden = false;
    setAutoTuneActionsVisible(false);
    if (downloadEl) { downloadEl.innerText = 'Download Result JSON'; downloadEl.title = ''; }
    autoTuneResult = {
        schemaVersion: 1,
        profileName: `${run.source}-result-${new Date(run.startedAt).toISOString().replace(/[:.]/g, '-')}`,
        source: `tpts-${run.source}`,
        device: { product: deviceProductName, platform: devicePlatformName },
        workloads: run.workloads,
        durationSeconds: run.duration,
        aborted,
        applied: run.applied,
        verdict: report.verdict,
        summary: report.lines.map((item) => item.text),
        metrics: report.metrics || null,
        samples: run.samples
    };
    if (run.source === 'verify') resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getVerifyWorkloads() {
    return deviceOnline ? ['stressapptest', 'aquarium'] : ['stressapptest'];
}

function renderVerifyWorkloadOptions() {
    const hint = document.getElementById('verify-network-hint');
    if (!hint) return;
    if (deviceOnline === true) hint.innerText = 'Last check: online. Verify checks again before each run and uses WebGL Aquarium + stressapptest.';
    else if (deviceOnline === false) hint.innerText = 'Last check: offline. Verify checks again before each run and uses stressapptest only.';
    else hint.innerText = 'Verify checks network access each time. Online: WebGL Aquarium + stressapptest. Offline: stressapptest.';
}

function requestNetworkStatus(target, requestId = '') {
    const resolved = normalizeTarget(target);
    if (!resolved) return;
    const marker = requestId ? `TPTS_VERIFY_NET_${requestId}` : 'TPTS_NET';
    const command = `sh -c 'ping -c 1 -W 3 webglsamples.org >/dev/null 2>&1 && echo ${marker}: 1 || echo ${marker}: 0'`;
    sendAdb(isLocalTarget(resolved) ? ['shell', command] : ['-s', resolved, 'shell', command]);
}

function finishVerifyNetworkCheck(online) {
    const pending = pendingVerifyNetworkCheck;
    if (!pending) return;
    pendingVerifyNetworkCheck = null;
    clearTimeout(pending.timer);
    const button = document.getElementById('verify-start-button');
    if (button) button.disabled = false;
    if (!isDeviceConnected || connectedDeviceTarget !== pending.target) {
        unlockVerifyPreparationControls();
        if (button) button.innerText = 'Apply & Verify';
        if (document.getElementById('verify-status')) document.getElementById('verify-status').innerText = 'device changed';
        return;
    }
    deviceOnline = online;
    renderVerifyWorkloadOptions();
    const workloads = getVerifyWorkloads();
    appendConsole(`[Verify] Network ${online ? 'available' : 'unavailable'}; selected ${online ? 'WebGL Aquarium + stressapptest' : 'offline stressapptest'}.`);
    continueApplyAndVerify(pending.duration, workloads);
}

function processVerifyNetworkOutput(rawLog) {
    const match = rawLog.match(/TPTS_VERIFY_NET_(\d+):\s*([01])/);
    if (match && pendingVerifyNetworkCheck?.requestId === match[1]) finishVerifyNetworkCheck(match[2] === '1');
}

function lockVerifyPreparationControls() {
    if (!verifyPreparationControls) verifyPreparationControls = [];
    const saved = new Set(verifyPreparationControls.map(({ element }) => element));
    document.querySelectorAll('button, input, select').forEach((element) => {
        if (!saved.has(element)) verifyPreparationControls.push({ element, disabled: element.disabled, opacity: element.style.opacity, cursor: element.style.cursor });
    });
    verifyPreparationControls.forEach(({ element }) => {
        element.disabled = true;
        element.style.opacity = '0.4';
        element.style.cursor = 'not-allowed';
    });
    const button = document.getElementById('verify-start-button');
    if (button && !pendingFanFloorVerify?.cancelled && !fanFloorRestoring && !fanHoldOp) {
        button.disabled = false; button.style.opacity = '1'; button.style.cursor = 'pointer';
    }
}

function unlockVerifyPreparationControls() {
    if (!verifyPreparationControls) return;
    verifyPreparationControls.forEach(({ element, disabled, opacity, cursor }) => {
        element.disabled = disabled;
        element.style.opacity = opacity;
        element.style.cursor = cursor;
    });
    verifyPreparationControls = null;
}

function scheduleVerifyStart(workloads, duration, target) {
    const pending = { timer: null };
    pendingVerifyStart = pending;
    pending.timer = setTimeout(() => {
        if (pendingVerifyStart !== pending) return;
        pendingVerifyStart = null;
        if (isDeviceConnected && connectedDeviceTarget === target && !isPipelineRunning) {
            startThermalPipeline({ workloads, durationSeconds: duration, source: 'verify' });
        } else {
            const button = document.getElementById('verify-start-button');
            if (button) button.innerText = 'Apply & Verify';
            revertFanHold('Verify could not start');
            if (!fanFloorRestoring) unlockVerifyPreparationControls();
        }
    }, 1500);
}

function continueApplyAndVerify(duration, workloads) {
    const fishCount = document.getElementById('aquarium-fish-count')?.value || '30000';
    if (workloads.includes('aquarium') && (!/^\d+$/.test(fishCount) || Number(fishCount) < 1)) {
        unlockVerifyPreparationControls();
        const button = document.getElementById('verify-start-button');
        if (button) button.innerText = 'Apply & Verify';
        return alert('Fish count must be a positive integer.');
    }
    const hold = fanHold?.status === 'pending' ? fanHold : null;
    if (hold?.governor === 'thermal-hal' && socket.readyState !== 1) {
        unlockVerifyPreparationControls();
        const button = document.getElementById('verify-start-button');
        if (button) button.innerText = 'Apply & Verify';
        return alert('Backend connection is unavailable.');
    }
    if (applyPowerLimits() !== true) {
        unlockVerifyPreparationControls();
        const button = document.getElementById('verify-start-button');
        if (button) button.innerText = 'Apply & Verify';
        return;
    }
    const verifyEl = document.getElementById('verify-status');
    if (verifyEl) verifyEl.innerText = 'applying...';
    clearFanHoldExpiry();
    if (hold?.governor === 'thermal-hal') {
        const { target, path } = hold;
        const button = document.getElementById('verify-start-button');
        if (button) { button.disabled = false; button.innerText = 'Stop Verify'; }
        const pending = { target, path, duration, workloads, cancelled: false, timer: null };
        pendingFanFloorVerify = pending;
        pending.timer = setTimeout(() => {
            if (pendingFanFloorVerify !== pending) return;
            pendingFanFloorVerify = null;
            if (button) { button.disabled = false; button.innerText = 'Apply & Verify'; }
            if (verifyEl) verifyEl.innerText = 'fan setup timed out';
            revertFanHold('The Thermal HAL did not confirm the fan value in time, so Verify was not started');
            if (!fanFloorRestoring) unlockVerifyPreparationControls();
        }, 45000);
        sendBackendCommand(['THERMAL_FAN_FLOOR_START', target, path, String(duration + 120)], JSON.stringify(hold.config));
        return;
    }
    scheduleVerifyStart(workloads, duration, connectedDeviceTarget);
}

function applyAndVerify() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (pendingVerifyNetworkCheck) {
        clearTimeout(pendingVerifyNetworkCheck.timer);
        pendingVerifyNetworkCheck = null;
        const button = document.getElementById('verify-start-button');
        if (button) button.innerText = 'Apply & Verify';
        const status = document.getElementById('verify-status');
        if (status) status.innerText = 'stopped';
        revertFanHold('Verify was stopped');
        if (!fanFloorRestoring) unlockVerifyPreparationControls();
        return;
    }
    if (pendingFanFloorVerify) {
        pendingFanFloorVerify.cancelled = true;
        const button = document.getElementById('verify-start-button');
        if (button) { button.disabled = true; button.innerText = 'Stopping...'; }
        const status = document.getElementById('verify-status');
        if (status) status.innerText = 'restoring fan...';
        return;
    }
    if (pendingVerifyStart) {
        clearTimeout(pendingVerifyStart.timer);
        pendingVerifyStart = null;
        const button = document.getElementById('verify-start-button');
        if (button) button.innerText = 'Apply & Verify';
        const status = document.getElementById('verify-status');
        if (status) status.innerText = 'stopped';
        revertFanHold('Verify was stopped');
        if (!fanFloorRestoring) unlockVerifyPreparationControls();
        return;
    }
    if (fanFloorRestoring || fanHoldOp) return alert('Wait for the fan operation to finish.');
    if (isPipelineRunning) {
        if (verifyRun?.source === 'verify') return startThermalPipeline();
        return alert('Stop the current test first.');
    }
    if (thermalJsonLoading || thermalJsonApplying) return alert('Wait for the Thermal JSON operation to finish.');
    if (!latestTelemetryAt || Date.now() - latestTelemetryAt > 5000) {
        startLiveTelemetryLoop();
        return alert('Waiting for live data. Try Verify again shortly.');
    }
    const duration = Number(document.getElementById('verify-duration')?.value);
    if (!Number.isInteger(duration) || duration < 30 || duration > 3600) return alert('Duration must be 30–3600 s.');
    const verifyEl = document.getElementById('verify-status');
    const target = connectedDeviceTarget;
    const button = document.getElementById('verify-start-button');
    lockVerifyPreparationControls();
    if (button) { button.disabled = false; button.innerText = 'Stop Verify'; }
    if (verifyEl) verifyEl.innerText = 'checking network...';
    const pending = { target, duration, requestId: `${Date.now()}${Math.floor(Math.random() * 1000000)}`, timer: null };
    pendingVerifyNetworkCheck = pending;
    pending.timer = setTimeout(() => { if (pendingVerifyNetworkCheck === pending) finishVerifyNetworkCheck(false); }, 10000);
    requestNetworkStatus(target, pending.requestId);
}

function startPipelineCountdown(seconds, label = 'Countdown') {
    if (pipelineCountdownTimer) {
        clearInterval(pipelineCountdownTimer);
        pipelineCountdownTimer = null;
    }

    pipelineCountdownLabel = label;
    pipelineCountdownRemaining = Math.max(0, parseInt(seconds, 10) || 0);
    renderPipelineCountdown();
    if (pipelineCountdownRemaining <= 0) return;

    pipelineCountdownTimer = setInterval(() => {
        pipelineCountdownRemaining -= 1;
        if (pipelineCountdownRemaining <= 0) {
            pipelineCountdownRemaining = 0;
            clearInterval(pipelineCountdownTimer);
            pipelineCountdownTimer = null;
            const countdownEl = document.getElementById('pipeline-countdown');
            if (countdownEl) {
                countdownEl.innerText = isGeekbenchActive() ? 'Waiting for Geekbench to complete...' : 'Finalizing results...';
                countdownEl.style.color = '#ffaa00';
            }
            if (autoTuneDryRun) {
                const statusEl = document.getElementById('auto-tune-status');
                if (statusEl) statusEl.innerText = 'Test duration reached. Waiting for the final device sample and preparing results...';
                appendConsole('[Thermal Tune] Test duration reached. Finalizing results...');
            }
            return;
        }
        renderPipelineCountdown();
    }, 1000);
}

function stopPipelineCountdown() {
    if (pipelineCountdownTimer) {
        clearInterval(pipelineCountdownTimer);
        pipelineCountdownTimer = null;
    }
    pipelineCountdownRemaining = 0;
    renderPipelineCountdown();
}

function lockGlobalUiForPipeline(verifyOnly = false) {
    isPipelineRunning = true;
    pipelineAwaitingStart = true;
    document.querySelectorAll('button').forEach(btn => {
        btn.disabled = true; btn.style.opacity = "0.4"; btn.style.cursor = "not-allowed";
    });
    document.querySelectorAll('input, select').forEach(el => { el.disabled = true; el.style.opacity = "0.4"; });

    if (!verifyOnly) {
        document.querySelectorAll('[data-sidebar-tab="live"], [data-sidebar-tab="autotune"], #live-metric-options input[data-metric]').forEach(el => {
            el.disabled = false; el.style.opacity = "1.0"; el.style.cursor = "pointer";
        });
    }

    const runBtn = document.querySelector('button[onclick="startThermalPipeline()"]');
    if (runBtn && !verifyOnly && !autoTuneSession) {
        runBtn.disabled = false; runBtn.style.opacity = "1.0"; runBtn.style.cursor = "pointer";
        runBtn.innerText = isGeekbenchMode() ? "Stop Geekbench" : "Stop Stress Test";
        runBtn.style.background = "#ff4444"; runBtn.style.color = "#ffffff";
    }
    const autoTuneBtn = document.getElementById('auto-tune-start-button');
    if (autoTuneBtn && autoTuneSession && !verifyOnly) {
        autoTuneBtn.disabled = false;
        autoTuneBtn.style.opacity = "1.0";
        autoTuneBtn.style.cursor = "pointer";
        autoTuneBtn.innerText = "Stop Auto Tune";
        autoTuneBtn.style.background = "#ff4444";
        autoTuneBtn.style.color = "#ffffff";
    }

    const copyLogBtn = document.querySelector('button[onclick="copyLog(this)"]');
    if (copyLogBtn && !verifyOnly) {
        copyLogBtn.disabled = false;
        copyLogBtn.style.opacity = "1.0";
        copyLogBtn.style.cursor = "pointer";
    }
}

function renderMonitorButton(isRunning) {
    const monitorBtn = document.querySelector('.btn-secondary');
    if (!monitorBtn) return;
    monitorBtn.innerText = isRunning ? "Stop Monitoring" : "Start Monitoring";
    monitorBtn.style.background = isRunning ? "#ff2670" : "#0e7490";
    monitorBtn.style.color = "#ffffff";
}

function updateMonitoringElapsed(isRunning) {
    const elapsedEl = document.getElementById('monitor-elapsed');
    if (!elapsedEl) return;
    if (monitoringStartedAt !== null) {
        lastMonitoringElapsedSeconds = Math.floor((Date.now() - monitoringStartedAt) / 1000);
    }
    elapsedEl.innerText = isRunning ? `Monitoring: ${lastMonitoringElapsedSeconds}s` : `Monitor: ${lastMonitoringElapsedSeconds}s`;
    updateMonitorEvents();
}

function startMonitoringElapsedCounter() {
    monitoringStartedAt = Date.now();
    lastMonitoringElapsedSeconds = 0;
    if (monitoringElapsedTimer !== null) clearInterval(monitoringElapsedTimer);
    updateMonitoringElapsed(true);
    monitoringElapsedTimer = setInterval(() => updateMonitoringElapsed(true), 1000);
}

function stopMonitoringElapsedCounter() {
    if (monitoringElapsedTimer !== null) {
        clearInterval(monitoringElapsedTimer);
        monitoringElapsedTimer = null;
    }
    updateMonitoringElapsed(false);
    monitoringStartedAt = null;
}

function restoreAllUiToIdle(resumeMonitoring = true) {
    if (!isPipelineRunning) return;
    isPipelineRunning = false; 
    pipelineAwaitingStart = false;
    stopPipelineCountdown();
    finishGeekbenchRun();
    finishVerifyRun(true);
    const verifyButton = document.getElementById('verify-start-button');
    if (verifyButton) verifyButton.innerText = 'Apply & Verify';

    if (!verifyPreparationControls) {
        document.querySelectorAll('button, input, select').forEach(el => {
            el.disabled = false; el.style.opacity = "1.0"; el.style.cursor = "pointer";
        });
    } else if (!fanFloorRestoring && !fanHoldOp) {
        unlockVerifyPreparationControls();
    }

    const runBtn = document.querySelector('button[onclick="startThermalPipeline()"]');
    if (runBtn) {
        runBtn.innerText = isGeekbenchMode() ? "Start Geekbench" : "Start Stress Test";
        runBtn.style.background = ""; runBtn.style.color = "";
    }
    const autoTuneBtn = document.getElementById('auto-tune-start-button');
    if (autoTuneBtn) {
        autoTuneBtn.innerText = 'Start Auto Tune';
        autoTuneBtn.style.background = '';
        autoTuneBtn.style.color = '';
    }

    const monitorBtn = document.querySelector('.btn-secondary');
    if (monitorBtn) {
        const keepMonitoring = resumeMonitoring && wasMonitoringBeforePipeline;
        wasMonitoringBeforePipeline = false;
        if (keepMonitoring) {
            chartingActive = true;
            renderMonitorButton(true);
            appendConsole('[Stress] Finished. Monitoring continues (it was on before the test).');
        } else {
            chartingActive = false;
            stopMonitoringElapsedCounter();
            renderMonitorButton(false);
            if (resumeMonitoring) appendConsole('[Stress] Finished. Charting stopped; Live Data cards keep updating.');
        }
        if (resumeMonitoring && isDeviceConnected && monitorTimer === null) startLiveTelemetryLoop();
    }
    renderFanControlInputs();
    toggleStressWorkloadOptions();
}

function isGeekbenchMode() {
    return document.querySelector('input[name="stress-mode"]:checked')?.value === 'geekbench';
}

function getSelectedWorkloads() {
    if (isGeekbenchMode()) return ['geekbench'];
    return [...document.querySelectorAll('input[name="stress-workload"]:checked')].map((input) => input.value);
}

function toggleStressWorkloadOptions() {
    const geekbenchEnabled = isGeekbenchMode();
    const stressPanel = document.getElementById('stress-mode-panel');
    const geekbenchPanel = document.getElementById('geekbench-mode-panel');
    if (stressPanel) stressPanel.hidden = geekbenchEnabled;
    if (geekbenchPanel) geekbenchPanel.hidden = !geekbenchEnabled;
    const startButton = document.getElementById('stress-start-button');
    if (startButton && !isPipelineRunning) startButton.innerText = geekbenchEnabled ? 'Start Geekbench' : 'Start Stress Test';
    const stressCaption = document.getElementById('stress-run-caption');
    if (stressCaption) stressCaption.innerText = geekbenchEnabled
        ? 'Runs Geekbench alone with the current PL1. Scores and telemetry are saved when it completes.'
        : 'Runs the workload only. Watch temperature, power, and throttle status.';
    // Auto Tune changes PL1 during the run, which would distort Geekbench scores, so it is hidden in that mode.
    ['tab-auto-tune', 'auto-tune-run-option'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.hidden = geekbenchEnabled;
    });
    const runBadge = document.getElementById('run-step-badge');
    if (runBadge) runBadge.innerText = geekbenchEnabled ? '2' : '3';
    renderAutoTunePlanHint();
    if (isPipelineRunning) return;

    const aquariumEnabled = document.querySelector('input[name="stress-workload"][value="aquarium"]')?.checked;
    const fishCount = document.getElementById('aquarium-fish-count');
    if (fishCount) fishCount.disabled = Boolean(verifyPreparationControls) || !aquariumEnabled;
    if (geekbenchEnabled && !geekbenchWasEnabled) {
        requestGeekbenchPackage();
    }
    geekbenchWasEnabled = geekbenchEnabled;
    const packageStatusEl = document.getElementById('geekbench-package-status');
    if (packageStatusEl) packageStatusEl.hidden = !geekbenchEnabled || geekbenchPackageState === 'unchecked';
    const estimateEl = document.getElementById('geekbench-estimate');
    if (estimateEl) {
        const estimate = estimateGeekbenchSeconds(getGeekbenchSelection());
        estimateEl.hidden = !geekbenchEnabled;
        estimateEl.innerText = estimate > 0
            ? `Estimated ~${Math.round(estimate / 60)} min (${estimate}s). The test ends when Geekbench completes.`
            : 'Select a CPU or GPU benchmark.';
        estimateEl.style.color = estimate > 0 ? '' : '#ffaa00';
    }
}

function setGeekbenchPackageStatus(state, message) {
    geekbenchPackageState = state;
    const statusEl = document.getElementById('geekbench-package-status');
    if (!statusEl) return;
    statusEl.innerText = message;
    statusEl.style.color = state === 'error' ? '#ff6672' : state === 'ready' ? '#7dd3a7' : '';
    statusEl.hidden = !isGeekbenchMode();
    continueAutoTuneSetup();
}

function requestGeekbenchPackage() {
    if (geekbenchPackageState === 'ready' || geekbenchPackageState === 'checking' || geekbenchPackageState === 'downloading') return;
    if (socket.readyState !== WebSocket.OPEN) {
        setGeekbenchPackageStatus('error', 'Backend is not connected. Switch to Stress Workloads and back to Geekbench 7 to retry.');
        return;
    }
    setGeekbenchPackageStatus('checking', 'Checking Geekbench package...');
    sendAdb(['INSTALL_GEEKBENCH']);
}

// Measured on the x86 test device: CPU all ~230s, GPU OpenCL ~480s.
function estimateGeekbenchSeconds(selection) {
    const cpuSeconds = { all: 240, single: 120, multi: 120 }[selection.cpu] || 0;
    const gpuSeconds = selection.gpu !== 'off' ? 480 : 0;
    return cpuSeconds + gpuSeconds;
}

// Minimum telemetry duration for Geekbench mode; the device script keeps sampling while Geekbench runs.
const GEEKBENCH_MODE_MIN_DURATION_SECONDS = 5;

function getGeekbenchSelection() {
    return {
        cpu: document.getElementById('gb-cpu-mode')?.value || 'all',
        gpu: document.getElementById('gb-gpu-mode')?.value || 'off'
    };
}

function isGeekbenchActive() {
    return !!geekbenchRun && !geekbenchRun.finishedAt;
}

function startGeekbenchRun(selection) {
    geekbenchRun = {
        startedAt: Date.now(),
        finishedAt: null,
        selection,
        pl1Watts: latestPl1,
        stage: '',
        progress: 'Preparing Geekbench on device...',
        results: {},
        errors: [],
        status: 'Running',
        telemetry: null
    };
    renderGeekbenchPanel();
}

function finishGeekbenchRun(stopped = false) {
    if (!isGeekbenchActive()) return;
    const run = geekbenchRun;
    run.finishedAt = Date.now();
    const samples = telemetryLog.filter((sample) => sample.t >= run.startedAt && sample.t <= run.finishedAt);
    const temps = samples.map((sample) => sample.temp).filter(Number.isFinite);
    run.telemetry = {
        samples: samples.length,
        peakTempC: temps.length ? Math.max(...temps) : null,
        averagePackagePowerW: average(samples.map((sample) => sample.pkg)),
        throttleSamples: samples.filter((sample) => sample.tcc || sample.prochot).length
    };
    const hasResults = Object.keys(run.results).length > 0;
    run.status = stopped ? 'Stopped' : hasResults ? (run.errors.length ? 'Completed with errors' : 'Completed') : 'No result';
    run.progress = '';
    if (hasResults) {
        geekbenchHistory.unshift(run);
        if (geekbenchHistory.length > 20) geekbenchHistory.pop();
    }
    renderGeekbenchPanel();
}

function parseGeekbenchScores(kind, data, gpuApi = '') {
    const cards = [];
    const workloads = [];
    const sections = Array.isArray(data?.sections) ? data.sections : [];
    sections.forEach((section) => {
        const name = section.name || section.title || `Section ${section.id ?? ''}`.trim();
        const label = kind === 'gpu' ? `GPU (${gpuApi || name})` : name;
        const column = kind === 'gpu' ? 'gpu' : /multi/i.test(name) ? 'multi' : 'single';
        const score = Number(section.score);
        if (Number.isFinite(score)) cards.push({ label, column, score });
        (Array.isArray(section.workloads) ? section.workloads : []).forEach((workload) => {
            workloads.push({ section: label, column, name: workload.name || workload.title || `Workload ${workload.id ?? ''}`, score: Number(workload.score) });
        });
    });
    if (!cards.length && data && typeof data === 'object') {
        for (const [key, value] of Object.entries(data)) {
            if (/score/i.test(key) && typeof value === 'number' && Number.isFinite(value)) cards.push({ label: `${kind.toUpperCase()} ${key}`, column: kind === 'gpu' ? 'gpu' : 'single', score: value });
        }
    }
    return { cards, workloads };
}

function collectGeekbenchScores(run) {
    const cards = [];
    const workloads = [];
    for (const kind of ['cpu', 'gpu']) {
        if (!run.results[kind]) continue;
        const parsed = parseGeekbenchScores(kind, run.results[kind], run.selection?.gpu);
        cards.push(...parsed.cards);
        workloads.push(...parsed.workloads);
    }
    return { cards, workloads };
}

function renderGeekbenchWorkloadRows(workloads, gpuApi) {
    const rows = [];
    const cpuRows = new Map();
    workloads.filter((workload) => workload.column !== 'gpu').forEach((workload) => {
        if (!cpuRows.has(workload.name)) cpuRows.set(workload.name, {});
        cpuRows.get(workload.name)[workload.column] = workload.score;
    });
    if (cpuRows.size) {
        rows.push('<tr><th>CPU Workload</th><th class="num">Single-Core</th><th class="num">Multi-Core</th></tr>');
        cpuRows.forEach((scores, name) => rows.push(`<tr><td>${escapeHtml(name)}</td><td class="num">${formatGeekbenchScore(scores.single)}</td><td class="num">${formatGeekbenchScore(scores.multi)}</td></tr>`));
    }
    const gpuWorkloads = workloads.filter((workload) => workload.column === 'gpu');
    if (gpuWorkloads.length) {
        rows.push(`<tr><th>GPU Workload (${escapeHtml(gpuApi || 'GPU')})</th><th class="num">Score</th><th></th></tr>`);
        gpuWorkloads.forEach((workload) => rows.push(`<tr><td>${escapeHtml(workload.name)}</td><td class="num">${formatGeekbenchScore(workload.score)}</td><td></td></tr>`));
    }
    return rows.join('');
}

function geekbenchColumnScore(cards, column) {
    return cards.find((card) => card.column === column)?.score;
}

function formatGeekbenchScore(score) {
    return Number.isFinite(score) ? Math.round(score).toLocaleString('en-US') : '--';
}

function renderGeekbenchPanel() {
    const panel = document.getElementById('geekbench-result');
    const run = geekbenchRun;
    if (!panel || !run) return;
    panel.hidden = false;

    const stateEl = document.getElementById('geekbench-state');
    if (stateEl) stateEl.innerText = run.finishedAt ? run.status : `Running${run.stage ? ` ${run.stage.toUpperCase()}` : ''}`;

    const progressEl = document.getElementById('geekbench-progress');
    if (progressEl) {
        const errorText = run.errors.map((error) => `${error.kind.toUpperCase()}: ${error.message}`).join('\n');
        progressEl.innerText = errorText || run.progress || '';
        progressEl.classList.toggle('gb-error', !!errorText);
    }

    const { cards, workloads } = collectGeekbenchScores(run);
    const expected = [];
    if (run.selection.cpu !== 'off' && !run.results.cpu) {
        if (run.selection.cpu !== 'multi') expected.push('Single-Core');
        if (run.selection.cpu !== 'single') expected.push('Multi-Core');
    }
    if (run.selection.gpu !== 'off' && !run.results.gpu) expected.push(`GPU (${run.selection.gpu})`);
    const scoresEl = document.getElementById('geekbench-scores');
    if (scoresEl) {
        scoresEl.innerHTML = [
            ...cards.map((card) => `<div class="gb-score"><span>${escapeHtml(card.label)}</span><strong>${formatGeekbenchScore(card.score)}</strong></div>`),
            ...expected.map((label) => `<div class="gb-score"><span>${escapeHtml(label)}</span><strong>--</strong></div>`)
        ].join('');
    }

    const summaryEl = document.getElementById('geekbench-run-summary');
    if (summaryEl) {
        const t = run.telemetry;
        summaryEl.innerText = t
            ? `PL1 ${formatTuneValue(run.pl1Watts, 3, ' W')} · Peak SoC ${formatTuneValue(t.peakTempC, 1, ' °C')} · Avg Package ${formatTuneValue(t.averagePackagePowerW, 2, ' W')} · Throttle samples ${t.throttleSamples}`
            : `PL1 ${formatTuneValue(run.pl1Watts, 3, ' W')}`;
    }

    const workloadsEl = document.getElementById('geekbench-workloads');
    if (workloadsEl) {
        workloadsEl.innerHTML = workloads.length
            ? renderGeekbenchWorkloadRows(workloads, run.selection.gpu)
            : '<tr><td>No workload data yet.</td></tr>';
    }

    const historyEl = document.getElementById('geekbench-history');
    if (historyEl) {
        historyEl.innerHTML = geekbenchHistory.length
            ? '<tr><th>Time</th><th class="num">PL1</th><th class="num">Single</th><th class="num">Multi</th><th class="num">GPU</th><th class="num">Peak SoC</th><th class="num">Avg Pkg</th><th class="num">Throttle</th></tr>' + geekbenchHistory.map((entry) => {
                const entryCards = collectGeekbenchScores(entry).cards;
                const time = new Date(entry.startedAt).toLocaleTimeString('en-US', { hour12: false });
                const gpuLabel = entry.selection?.gpu && entry.selection.gpu !== 'off' ? ` <small>${escapeHtml(entry.selection.gpu)}</small>` : '';
                return `<tr><td>${escapeHtml(time)}</td><td class="num">${formatTuneValue(entry.pl1Watts, 3, ' W')}</td><td class="num">${formatGeekbenchScore(geekbenchColumnScore(entryCards, 'single'))}</td><td class="num">${formatGeekbenchScore(geekbenchColumnScore(entryCards, 'multi'))}</td><td class="num">${formatGeekbenchScore(geekbenchColumnScore(entryCards, 'gpu'))}${gpuLabel}</td><td class="num">${formatTuneValue(entry.telemetry?.peakTempC, 1, ' °C')}</td><td class="num">${formatTuneValue(entry.telemetry?.averagePackagePowerW, 2, ' W')}</td><td class="num">${entry.telemetry?.throttleSamples ?? '--'}</td></tr>`;
            }).join('')
            : '<tr><td>No completed runs yet.</td></tr>';
    }
}

function processGeekbenchOutput(rawLog) {
    const setupMatch = rawLog.trim().match(/^TPTS_GB_SETUP:(READY|DOWNLOADING|ERROR)(?::(.*))?$/);
    if (setupMatch) {
        const [, state, detail = ''] = setupMatch;
        if (state === 'READY') setGeekbenchPackageStatus('ready', 'Geekbench package ready.');
        else if (state === 'DOWNLOADING') setGeekbenchPackageStatus('downloading', 'Downloading Geekbench package. This is a large download and happens only once.');
        else setGeekbenchPackageStatus('error', detail);
        return true;
    }
    if (rawLog.startsWith('[Geekbench Setup] ')) {
        appendConsole(rawLog.trim());
        return true;
    }
    if (rawLog.startsWith('[Geekbench] ')) {
        const text = rawLog.slice(12).trim();
        if (isGeekbenchActive() && /^Running\b/i.test(text)) {
            geekbenchRun.progress = text;
            renderGeekbenchPanel();
        }
        return false;
    }
    if (!rawLog.startsWith('TPTS_GB_')) return false;
    const line = rawLog.trim();
    const run = isGeekbenchActive() ? geekbenchRun : null;
    let match;
    if ((match = line.match(/^TPTS_GB_STAGE:(cpu|gpu)$/))) {
        if (run) {
            run.stage = match[1];
            run.progress = `Starting ${match[1].toUpperCase()} benchmark...`;
        }
        appendConsole(`[Geekbench] Starting ${match[1].toUpperCase()} benchmark.`);
    } else if ((match = line.match(/^TPTS_GB_RESULT:(cpu|gpu):([\s\S]+)$/))) {
        try {
            const data = JSON.parse(match[2]);
            if (run) run.results[match[1]] = data;
            const scores = parseGeekbenchScores(match[1], data, run?.selection.gpu).cards.map((card) => `${card.label}=${formatGeekbenchScore(card.score)}`).join(', ');
            appendConsole(`[Geekbench] ${match[1].toUpperCase()} result: ${scores || 'no score fields found'}`);
        } catch (error) {
            if (run) run.errors.push({ kind: match[1], message: `Invalid result JSON (${error.message})` });
        }
    } else if ((match = line.match(/^TPTS_GB_ERROR:(\w+):(.*)$/))) {
        if (run) run.errors.push({ kind: match[1], message: match[2] });
        appendConsole(`[Geekbench Error] ${match[1]}: ${match[2]}`);
    } else if (line === 'TPTS_GB_DONE') {
        finishGeekbenchRun();
        return true;
    }
    renderGeekbenchPanel();
    return true;
}

function exportGeekbenchResults() {
    if (!geekbenchHistory.length) return alert('No Geekbench results yet.');
    const payload = geekbenchHistory.map((run) => ({
        startedAt: new Date(run.startedAt).toISOString(),
        finishedAt: run.finishedAt ? new Date(run.finishedAt).toISOString() : null,
        selection: run.selection,
        pl1Watts: run.pl1Watts,
        telemetry: run.telemetry,
        scores: collectGeekbenchScores(run).cards,
        errors: run.errors,
        results: run.results
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `geekbench-session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
}

// Locks the UI and starts charting for a test. The live sampler keeps running; charts continue afterwards only if monitoring was on.
function beginPipelineUi(verifyOnly = false) {
    wasMonitoringBeforePipeline = chartingActive || chartingStartPending;
    chartingStartPending = false;
    latestIaPower = null;
    latestGtPower = null;
    latestRestPower = null;
    for (const id of ['v-ia-power', 'v-gt-power', 'v-rest-power']) {
        const element = document.getElementById(id);
        if (element) element.innerText = '-- W';
    }

    lockGlobalUiForPipeline(verifyOnly);
    resetThermalTuneTracking();
    chartingActive = true;
    if (!wasMonitoringBeforePipeline) {
        clearTemperatureHistories();
        powerHistory.length = 0;
        pl1PowerHistory.length = 0;
        pl2PowerHistory.length = 0;
        iaPowerHistory.length = 0;
        gtPowerHistory.length = 0;
        restPowerHistory.length = 0;
        powerFilterWindow.length = 0;
        filterWindow.length = 0;
        telemetryLog.length = 0;
        telemetryExportSelection = captureTelemetryExportSelection();
        drawChartGrid();
        drawPowerChartGrid();
    }
}

function startThermalPipeline(options = {}) {
    if (!isDeviceConnected) return alert('Connect a device first.');
    
    if (isPipelineRunning) {
        sendAdb(['STOP_PIPELINE']);
        stopPipelineCountdown();
        finishGeekbenchRun(true);
        finishVerifyRun(true);
        stopAutoTuneSession(true);
        restoreAllUiToIdle();
        return;
    }

    const workloads = options.workloads || getSelectedWorkloads();
    if (workloads.length === 0) {
        return alert('Select a workload.');
    }
    const geekbenchMode = workloads.includes('geekbench');
    const geekbench = getGeekbenchSelection();
    if (geekbenchMode && geekbench.cpu === 'off' && geekbench.gpu === 'off') {
        return alert('Select a CPU or GPU benchmark.');
    }
    if (geekbenchMode && geekbenchPackageState !== 'ready') {
        return alert('Wait for Geekbench to finish installing.');
    }

    beginPipelineUi(options.source === 'verify');
    const durationEl = document.getElementById('duration');
    const sec = geekbenchMode ? String(GEEKBENCH_MODE_MIN_DURATION_SECONDS) : String(options.durationSeconds || (durationEl ? durationEl.value : "60"));
    const fishCountInput = document.getElementById('aquarium-fish-count');
    const fishCount = fishCountInput?.value || "30000";
    if (workloads.includes('aquarium') && (!/^\d+$/.test(fishCount) || Number(fishCount) < 1 || Number(fishCount) > 30000)) {
        restoreAllUiToIdle();
        return alert('Fish count must be 1–30,000.');
    }
    if (!geekbenchMode && !autoTuneDryRun) {
        beginVerifyRun(workloads, Number(sec), options.source || 'stress');
    }
    if (options.source === 'verify') {
        const verifyButton = document.getElementById('verify-start-button');
        if (verifyButton) {
            verifyButton.disabled = false;
            verifyButton.style.opacity = '1';
            verifyButton.style.cursor = 'pointer';
            verifyButton.innerText = 'Stop Verify';
        }
    }
    if (geekbenchMode) {
        startPipelineCountdown(estimateGeekbenchSeconds(geekbench), 'Geekbench est. remaining');
        startGeekbenchRun(geekbench);
        document.getElementById('console').innerHTML += `\n[TPTS Pipeline] Starting Geekbench 7 benchmark only (CPU: ${geekbench.cpu}, GPU: ${geekbench.gpu}). No other stress workloads run.\n`;
    } else {
        startPipelineCountdown(sec);
        document.getElementById('console').innerHTML += `\n[TPTS Pipeline] Starting: ${workloads.join(', ')} (${sec}s).\n`;
    }
    sendAdb(['START_AUTOPILOT_PIPELINE', sec, workloads.join(','), fishCount, geekbench.cpu, geekbench.gpu]);
}

function average(values) {
    const valid = values.filter((value) => Number.isFinite(value));
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

function readThermalTuneSources() {
    const values = {};
    if (Number.isFinite(latestSocTemp)) {
        values.soc = latestSocTemp;
    }
    thermalZoneMetricKeys.forEach((zone) => {
        const source = zone.label.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (source.includes('tsr0') && Number.isFinite(zone.latestTemperature)) values.tsr0 = zone.latestTemperature;
        if (source.includes('tsr1') && Number.isFinite(zone.latestTemperature)) values.tsr1 = zone.latestTemperature;
    });
    return values;
}

function getThermalTuneThresholds() {
    return {
        soc: Number(document.getElementById('auto-tune-soc-target')?.value),
        tsr0: Number(document.getElementById('auto-tune-tsr0-target')?.value),
        tsr1: Number(document.getElementById('auto-tune-tsr1-target')?.value)
    };
}

function getThermalTuneSocWindowSeconds() {
    return Number(document.getElementById('auto-tune-soc-window')?.value) || 5;
}

function findFanCoolingDevice(config) {
    const devices = Array.isArray(config?.CoolingDevices) ? config.CoolingDevices : [];
    const names = devices.map((device) => device?.Name).filter((name) => typeof name === 'string' && name.trim());
    const cdevRequests = [];
    const visit = (value) => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (Array.isArray(value.BindedCdevInfo)) {
            value.BindedCdevInfo.forEach((binding) => {
                if (typeof binding?.CdevRequest === 'string') cdevRequests.push(binding);
            });
        }
        Object.values(value).forEach(visit);
    };
    visit(config);
    const binding = cdevRequests.find((item) => /fan|tfn/i.test(item.CdevRequest)) || cdevRequests[0] || null;
    return {
        name: binding?.CdevRequest || names.find((name) => /fan|tfn/i.test(name)) || names[0] || 'TFN1',
        limitInfo: Array.isArray(binding?.LimitInfo) ? binding.LimitInfo.slice() : [0, 1, 2, 3, 4, 5, 6],
        verifiedFromDefault: Boolean(binding)
    };
}

// Key under which the bindings changed by a fan hold keep their original values, so the hold can be undone exactly.
const HAL_FAN_HOLD_BACKUP_KEY = 'TptsFanHoldBackup';
// The backend looks for this sensor name prefix to confirm and release a fan hold.
const HAL_FAN_HOLD_SENSOR_PREFIX = 'VIRTUAL-TPTS-FAN-FLOOR-';

function thermalJsonSensors(config) {
    return Array.isArray(config.Sensors) ? config.Sensors : Object.values(config.Sensors || {});
}

// Thermal zones behind the Auto Tune limits, by the name the Thermal HAL JSON uses for them.
const AUTO_TUNE_LIMIT_SENSORS = { soc: 'x86_pkg_temp', tsr0: 'TSR0', tsr1: 'TSR1' };
// How far below the device's own limit the default Auto Tune limits sit.
const AUTO_TUNE_LIMIT_MARGIN_C = 5;
// Trip of each TSR thermal zone on the connected device, by zone type in lower-case letters and digits.
let deviceZoneTrips = {};
// Limits the loaded Thermal HAL JSON sets, used for a sensor the device reports no limit for.
let thermalJsonLimits = {};

// The trip a zone's firmware acts at: its lowest passive trip, or without one its lowest hot trip. Unset trips read -274 C.
function parseDeviceZoneTrips(text) {
    const trips = {};
    for (const [, type, kind, milli] of text.matchAll(/TPTS_ZONE_TRIP:\s*([^:\s]+):(\w+):(-?\d+)/g)) {
        const celsius = Number(milli) / 1000;
        if (!['passive', 'hot'].includes(kind) || !(celsius >= 1 && celsius <= 130)) continue;
        const zone = type.toLowerCase().replace(/[^a-z0-9]/g, '');
        const current = trips[zone];
        if (!current || (kind === 'passive' && current.kind !== 'passive') || (kind === current.kind && celsius < current.celsius)) trips[zone] = { kind, celsius };
    }
    return trips;
}

// The highest limits Auto Tune starts from: the margin below TjMax for the SoC and below the zone's trip for TSR0/TSR1.
function deviceLimitDefaults() {
    const limits = {};
    const add = (key, celsius, source) => {
        const limit = Math.round((celsius - AUTO_TUNE_LIMIT_MARGIN_C) * 100) / 100;
        if (limit >= 1 && limit <= 120) limits[key] = { limit, source: `${source} ${celsius} \u00b0C \u2212 ${AUTO_TUNE_LIMIT_MARGIN_C}` };
    };
    if (msrTjMaxC) add('soc', msrTjMaxC, 'TjMax');
    ['tsr0', 'tsr1'].forEach((key) => {
        const trip = deviceZoneTrips[key];
        if (trip) add(key, trip.celsius, `${trip.kind} trip`);
    });
    return limits;
}

// The thermal zone a sensor reads: itself, or the one zone a chain of virtual sensors passes through.
function thermalJsonSensorZone(config, sensor, depth = 0) {
    if (!sensor || depth > 4) return null;
    if (!sensor.VirtualSensor) return sensor.Name;
    const passesThrough = Array.isArray(sensor.Combination) && sensor.Combination.length === 1
        && (Array.isArray(sensor.Coefficient) ? sensor.Coefficient : [1]).every((value) => Number(value) === 1)
        // Offsets are in millidegrees; within 1 C the sensor still follows its zone.
        && Math.abs(Number(sensor.Offset) || 0) <= 1000;
    if (!passesThrough) return null;
    const source = thermalJsonSensors(config).find((candidate) => candidate?.Name === sensor.Combination[0]);
    return source ? thermalJsonSensorZone(config, source, depth + 1) : sensor.Combination[0];
}

// HotThreshold in Celsius. A sensor without a Multiplier works in millidegrees (scale 1000), sometimes written as strings.
function thermalJsonThresholds(sensor) {
    const raw = (Array.isArray(sensor?.HotThreshold) ? sensor.HotThreshold : [])
        .map((value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN));
    const scale = raw.some((value) => value > 1000) ? 1000 : 1;
    return { celsius: raw.map((value) => value / scale), scale };
}

// The severity a sensor's PID controls: the one PIDInfo.S_Power is set for.
function thermalJsonPidIndex(sensor) {
    const power = sensor?.PIDInfo?.S_Power;
    return Array.isArray(power) ? power.findIndex((value) => typeof value === 'number' && Number.isFinite(value)) : -1;
}

// The temperature at which the Thermal HAL acts on each sensor Auto Tune limits: the target of the PID that lowers PL1,
// or without one the first threshold of a sensor that drives no other cooling device.
function thermalJsonLimitDefaults(config) {
    const powerCaps = new Set((Array.isArray(config.CoolingDevices) ? config.CoolingDevices : [])
        .filter((device) => device?.PowerCap).map((device) => device.Name));
    const limits = {};
    thermalJsonSensors(config).forEach((sensor) => {
        if (!sensor || sensor.isDisabled) return;
        const zone = `${thermalJsonSensorZone(config, sensor)}`.toLowerCase();
        const key = Object.keys(AUTO_TUNE_LIMIT_SENSORS).find((name) => zone === AUTO_TUNE_LIMIT_SENSORS[name].toLowerCase());
        if (!key) return;
        const bindings = Array.isArray(sensor.BindedCdevInfo) ? sensor.BindedCdevInfo : [];
        const lowersPl1 = bindings.some((binding) => powerCaps.has(binding?.CdevRequest));
        // A fan curve's thresholds say when the fan speeds up, not how hot the device may get.
        if (bindings.length && !lowersPl1) return;
        const { celsius } = thermalJsonThresholds(sensor);
        const pid = lowersPl1 && thermalJsonPidIndex(sensor) >= 0;
        const limit = pid ? celsius[thermalJsonPidIndex(sensor)] : Math.min(...celsius.slice(1).filter(Number.isFinite));
        if (!(limit >= 1 && limit <= 120)) return;
        const current = limits[key];
        if (!current || (pid && !current.pid) || (pid === current.pid && limit < current.limit)) limits[key] = { limit, sensor: sensor.Name, pid };
    });
    return limits;
}

// Fills the Auto Tune limits the user has not typed: the device's own limit less the margin, else the loaded
// Thermal HAL JSON's threshold, else the built-in value.
function applyAutoTuneLimitDefaults() {
    const device = deviceLimitDefaults();
    const used = [];
    Object.keys(AUTO_TUNE_LIMIT_SENSORS).forEach((key) => {
        const input = document.getElementById(`auto-tune-${key}-target`);
        if (!input || input.dataset.userEdited === '1') return;
        const label = key === 'soc' ? 'SoC' : key.toUpperCase();
        const json = thermalJsonLimits[key];
        if (device[key]) used.push(`${label} ${device[key].limit} \u00b0C (${device[key].source})`);
        else if (json) used.push(`${label} ${json.limit} \u00b0C (Thermal HAL JSON, ${json.sensor})`);
        input.value = device[key] ? `${device[key].limit}` : json ? `${json.limit}` : input.defaultValue;
    });
    const hintEl = document.getElementById('auto-tune-json-limits');
    if (!hintEl) return;
    hintEl.hidden = !used.length;
    hintEl.innerText = used.length ? `Defaults: ${used.join(' \u00b7 ')}` : '';
}

function applyThermalJsonLimitDefaults(config) {
    thermalJsonLimits = thermalJsonLimitDefaults(config);
    applyAutoTuneLimitDefaults();
}

// Locks a Thermal HAL fan at `state`: an always-active sensor requests it, and every other binding of the fan is capped at it.
function buildHalFanHoldConfig(config, deviceName, state) {
    const updated = JSON.parse(JSON.stringify(config));
    const sensors = thermalJsonSensors(updated).filter((sensor) => sensor?.Name && !sensor.Name.startsWith(HAL_FAN_HOLD_SENSOR_PREFIX) && !sensor.isDisabled);
    const sourceSensor = sensors.find((sensor) => Array.isArray(sensor.BindedCdevInfo)
        && sensor.BindedCdevInfo.some((binding) => binding?.CdevRequest === deviceName));
    if (!sourceSensor) throw new Error(`No Thermal HAL sensor is bound to ${deviceName}.`);
    if (!Number.isInteger(state) || state < 1) throw new Error('Fan state must be a positive integer.');

    const backup = Array.isArray(updated[HAL_FAN_HOLD_BACKUP_KEY]) ? updated[HAL_FAN_HOLD_BACKUP_KEY] : [];
    sensors.forEach((sensor) => (sensor.BindedCdevInfo || []).forEach((binding) => {
        if (binding?.CdevRequest !== deviceName) return;
        backup.push({ Sensor: sensor.Name, CdevRequest: deviceName, LimitInfo: binding.LimitInfo ?? null, CdevCeiling: binding.CdevCeiling ?? null });
        if (Array.isArray(binding.LimitInfo)) binding.LimitInfo = binding.LimitInfo.map((value) => (Number.isFinite(value) ? Math.min(value, state) : value));
        binding.CdevCeiling = Array(7).fill(state);
    }));
    updated[HAL_FAN_HOLD_BACKUP_KEY] = backup;

    const holdName = `${HAL_FAN_HOLD_SENSOR_PREFIX}${deviceName}`;
    const holdSensor = {
        Name: holdName,
        Type: 'UNKNOWN',
        SendCallback: false,
        SendPowerHint: false,
        VirtualSensor: true,
        Formula: 'MAXIMUM',
        Combination: [sourceSensor.Name],
        Coefficient: [1],
        Multiplier: Number.isFinite(sourceSensor.Multiplier) ? sourceSensor.Multiplier : 1,
        PollingDelay: 1000,
        PassiveDelay: 1000,
        HotThreshold: ['NaN', 1, 'NaN', 'NaN', 'NaN', 'NaN', 'NaN'],
        HotHysteresis: [0, 0, 0, 0, 0, 0, 0],
        BindedCdevInfo: [{
            CdevRequest: deviceName,
            LimitInfo: [0, state, state, state, state, state, state]
        }]
    };

    if (Array.isArray(updated.Sensors)) {
        updated.Sensors = updated.Sensors.filter((sensor) => sensor?.Name !== holdName);
        updated.Sensors.push(holdSensor);
    } else {
        updated.Sensors = Object.fromEntries(Object.entries(updated.Sensors || {}).filter(([, sensor]) => sensor?.Name !== holdName));
        updated.Sensors[holdName] = holdSensor;
    }
    return updated;
}

function readHalFanHoldTargets(config) {
    return thermalJsonSensors(config)
        .filter((sensor) => typeof sensor?.Name === 'string' && sensor.Name.startsWith(HAL_FAN_HOLD_SENSOR_PREFIX))
        .map((sensor) => ({ name: sensor.Name.slice(HAL_FAN_HOLD_SENSOR_PREFIX.length), state: Number(sensor.BindedCdevInfo?.[0]?.LimitInfo?.[1]) }))
        .filter((target) => Number.isInteger(target.state) && target.state > 0);
}

// Removes a fan hold and puts back the binding values it changed.
function removeTemporaryHalFanFloors(config) {
    const isHoldSensor = (sensor) => typeof sensor?.Name === 'string' && sensor.Name.startsWith(HAL_FAN_HOLD_SENSOR_PREFIX);
    const sensors = thermalJsonSensors(config);
    (Array.isArray(config[HAL_FAN_HOLD_BACKUP_KEY]) ? config[HAL_FAN_HOLD_BACKUP_KEY] : []).forEach((entry) => {
        const binding = sensors.find((sensor) => sensor?.Name === entry.Sensor)?.BindedCdevInfo?.find((item) => item?.CdevRequest === entry.CdevRequest);
        if (!binding) return;
        ['LimitInfo', 'CdevCeiling'].forEach((key) => {
            if (entry[key] === null || entry[key] === undefined) delete binding[key];
            else binding[key] = entry[key];
        });
    });
    delete config[HAL_FAN_HOLD_BACKUP_KEY];
    if (Array.isArray(config.Sensors)) {
        config.Sensors = config.Sensors.filter((sensor) => !isHoldSensor(sensor));
    } else if (config.Sensors && typeof config.Sensors === 'object') {
        config.Sensors = Object.fromEntries(Object.entries(config.Sensors).filter(([, sensor]) => !isHoldSensor(sensor)));
    }
    return config;
}

function buildFanCoolingOverlay(config, thresholds) {
    const device = findFanCoolingDevice(config);
    const makeSensor = (name, threshold, pollingDelay) => ({
        Name: `TPTS-${name}-FAN`,
        Type: 'UNKNOWN',
        VirtualSensor: true,
        Formula: 'MAXIMUM',
        Combination: [name],
        Coefficient: [1],
        Multiplier: 0.001,
        HotThreshold: ['NaN', threshold, 'NaN', 'NaN', 'NaN', 'NaN', 'NaN'],
        HotHysteresis: [0, 2, 2, 2, 2, 2, 2],
        TriggerSensor: name,
        PollingDelay: pollingDelay,
        BindedCdevInfo: [{ CdevRequest: device.name, LimitInfo: device.limitInfo }]
    });
    return {
        CoolingDevices: [{ Name: device.name }],
        Sensors: [
            makeSensor('SOC', thresholds.soc, getThermalTuneSocWindowSeconds() * 1000),
            makeSensor('TSR0', thresholds.tsr0, 1000),
            makeSensor('TSR1', thresholds.tsr1, 1000)
        ],
        deviceControl: {
            cdevRequest: device.name,
            limitInfo: device.limitInfo,
            verifiedFromDefaultJson: device.verifiedFromDefault,
            note: 'LimitInfo controls the cooling-device state vote. It is not a direct RPM value; verify the device WritePath mapping before applying. PollingDelay schedules HAL evaluation but does not calculate a five-second average; TPTS runtime guard performs the SOC average.'
        }
    };
}

function buildThermalTuneReference(trigger) {
    let baseConfig = {};
    const referenceText = thermalJsonDefaultText || document.getElementById('thermal-json-editor')?.value || '';
    if (referenceText.trim()) {
        try { baseConfig = parseThermalJsonText(referenceText).value; } catch (error) {}
    }
    const thresholds = getThermalTuneThresholds();
    const fanCoolingOverlay = buildFanCoolingOverlay(baseConfig, thresholds);
    const currentPl1 = Number(document.getElementById('tune-pl1')?.value);
    const currentPl2 = Number(document.getElementById('tune-pl2')?.value);
    return {
        ...baseConfig,
        schemaVersion: 1,
        profileName: `thermal-tune-reference-${new Date().toISOString().replace(/[:.]/g, '-')}`,
        source: 'tpts-thermal-tune-reference',
        tptsThermalTuneReference: {
            generatedAt: new Date().toISOString(),
            basedOn: thermalJsonDefaultPath || 'device default thermal_info_config.json',
            averagingWindowSeconds: getThermalTuneSocWindowSeconds(),
            thresholdsCelsius: thresholds,
            fanCoolingOverlay,
            triggeredBy: trigger,
            powerBeforeWatts: { pl1: currentPl1 + Number(document.getElementById('auto-tune-pl1-step')?.value || 0), pl2: currentPl2 },
            powerAfterWatts: { pl1: currentPl1, pl2: currentPl2 },
            note: 'Reference only. Review and apply manually; TPTS does not write this JSON automatically.'
        }
    };
}

function resetThermalTuneTracking() {
    thermalTuneSamples = [];
    thermalTuneFirstSampleAt = null;
    thermalTunePeaks = {};
    thermalTuneLatest = {};
    thermalTuneTrigger = null;
    thermalTuneTriggered = false;
    thermalTuneLastAdjustmentAt = null;
}

function applyAutoTunePower(pl1, pl2) {
    const pl1Input = document.getElementById('tune-pl1');
    const pl2Input = document.getElementById('tune-pl2');
    if (!pl1Input || !pl2Input) return false;
    pl1Input.value = formatPowerWatts(pl1);
    pl1Input.dataset.userEdited = '1';
    pl2Input.value = formatPowerWatts(pl2);
    return applyPowerLimits() === true;
}

function adjustThermalTunePl1(nextPl1, reason, sources, now) {
    const run = autoTuneDryRun;
    if (Math.abs(nextPl1 - run.currentPl1) < 0.001 || !applyAutoTunePower(nextPl1, run.pl2)) return false;
    thermalTuneTriggered = true;
    thermalTuneLastAdjustmentAt = now;
    const adjustment = {
        reason,
        at: now,
        atSeconds: Math.max(0, Math.round((now - run.startedAt) / 1000)),
        pl1Before: run.currentPl1,
        pl1After: nextPl1,
        soc: sources.soc ?? null,
        fanRpm: detectedFanRpms[0] ?? null
    };
    run.adjustments.push(adjustment);
    thermalTuneTrigger = adjustment;
    appendConsole(`[Auto Tune] ${reason}: PL1 ${run.currentPl1.toFixed(3)} W -> ${nextPl1.toFixed(3)} W.`);
    run.currentPl1 = nextPl1;
    return true;
}

// Runs on every sample of an Auto Tune workload step. PL1 steps down while a limit is reached and never recovers.
function evaluateThermalTuneGuard() {
    const run = autoTuneDryRun;
    if (!isPipelineRunning || !run) return;
    const sources = readThermalTuneSources();
    if (!Object.keys(sources).length) return;
    const now = Date.now();
    Object.entries(sources).forEach(([sensor, value]) => {
        thermalTuneLatest[sensor] = value;
        thermalTunePeaks[sensor] = Math.max(thermalTunePeaks[sensor] ?? -Infinity, value);
    });
    if (thermalTuneFirstSampleAt === null) thermalTuneFirstSampleAt = now;
    thermalTuneSamples.push({ at: now, values: sources });
    thermalTuneSamples = thermalTuneSamples.filter((sample) => sample.at >= now - run.socWindowSeconds * 1000);
    const averages = {};
    const socValues = thermalTuneSamples.map((sample) => sample.values.soc).filter(Number.isFinite);
    // Filtered samples never span the full window, so readiness is measured from the first sample.
    const socWindowReady = thermalTuneSamples.length > 1 && (now - thermalTuneFirstSampleAt) >= run.socWindowSeconds * 1000;
    if (socWindowReady && socValues.length) averages.soc = average(socValues);
    if (Number.isFinite(sources.tsr0)) averages.tsr0 = sources.tsr0;
    if (Number.isFinite(sources.tsr1)) averages.tsr1 = sources.tsr1;
    thermalTuneAverages = averages;
    const trigger = Object.entries(averages).find(([sensor, value]) => Number.isFinite(run.thresholds[sensor]) && value >= run.thresholds[sensor]);
    const emergency = latestTcc || latestProchot;
    const over = Boolean(trigger || emergency);
    run.samples.push({ at: now, pkg: latestPackagePower, pl1: run.currentPl1, over });
    if (over) {
        const reason = emergency
            ? (latestProchot ? 'PROCHOT protection' : 'TCC thermal throttle')
            : `${trigger[0].toUpperCase()} ${trigger[0] === 'soc' ? `${run.socWindowSeconds}s average` : 'temperature'} reached ${run.thresholds[trigger[0]].toFixed(1)} C`;
        if (run.currentPl1 <= run.floorPl1 + 0.001) {
            // At its lowest PL1 the step keeps running; the result reports the time spent at a limit.
            if (!run.floorNoticeShown) appendConsole(`[Auto Tune] ${reason} at ${formatPowerWatts(run.floorPl1)} W, the lowest PL1 for this step. Continuing without a reduction.`);
            run.floorNoticeShown = true;
        } else if (thermalTuneLastAdjustmentAt === null || now - thermalTuneLastAdjustmentAt >= run.stepSeconds * 1000) {
            const unit = powerLimitStep();
            adjustThermalTunePl1(Math.max(run.floorPl1, Math.round((run.currentPl1 - AUTO_TUNE_PLAN.stepWatts) / unit) * unit), reason, sources, now);
        }
    }
    const reductions = run.adjustments.length;
    setAutoTuneStatus(`${AUTO_TUNE_STEP_LABELS[run.kind]} \u00b7 PL1 ${formatPowerWatts(run.currentPl1)} W \u00b7 ${reductions} reduction${reductions === 1 ? '' : 's'}${over ? ' \u00b7 at a limit' : ''}`);
}

function formatTuneValue(value, digits = 1, suffix = '') {
    return Number.isFinite(value) ? `${value.toFixed(digits)}${suffix}` : '--';
}

function escapeHtml(text) {
    return `${text}`.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

const AUTO_TUNE_COOLDOWN_MIN_SECONDS = 10;
const AUTO_TUNE_COOLDOWN_MAX_SECONDS = 120;

function getAutoTuneDurationBounds(runs, durationSeconds) {
    const cooldowns = Math.max(0, runs - 1);
    const workloadSeconds = runs * durationSeconds;
    return {
        minimumSeconds: workloadSeconds + cooldowns * AUTO_TUNE_COOLDOWN_MIN_SECONDS,
        maximumSeconds: workloadSeconds + cooldowns * AUTO_TUNE_COOLDOWN_MAX_SECONDS
    };
}

function formatAutoTuneClock(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '--:--:--' : date.toLocaleTimeString('en-GB', { hour12: false });
}

function formatAutoTuneTimeline(startedAt, runs, durationSeconds, finishedAt = null, endLabel = 'finished') {
    const start = new Date(startedAt).getTime();
    if (!Number.isFinite(start)) return '';
    if (Number.isFinite(finishedAt)) return `Started ${formatAutoTuneClock(start)} · ${endLabel} ${formatAutoTuneClock(finishedAt)}`;
    const bounds = getAutoTuneDurationBounds(runs, durationSeconds);
    return `Started ${formatAutoTuneClock(start)} · ETA ${formatAutoTuneClock(start + bounds.minimumSeconds * 1000)}–${formatAutoTuneClock(start + bounds.maximumSeconds * 1000)}`;
}

function estimateAutoTuneSeconds(hasBaseline) {
    const plan = AUTO_TUNE_PLAN;
    const geekbenchRuns = hasBaseline ? 1 : 2;
    return 2 * plan.workloadSeconds + geekbenchRuns * estimateGeekbenchSeconds(plan.geekbench) + (geekbenchRuns + 1) * plan.cooldownSeconds;
}

function formatAutoTuneDuration(seconds) {
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function renderAutoTunePlanHint() {
    const hintEl = document.getElementById('auto-tune-plan-hint');
    if (hintEl) hintEl.innerText = `About ${formatAutoTuneDuration(estimateAutoTuneSeconds(false))}, or ${formatAutoTuneDuration(estimateAutoTuneSeconds(true))} with a saved baseline.`;
}

function setAutoTuneActionsVisible(visible) {
    ['auto-tune-apply', 'auto-tune-json'].forEach((id) => {
        const button = document.getElementById(id);
        if (button) button.hidden = !visible;
    });
}

// For runs owned by the Android backend, which still repeat the workload.
// Recommended PL1 is the lowest PL1 a completed run ended on: the value that met the limits every time.
function summarizeAutoTuneSession(session) {
    const finished = session.completed.filter((run) => !run.aborted);
    const recommendedPl1 = finished.length ? Math.min(...finished.map((run) => run.finalPl1)) : null;
    const last = finished[finished.length - 1];
    const settled = Boolean(last) && finished.length === session.runs && last.reductions === 0 && Math.abs(last.finalPl1 - recommendedPl1) < 0.001;
    return { recommendedPl1, settled, finishedRuns: finished.length };
}

function renderAutoTuneSession(session, final) {
    const reportButton = document.getElementById('auto-tune-report');
    if (reportButton) reportButton.hidden = true;
    const resultEl = document.getElementById('auto-tune-result');
    const summaryEl = document.getElementById('auto-tune-summary');
    const stateEl = document.getElementById('auto-tune-result-state');
    const summary = summarizeAutoTuneSession(session);
    if (!resultEl || !summaryEl || !stateEl) return summary;
    const html = [];
    const line = (text, cls = '') => html.push(cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text));
    const col = (text, width) => `${text}`.padEnd(width);
    const watts = (value) => formatTuneValue(value, 3, ' W');
    const timeline = formatAutoTuneTimeline(session.startedAt, session.runs, session.duration, session.finishedAt, session.timelineEndLabel);
    line(`Auto Tune \u00b7 ${session.workloads.join(' + ')} (${session.duration}s/run) \u00b7 ${timeline} \u00b7 Fan: ${session.fanText}`, 'tune-muted');
    line(`${col('Run', 5)}${col('Start PL1', 12)}${col('End PL1', 12)}${col('PL1 steps', 16)}Peak SoC / TSR0 / TSR1`, 'tune-muted');
    session.completed.forEach((run) => {
        const peaks = ['soc', 'tsr0', 'tsr1'].map((sensor) => formatTuneValue(run.peaks[sensor], 1)).join(' / ');
        line(`${col(run.run, 5)}${col(watts(run.startPl1), 12)}${col(watts(run.finalPl1), 12)}${col(`${run.reductions} down, ${run.recoveries} up`, 16)}${peaks} \u00b0C${run.aborted ? '  (stopped early)' : ''}`,
            run.aborted ? 'tune-warn' : run.reductions ? 'tune-action' : 'tune-ok');
    });
    html.push('');

    if (!final) {
        line(`Run ${session.completed.length + 1} of ${session.runs} starts after the cooldown.`, 'tune-muted');
    } else if (summary.recommendedPl1 === null) {
        line('No run finished, so there is no recommendation.', 'tune-warn');
    } else {
        line(`Recommended PL1: ${watts(summary.recommendedPl1)} (lowest end-of-run PL1 in ${summary.finishedRuns} run${summary.finishedRuns === 1 ? '' : 's'}; started at ${watts(session.startingPl1)})`, 'tune-action');
        if (summary.settled) line('Settled: the last run held this value without a reduction.', 'tune-ok');
        else if (summary.finishedRuns < session.runs) line(`Stopped after ${summary.finishedRuns} of ${session.runs} runs, so the value may not have settled.`, 'tune-warn');
        else {
            const last = session.completed.filter((run) => !run.aborted).at(-1);
            line(`Not settled: the final run made ${last.reductions} PL1 reduction(s) and ${last.recoveries} recovery step(s). Use more or longer runs before relying on this value.`, 'tune-warn');
        }
        line(`Limits: SoC ${session.thresholds.soc} \u00b0C (${session.socWindowSeconds}s average) \u00b7 TSR0 ${session.thresholds.tsr0} \u00b0C \u00b7 TSR1 ${session.thresholds.tsr1} \u00b0C`, 'tune-muted');
        line(`The pre-run PL1 (${watts(session.restorePl1Watts)}) is restored when Auto Tune ends. Apply to Device keeps the recommendation until reboot.`, 'tune-muted');
        line('Review Tuned Thermal HAL JSON opens a JSON capped at the recommendation; nothing is saved until you save it.', 'tune-muted');
    }

    resultEl.hidden = false;
    stateEl.innerText = !final ? `Run ${session.completed.length}/${session.runs} done`
        : summary.recommendedPl1 === null ? 'Stopped' : summary.settled ? 'Recommendation ready' : 'Recommendation (not settled)';
    summaryEl.innerHTML = html.join('\n');
    const titleEl = document.getElementById('auto-tune-result-title');
    if (titleEl) titleEl.innerText = '\u2699 Auto Tune Result';
    const downloadEl = document.getElementById('auto-tune-download');
    if (downloadEl) { downloadEl.innerText = 'Download Power Profile'; downloadEl.title = ''; }
    setAutoTuneActionsVisible(final && summary.recommendedPl1 !== null);
    return summary;
}

function setAutoTuneStatus(text) {
    const statusEl = document.getElementById('auto-tune-status');
    if (statusEl) statusEl.innerText = text;
}

// A saved baseline counts only when it was measured at this device's system PL1/PL2.
function parseAutoTuneBaseline(text, pl1Watts, pl2Watts) {
    let data;
    try { data = JSON.parse(text); } catch (error) { return null; }
    const matches = (value, expected) => Number.isFinite(value) && Math.abs(value - expected) < 0.01;
    if (!data || !matches(data.pl1Watts, pl1Watts) || !matches(data.pl2Watts, pl2Watts) || !(data.single > 0) || !(data.multi > 0)) return null;
    return {
        single: data.single, multi: data.multi, gpu: Number.isFinite(data.gpu) ? data.gpu : null,
        pl1Watts: data.pl1Watts, pl2Watts: data.pl2Watts, recordedAt: data.recordedAt || null, reused: true
    };
}

function readAutoTuneGeekbenchScores(run) {
    const cards = run ? collectGeekbenchScores(run).cards : [];
    const [single, multi, gpu] = ['single', 'multi', 'gpu'].map((column) => geekbenchColumnScore(cards, column));
    return single > 0 && multi > 0 ? { single, multi, gpu: Number.isFinite(gpu) ? gpu : null } : null;
}

// Stable power is the average package power over the last stableWindowSeconds of the workload.
function summarizeAutoTuneWorkload(run, peaks, finishedAt) {
    const plan = AUTO_TUNE_PLAN;
    const startedAt = run.workloadStartedAt ?? run.samples[0]?.at ?? run.startedAt;
    const endedAt = Math.min(finishedAt, startedAt + plan.workloadSeconds * 1000);
    const windowStart = endedAt - plan.stableWindowSeconds * 1000;
    const windowSamples = run.samples.filter((sample) => sample.at >= windowStart && sample.at <= endedAt);
    const stablePowerWatts = average(windowSamples.map((sample) => sample.pkg));
    const settled = windowSamples.length >= plan.stableWindowSeconds / 2
        && !windowSamples.some((sample) => sample.over)
        && !run.adjustments.some((adjustment) => adjustment.at >= windowStart);
    // Power well below the PL1 in effect means something else held the device back, so that power is PL1 MAX.
    const pl1Max = !Number.isFinite(stablePowerWatts) || stablePowerWatts >= run.currentPl1 - plan.pl1MatchWatts
        ? run.currentPl1
        : Math.floor(stablePowerWatts / plan.stepWatts) * plan.stepWatts;
    const overSamples = run.samples.filter((sample) => sample.over);
    // Time at a limit comes from the sample timestamps, so it holds at any sample rate; a telemetry gap counts as 5 s at most.
    let overLimitMs = 0;
    let overLimitAtFloorMs = 0;
    run.samples.forEach((sample, index) => {
        if (!sample.over || !index) return;
        const elapsed = Math.min(sample.at - run.samples[index - 1].at, 5000);
        overLimitMs += elapsed;
        if (sample.pl1 <= run.floorPl1 + 0.001) overLimitAtFloorMs += elapsed;
    });
    return {
        startPl1: run.startPl1, endPl1: run.currentPl1, floorPl1: run.floorPl1,
        reductions: run.adjustments.length, stablePowerWatts, settled, pl1Max,
        firstLimitSeconds: overSamples.length ? Math.max(0, Math.round((overSamples[0].at - startedAt) / 1000)) : null,
        overLimitSeconds: Math.round(overLimitMs / 1000),
        overLimitAtFloorSeconds: Math.round(overLimitAtFloorMs / 1000),
        elapsedSeconds: Math.round((finishedAt - startedAt) / 1000),
        peaks: { ...peaks }, adjustments: run.adjustments
    };
}

// Setup waits for the Geekbench package, then for the baseline saved on the device.
function continueAutoTuneSetup() {
    const session = autoTuneSession;
    if (!session || session.stage !== 'preparing') return;
    if (geekbenchPackageState !== 'ready') {
        if (!session.geekbenchRequested) {
            session.geekbenchRequested = true;
            setAutoTuneStatus('Preparing the Geekbench package...');
            requestGeekbenchPackage();
        } else if (geekbenchPackageState === 'error') {
            failAutoTuneFlow(`Geekbench is not available. ${document.getElementById('geekbench-package-status')?.innerText || ''}`.trim());
        } else if (geekbenchPackageState === 'downloading') {
            setAutoTuneStatus('Downloading the Geekbench package. This happens only once.');
        }
        return;
    }
    if (session.baseline === undefined) {
        if (!session.rerunBaseline) {
            if (!session.baselineRequestedAt) {
                session.baselineRequestedAt = Date.now();
                setAutoTuneStatus('Checking the device for a saved Geekbench baseline...');
                sendAdb(['-s', connectedDeviceTarget, 'shell', `printf 'TPTS_AUTOTUNE_BASELINE:%s\\n' "$(cat ${AUTO_TUNE_BASELINE_PATH} 2>/dev/null | tr -d '\\n')"`]);
            }
            return;
        }
        session.baseline = null;
    }
    startAutoTunePhases(session);
}

function handleAutoTuneBaselineOutput(rawLog) {
    const saved = rawLog.match(/^TPTS_AUTOTUNE_BASELINE_(SAVED|FAILED)/m);
    if (saved) {
        appendConsole(saved[1] === 'SAVED'
            ? `[Auto Tune] Baseline saved on the device: ${AUTO_TUNE_BASELINE_PATH}`
            : '[Auto Tune] Could not save the baseline on the device. The next Auto Tune will measure it again.');
        return true;
    }
    const match = rawLog.match(/^TPTS_AUTOTUNE_BASELINE:(.*)$/m);
    if (!match) return false;
    const session = autoTuneSession;
    if (session?.stage === 'preparing' && session.baseline === undefined) {
        session.baseline = parseAutoTuneBaseline(match[1], session.pl1Min, session.defaultPl2);
        continueAutoTuneSetup();
    }
    return true;
}

function saveAutoTuneBaseline(baseline) {
    // The JSON is passed in single quotes, so none may remain inside it.
    const json = JSON.stringify({ schemaVersion: 1, product: deviceProductName, ...baseline }).replace(/'/g, '');
    sendAdb(['-s', connectedDeviceTarget, 'shell', `printf %s '${json}' > ${AUTO_TUNE_BASELINE_PATH} && echo TPTS_AUTOTUNE_BASELINE_SAVED || echo TPTS_AUTOTUNE_BASELINE_FAILED`]);
}

function startAutoTunePhases(session) {
    const steps = session.baseline ? ['search', 'compare', 'profile'] : ['baseline', 'search', 'compare', 'profile'];
    // The device cools down between steps.
    session.phases = steps.flatMap((kind, index) => index ? [{ kind: 'cooldown' }, { kind }] : [{ kind }]);
    session.stage = 'running';
    session.etaAt = Date.now() + estimateAutoTuneSeconds(Boolean(session.baseline)) * 1000;
    appendConsole(`[Auto Tune] Started ${formatAutoTuneClock(session.startedAt)} \u00b7 ETA ${formatAutoTuneClock(session.etaAt)}. ${session.baseline
        ? 'Using the Geekbench baseline saved on the device.'
        : 'Measuring the Geekbench baseline at the system PL1 first.'}`);
    startNextAutoTunePhase();
}

function startNextAutoTunePhase() {
    const session = autoTuneSession;
    const plan = AUTO_TUNE_PLAN;
    session.phaseIndex += 1;
    const phase = session.phases[session.phaseIndex];
    phase.startedAt = Date.now();
    // Until the next pipeline reports its start, late lines from the previous one must not end this step.
    pipelineAwaitingStart = true;
    if (phase.kind === 'cooldown') {
        const next = AUTO_TUNE_STEP_LABELS[session.phases[session.phaseIndex + 1].kind];
        phase.endsAt = phase.startedAt + plan.cooldownSeconds * 1000;
        startPipelineCountdown(plan.cooldownSeconds, `Cooldown before ${next}`);
        setAutoTuneStatus(`Cooling down for ${formatAutoTuneDuration(plan.cooldownSeconds)} before ${next}.`);
        renderAutoTuneFlow(session, false);
        return;
    }
    const label = AUTO_TUNE_STEP_LABELS[phase.kind];
    const pl1 = phase.kind === 'baseline' ? session.pl1Min : phase.kind === 'search' ? session.startPl1 : session.pl1Max;
    session.powerTouched = true;
    if (phase.kind === 'baseline') resetPowerLimitsToSystemDefault();
    else if (!applyAutoTunePower(pl1, session.pl2)) return failAutoTuneFlow(`Could not apply PL1 ${formatPowerWatts(pl1)} W for ${label}.`);
    phase.pl1Watts = pl1;
    appendConsole(`[Auto Tune] ${label}: PL1 ${formatPowerWatts(pl1)} W.`);
    setAutoTuneStatus(`${label} \u00b7 PL1 ${formatPowerWatts(pl1)} W`);
    if (phase.kind === 'baseline' || phase.kind === 'compare') {
        // The device script lets Geekbench run for up to an hour.
        phase.deadlineAt = phase.startedAt + 3900 * 1000;
        startGeekbenchRun(plan.geekbench);
        geekbenchRun.pl1Watts = pl1;
        phase.geekbenchRun = geekbenchRun;
        startPipelineCountdown(estimateGeekbenchSeconds(plan.geekbench), `${label} est. remaining`);
        sendAdb(['START_AUTOPILOT_PIPELINE', String(GEEKBENCH_MODE_MIN_DURATION_SECONDS), 'geekbench', String(session.fishCount), plan.geekbench.cpu, plan.geekbench.gpu]);
    } else {
        const search = phase.kind === 'search';
        phase.deadlineAt = phase.startedAt + (plan.workloadSeconds + 300) * 1000;
        autoTuneDryRun = {
            kind: phase.kind, startedAt: phase.startedAt, workloadStartedAt: null,
            startPl1: pl1, currentPl1: pl1,
            // The profile stops at PL1 MIN; when PL1 MAX is not above it there is nothing to step through.
            floorPl1: search ? session.pl1Min : Math.min(session.pl1Min, pl1),
            stepSeconds: search ? plan.searchStepSeconds : plan.profileStepSeconds,
            pl2: session.pl2, thresholds: session.thresholds, socWindowSeconds: session.socWindowSeconds,
            samples: [], adjustments: []
        };
        resetThermalTuneTracking();
        thermalTuneAverages = {};
        startPipelineCountdown(plan.workloadSeconds, label);
        sendAdb(['START_AUTOPILOT_PIPELINE', String(plan.workloadSeconds), session.workloads.join(','), String(session.fishCount), 'off', 'off']);
    }
    renderAutoTuneFlow(session, false);
}

// Called every second and on every sample, so a throttled background tab still advances on device telemetry.
function tickAutoTuneFlow() {
    const session = autoTuneSession;
    if (!session || session.localManaged) return;
    const now = Date.now();
    if (session.stage === 'preparing') {
        if (session.baseline === undefined && session.baselineRequestedAt && now - session.baselineRequestedAt > 10000) {
            appendConsole('[Auto Tune] The device did not report a saved baseline; measuring it now.');
            session.baseline = null;
            continueAutoTuneSetup();
        }
        return;
    }
    const phase = session.phases[session.phaseIndex];
    if (!phase) return;
    if (phase.kind === 'cooldown') {
        if (now < phase.endsAt) return;
        phase.finishedAt = now;
        startNextAutoTunePhase();
    } else if (now > phase.deadlineAt) {
        // A pipeline that never reports its end would otherwise hold an unattended run forever.
        sendAdb(['STOP_PIPELINE']);
        failAutoTuneFlow(`${AUTO_TUNE_STEP_LABELS[phase.kind]} did not finish in time.`);
    }
}

function renderAutoTuneFlow(session, final) {
    const resultEl = document.getElementById('auto-tune-result');
    const summaryEl = document.getElementById('auto-tune-summary');
    const stateEl = document.getElementById('auto-tune-result-state');
    if (!resultEl || !summaryEl || !stateEl) return;
    const plan = AUTO_TUNE_PLAN;
    const html = [];
    const line = (text, cls = '') => html.push(cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text));
    const col = (text, width) => `${text}`.padEnd(width);
    const watts = (value) => formatTuneValue(value, 3, ' W');
    const power = (value) => formatTuneValue(value, 2, ' W');
    const stepResult = (kind) => session.phases.find((phase) => phase.kind === kind)?.result;
    const search = stepResult('search');
    const profile = stepResult('profile');
    const hasPl1Max = Boolean(search && !search.aborted && Number.isFinite(session.pl1Max));
    const timeline = final
        ? `${session.error ? 'ended' : session.stopped ? 'stopped' : 'finished'} ${formatAutoTuneClock(session.finishedAt)}`
        : `ETA ${formatAutoTuneClock(session.etaAt)}`;
    line(`Auto Tune \u00b7 ${session.workloads.join(' + ')} \u00b7 Started ${formatAutoTuneClock(session.startedAt)} \u00b7 ${timeline} \u00b7 Fan: ${session.fanText}`, 'tune-muted');
    line(`Limits: SoC ${session.thresholds.soc} \u00b0C (${session.socWindowSeconds}s average) \u00b7 TSR0 ${session.thresholds.tsr0} \u00b0C \u00b7 TSR1 ${session.thresholds.tsr1} \u00b0C \u00b7 PL1 MIN ${watts(session.pl1Min)} (system PL1)`, 'tune-muted');
    html.push('');
    line(`${col('Step', 22)}Result (peak = SoC / TSR0 / TSR1)`, 'tune-muted');
    if (session.baseline?.reused) {
        line(`${col(AUTO_TUNE_STEP_LABELS.baseline, 22)}saved on the device${session.baseline.recordedAt ? ` (${session.baseline.recordedAt.slice(0, 10)})` : ''}`, 'tune-ok');
    }
    session.phases.forEach((phase, index) => {
        if (phase.kind === 'cooldown') return;
        const label = col(AUTO_TUNE_STEP_LABELS[phase.kind], 22);
        const result = phase.result;
        if (result) {
            const peaks = ['soc', 'tsr0', 'tsr1'].map((sensor) => formatTuneValue(result.peaks[sensor], 1)).join(' / ');
            line(`${label}PL1 ${watts(result.startPl1)} \u2192 ${watts(result.endPl1)} \u00b7 ${result.reductions} reduction${result.reductions === 1 ? '' : 's'} \u00b7 stable ${power(result.stablePowerWatts)} \u00b7 peak ${peaks} \u00b0C${result.aborted ? '  (stopped early)' : ''}`,
                result.aborted ? 'tune-warn' : result.reductions ? 'tune-action' : 'tune-ok');
            if (result.overLimitAtFloorSeconds) line(`${col('', 22)}At a limit for ${result.overLimitAtFloorSeconds}s at ${watts(result.floorPl1)}, the lowest PL1 for this step.`, 'tune-over');
        } else if (phase.scores) {
            line(`${label}done at PL1 ${watts(phase.pl1Watts)}`, 'tune-ok');
        } else {
            line(`${label}${final ? 'not completed' : index === session.phaseIndex ? 'running' : 'pending'}`, 'tune-muted');
        }
    });

    if (hasPl1Max) {
        const lastWindow = formatAutoTuneDuration(plan.stableWindowSeconds);
        html.push('');
        line(`PL1 MAX: ${watts(session.pl1Max)}${search.settled ? '' : ' (not settled)'}`, 'tune-action');
        line(session.pl1Max < search.endPl1 - 0.001
            ? `Stable package power over the last ${lastWindow} was ${power(search.stablePowerWatts)}, below the PL1 in effect (${watts(search.endPl1)}).`
            : `The device held PL1 ${watts(search.endPl1)} over the last ${lastWindow} (stable package power ${power(search.stablePowerWatts)}).`, 'tune-muted');
        if (!search.settled) line(`Not settled: PL1 was reduced or a limit was reached in the last ${lastWindow}. Treat PL1 MAX as a candidate.`, 'tune-warn');
        if (session.pl1Max <= session.pl1Min + 0.001) line('PL1 MAX is not above the system PL1. To search higher, apply a higher PL1 in Manual Tune before Auto Tune.', 'tune-warn');
    }

    if (session.baseline) {
        const compare = session.compare;
        html.push('');
        line(`${col('Geekbench', 16)}${col(`PL1 init ${watts(session.pl1Min)}`, 22)}${compare ? `${col(`PL1 MAX ${watts(compare.pl1Watts)}`, 22)}Change` : ''}`, 'tune-muted');
        [['Single-Core', 'single'], ['Multi-Core', 'multi'], [`GPU (${plan.geekbench.gpu})`, 'gpu']].forEach(([label, key]) => {
            const before = session.baseline[key];
            const after = compare?.[key];
            const change = before > 0 && Number.isFinite(after) ? `${after >= before ? '+' : ''}${((after - before) / before * 100).toFixed(1)}%` : '--';
            line(`${col(label, 16)}${col(formatGeekbenchScore(before), 22)}${compare ? `${col(formatGeekbenchScore(after), 22)}${change}` : ''}`);
        });
    }

    if (profile && !profile.aborted) {
        html.push('');
        line('Thermal HAL reference', 'tune-muted');
        line(`Power range: PL1 MIN ${watts(session.pl1Min)} to PL1 MAX ${watts(session.pl1Max)} \u00b7 held ${watts(profile.endPl1)} with ${plan.stepWatts} W steps every ${plan.profileStepSeconds}s`);
        line(profile.firstLimitSeconds === null
            ? 'No limit was reached during the throttle profile.'
            : `First limit after ${profile.firstLimitSeconds}s \u00b7 at a limit for ${profile.overLimitSeconds}s in total`);
    }

    if (final) {
        html.push('');
        if (session.error) line(`Stopped: ${session.error}`, 'tune-over');
        else if (session.stopped) line('Stopped before the plan finished.', 'tune-warn');
        if (session.powerTouched) line(`The pre-run PL1 (${watts(session.restorePl1Watts)}) is restored when Auto Tune ends.${hasPl1Max ? ' Apply to Device keeps PL1 MAX until reboot.' : ''}`, 'tune-muted');
        if (hasPl1Max) {
            const json = thermalJsonLoadedText ? buildAutoTuneThermalJson({ recommendedPl1Watts: session.pl1Max, pl1MinWatts: session.pl1Min }, session.thresholds) : null;
            line(!json ? 'Load the Thermal HAL JSON to see the recommended version.'
                : json.changed ? `Recommended Thermal HAL JSON: ${json.summary}. Review Tuned JSON opens it; nothing is saved until you save it.`
                : `Recommended Thermal HAL JSON: the same as the device's. ${json.reason}`, 'tune-muted');
        }
    }

    const current = session.phases[session.phaseIndex];
    resultEl.hidden = false;
    stateEl.innerText = !final ? (current?.kind === 'cooldown' ? 'Cooldown' : AUTO_TUNE_STEP_LABELS[current?.kind] || 'Running')
        : !hasPl1Max ? 'Stopped'
        : session.error || session.stopped ? 'Stopped \u00b7 PL1 MAX found'
        : search.settled ? 'PL1 MAX ready' : 'PL1 MAX (not settled)';
    summaryEl.innerHTML = html.join('\n');
    const titleEl = document.getElementById('auto-tune-result-title');
    if (titleEl) titleEl.innerText = '\u2699 Auto Tune Result';
    const downloadEl = document.getElementById('auto-tune-download');
    if (downloadEl) { downloadEl.innerText = 'Download Power Profile'; downloadEl.title = ''; }
    setAutoTuneActionsVisible(final && hasPl1Max);
}

function endAutoTuneFlow(session) {
    if (session.timer) clearInterval(session.timer);
    autoTuneSession = null;
    autoTuneDryRun = null;
    finalizeAutoTuneSession(session);
}

function failAutoTuneFlow(message) {
    const session = autoTuneSession;
    if (!session) return false;
    session.error = message;
    endAutoTuneFlow(session);
    restoreAllUiToIdle();
    return false;
}

// Ends an Auto Tune flow that will not continue (stopped by the user or the device went away).
function stopAutoTuneSession(render = false) {
    const session = autoTuneSession;
    const run = autoTuneDryRun;
    if (session?.timer) clearInterval(session.timer);
    autoTuneSession = null;
    autoTuneDryRun = null;
    if (!session || session.localManaged || !render) return;
    session.stopped = true;
    const phase = session.phases[session.phaseIndex];
    if (phase && run) phase.result = { ...summarizeAutoTuneWorkload(run, thermalTunePeaks, Date.now()), aborted: true };
    finalizeAutoTuneSession(session);
}

function restoreAutoTuneStartingPl1(session) {
    const input = document.getElementById('tune-pl1');
    if (!input || !session || typeof session.restorePl1Input !== 'string') return false;
    input.value = session.restorePl1Input;
    if (session.restorePl1UserEdited) input.dataset.userEdited = '1';
    else delete input.dataset.userEdited;
    const pl2Input = document.getElementById('tune-pl2');
    if (pl2Input && typeof session.restorePl2Input === 'string') pl2Input.value = session.restorePl2Input;
    const restored = isDeviceConnected && applyPowerLimits() === true;
    syncAutoTuneStartHint();
    if (restored) appendConsole(`[Auto Tune] Restored the pre-run PL1 setting: ${formatPowerWatts(Number(input.value))} W. The recommendation was not applied.`);
    else appendConsole(`[Auto Tune] Could not restore the pre-run PL1 setting${isDeviceConnected ? '' : ' because the device is disconnected'}.`);
    return restored;
}

function finalizeAutoTuneSession(session) {
    session.finishedAt = Date.now();
    renderAutoTuneFlow(session, true);
    const stepResult = (kind) => session.phases.find((phase) => phase.kind === kind)?.result;
    const search = stepResult('search');
    const profile = stepResult('profile');
    const pl1Max = search && !search.aborted && Number.isFinite(session.pl1Max) ? session.pl1Max : null;
    const timestamp = (value) => value ? new Date(value).toISOString() : null;
    autoTuneResult = {
        schemaVersion: 2,
        profileName: `auto-tune-${new Date().toISOString().replace(/[:.]/g, '-')}`,
        source: 'tpts-auto-tune',
        device: { product: deviceProductName, platform: devicePlatformName },
        fanControl: session.fanText,
        workloads: session.workloads,
        plan: AUTO_TUNE_PLAN,
        limits: session.thresholds,
        socAveragingPeriodSeconds: session.socWindowSeconds,
        stopped: Boolean(session.stopped),
        error: session.error || null,
        settled: Boolean(pl1Max !== null && search.settled),
        power: {
            pl1MinWatts: session.pl1Min, startingPl1Watts: session.startPl1, pl1MaxWatts: pl1Max, recommendedPl1Watts: pl1Max,
            profileEndPl1Watts: profile && !profile.aborted ? profile.endPl1 : null, pl2Watts: session.pl2
        },
        geekbench: { baseline: session.baseline || null, atPl1Max: session.compare },
        steps: session.phases.filter((phase) => phase.kind !== 'cooldown').map((phase) => ({
            kind: phase.kind, startedAt: timestamp(phase.startedAt), finishedAt: timestamp(phase.finishedAt),
            pl1Watts: phase.pl1Watts ?? null, scores: phase.scores || null, result: phase.result || null
        }))
    };
    autoTuneReport = {
        result: autoTuneResult,
        startedAt: session.startedAt,
        finishedAt: session.finishedAt,
        phases: session.phases.filter((phase) => Number.isFinite(phase.startedAt)).map((phase) => ({
            kind: phase.kind, startedAt: phase.startedAt, finishedAt: phase.finishedAt || null
        })),
        samples: session.reportSamples,
        summary: document.getElementById('auto-tune-summary')?.innerText || ''
    };
    const reportButton = document.getElementById('auto-tune-report');
    if (reportButton) reportButton.hidden = false;
    if (session.powerTouched) restoreAutoTuneStartingPl1(session);
    document.getElementById('auto-tune-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const outcome = session.error ? `Stopped: ${session.error}` : session.stopped ? 'Stopped' : 'Complete';
    const message = `${outcome}${pl1Max === null ? '' : ` \u00b7 PL1 MAX ${formatPowerWatts(pl1Max)} W${search.settled ? '' : ' (not settled)'}`}`;
    setAutoTuneStatus(message);
    appendConsole(`[Auto Tune] ${message} \u00b7 Started ${formatAutoTuneClock(session.startedAt)} \u00b7 ended ${formatAutoTuneClock(session.finishedAt)}.`);
}

function applyAutoTuneRecommendation() {
    const pl1 = autoTuneResult?.power?.recommendedPl1Watts;
    if (!Number.isFinite(pl1)) return alert('Complete Auto Tune first.');
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (isPipelineRunning) return alert('Wait for the test to finish.');
    const pl1Input = document.getElementById('tune-pl1');
    if (!pl1Input) return;
    pl1Input.value = formatPowerWatts(pl1);
    pl1Input.dataset.userEdited = '1';
    if (applyPowerLimits() !== true) return;
    syncAutoTuneStartHint();
    const statusEl = document.getElementById('auto-tune-status');
    if (statusEl) statusEl.innerText = `PL1 ${formatPowerWatts(pl1)} W applied until reboot or reset.`;
}

// Caps the Thermal HAL's power-cap cooling devices at pl1Watts so the HAL never raises PL1 above the tuned value.
function buildTunedPowerCapConfig(config, pl1Watts) {
    const updated = JSON.parse(JSON.stringify(config));
    const powerCaps = (Array.isArray(updated.CoolingDevices) ? updated.CoolingDevices : [])
        .filter((device) => device?.PowerCap && Array.isArray(device.State2Power) && device.State2Power.some(Number.isFinite));
    if (!powerCaps.length) return { changed: false, reason: 'The Thermal HAL JSON on this device has no power-cap cooling device, so there is nothing to tune in it. Use Apply to Device instead.' };
    const capped = new Map();
    const notes = [];
    powerCaps.forEach((device) => {
        // State2Power is in thermal units; State2Power / Multiplier is the microwatt value written to the device.
        const unitsPerWatt = 1e6 * (Number.isFinite(device.Multiplier) && device.Multiplier > 0 ? device.Multiplier : 1);
        const cap = Math.round(pl1Watts * unitsPerWatt);
        const currentMax = Math.max(...device.State2Power.filter(Number.isFinite));
        if (currentMax <= cap) return;
        device.State2Power = [cap, ...device.State2Power.filter((value) => Number.isFinite(value) && value < cap)];
        capped.set(device.Name, cap);
        notes.push(`${device.Name} maximum ${formatPowerWatts(currentMax / unitsPerWatt)} W \u2192 ${formatPowerWatts(pl1Watts)} W`);
    });
    if (!capped.size) return { changed: false, reason: `The Thermal HAL already limits PL1 to ${formatPowerWatts(pl1Watts)} W or less, so its JSON needs no change.` };
    // A PID budget above the cap would delay throttling; only sensors that drive just this device have a budget in its units.
    thermalJsonSensors(updated).forEach((sensor) => {
        const bindings = Array.isArray(sensor?.BindedCdevInfo) ? sensor.BindedCdevInfo : [];
        if (!sensor?.PIDInfo || bindings.length !== 1 || !capped.has(bindings[0]?.CdevRequest)) return;
        const cap = capped.get(bindings[0].CdevRequest);
        ['S_Power', 'MinAllocPower', 'MaxAllocPower'].forEach((key) => {
            if (Array.isArray(sensor.PIDInfo[key])) sensor.PIDInfo[key] = sensor.PIDInfo[key].map((value) => (typeof value === 'number' && value > cap ? cap : value));
        });
    });
    return { changed: true, config: updated, summary: notes.join('; ') };
}

// Writes an Auto Tune result as the Thermal HAL's stepwise PL1 throttle (User Guide, "Dynamic cooling device control"):
// above its limit a sensor lowers PL1 one State2Power entry per PassiveDelay, from PL1 MAX down to PL1 MIN.
function buildStepwisePl1Config(config, { pl1MaxWatts, pl1MinWatts, limits }) {
    const plan = AUTO_TUNE_PLAN;
    const updated = JSON.parse(JSON.stringify(config));
    const device = (Array.isArray(updated.CoolingDevices) ? updated.CoolingDevices : [])
        .find((candidate) => candidate?.PowerCap && Array.isArray(candidate.State2Power));
    if (!device) return { changed: false, reason: 'The Thermal HAL JSON on this device has no power-cap cooling device, so there is nothing to tune in it. Use Apply to Device instead.' };
    // State2Power is in thermal units; State2Power / Multiplier is the microwatt value written to the device.
    const unitsPerWatt = 1e6 * (Number.isFinite(device.Multiplier) && device.Multiplier > 0 ? device.Multiplier : 1);
    const power = (watts) => Math.round(watts * unitsPerWatt * 1e6) / 1e6;
    const states = [];
    for (let watts = pl1MaxWatts; watts > pl1MinWatts + 0.001; watts -= plan.stepWatts) states.push(power(watts));
    states.push(power(pl1MinWatts));
    device.State2Power = states;
    const stepMs = plan.profileStepSeconds * 1000;
    const earlyGapCelsius = 5;
    const sensors = thermalJsonSensors(updated);
    const bindingOf = (sensor) => (Array.isArray(sensor?.BindedCdevInfo) ? sensor.BindedCdevInfo : []).find((binding) => binding?.CdevRequest === device.Name);
    const tuned = new Set();
    const notes = [`${device.Name}: ${formatPowerWatts(pl1MaxWatts)} W to ${formatPowerWatts(pl1MinWatts)} W in ${plan.stepWatts} W steps`];
    // One degree over the limit takes the budget from PL1 MAX to PL1 MIN; MaxThrottleStep then limits the drop to one entry.
    const pidValues = (scale) => ({
        K_Po: (states[0] - states.at(-1)) / scale, K_Pu: (states[0] - states.at(-1)) / scale,
        K_I: 0, K_D: 0, I_Max: 0, I_Cutoff: 0, S_Power: states[0], MinAllocPower: states.at(-1), MaxAllocPower: states[0]
    });

    Object.entries(AUTO_TUNE_LIMIT_SENSORS).forEach(([key, zone]) => {
        const limit = limits[key];
        if (!Number.isFinite(limit)) return;
        const label = key === 'soc' ? 'SoC' : key.toUpperCase();
        const existing = sensors.find((sensor) => bindingOf(sensor) && thermalJsonPidIndex(sensor) >= 0
            && `${thermalJsonSensorZone(updated, sensor)}`.toLowerCase() === zone.toLowerCase());
        if (!existing) {
            const name = `VIRTUAL-${label.toUpperCase()}-PL1-PID`;
            if (sensors.some((sensor) => sensor?.Name === name)) {
                notes.push(`${name} not added: a sensor with that name already exists and does not lower PL1 for ${label}`);
                return;
            }
            if (!sensors.some((sensor) => sensor?.Name === zone)) sensors.unshift({ Name: zone, Type: 'UNKNOWN' });
            const perSeverity = (value) => ['NaN', 'NaN', value, 'NaN', 'NaN', 'NaN', 'NaN'];
            const created = {
                Name: name, Type: 'UNKNOWN', VirtualSensor: true, Formula: 'MAXIMUM',
                Combination: [zone], Coefficient: [1], Multiplier: 0.001, PollingDelay: stepMs, PassiveDelay: stepMs,
                HotThreshold: ['NaN', limit - earlyGapCelsius, limit, 'NaN', 'NaN', 'NaN', 'NaN'],
                PIDInfo: { ...Object.fromEntries(Object.entries(pidValues(1)).map(([name, value]) => [name, perSeverity(value)])), I_Default: 0 },
                BindedCdevInfo: [{ CdevRequest: device.Name, CdevWeightForPID: Array(7).fill(1), MaxThrottleStep: 1, MaxReleaseStep: 1, LimitInfo: Array(7).fill(0) }]
            };
            sensors.push(created);
            tuned.add(created);
            notes.push(`${created.Name} added: ${label} limit ${limit} \u00b0C`);
            return;
        }
        const { celsius, scale } = thermalJsonThresholds(existing);
        const pidIndex = thermalJsonPidIndex(existing);
        const earlyIndex = celsius.findLastIndex((value, index) => index < pidIndex && Number.isFinite(value));
        const thresholds = celsius.slice();
        thresholds[pidIndex] = limit;
        // The earlier threshold only switches the sensor to PassiveDelay; it keeps its distance from the limit.
        if (earlyIndex >= 0) thresholds[earlyIndex] = limit - (celsius[pidIndex] - celsius[earlyIndex]);
        const ascending = thresholds.filter(Number.isFinite).every((value, index, all) => !index || value > all[index - 1]);
        if (!ascending) {
            notes.push(`${existing.Name} not changed: ${label} limit ${limit} \u00b0C does not fit between its other thresholds`);
            return;
        }
        [pidIndex, earlyIndex].filter((index) => index >= 0).forEach((index) => {
            // Thresholds stay in the sensor's own unit and notation.
            const value = Math.round(thresholds[index] * scale * 1000) / 1000;
            existing.HotThreshold[index] = typeof existing.HotThreshold[index] === 'string' ? `${value}` : value;
        });
        Object.entries(pidValues(scale)).forEach(([name, value]) => {
            if (!Array.isArray(existing.PIDInfo[name])) existing.PIDInfo[name] = Array(7).fill('NaN');
            existing.PIDInfo[name][pidIndex] = value;
        });
        ['K_Io', 'K_Iu'].forEach((name) => { if (Array.isArray(existing.PIDInfo[name])) existing.PIDInfo[name][pidIndex] = 0; });
        existing.PIDInfo.I_Default = 0;
        existing.PassiveDelay = stepMs;
        Object.assign(bindingOf(existing), { MaxThrottleStep: 1, MaxReleaseStep: 1 });
        tuned.add(existing);
        notes.push(`${existing.Name}: ${label} limit ${limit} \u00b0C`);
    });
    if (!Array.isArray(updated.Sensors)) updated.Sensors = Object.fromEntries(sensors.map((sensor) => [sensor.Name, sensor]));

    // Other sensors that drive the same device now move through the new State2Power entries.
    const others = sensors.filter((sensor) => bindingOf(sensor) && !tuned.has(sensor));
    others.forEach((sensor) => {
        const binding = bindingOf(sensor);
        ['LimitInfo', 'CdevCeiling'].forEach((name) => {
            if (Array.isArray(binding[name])) binding[name] = binding[name].map((value) => (typeof value === 'number' && value >= states.length ? states.length - 1 : value));
        });
    });
    if (others.length) notes.push(`also uses ${device.Name}: ${others.map((sensor) => sensor.Name).join(', ')}`);
    return { changed: true, config: updated, summary: notes.join('; ') };
}

// The Thermal HAL JSON an Auto Tune result recommends, or the reason the device's JSON stays as it is.
// A PL1 MAX above PL1 MIN becomes the Thermal HAL's throttle range; otherwise only its power-cap maximum is lowered.
function buildAutoTuneThermalJson(power, limits) {
    const config = JSON.parse(thermalJsonLoadedText);
    const pl1 = power.recommendedPl1Watts;
    return Number.isFinite(power.pl1MinWatts) && pl1 > power.pl1MinWatts + 0.001
        ? buildStepwisePl1Config(config, { pl1MaxWatts: pl1, pl1MinWatts: power.pl1MinWatts, limits: limits || {} })
        : buildTunedPowerCapConfig(config, pl1);
}

function openTunedThermalJson() {
    const power = autoTuneResult?.power;
    if (!Number.isFinite(power?.recommendedPl1Watts)) return alert('Complete Auto Tune first.');
    if (!thermalJsonLoadedText) return alert('Load the device Thermal HAL JSON first.');
    const result = buildAutoTuneThermalJson(power, autoTuneResult.limits);
    const editor = document.getElementById('thermal-json-editor');
    if (!editor) return;
    // A result that needs no change still opens the device's JSON, with the reason it stays as it is.
    editor.value = JSON.stringify(result.changed ? result.config : JSON.parse(thermalJsonLoadedText), null, 2);
    thermalJsonPreviewOnly = false;
    openThermalJsonEditor(false);
    const message = result.changed
        ? `Tuned Thermal HAL JSON is in the editor for review (${result.summary}). Nothing is written until you press Save to Device.`
        : `The recommended Thermal HAL JSON is the same as the device's. ${result.reason}`;
    setThermalJsonStatus(message);
    appendConsole(`[Auto Tune] ${message}`);
}

function updateAutoTuneObjectiveHint() {
    const hintEl = document.getElementById('auto-tune-objective-hint');
    if (!hintEl) return;
    const hints = {
        quiet: 'Recommended: Quiet<br>Reason: Prioritizes lower temperature and fan noise',
        balanced: 'Recommended: Balanced<br>Reason: Best starting point for sustained performance tuning',
        performance: 'Recommended: Performance<br>Reason: Prioritizes maximum sustained performance'
    };
    hintEl.innerHTML = hints[objective] || hints.balanced;
}

function requestLocalAutoTuneStatus() {
    if (socket.readyState !== 1) return;
    if (localAutoTuneStatus?.mode === 'device' && connectedDeviceTarget) sendBackendCommand(['DEVICE_AUTOTUNE_STATUS', connectedDeviceTarget]);
    else if (isLocalTarget(connectedDeviceTarget)) sendBackendCommand(['LOCAL_AUTOTUNE_STATUS']);
}

function requestDeviceAutoTuneStatus(target) {
    if (socket.readyState !== 1 || !target || isLocalTarget(target)) return;
    deviceAutoTuneStatusTarget = target;
    if (deviceAutoTuneStatusTimeout !== null) clearTimeout(deviceAutoTuneStatusTimeout);
    deviceAutoTuneStatusTimeout = setTimeout(() => {
        completeDeviceAutoTuneStatusCheck(target, false);
        appendConsole('[Auto Tune] Device status check timed out; resuming live monitoring.');
    }, 12000);
    sendBackendCommand(['DEVICE_AUTOTUNE_STATUS', target]);
}

function requestDeviceStayAwake(target, onComplete) {
    if (pendingAutoTuneStayAwake) return;
    const requestId = `autotune-${Date.now()}-${++autoTuneStayAwakeRequestCounter}`;
    const button = document.getElementById('auto-tune-start-button');
    if (button) {
        button.disabled = true;
        button.innerText = 'Checking Device Power';
    }
    const timeout = setTimeout(() => {
        if (pendingAutoTuneStayAwake?.requestId !== requestId) return;
        pendingAutoTuneStayAwake = null;
        if (button) { button.disabled = false; button.innerText = 'Start Auto Tune'; }
        appendConsole('[Power] Stay-awake check timed out; Auto Tune was not started.');
        onComplete(false);
    }, 10000);
    pendingAutoTuneStayAwake = { requestId, target, timeout, button, onComplete };
    sendBackendCommand(['DEVICE_STAY_AWAKE', target, requestId]);
}

function handleDeviceStayAwakeOutput(rawLog) {
    const match = rawLog.match(/TPTS_DEVICE_STAY_AWAKE_(OK|ERROR):([^:\r\n]+):([^\r\n]*)/);
    if (!match) return false;
    const success = match[1] === 'OK';
    appendConsole(`[Power] ${success ? match[3] : `Could not enable stay-awake: ${match[3]}`}`);
    const pending = pendingAutoTuneStayAwake;
    if (!pending || pending.requestId !== match[2]) return true;
    clearTimeout(pending.timeout);
    pendingAutoTuneStayAwake = null;
    if (pending.button) {
        pending.button.disabled = false;
        pending.button.innerText = 'Start Auto Tune';
    }
    const stillOnTarget = isDeviceConnected && connectedDeviceTarget === pending.target;
    pending.onComplete(success && stillOnTarget);
    return true;
}

function completeDeviceAutoTuneStatusCheck(target, active) {
    if (!target || target !== deviceAutoTuneStatusTarget) return;
    if (deviceAutoTuneStatusTimeout !== null) clearTimeout(deviceAutoTuneStatusTimeout);
    deviceAutoTuneStatusTimeout = null;
    deviceAutoTuneStatusTarget = '';
    if (!active && isDeviceConnected && !isPipelineRunning && monitorTimer === null && Date.now() >= liveMonitorEarliestStart) {
        startLiveTelemetryLoop();
        renderMonitorButton(false);
    }
}

function handleLocalAutoTuneStatus(rawLog) {
    const errorMatch = rawLog.match(/TPTS_(LOCAL|DEVICE)_AUTOTUNE_ERROR:\s*([^\r\n]+)/);
    if (errorMatch) {
        if (errorMatch[1] === 'DEVICE') {
            // The check made on connecting only looks for a run to resume; a device that cannot answer has none to show.
            const connectCheck = Boolean(deviceAutoTuneStatusTarget) && deviceAutoTuneStatusTarget === connectedDeviceTarget;
            completeDeviceAutoTuneStatusCheck(connectedDeviceTarget, false);
            if (connectCheck) {
                appendConsole(`[Auto Tune] Device backend status unavailable: ${errorMatch[2]}`);
                return true;
            }
            switchSidebarTab('autotune', false);
        }
        const wasManaged = Boolean(autoTuneSession?.localManaged);
        localAutoTuneStatus = { active: false, mode: errorMatch[1].toLowerCase(), status: 'failed', message: errorMatch[2] };
        if (localAutoTuneStatusPollTimer !== null) clearInterval(localAutoTuneStatusPollTimer);
        localAutoTuneStatusPollTimer = null;
        if (wasManaged) {
            autoTuneSession = null;
            if (isPipelineRunning) restoreAllUiToIdle();
        }
        const statusEl = document.getElementById('auto-tune-status');
        if (statusEl) statusEl.innerText = `Auto Tune NOT RUNNING · failed to start · ${errorMatch[2]}`;
        appendConsole(`[Auto Tune] NOT RUNNING · failed to start · ${errorMatch[2]}`);
        return true;
    }
    const match = rawLog.match(/TPTS_(LOCAL|DEVICE)_AUTOTUNE_STATUS:(\{[^\r\n]*\})/);
    if (!match) return false;
    let status;
    try { status = { ...JSON.parse(match[2]), mode: match[1].toLowerCase() }; }
    catch (error) { appendConsole(`[Auto Tune] Could not parse device status: ${error.message}`); return true; }
    const previousStatus = localAutoTuneStatus;
    const wasManaged = Boolean(autoTuneSession?.localManaged);
    localAutoTuneStatus = status;
    if (status.mode === 'device' && status.active && !wasManaged) switchSidebarTab('autotune', false);

    if (status.active) {
        if (status.sessionId && previousStatus?.sessionId !== status.sessionId) {
            appendConsole(`[Auto Tune] ${formatAutoTuneTimeline(status.startedAt, status.runs, status.durationSeconds)}.`);
        }
        if (status.mode === 'device') completeDeviceAutoTuneStatusCheck(connectedDeviceTarget, true);
        if (!wasManaged) autoTuneSession = { localManaged: true };
        if (!isPipelineRunning) lockGlobalUiForPipeline(false);
        const statusEl = document.getElementById('auto-tune-status');
        const temps = Object.entries(status.temperatures || {}).map(([sensor, value]) => `${sensor} ${formatTuneValue(value, 1, '°C')}`).join(' · ');
        const progress = status.status === 'cooldown' ? status.message : `run ${status.run}/${status.runs}`;
        const timeline = formatAutoTuneTimeline(status.startedAt, status.runs, status.durationSeconds);
        if (statusEl) statusEl.innerText = `Android ${status.mode} · ${progress} · PL1 ${formatPowerWatts(status.currentPl1)} W · ${timeline}${temps ? ` · ${temps}` : ''}`;
        if (localAutoTuneStatusPollTimer === null) localAutoTuneStatusPollTimer = setInterval(requestLocalAutoTuneStatus, 3000);
        return true;
    }

    if (localAutoTuneStatusPollTimer !== null) clearInterval(localAutoTuneStatusPollTimer);
    localAutoTuneStatusPollTimer = null;
    const finished = ['completed', 'stopped', 'failed', 'restore_failed', 'interrupted'].includes(status.status);
    const timelineEndLabel = status.status === 'interrupted' ? 'interrupted'
        : status.status === 'failed' || status.status === 'restore_failed' ? 'ended' : 'finished';
    if (wasManaged) {
        autoTuneSession = null;
        if (isPipelineRunning) restoreAllUiToIdle();
    }
    const runs = Array.isArray(status.completed) ? status.completed.map((run) => ({ ...run, finalPl1: run.endPl1 })) : [];
    const finishedAt = finished ? (status.updatedAt ? Date.parse(status.updatedAt) : Date.now()) : null;
    const finalTimeline = finishedAt
        ? formatAutoTuneTimeline(status.startedAt, status.runs, status.durationSeconds, finishedAt, timelineEndLabel)
        : '';
    const finalState = status.status === 'interrupted' ? 'NOT RUNNING · INTERRUPTED'
        : status.status === 'failed' || status.status === 'restore_failed' ? 'NOT RUNNING · FAILED'
        : status.status === 'stopped' ? 'STOPPED' : status.status === 'completed' ? 'COMPLETE' : status.status;
    const finalMessage = `Auto Tune ${finalState} · ${runs.length}/${status.runs || 0} runs · ${finalTimeline}${status.currentPl1 ? ` · PL1 ${formatPowerWatts(status.currentPl1)} W` : ''}${status.message ? ` · ${status.message}` : ''}`;
    if (finished && status.sessionId && (previousStatus?.active || previousStatus?.sessionId !== status.sessionId)) appendConsole(finalMessage);
    if (status.status && status.status !== 'idle' && runs.length) {
        const session = {
            runs: status.runs, completed: runs, startingPl1: status.startingPl1,
            restorePl1Watts: status.restorePl1, workloads: status.workloads || [],
            duration: status.durationSeconds, startedAt: status.startedAt ? Date.parse(status.startedAt) : Date.now(),
            finishedAt,
            timelineEndLabel,
            thresholds: status.thresholds || {}, socWindowSeconds: status.socWindowSeconds,
            fanText: status.fanText || 'Automatic'
        };
        const summary = renderAutoTuneSession(session, true);
        autoTuneResult = {
            schemaVersion: 1, profileName: `local-auto-tune-${new Date().toISOString().replace(/[:.]/g, '-')}`,
            source: 'tpts-auto-tune', fanControl: status.fanText, workloads: status.workloads || [], runs, runsRequested: status.runs,
            runsCompleted: summary.finishedRuns, settled: summary.settled,
            power: { startingPl1Watts: status.startingPl1, recommendedPl1Watts: summary.recommendedPl1, finalPl1Watts: runs.at(-1)?.finalPl1 ?? null, pl2Watts: status.pl2 }
        };
    }
    const statusEl = document.getElementById('auto-tune-status');
    if (statusEl && status.status && status.status !== 'idle') statusEl.innerText = finalMessage;
    if (status.mode === 'device') completeDeviceAutoTuneStatusCheck(connectedDeviceTarget, false);
    return true;
}

function startAutoTuneDryRun(options = {}) {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (localAutoTuneStatus?.active && ['local', 'device'].includes(localAutoTuneStatus.mode)) {
        sendBackendCommand(localAutoTuneStatus.mode === 'device'
            ? ['STOP_DEVICE_AUTOTUNE', connectedDeviceTarget]
            : ['STOP_LOCAL_AUTOTUNE']);
        setAutoTuneStatus('Stopping Auto Tune; restoring PL1...');
        return;
    }
    if (isPipelineRunning) {
        if (autoTuneSession) return startThermalPipeline();
        return;
    }
    // This page drives the plan, and Android suspends it while a workload is in front.
    if (isLocalTarget(connectedDeviceTarget)) return alert('Auto Tune runs from TPTS on a computer. Connect to this device from a PC.');
    const thresholds = getThermalTuneThresholds();
    if (Object.values(thresholds).some((value) => !Number.isFinite(value) || value < 1 || value > 120)) return alert('Check the SoC, TSR0, and TSR1 limits.');
    const pl1Input = document.getElementById('tune-pl1');
    const pl2Input = document.getElementById('tune-pl2');
    const startPl1 = getAutoTuneStartingPl1();
    const pl2 = Number(pl2Input?.value);
    if (![startPl1, pl2].every((value) => Number.isFinite(value) && value > 0)) return alert('Set PL1 and PL2 first.');
    if (![tuningDefaults.pl1, tuningDefaults.pl2].every((value) => Number.isFinite(value) && value > 0) || !tuningDefaultRegisters.msr610) return alert('Power defaults not ready. Wait for device sync.');
    if (isGeekbenchMode()) return alert('Auto Tune is unavailable in Geekbench mode.');
    const workloads = getSelectedWorkloads();
    if (!workloads.length) return alert('Select a workload.');
    const fishCount = Number(document.getElementById('aquarium-fish-count')?.value || 30000);
    if (workloads.includes('aquarium') && (!Number.isInteger(fishCount) || fishCount < 1 || fishCount > 30000)) return alert('Fish count must be 1–30,000.');
    if (!options.confirmed && !confirm(`Run Auto Tune from this computer? About ${formatAutoTuneDuration(estimateAutoTuneSeconds(false))}. Keep TPTS open and the computer awake.`)) return;
    if (!options.stayAwakeConfirmed) {
        const target = connectedDeviceTarget;
        requestDeviceStayAwake(target, (ready) => {
            if (!ready) return setAutoTuneStatus('Stay-awake was not confirmed. Auto Tune not started.');
            startAutoTuneDryRun({ confirmed: true, stayAwakeConfirmed: true });
        });
        return;
    }
    autoTuneSession = {
        stage: 'preparing', thresholds, workloads, fishCount, pl2, startPl1,
        pl1Min: tuningDefaults.pl1, defaultPl2: tuningDefaults.pl2, pl1Max: null,
        rerunBaseline: Boolean(document.getElementById('auto-tune-rerun-baseline')?.checked),
        // undefined until the device answers; null means the baseline must be measured.
        baseline: undefined, compare: null, phases: [], phaseIndex: -1,
        restorePl1Watts: Number(pl1Input.value), restorePl1Input: pl1Input.value,
        restorePl1UserEdited: pl1Input.dataset.userEdited === '1', restorePl2Input: pl2Input.value,
        socWindowSeconds: getThermalTuneSocWindowSeconds(), fanText: describeFanSetting().text,
        startedAt: Date.now(), timer: null, reportSamples: []
    };
    autoTuneResult = null;
    autoTuneReport = null;
    const reportButton = document.getElementById('auto-tune-report');
    if (reportButton) reportButton.hidden = true;
    const resultEl = document.getElementById('auto-tune-result');
    if (resultEl) resultEl.hidden = true;
    setAutoTuneActionsVisible(false);
    beginPipelineUi();
    autoTuneSession.timer = setInterval(tickAutoTuneFlow, 1000);
    continueAutoTuneSetup();
}

function finishLegacyAutoTuneDryRun() {
    if (!autoTuneDryRun || autoTuneResult || telemetryLog.length === 0) return;
    const session = autoTuneDryRun;
    if (thermalTuneTriggered) {
        const statusEl = document.getElementById('auto-tune-status');
        if (statusEl) statusEl.innerText += ' Download the generated reference JSON for review.';
        autoTuneDryRun = null;
        return;
    }
    thermalTuneSamples = [];
    thermalTuneTriggered = false;
    const resultEl = document.getElementById('auto-tune-result');
    const summaryEl = document.getElementById('auto-tune-summary');
    const stateEl = document.getElementById('auto-tune-result-state');
    if (resultEl) resultEl.hidden = true;
    if (summaryEl) summaryEl.textContent = '';
    if (stateEl) stateEl.textContent = 'Running';
    const samples = telemetryLog.filter((sample) => sample.t >= session.startedAt - 2000 && Number.isFinite(sample.temp));
    if (samples.length < 3) {
        const statusEl = document.getElementById('auto-tune-status');
        if (statusEl) statusEl.innerText = 'Dry run ended without enough telemetry samples.';
        autoTuneDryRun = null;
        return;
    }
    const peakTempC = Math.max(...samples.map((sample) => sample.temp));
    const averageTempC = average(samples.map((sample) => sample.temp));
    const averagePowerW = average(samples.map((sample) => sample.pkg));
    const averageCpuFreqGhz = average(samples.map((sample) => sample.cpuFreqGhz));
    const throttleSeconds = samples.filter((sample) => sample.tcc || sample.prochot).length;
    const unsafe = peakTempC >= session.hardLimitC || throttleSeconds > 0;
    const currentPl1 = Number(document.getElementById('tune-pl1')?.value);
    const currentPl2 = Number(document.getElementById('tune-pl2')?.value);
    const currentPl4 = Number(document.getElementById('tune-pl4')?.value);
    const adjustment = unsafe ? -1 : peakTempC > session.targetTempC ? -0.5 : peakTempC < session.targetTempC - 4 ? 0.5 : 0;
    const recommendation = Number.isFinite(currentPl1) ? Math.max(powerLimitStep(), Math.round((currentPl1 + adjustment) / powerLimitStep()) * powerLimitStep()) : null;
    autoTuneResult = { schemaVersion: 1, profileName: `dry-run-${session.objective}-${new Date().toISOString().slice(0, 10)}`, source: 'tpts-auto-tune-dry-run', objective: session.objective, safety: { targetTempC: session.targetTempC, hardLimitC: session.hardLimitC, abortOnTcc: true, abortOnProchot: true }, controls: { pl1Watts: recommendation, pl2Watts: Number.isFinite(currentPl2) ? currentPl2 : null, pl4Watts: Number.isFinite(currentPl4) ? currentPl4 : null, fanMode: document.getElementById('tune-fan-mode')?.value || 'auto' }, measured: { samples: samples.length, durationSec: session.duration, averageTempC, peakTempC, averagePackagePowerW: averagePowerW, averageCpuFreqGhz, throttleSeconds }, recommendation: unsafe ? 'Reduce PL1 before the next test; do not apply this result automatically.' : adjustment > 0 ? 'Thermal headroom remains. Test a small PL1 increase next.' : adjustment < 0 ? 'Target temperature was exceeded. Test a small PL1 reduction next.' : 'Current PL1 is within the target temperature band.' };
    const resultPanel = document.getElementById('auto-tune-result');
    const summaryText = document.getElementById('auto-tune-summary');
    const resultState = document.getElementById('auto-tune-result-state');
    if (resultPanel) resultPanel.hidden = false;
    if (resultState) resultState.innerText = unsafe ? 'Safety review required' : 'Recommendation ready';
    if (summaryText) summaryText.innerText = `Peak temperature: ${formatTuneValue(peakTempC, 1, ' °C')}\nAverage temperature: ${formatTuneValue(averageTempC, 1, ' °C')}\nAverage package power: ${formatTuneValue(averagePowerW, 2, ' W')}\nAverage CPU frequency: ${formatTuneValue(averageCpuFreqGhz, 2, ' GHz')}\nThrottle samples: ${throttleSeconds}\nRecommended PL1 next test: ${formatTuneValue(recommendation, 3, ' W')}\n${autoTuneResult.recommendation}`;
    const statusEl = document.getElementById('auto-tune-status');
    if (statusEl) statusEl.innerText = unsafe ? 'Dry run completed. Safety event detected; no settings were changed.' : 'Dry run completed. Export the suggestion or test the recommended PL1 manually.';
    appendConsole(`[Auto Tune] Dry run complete: peak=${formatTuneValue(peakTempC, 1, 'C')}, throttle samples=${throttleSeconds}, recommended PL1=${formatTuneValue(recommendation, 3, 'W')}.`);
    autoTuneDryRun = null;
}

// Records the Auto Tune step whose pipeline just ended. Returns true while the plan continues, so the pipeline lock must stay.
function finishAutoTuneDryRun() {
    const session = autoTuneSession;
    if (!session || session.localManaged) return false;
    const phase = session.phases[session.phaseIndex];
    if (!phase || phase.kind === 'cooldown') return true;
    const label = AUTO_TUNE_STEP_LABELS[phase.kind];
    phase.finishedAt = Date.now();
    if (phase.kind === 'baseline' || phase.kind === 'compare') {
        finishGeekbenchRun();
        phase.scores = readAutoTuneGeekbenchScores(phase.geekbenchRun);
        if (!phase.scores) return failAutoTuneFlow(`${label} returned no Single-Core and Multi-Core scores.`);
        const scores = { ...phase.scores, gpuApi: AUTO_TUNE_PLAN.geekbench.gpu, pl1Watts: phase.pl1Watts };
        if (phase.kind === 'baseline') {
            session.baseline = { ...scores, pl2Watts: session.defaultPl2, recordedAt: new Date(phase.finishedAt).toISOString() };
            saveAutoTuneBaseline(session.baseline);
        } else {
            session.compare = scores;
        }
    } else {
        const run = autoTuneDryRun;
        autoTuneDryRun = null;
        phase.result = summarizeAutoTuneWorkload(run, thermalTunePeaks, phase.finishedAt);
        if (phase.result.elapsedSeconds < AUTO_TUNE_PLAN.workloadSeconds - 10) {
            phase.result.aborted = true;
            return failAutoTuneFlow(`${label} ended after ${phase.result.elapsedSeconds}s instead of ${AUTO_TUNE_PLAN.workloadSeconds}s.`);
        }
        if (phase.kind === 'search') session.pl1Max = phase.result.pl1Max;
    }
    if (session.phaseIndex + 1 < session.phases.length) {
        startNextAutoTunePhase();
        return true;
    }
    endAutoTuneFlow(session);
    return false;
}

function exportAutoTuneProfile() {
    if (!autoTuneResult) {
        const statusEl = document.getElementById('auto-tune-status');
        if (statusEl) statusEl.innerText = 'No Auto Tune result yet.';
        return alert('No Auto Tune result yet.');
    }
    const blob = new Blob([JSON.stringify(autoTuneResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${autoTuneResult.profileName}.json`;
    link.click();
    URL.revokeObjectURL(url);
}

function printAutoTuneReport() {
    if (!autoTuneReport) return alert('No Auto Tune report is available.');
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) return alert('The report window was blocked. Allow pop-ups for TPTS and try again.');
    reportWindow.document.open();
    reportWindow.document.write(buildAutoTuneReportHtml(autoTuneReport));
    reportWindow.document.close();
    reportWindow.focus();
    reportWindow.print();
}

function buildThermalTuneDeviceConfig(reference) {
    const config = JSON.parse(JSON.stringify(reference));
    const metadata = config.tptsThermalTuneReference || {};
    const overlay = metadata.fanCoolingOverlay || {};
    delete config.schemaVersion;
    delete config.profileName;
    delete config.source;
    delete config.tptsThermalTuneReference;
    if (!Array.isArray(config.Sensors)) config.Sensors = [];
    const overlaySensors = Array.isArray(overlay.Sensors) ? overlay.Sensors : [];
    const overlayNames = new Set(overlaySensors.map((sensor) => sensor.Name));
    config.Sensors = config.Sensors.filter((sensor) => !overlayNames.has(sensor?.Name)).concat(overlaySensors);
    if (!Array.isArray(config.CoolingDevices)) config.CoolingDevices = [];
    (Array.isArray(overlay.CoolingDevices) ? overlay.CoolingDevices : []).forEach((device) => {
        if (!config.CoolingDevices.some((existing) => existing?.Name === device?.Name)) config.CoolingDevices.push(device);
    });
    return config;
}

function applyAutoTuneReference() {
    if (!autoTuneResult) {
        return alert('Complete Auto Tune first.');
    }
    if (!isDeviceConnected) return alert('Connect a device first.');
    const confirmed = confirm('Apply tuned Thermal HAL JSON? This changes device policy and restarts the Thermal HAL. The original backup is kept.');
    if (!confirmed) return;
    const editor = document.getElementById('thermal-json-editor');
    const pathEl = document.getElementById('thermal-json-path');
    if (!editor) return;
    if (!pathEl?.value || pathEl.value === 'Not loaded') return alert('Device JSON path not loaded.');
    editor.value = JSON.stringify(buildThermalTuneDeviceConfig(autoTuneResult), null, 2);
    thermalJsonPreviewOnly = false;
    showThermalJsonWorkspace();
    setThermalJsonStatus('Applying generated Thermal Tune JSON after confirmation...', false);
    applyThermalJsonConfig();
}

function startLiveTelemetry() {
    if (!isDeviceConnected) return alert('Connect a device first.');
    if (isPipelineRunning) return; 

    const consoleBox = document.getElementById('console');
    const monitorBtn = document.querySelector('.btn-secondary'); 
    if (!monitorBtn) return;

    if (chartingActive || chartingStartPending) {
        // Stop only charting and the device log; the cards keep updating from the live sampler.
        chartingActive = false;
        chartingStartPending = false;
        sendAdb(['MONITOR_LOG_STOP', normalizeTarget(document.getElementById('ip')?.value || '')]);
        stopMonitoringElapsedCounter();
        renderMonitorButton(false);
        consoleBox.innerHTML += `[Monitor] ⏹ Monitoring stopped.\n`;
        trimConsoleLog(consoleBox);
        consoleBox.scrollTop = consoleBox.scrollHeight;
    } else {
        // Start drawing curves from a clean slate.
        chartingStartPending = true;
        if (pendingChartTimer !== null) {
            clearTimeout(pendingChartTimer);
            pendingChartTimer = null;
        }
        pendingChartTemperature = null;
        pendingStructuredTemperature = null;
        awaitingStructuredSampleEnd = false;
        clearTemperatureHistories();
        powerHistory.length = 0;
        pl1PowerHistory.length = 0;
        pl2PowerHistory.length = 0;
        iaPowerHistory.length = 0;
        gtPowerHistory.length = 0;
        restPowerHistory.length = 0;
        powerFilterWindow.length = 0;
        filterWindow.length = 0;
        telemetryLog.length = 0;
        drawChartGrid();
        drawPowerChartGrid();
        startMonitoringElapsedCounter();
        if (monitorTimer === null) startLiveTelemetryLoop();
        sendAdb(['MONITOR_LOG_START', normalizeTarget(document.getElementById('ip')?.value || '')]);
        renderMonitorButton(true);
        consoleBox.innerHTML += `\n[Monitor] ▶️ Starting live chart rendering...\n`;
        trimConsoleLog(consoleBox);
        consoleBox.scrollTop = consoleBox.scrollHeight;
    }
}

function stopLiveTelemetryLoop() {
    if (monitorTimer === null) return;
    monitorTimer = null;
    sendAdb(['STOP_LIVE_MONITOR']);
}

// Streams from the device-resident 1 s sampler (the only telemetry source).
function startLiveTelemetryLoop(resetHistory = false) {
    // The backend replaces any running sampler, so no separate stop is sent here.
    monitorTimer = null; 
    namedRaplActive = false;
    latestRaplSamples = {};
    awaitingRaplSampleEnd = false;
    
    if (resetHistory) {
        clearTemperatureHistories();
        powerHistory.length = 0;
        pl1PowerHistory.length = 0;
        pl2PowerHistory.length = 0;
        iaPowerHistory.length = 0;
        gtPowerHistory.length = 0;
        restPowerHistory.length = 0;
        powerFilterWindow.length = 0;
        filterWindow.length = 0;
        telemetryLog.length = 0;
    }
    lastUncoreEnergyUj = null;
    lastUncoreSampleMs = 0;
    telemetryHistoryReadyAt = Date.now();
    drawChartGrid(); 
    drawPowerChartGrid();

    const ipEl = document.getElementById('ip');
    const target = normalizeTarget(ipEl ? ipEl.value : '');
    if (!target) return;

    const fanCommand = "su 0 sh -c 'ectool pwmgetnumfans 2>/dev/null; ectool pwmgetfanrpm 2>/dev/null'";
    if (isLocalTarget(target)) {
        sendAdb(['shell', fanCommand]);
    } else {
        sendAdb(['-s', target, 'shell', fanCommand]);
    }

    monitorTimer = 'device-stream';
    sendAdb(['START_LIVE_MONITOR', target]);
}

// =========================================================
// CHART DIAGRAM ENGINE (REAL-TIME OSCILLOSCOPE)
// =========================================================
let canvas, ctx; const maxDataPoints = Math.round(HISTORY_SECONDS / SAMPLE_INTERVAL_SECONDS); const tempHistory = [];   
const TEMP_CHART_COLOR = '#ff9d6c';
const paddingLeft = 50; 
const paddingRight = 50; 
const paddingTop = 20; const paddingBottom = 30;
const chartGridColor = '#2b3147';
const chartBorderColor = '#555555';
const chartLabelColor = '#c3c8d8';
const chartLabelFont = '10px Consolas';
let chartWidth = 0; let chartHeight = 0;
let canvasDisplayWidth = 0; let canvasDisplayHeight = 0;
let hoveredIndex = -1;
let chartRedrawFrame = null;

function scheduleChartRedraw() {
    if (chartRedrawFrame !== null) return;
    chartRedrawFrame = requestAnimationFrame(() => {
        chartRedrawFrame = null;
        redrawChart();
    });
}

function resizeChartCanvas() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);

    canvasDisplayWidth = Math.max(1, Math.round(rect.width || canvas.clientWidth || canvas.width));
    canvasDisplayHeight = Math.max(1, Math.round(rect.height || canvas.clientHeight || canvas.height));

    canvas.width = Math.round(canvasDisplayWidth * dpr);
    canvas.height = Math.round(canvasDisplayHeight * dpr);

    ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    chartWidth = canvasDisplayWidth - paddingLeft - paddingRight;
    chartHeight = canvasDisplayHeight - paddingTop - paddingBottom;
}

function initChart() {
    canvas = document.getElementById('trendChart'); if (!canvas) return;
    resizeChartCanvas();
    drawChartGrid();

    window.addEventListener('resize', () => {
        resizeChartCanvas();
        redrawChart();
    });
    
    canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        if (mouseX < paddingLeft || mouseX > canvasDisplayWidth - paddingRight) {
            hoveredIndex = -1;
            redrawChart();
            return;
        }
        const relX = mouseX - paddingLeft;
        const stepX = chartWidth / (maxDataPoints - 1);
        hoveredIndex = Math.max(0, Math.min(maxDataPoints - 1, Math.round(relX / stepX)));
        redrawChart();
    });
    
    canvas.addEventListener('mouseleave', () => {
        hoveredIndex = -1;
        redrawChart();
    });
}

function drawChartGrid() {
    if (!ctx || !canvas) return; 
    ctx.clearRect(0, 0, canvasDisplayWidth, canvasDisplayHeight); 
    
    ctx.strokeStyle = chartGridColor; 
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
        const tempVal = i * 20; 
        const y = paddingTop + chartHeight - (tempVal * (chartHeight / 100));
        ctx.beginPath(); ctx.moveTo(paddingLeft, y); ctx.lineTo(canvasDisplayWidth - paddingRight, y); ctx.stroke();
        
        ctx.fillStyle = chartLabelColor; 
        ctx.font = chartLabelFont; 
        ctx.textAlign = 'right'; 
        ctx.fillText(`${tempVal}°C`, paddingLeft - 10, y + 4);
    }
    
    ctx.textAlign = 'center';
    for (let s = 0; s <= 6; s++) {
        const secAgo = (6 - s) * 10; 
        const x = paddingLeft + (s * (chartWidth / 6));
        ctx.beginPath(); ctx.moveTo(x, paddingTop); ctx.lineTo(x, canvasDisplayHeight - paddingBottom); ctx.stroke();
        
        if (secAgo === 0) {
            ctx.fillStyle = TEMP_CHART_COLOR; 
            ctx.font = chartLabelFont;
            ctx.fillText("Now", x, canvasDisplayHeight - paddingBottom + 18);
        } else {
            ctx.fillStyle = chartLabelColor; 
            ctx.font = chartLabelFont;
            ctx.fillText(`${secAgo}s ago`, x, canvasDisplayHeight - paddingBottom + 18);
        }
    }
    
    ctx.strokeStyle = chartBorderColor; 
    ctx.strokeRect(paddingLeft, paddingTop, chartWidth, chartHeight);
}

function redrawChart() {
    if (!ctx) return;
    drawChartGrid();
    const series = [];
    if (isMetricEnabled('soc-temp')) series.push({ label: 'SoC', color: TEMP_CHART_COLOR, values: tempHistory });
    thermalZoneMetricKeys.forEach((zone) => {
        if (isMetricEnabled(zone.metricKey)) series.push({ label: zone.label, color: zone.color, values: zone.history });
    });
    if (!series.some((item) => item.values.length >= 2)) return;

    const stepX = chartWidth / (maxDataPoints - 1);
    series.forEach(({ color, values }) => {
        if (values.length < 2) return;
        ctx.beginPath();
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        let penDown = false;
        values.forEach((temperature, index) => {
            if (temperature == null) {
                penDown = false;
                return;
            }
            const x = paddingLeft + (maxDataPoints - values.length + index) * stepX;
            const y = paddingTop + chartHeight - temperature * (chartHeight / 100);
            if (!penDown) {
                ctx.moveTo(x, y);
                penDown = true;
            } else {
                ctx.lineTo(x, y);
            }
        });
        ctx.stroke();
    });

    if (hoveredIndex >= 0) {
        const hoverSeries = series.map((item) => {
            const valueIndex = hoveredIndex - (maxDataPoints - item.values.length);
            const value = valueIndex >= 0 && valueIndex < item.values.length ? item.values[valueIndex] : null;
            return { ...item, value };
        }).filter((item) => item.value != null);
        if (!hoverSeries.length) return;
        const hoveredX = paddingLeft + hoveredIndex * stepX;

        ctx.strokeStyle = '#ffaa00';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(hoveredX, paddingTop);
        ctx.lineTo(hoveredX, canvasDisplayHeight - paddingBottom);
        ctx.stroke();
        ctx.setLineDash([]);

        hoverSeries.forEach((item) => {
            const hoveredY = paddingTop + chartHeight - item.value * (chartHeight / 100);
            ctx.beginPath();
            ctx.arc(hoveredX, hoveredY, 5, 0, 2 * Math.PI);
            ctx.fillStyle = item.color;
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
        });

        const tooltipLines = hoverSeries.map((item) => ({ text: `${item.label} ${Number(item.value).toFixed(1)}°C`, color: item.color }));
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        const textWidth = Math.max(...tooltipLines.map((line) => ctx.measureText(line.text).width), 0);
        const tooltipX = hoveredX;
        const tooltipY = paddingTop + 16;
        const boxPadding = 6;
        const boxHeight = tooltipLines.length * 14 + boxPadding * 2;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.fillRect(tooltipX - textWidth / 2 - boxPadding, tooltipY - 12 - boxPadding, textWidth + boxPadding * 2, boxHeight);
        ctx.strokeStyle = '#ffaa00';
        ctx.lineWidth = 1;
        ctx.strokeRect(tooltipX - textWidth / 2 - boxPadding, tooltipY - 12 - boxPadding, textWidth + boxPadding * 2, boxHeight);

        tooltipLines.forEach((line, index) => {
            ctx.fillStyle = line.color;
            ctx.fillText(line.text, tooltipX, tooltipY + index * 14);
        });
    }
}

function updateChart(newTemp) {
    if (!ctx || !chartingActive) return;

    filterWindow.push(newTemp);

    if (filterWindow.length > WINDOW_SIZE) filterWindow.shift();

    const sum = filterWindow.reduce((a, b) => a + b, 0);
    const smoothedTemp = Math.round((sum / filterWindow.length) * 10) / 10;

    tempHistory.push(smoothedTemp);
    if (tempHistory.length > maxDataPoints) tempHistory.shift();
    thermalZoneMetricKeys.forEach((zone) => {
        zone.history.push(zone.latestTemperature ?? null);
        if (zone.history.length > maxDataPoints) zone.history.shift();
    });

    scheduleChartRedraw();
}

function scheduleChartUpdate(temperature) {
    pendingChartTemperature = temperature;
    if (pendingChartTimer !== null) return;
    pendingChartTimer = setTimeout(() => {
        pendingChartTimer = null;
        if (pendingChartTemperature === null) return;
        const nextTemperature = pendingChartTemperature;
        pendingChartTemperature = null;
        updateChart(nextTemperature);
    }, 100);
}

function recordTelemetrySample() {
    if (!chartingActive) return;
    telemetryLog.push({
        t: Date.now(),
        temp: latestSocTemp,
        cpuFreqGhz: latestCpuFreqGhz,
        pkg: latestPackagePower,
        ia: latestIaPower,
        gt: latestGtPower,
        rest: latestRestPower,
        limitReasons: latestLimitReasons,
        rapl: { ...latestRaplSamples },
        tcc: latestTcc,
        prochot: latestProchot,
        fans: detectedFanRpms.slice(),
        fanHalDuty: halFanDevices.map((device) => halFanDutyPercent(device)),
        thermalZones: Object.fromEntries([...thermalZoneMetricKeys.values()].map((zone) => [zone.metricKey, zone.latestTemperature]))
    });
    if (telemetryLog.length > MAX_TELEMETRY_LOG_ROWS) telemetryLog.shift();
    if (autoTuneSession && !autoTuneSession.localManaged && Array.isArray(autoTuneSession.reportSamples)) {
        const zoneTemperatures = {};
        thermalZoneMetricKeys.forEach((zone) => {
            const name = zone.label.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (name === 'tsr0' || name === 'tsr1') zoneTemperatures[name] = zone.latestTemperature ?? null;
        });
        autoTuneSession.reportSamples.push({
            t: Date.now(), temp: latestSocTemp, tsr0: zoneTemperatures.tsr0 ?? null, tsr1: zoneTemperatures.tsr1 ?? null,
            pkg: latestPackagePower, pl1: latestPl1, cpuFreqGhz: latestCpuFreqGhz,
            fans: detectedFanRpms.slice(), tcc: latestTcc, prochot: latestProchot, powerLimit: latestPowerLimit
        });
    }
}

function updateThermalZoneChart(metricKey, temperature) {
    const zone = [...thermalZoneMetricKeys.values()].find((item) => item.metricKey === metricKey);
    if (!zone) return;
    zone.latestTemperature = Math.round(temperature * 10) / 10;
}

function clearTemperatureHistories() {
    tempHistory.length = 0;
    thermalZoneMetricKeys.forEach((zone) => {
        zone.history.length = 0;
        zone.latestTemperature = null;
    });
}

let powerCanvas, powerCtx;
const powerHistory = [];
const pl1PowerHistory = [];
const pl2PowerHistory = [];
const iaPowerHistory = [];
const gtPowerHistory = [];
const restPowerHistory = [];
const PKG_POWER_COLOR = '#e8ecf5';
const IA_POWER_COLOR = '#ec4899';
const GT_POWER_COLOR = '#3ddc97';
const REST_POWER_COLOR = '#60a5fa';
const PL1_POWER_COLOR = '#facc15';
const PL2_POWER_COLOR = '#fb923c';
let powerDisplayWidth = 0;
let powerDisplayHeight = 0;
let powerHoveredIndex = -1;
let powerChartRedrawFrame = null;

function schedulePowerChartRedraw() {
    if (powerChartRedrawFrame !== null) return;
    powerChartRedrawFrame = requestAnimationFrame(() => {
        powerChartRedrawFrame = null;
        redrawPowerChart();
    });
}

function resizePowerChartCanvas() {
    if (!powerCanvas) return;
    const rect = powerCanvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    powerDisplayWidth = Math.max(1, Math.round(rect.width || powerCanvas.clientWidth));
    powerDisplayHeight = Math.max(1, Math.round(rect.height || powerCanvas.clientHeight));
    powerCanvas.width = Math.round(powerDisplayWidth * dpr);
    powerCanvas.height = Math.round(powerDisplayHeight * dpr);
    powerCtx = powerCanvas.getContext('2d');
    powerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawPowerChartGrid() {
    if (!powerCtx || !powerCanvas) return;
    const left = paddingLeft;
    const right = paddingRight;
    const top = paddingTop;
    const bottom = paddingBottom;
    const width = powerDisplayWidth - left - right;
    const height = powerDisplayHeight - top - bottom;
    const visibleValues = [
        ...(isMetricEnabled('package-power') ? powerHistory : []),
        ...(isMetricEnabled('pl1-power') ? pl1PowerHistory : []),
        ...(isMetricEnabled('pl2-power') ? pl2PowerHistory : []),
        ...(isMetricEnabled('ia-power') ? iaPowerHistory : []),
        ...(isMetricEnabled('gt-power') ? gtPowerHistory : []),
        ...(isMetricEnabled('rest-power') ? restPowerHistory : [])
    ].filter((value) => value != null);
    const maxPower = Math.max(5, Math.ceil(Math.max(...visibleValues, 0) / 5) * 5);
    powerCtx.clearRect(0, 0, powerDisplayWidth, powerDisplayHeight);
    powerCtx.strokeStyle = chartGridColor;
    powerCtx.fillStyle = chartLabelColor;
    powerCtx.font = chartLabelFont;
    powerCtx.lineWidth = 1;
    for (let row = 0; row <= 5; row++) {
        const y = top + height * row / 5;
        powerCtx.beginPath(); powerCtx.moveTo(left, y); powerCtx.lineTo(powerDisplayWidth - right, y); powerCtx.stroke();
        powerCtx.textAlign = 'right';
        powerCtx.fillText((maxPower * (5 - row) / 5).toFixed(1), left - 10, y + 4);
    }
    for (let column = 0; column <= 6; column++) {
        const x = left + width * column / 6;
        powerCtx.beginPath(); powerCtx.moveTo(x, top); powerCtx.lineTo(x, powerDisplayHeight - bottom); powerCtx.stroke();
        const secAgo = Math.round(HISTORY_SECONDS - HISTORY_SECONDS * column / 6);
        powerCtx.textAlign = 'center';
        powerCtx.fillStyle = secAgo === 0 ? TEMP_CHART_COLOR : chartLabelColor;
        powerCtx.fillText(secAgo === 0 ? 'Now' : `${secAgo}s ago`, x, powerDisplayHeight - bottom + 18);
    }
    powerCtx.strokeStyle = chartBorderColor;
    powerCtx.strokeRect(left, top, width, height);
}

function redrawPowerChart() {
    if (!powerCtx) return;
    drawPowerChartGrid();
    if (powerHistory.length < 2) return;
    const left = paddingLeft;
    const right = paddingRight;
    const top = paddingTop;
    const bottom = paddingBottom;
    const width = powerDisplayWidth - left - right;
    const height = powerDisplayHeight - top - bottom;
    const visibleValues = [
        ...(isMetricEnabled('package-power') ? powerHistory : []),
        ...(isMetricEnabled('pl1-power') ? pl1PowerHistory : []),
        ...(isMetricEnabled('pl2-power') ? pl2PowerHistory : []),
        ...(isMetricEnabled('ia-power') ? iaPowerHistory : []),
        ...(isMetricEnabled('gt-power') ? gtPowerHistory : []),
        ...(isMetricEnabled('rest-power') ? restPowerHistory : [])
    ].filter((value) => value != null);
    const maxPower = Math.max(5, Math.ceil(Math.max(...visibleValues, 0) / 5) * 5);
    const step = width / (maxDataPoints - 1);
    const drawSeries = (series, color, dashed) => {
        powerCtx.save();
        powerCtx.beginPath();
        powerCtx.strokeStyle = color;
        powerCtx.lineWidth = 2;
        if (dashed) powerCtx.setLineDash([6, 4]);
        let penDown = false;
        for (let index = 0; index < series.length; index++) {
            const value = series[index];
            if (value == null) { penDown = false; continue; }
            const x = left + (maxDataPoints - series.length + index) * step;
            const y = top + height - value / maxPower * height;
            if (!penDown) { powerCtx.moveTo(x, y); penDown = true; } else { powerCtx.lineTo(x, y); }
        }
        powerCtx.stroke();
        powerCtx.restore();
    };
    if (isMetricEnabled('package-power')) drawSeries(powerHistory, PKG_POWER_COLOR, false);
    if (isMetricEnabled('pl1-power')) drawSeries(pl1PowerHistory, PL1_POWER_COLOR, true);
    if (isMetricEnabled('pl2-power')) drawSeries(pl2PowerHistory, PL2_POWER_COLOR, true);
    if (isMetricEnabled('ia-power')) drawSeries(iaPowerHistory, IA_POWER_COLOR, true);
    if (isMetricEnabled('gt-power')) drawSeries(gtPowerHistory, GT_POWER_COLOR, true);
    if (isMetricEnabled('rest-power')) drawSeries(restPowerHistory, REST_POWER_COLOR, true);

    const powerSeries = [
        { key: 'package-power', label: 'Package', color: PKG_POWER_COLOR, values: powerHistory },
        { key: 'pl1-power', label: 'PL1', color: PL1_POWER_COLOR, values: pl1PowerHistory },
        { key: 'pl2-power', label: 'PL2', color: PL2_POWER_COLOR, values: pl2PowerHistory },
        { key: 'ia-power', label: 'IA', color: IA_POWER_COLOR, values: iaPowerHistory },
        { key: 'gt-power', label: 'GT', color: GT_POWER_COLOR, values: gtPowerHistory },
        { key: 'rest-power', label: 'Rest', color: REST_POWER_COLOR, values: restPowerHistory }
    ].filter((series) => isMetricEnabled(series.key) && series.values.length > 0);
    const latestSeries = powerSeries.filter((series) => series.values.at(-1) != null);
    latestSeries.forEach((series) => {
        const latestIndex = series.values.length - 1;
        const latestX = left + (maxDataPoints - series.values.length + latestIndex) * step;
        const latestY = top + height - series.values[latestIndex] / maxPower * height;
        powerCtx.beginPath(); powerCtx.arc(latestX, latestY, 4, 0, 2 * Math.PI); powerCtx.fillStyle = series.color; powerCtx.fill();
    });

    if (powerHoveredIndex >= 0 && powerHoveredIndex < powerHistory.length) {
        const hoverSeries = powerSeries.filter((series) => powerHoveredIndex < series.values.length && series.values[powerHoveredIndex] != null);
        if (!hoverSeries.length) return;
        const hx = left + (maxDataPoints - powerHistory.length + powerHoveredIndex) * step;
        powerCtx.strokeStyle = '#ffaa00'; powerCtx.lineWidth = 2; powerCtx.setLineDash([4, 4]);
        powerCtx.beginPath(); powerCtx.moveTo(hx, top); powerCtx.lineTo(hx, powerDisplayHeight - bottom); powerCtx.stroke();
        powerCtx.setLineDash([]);
        hoverSeries.forEach((series) => {
            const value = series.values[powerHoveredIndex];
            const hy = top + height - value / maxPower * height;
            powerCtx.beginPath(); powerCtx.arc(hx, hy, 5, 0, 2 * Math.PI); powerCtx.fillStyle = series.color; powerCtx.fill();
            powerCtx.strokeStyle = '#ffffff'; powerCtx.lineWidth = 2; powerCtx.stroke();
        });
        const tooltipLines = hoverSeries.map((series) => ({ text: `${series.label} ${series.values[powerHoveredIndex].toFixed(2)} W`, color: series.color }));
        powerCtx.font = 'bold 12px monospace'; powerCtx.textAlign = 'center';
        const tw = Math.max(...tooltipLines.map((line) => powerCtx.measureText(line.text).width), 0);
        const tx = hx; const ty = top + 16; const pad = 6;
        const boxH = tooltipLines.length * 14 + pad * 2;
        powerCtx.fillStyle = 'rgba(0, 0, 0, 0.8)'; powerCtx.fillRect(tx - tw / 2 - pad, ty - 12 - pad, tw + pad * 2, boxH);
        powerCtx.strokeStyle = '#ffaa00'; powerCtx.lineWidth = 1; powerCtx.strokeRect(tx - tw / 2 - pad, ty - 12 - pad, tw + pad * 2, boxH);
        tooltipLines.forEach((line, index) => { powerCtx.fillStyle = line.color; powerCtx.fillText(line.text, tx, ty + index * 14); });
    }
}

function updatePowerChart(powerWatts) {
    latestPackagePower = powerWatts;
    renderRestPower(false);
    if (!chartingActive || !['package-power', 'pl1-power', 'pl2-power', 'ia-power', 'gt-power', 'rest-power'].some(isMetricEnabled)) return;
    let smoothedPower = null;
    if (powerWatts === null) {
        powerFilterWindow.length = 0;
    } else {
        powerFilterWindow.push(powerWatts);
        if (powerFilterWindow.length > POWER_FILTER_WINDOW_SIZE) powerFilterWindow.shift();
        smoothedPower = Math.round(powerFilterWindow.reduce((sum, value) => sum + value, 0) / powerFilterWindow.length * 100) / 100;
    }
    powerHistory.push(smoothedPower);
    if (powerHistory.length > maxDataPoints) powerHistory.shift();
    pl1PowerHistory.push(latestPl1 != null ? Math.round(latestPl1 * 100) / 100 : null);
    if (pl1PowerHistory.length > maxDataPoints) pl1PowerHistory.shift();
    pl2PowerHistory.push(latestPl2 != null ? Math.round(latestPl2 * 100) / 100 : null);
    if (pl2PowerHistory.length > maxDataPoints) pl2PowerHistory.shift();
    iaPowerHistory.push(latestIaPower != null ? Math.round(latestIaPower * 100) / 100 : null);
    if (iaPowerHistory.length > maxDataPoints) iaPowerHistory.shift();
    gtPowerHistory.push(latestGtPower != null ? Math.round(latestGtPower * 100) / 100 : null);
    if (gtPowerHistory.length > maxDataPoints) gtPowerHistory.shift();
    restPowerHistory.push(latestRestPower);
    if (restPowerHistory.length > maxDataPoints) restPowerHistory.shift();
    if (typeof schedulePowerChartRedraw === 'function') schedulePowerChartRedraw();
    else redrawPowerChart();
}

function initPowerChart() {
    powerCanvas = document.getElementById('powerChart');
    if (!powerCanvas) return;
    resizePowerChartCanvas();
    drawPowerChartGrid();

    window.addEventListener('resize', () => {
        resizePowerChartCanvas();
        redrawPowerChart();
    });

    powerCanvas.addEventListener('mousemove', (e) => {
        const rect = powerCanvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const width = powerDisplayWidth - paddingLeft - paddingRight;
        if (mouseX < paddingLeft || mouseX > powerDisplayWidth - paddingRight) {
            powerHoveredIndex = -1;
            redrawPowerChart();
            return;
        }
        const step = width / (maxDataPoints - 1);
        const sampleOffset = Math.max(0, maxDataPoints - powerHistory.length);
        powerHoveredIndex = Math.round((mouseX - paddingLeft) / step) - sampleOffset;
        if (powerHoveredIndex < 0) powerHoveredIndex = 0;
        if (powerHoveredIndex >= powerHistory.length) powerHoveredIndex = powerHistory.length - 1;
        redrawPowerChart();
    });

    powerCanvas.addEventListener('mouseleave', () => {
        powerHoveredIndex = -1;
        redrawPowerChart();
    });
}

// =========================================================
// WEBSOCKET TELEMETRY SIGNAL DECONSTRUCTOR
// =========================================================
socket.onmessage = (event) => {
    const res = JSON.parse(event.data);
    const consoleBox = document.getElementById('console');
    if (!consoleBox) return;

    if (res.type === 'stdout') {
        const rawLog = `${res.output || res.message || ''}`;
        const lowOutput = rawLog.toLowerCase();

        if (handleDeviceStayAwakeOutput(rawLog)) return;
        if (handleLocalAutoTuneStatus(rawLog)) return;
        if (handleAutoTuneBaselineOutput(rawLog)) return;
        if (processThermalJsonBackendOutput(rawLog)) return;
        if (processGeekbenchOutput(rawLog)) return;
        parseMsrUnits(rawLog);
        const mmioMatch = rawLog.match(/MMIO_PL_UW:\s*(\S+)/i);
        if (mmioMatch) {
            parseMmioLimitsField(mmioMatch[1]);
            rerenderPowerLimitHints();
        }

        if (rawLog.includes("TPTS_TUNING_SYNC_BEGIN")) {
            tuningSyncInProgress = true;
            tuningSyncBuffer = '';
        }
        if (tuningSyncInProgress) {
            tuningSyncBuffer += rawLog;
        }
        if (tuningSyncInProgress && rawLog.includes("TPTS_TUNING_SYNC_END")) {
            const syncTagged610 = tuningSyncBuffer.match(/MSR_610:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
            const syncTagged601 = tuningSyncBuffer.match(/MSR_601:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
            const defaultTagged610 = tuningSyncBuffer.match(/TPTS_DEFAULT_610:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
            const defaultTagged601 = tuningSyncBuffer.match(/TPTS_DEFAULT_601:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
            const defaultMmioMatch = tuningSyncBuffer.match(/TPTS_DEFAULT_MMIO:\s*(\S+)/i);
            if (defaultMmioMatch && defaultMmioMatch[1] !== 'NA/NA/NA') {
                const parts = defaultMmioMatch[1].split('/');
                ['pl1', 'pl2', 'pl4'].forEach((key, index) => { if (/^\d+$/.test(parts[index] || '')) tuningDefaultMmio[key] = parts[index]; });
            }
            const syncTokens = tuningSyncBuffer.match(/0x[0-9a-fA-F]+|[0-9a-fA-F]{6,16}/g) || [];
            deviceZoneTrips = parseDeviceZoneTrips(tuningSyncBuffer);
            applyAutoTuneLimitDefaults();
            tuningSyncInProgress = false;
            tuningSyncBuffer = '';

            let sync610 = null;
            let sync601 = null;
            let default610 = null;
            let default601 = null;

            if (syncTagged610 && syncTagged610[1]) sync610 = normalizeHex(syncTagged610[1]);
            if (syncTagged601 && syncTagged601[1]) sync601 = normalizeHex(syncTagged601[1]);
            if (defaultTagged610 && defaultTagged610[1]) default610 = normalizeHex(defaultTagged610[1]);
            if (defaultTagged601 && defaultTagged601[1]) default601 = normalizeHex(defaultTagged601[1]);
            if (!sync610 && syncTokens.length >= 1) sync610 = normalizeHex(syncTokens[0]);
            if (!sync601 && syncTokens.length >= 2) sync601 = normalizeHex(syncTokens[1]);

            if (sync610 && sync601 && default610 && default601 && msrPowerUnitWatts) {
                if (sync610) {
                    try { decodeAndRenderPLFrom610(sync610); } catch (e) {}
                }
                if (sync601) {
                    try { decodeAndRenderPL4From601(sync601); } catch (e) {}
                }
                if (tuningDefaults.pl1 === null && tuningDefaults.pl2 === null && tuningDefaults.pl4 === null) {
                    const default610Value = BigInt(default610);
                    const default601Value = BigInt(default601);
                    tuningDefaultRegisters.msr610 = default610;
                    tuningDefaultRegisters.msr601 = default601;
                    tuningDefaults.pl1 = Number(default610Value & 0x7FFFn) * msrPowerUnitWatts;
                    tuningDefaults.pl2 = Number((default610Value >> 32n) & 0x7FFFn) * msrPowerUnitWatts;
                    tuningDefaults.pl4 = Number(default601Value & 0x1FFFn) * msrPowerUnitWatts;
                    setTuningFieldDefault('tune-pl1', tuningDefaults.pl1);
                    setTuningFieldDefault('tune-pl2', tuningDefaults.pl2);
                    renderPowerLimitDefaultsHint();
                    syncAutoTuneStartHint();
                    appendConsole(`[Tuning] System defaults saved: PL1=${formatPowerWatts(tuningDefaults.pl1)}W, PL2=${formatPowerWatts(tuningDefaults.pl2)}W`);
                }
                hasSyncedTuningDefaults = true;
            } else {
                if (tuningSyncRetries < 4 && isDeviceConnected) {
                    tuningSyncRetries += 1;
                    setTimeout(() => requestTuningDefaults(true), 1500);
                }
            }
        }

        if (rawLog.includes('[TPTS] Starting automated thermal pipeline')) pipelineAwaitingStart = false;
        if (autoTuneDryRun && rawLog.includes('Entering Full Stress Automation Pipeline Mode')) autoTuneDryRun.workloadStartedAt = Date.now();

        if (rawLog.trim().includes("[TPTS_SIGNAL_FORCE_UNLOCKED]") || rawLog.includes("FORCE_UNLOCKED")) {
            if (pipelineAwaitingStart && !pendingDeviceConnect) return;
            if (pendingDeviceConnect) {
                const { ip, previousTarget } = pendingDeviceConnect;
                pendingDeviceConnect = null;
                restoreAllUiToIdle(false);
                beginDeviceConnection(ip, previousTarget);
            } else {
                restoreAllUiToIdle();
            }
            return;
        }

        const backendVersionMatch = rawLog.match(/^TPTS_BACKEND_VERSION:\s*(\S+)/);
        if (backendVersionMatch) {
            backendVersionChecked = true;
            if (backendVersionMatch[1] !== TPTS_APP_VERSION) warnBackendVersion(backendVersionMatch[1]);
            return;
        }
        if (rawLog.includes('TPTS_LIVE_MONITOR_EXITED')) {
            if (monitorTimer !== null) {
                monitorTimer = null;
                if (localAutoTuneStatus?.active && ['local', 'device'].includes(localAutoTuneStatus.mode)) return;
                setTimeout(() => {
                    if (isDeviceConnected && monitorTimer === null && !localAutoTuneStatus?.active) startLiveTelemetryLoop();
                }, 2000);
            }
            return;
        }
        if (!isPipelineRunning && /^\[(Monitor|Stress)\] /.test(rawLog)) appendConsole(rawLog.trim());

        let discoveredTemp = null;
        const hexTokens = rawLog.match(/0x[0-9a-fA-F]+/g);

        const productMatch = rawLog.match(/TPTS_PRODUCT:\s*(\S+)/i);
        if (productMatch) {
            deviceProductName = productMatch[1];
            const el = document.getElementById('v-product');
            if (el) el.innerText = deviceProductName;
        }
        const cpuModelMatch = rawLog.match(/TPTS_CPUMODEL:\s*(.+)/i);
        if (cpuModelMatch) {
            devicePlatformName = cpuModelMatch[1].trim();
            const el = document.getElementById('v-platform');
            if (el) el.innerText = devicePlatformName || '--';
        }
        for (const thermalZoneMatch of rawLog.matchAll(/TPTS_THERMAL_ZONE:\s*(\d+):([^:\s]+):(\d+(?:\.\d+)?)/g)) {
            renderThermalZoneMetric(thermalZoneMatch[1], thermalZoneMatch[2], Number(thermalZoneMatch[3]));
        }
        
        // 🎯【核心對齊】：精準捕獲 TARGET_SYSFS_TEMP 標籤與自動壓測標籤
        if (rawLog.includes("SOC_TEMP_CELSIUS:")) {
            const match = rawLog.match(/SOC_TEMP_CELSIUS:\s*(\d+)/i);
            if (match) discoveredTemp = parseInt(match[1], 10);
        } else if (rawLog.includes("TARGET_SYSFS_TEMP:")) {
            const match = rawLog.match(/TARGET_SYSFS_TEMP:\s*(\d+)/i);
            if (match) {
                const rawVal = parseInt(match[1], 10);
                discoveredTemp = (rawVal > 1000) ? Math.round(rawVal / 1000) : rawVal;
            }
        }
        
        for (const raplMatch of rawLog.matchAll(/RAPL_SAMPLE: DOMAIN=(package|ia|gt) SOURCE=(\S+) E1=(\d+|NA) E2=(\d+|NA) T1_MS=(\d+|NA) T2_MS=(\d+) RANGE=(\d+) UNIT=(\S+) STATUS=(\S+)/g)) {
            const [, domain, source, before, after, start, end, range, unit, status] = raplMatch;
            if (domain === 'package') {
                latestRaplSamples = {};
                if (chartingStartPending) {
                    chartingStartPending = false;
                    chartingActive = true;
                }
            }
            latestRaplSamples[domain] = {
                source, energy_before: before, energy_after: after,
                time_before_ms: start, time_after_ms: end, range, unit, status
            };
            awaitingRaplSampleEnd = true;
        }
        if (telemetryDebugEnabled && (rawLog.includes('RAPL_NAMED:') || rawLog.includes('RAPL_RAW:') || rawLog.includes('RAPL_SAMPLE:'))) {
            appendConsole(`[RAPL Debug] ${rawLog.trim()}`);
        }
        const namedRaplMatch = rawLog.match(/RAPL_NAMED:\s+PKG_MW=(\d+|NA)\s+IA_MW=(\d+|NA)\s+GT_MW=(\d+|NA)\s+PKG_PATH=(\S+)\s+IA_PATH=(\S+)\s+GT_PATH=(\S+)/i);
        if (namedRaplMatch) {
            namedRaplActive = true;
            const [packageMw, iaMw, gtMw] = namedRaplMatch.slice(1, 4).map((value) => value === 'NA' ? null : Number(value));
            if (iaMw === null) {
                latestIaPower = null;
                const iaEl = document.getElementById('v-ia-power');
                if (iaEl) iaEl.innerText = '-- W';
            } else {
                latestIaPower = iaMw / 1000;
                const iaEl = document.getElementById('v-ia-power');
                if (iaEl) iaEl.innerText = `${latestIaPower.toFixed(2)} W`;
            }
            if (gtMw === null) {
                latestGtPower = null;
                const gtEl = document.getElementById('v-gt-power');
                if (gtEl) gtEl.innerText = '-- W';
            } else {
                latestGtPower = gtMw / 1000;
                const gtEl = document.getElementById('v-gt-power');
                if (gtEl) gtEl.innerText = `${latestGtPower.toFixed(2)} W`;
            }
            const packageEl = document.getElementById('v-power');
            if (packageMw === null) {
                latestPackagePower = null;
                if (packageEl) packageEl.innerText = '-- W';
            } else {
                const packageWatts = packageMw / 1000;
                if (packageEl) packageEl.innerText = `${packageWatts.toFixed(2)} W`;
                updatePowerChart(packageWatts);
            }
        }

        const rawUncoreMatch = rawLog.match(/RAPL_RAW:.*?UNCORE_E1=(\d+|NA)\s+UNCORE_E2=(\d+|NA)/i);
        if (rawUncoreMatch && rawUncoreMatch[2] !== 'NA') {
            const uncoreEnergyUj = Number(rawUncoreMatch[2]);
            const nowMs = Date.now();
            const elapsedMs = nowMs - lastUncoreSampleMs;
            if (lastUncoreEnergyUj !== null && uncoreEnergyUj >= lastUncoreEnergyUj && elapsedMs > 0) {
                latestGtPower = (uncoreEnergyUj - lastUncoreEnergyUj) / elapsedMs / 1000;
                const gtEl = document.getElementById('v-gt-power');
                if (gtEl) gtEl.innerText = `${latestGtPower.toFixed(2)} W`;
                // RAPL_RAW arrives after RAPL_NAMED, so patch the point just plotted.
                if (gtPowerHistory.length > 0) {
                    gtPowerHistory[gtPowerHistory.length - 1] = Math.round(latestGtPower * 100) / 100;
                    redrawPowerChart();
                }
            }
            lastUncoreEnergyUj = uncoreEnergyUj;
            lastUncoreSampleMs = nowMs;
        }

        // 📊【功率解析】：優先讀毫瓦標籤 (低功耗仍有解析度)，退回整數瓦相容壓測腳本
        let discoveredPower;
        if (!namedRaplActive && rawLog.includes("PKG_POWER_MW:")) {
            const mwMatch = rawLog.match(/PKG_POWER_MW:\s*(\d+|NA)\b/i);
            if (mwMatch) {
                const powerWatts = mwMatch[1].toUpperCase() === 'NA' ? null : parseInt(mwMatch[1], 10) / 1000;
                const powerEl = document.getElementById('v-power');
                if (powerEl) {
                    powerEl.innerText = powerWatts === null ? '-- W' : `${powerWatts.toFixed(2)} W`;
                }
                if (powerWatts === null) {
                    latestPackagePower = null;
                    powerFilterWindow.length = 0;
                }
                discoveredPower = powerWatts;
            }
        } else if (rawLog.includes("PKG_POWER_WATTS:")) {
            const powerMatch = rawLog.match(/PKG_POWER_WATTS:\s*(\d+)/i);
            if (powerMatch) {
                const powerWatts = parseInt(powerMatch[1], 10);
                const powerEl = document.getElementById('v-power');
                if (powerEl) {
                    powerEl.innerText = `${powerWatts} W`;
                }
                discoveredPower = powerWatts;
            }
        }

        const frequencyMatch = rawLog.match(/CPU_FREQ_KHZ:\s*(\d+)/i);
        if (frequencyMatch) {
            latestCpuFreqGhz = Math.round((parseInt(frequencyMatch[1], 10) / 1000000) * 100) / 100;
            const frequencyEl = document.getElementById('v-freq');
            if (frequencyEl) frequencyEl.innerText = `${latestCpuFreqGhz.toFixed(2)} GHz`;
        }
        const iaMatch = rawLog.match(/(?:^|\s)IA_MW:\s*(\d+|NA)\b/i);
        if (iaMatch) {
            latestIaPower = iaMatch[1] === 'NA' ? null : parseInt(iaMatch[1], 10) / 1000;
            const iaEl = document.getElementById('v-ia-power');
            if (iaEl) iaEl.innerText = latestIaPower === null ? '-- W' : `${latestIaPower.toFixed(2)} W`;
            renderRestPower(false);
        }
        const gtMatch = rawLog.match(/(?:^|\s)GT_MW:\s*(\d+|NA)\b/i);
        if (gtMatch) {
            latestGtPower = gtMatch[1] === 'NA' ? null : parseInt(gtMatch[1], 10) / 1000;
            const gtEl = document.getElementById('v-gt-power');
            if (gtEl) gtEl.innerText = latestGtPower === null ? '-- W' : `${latestGtPower.toFixed(2)} W`;
            renderRestPower(false);
        }
        if (discoveredPower !== undefined) updatePowerChart(discoveredPower);
        const halFanMatch = rawLog.match(/(?:^|\s)FAN_HAL:\s*(\S+)/i);
        if (halFanMatch) applyHalFanReport(halFanMatch[1]);
        for (const fpsMatch of rawLog.matchAll(/FAN_FPS:\s*([A-Za-z0-9_-]+)=(\S+)/gi)) {
            const table = fpsMatch[2] === 'NA' ? [] : fpsMatch[2].split(',').map((pair) => {
                const [pct, rpm] = pair.split('=').map(Number);
                return Number.isFinite(pct) && Number.isFinite(rpm) ? { pct, rpm } : null;
            }).filter(Boolean);
            halFanFpsTable[fpsMatch[1]] = table;
            updateHalFanInputHints();
        }
        const halBoundMatch = rawLog.match(/FAN_HAL_BOUND:\s*(\d+)/i);
        processVerifyNetworkOutput(rawLog);
        const networkMatch = rawLog.match(/TPTS_NET:\s*([01])/);
        if (networkMatch) {
            deviceOnline = networkMatch[1] === '1';
            renderVerifyWorkloadOptions();
        }
        const halHoldMatch = rawLog.match(/FAN_HAL_HOLD:\s*(\d+)/i);
        if (halHoldMatch) {
            halFanHoldOnDevice = parseInt(halHoldMatch[1], 10) > 0;
            adoptDeviceFanHold();
        }
        if (halBoundMatch) {
            const bound = parseInt(halBoundMatch[1], 10);
            if (bound !== halFanBoundSensors) {
                halFanBoundSensors = bound;
                fanControlRenderedCount = -1;
                syncFanControlInputs();
            }
        }
        const rawFanCountMatch = rawLog.match(/Number of fans\s*=\s*(\d+)/i);
        if (rawFanCountMatch) {
            detectedFanCount = parseInt(rawFanCountMatch[1], 10);
            detectedFanRpms = Array.from({ length: detectedFanCount }, (_, index) => detectedFanRpms[index] ?? null);
            renderFanSpeeds();
        }
        const isFanLike = /Number of fans|Fan\s+\d+\s+RPM|pwm(get|set)|fanduty|autofanctrl|unrecognized subcommand|FAN_HAL/i.test(rawLog);
        if (isFanLike && !rawLog.includes('TPTS_SAMPLE')) {
            const cleaned = rawLog.replace(/TPTS_FAN_(BEGIN|END)/g, '').trim();
            if (cleaned) appendConsole(`[Fan] ${cleaned}`);
        }
        for (const rawFanMatch of rawLog.matchAll(/Fan\s+(\d+)\s+RPM:\s*(\d+)/gi)) {
            const fanIndex = parseInt(rawFanMatch[1], 10);
            detectedFanRpms[fanIndex] = parseInt(rawFanMatch[2], 10);
            detectedFanCount = Math.max(detectedFanCount, fanIndex + 1);
            renderFanSpeeds();
        }
        let dutyDetected = false;
        for (const dutyMatch of rawLog.matchAll(/Fan\s+(\d+)[^\n%]*?(\d{1,3})\s*%/gi)) {
            const fanIndex = parseInt(dutyMatch[1], 10);
            const pct = parseInt(dutyMatch[2], 10);
            if (pct >= 0 && pct <= 100) {
                detectedFanDuty[fanIndex] = pct;
                detectedFanCount = Math.max(detectedFanCount, fanIndex + 1);
                dutyDetected = true;
            }
        }
        if (dutyDetected) {
            fanControlRenderedCount = -1;
            syncFanControlInputs();
        }
        const fanCountMatch = rawLog.match(/FAN_COUNT:\s*(\d+)/i);
        const fanListMatch = rawLog.match(/FAN_RPMS:\s*([^\s]+)/i);
        const fanMatch = rawLog.match(/FAN_RPM:\s*(\d+)/i);
        if (fanCountMatch || fanListMatch || fanMatch) {
            const reportedRpms = fanListMatch && fanListMatch[1] !== 'NA'
                ? fanListMatch[1].split(',').map((rpm) => /^\d+$/.test(rpm) ? parseInt(rpm, 10) : null)
                : fanMatch ? [parseInt(fanMatch[1], 10)] : [];
            const reportedCount = fanCountMatch ? parseInt(fanCountMatch[1], 10) : reportedRpms.length;
            // Ignore transient empty samples so a good fan readout isn't blanked to "No Fan".
            const hasValidData = reportedCount > 0 && reportedRpms.some((rpm) => rpm != null);
            if (hasValidData || detectedFanCount === 0) {
                const fanCount = Math.max(reportedCount, detectedFanCount);
                detectedFanCount = fanCount;
                detectedFanRpms = Array.from({ length: fanCount }, (_, index) => reportedRpms[index] ?? null);
                renderFanSpeeds();
            }
            if (halFanMatch) updateHalFanCalibration();
            renderRunSettingsSnapshot();
        }

        // ⚡ MSR 0x610 (PL1 / PL2) 安全字串切片拆解大腦 ➔ 直接填入 Label 靠右小字提示中
        const v610 = document.getElementById('v610'); 
        const tagged610 = rawLog.match(/MSR_610:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
        if (tagged610 && tagged610[1]) {
            const normalized610 = normalizeHex(tagged610[1]);
            if (normalized610) {
                try { decodeAndRenderPLFrom610(normalized610); } catch (e) {}
            }
        }

        if (!tagged610 && (rawLog.includes("0x610") || (hexTokens && hexTokens.length > 0 && rawLog.includes("610")))) {
            const hex610 = hexTokens[hexTokens.length - 1]; 
            if (hex610 && hex610.startsWith("0x") && hex610.length >= 10) {
                try {
                    decodeAndRenderPLFrom610(hex610);
                } catch (e) {}
            }
        }

        // ⚡ MSR 0x601 (PL4) 安全直接解析大腦 ➔ 直接填入 PL4 Label 靠右小字提示中
        const tagged601 = rawLog.match(/MSR_601:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
        if (tagged601 && tagged601[1]) {
            const normalized601 = normalizeHex(tagged601[1]);
            if (normalized601) {
                try { decodeAndRenderPL4From601(normalized601); } catch (e) {}
            }
        }
        if (!tagged601 && (rawLog.includes("0x601") || (hexTokens && hexTokens.length > 0 && rawLog.includes("601")))) {
            const hex601 = hexTokens[hexTokens.length - 1];
            if (hex601 && hex601.startsWith("0x")) {
                try {
                    decodeAndRenderPL4From601(hex601);
                } catch (e) {}
            }
        }

        // Package-level thermal status (IA32_PACKAGE_THERM_STATUS, same as PTAT MSR_PACKAGE_TEMP).
        const tagged1b1 = rawLog.match(/MSR_1B1:\s*(0x[0-9a-fA-F]+)/i);
        if (tagged1b1) {
            const thermReg = parseInt(tagged1b1[1], 16);
            if (!isNaN(thermReg) && thermReg > 0x100000) {
                const lampT = document.getElementById('lamp-thermal');
                const lampP = document.getElementById('lamp-prochot');
                const lampPw = document.getElementById('lamp-power');
                if (lampT) lampT.className = (thermReg & 1) ? "lamp active-red" : "lamp";
                if (lampP) lampP.className = (thermReg & 4) ? "lamp active-red" : "lamp";
                if (lampPw) lampPw.className = (thermReg & 1024) ? "lamp active-red" : "lamp";
                latestTcc = (thermReg & 1) ? 1 : 0;
                latestProchot = (thermReg & 4) ? 1 : 0;
                latestPowerLimit = (thermReg & 1024) ? 1 : 0;
                
                if (discoveredTemp === null && msrTjMaxC) {
                    const digitalReadout = (thermReg >> 16) & 0x7F;
                    if (digitalReadout > 0 && digitalReadout < msrTjMaxC) {
                        discoveredTemp = msrTjMaxC - digitalReadout;
                    }
                }
            }
        }

        // 🚀 更新溫度到大卡片與畫布
        if (discoveredTemp !== null && !isNaN(discoveredTemp) && discoveredTemp >= 10 && discoveredTemp < 110) {
            latestSocTemp = discoveredTemp;
            latestTelemetryAt = Date.now();
            const tempVEl = document.getElementById('v-temp');
            if (tempVEl && isMetricEnabled('soc-temp')) tempVEl.innerText = `${formatTemperatureCelsius(discoveredTemp)} °C`;
            if (telemetryDebugEnabled) {
                consoleBox.innerHTML += `[Chart Update] Raw: ${formatTemperatureCelsius(discoveredTemp)}°C\n`;
                trimConsoleLog(consoleBox);
            }
            if (Date.now() >= telemetryHistoryReadyAt) {
                if (rawLog.includes('TPTS_SAMPLE:')) {
                    pendingStructuredTemperature = discoveredTemp;
                    awaitingStructuredSampleEnd = true;
                } else {
                    scheduleChartUpdate(discoveredTemp);
                }
            }
            updateMonitorEvents();
        }
        if (rawLog.includes('TPTS_SAMPLE_END')) {
            if (awaitingStructuredSampleEnd && pendingStructuredTemperature !== null) {
                scheduleChartUpdate(pendingStructuredTemperature);
            }
            pendingStructuredTemperature = null;
            awaitingStructuredSampleEnd = false;
        }
        const tagged64f = rawLog.match(/MSR_64F:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
        const raw64f = tagged64f ? normalizeHex(tagged64f[1]) : rawLog.includes('TELEMETRY_DATA:') && hexTokens && hexTokens.length >= 3 ? hexTokens[1] : null;
        const cpuLimitSample = decodeCpuLimitSample(rawLog);
        if (cpuLimitSample) {
            cpuLimitSampleSeen = true;
            latestLimitReasons = cpuLimitSample;
            updateMonitorEvents();
        } else if (raw64f && !cpuLimitSampleSeen) {
            const decodedReasons = decodeCoreLimitReasons(raw64f);
            if (decodedReasons) {
                latestLimitReasons = decodedReasons;
                updateMonitorEvents();
            }
        }
        const raplSampleComplete = rawLog.includes('TPTS_SAMPLE_END') || rawLog.includes('TPTS_POWER_SAMPLE_END');
        const stressSampleComplete = raplSampleComplete || (!awaitingRaplSampleEnd && /^PKG_POWER_MW:\s*\d+/i.test(rawLog.trim()));
        if (isPipelineRunning && stressSampleComplete) {
            evaluateThermalTuneGuard();
            tickAutoTuneFlow();
            recordVerifySample();
        }
        if (chartingActive && Date.now() >= telemetryHistoryReadyAt && ((awaitingRaplSampleEnd && raplSampleComplete) || (!awaitingRaplSampleEnd && (discoveredTemp !== null || rawLog.includes('TPTS_SAMPLE:'))))) {
            recordTelemetrySample();
        }
        if (raplSampleComplete) awaitingRaplSampleEnd = false;

        // 剩餘普通 MSR 欄位轉填
        const v64f = document.getElementById('v64f'); const v6b0 = document.getElementById('v6b0');
        if (raw64f && v64f) v64f.innerText = raw64f;
        const tagged6b0 = rawLog.match(/MSR_6B0:\s*(0x[0-9a-fA-F]+|[0-9a-fA-F]+)/i);
        if (tagged6b0 && tagged6b0[1] && v6b0) {
            const normalized6b0 = normalizeHex(tagged6b0[1]);
            if (normalized6b0) v6b0.innerText = normalized6b0;
        }
        if (rawLog.includes("TELEMETRY_DATA:")) {
            if (hexTokens && hexTokens.length >= 3) {
                if (v610 && !rawLog.includes("610")) v610.innerText = hexTokens[0]; 
                if (v64f) v64f.innerText = hexTokens[1];
                if (v6b0) v6b0.innerText = hexTokens[2];
            }
        } else if (!isPipelineRunning && hexTokens && hexTokens.length > 0) {
            for (let i = 0; i < hexTokens.length; i++) {
                const token = hexTokens[i];
                if (token.toLowerCase().includes("64f") && i + 1 < hexTokens.length && v64f) { 
                    v64f.innerText = hexTokens[i + 1]; 
                }
                if (token.toLowerCase().includes("6b0") && i + 1 < hexTokens.length && v6b0) { v6b0.innerText = hexTokens[i + 1]; }
            }
        }

        if (isPipelineRunning && !TELEMETRY_STREAM_LINE.test(rawLog)) {
            consoleBox.innerText += rawLog;
            trimConsoleLog(consoleBox);
            consoleBox.scrollTop = consoleBox.scrollHeight;
        }

        if (!pipelineAwaitingStart && /^FINISHED:|^\[Complete\] Pipeline finished\./im.test(rawLog)) {
            if (!finishAutoTuneDryRun()) {
                finishVerifyRun(false);
                restoreAllUiToIdle();
            }
        }

        if (lowOutput.includes("connected to") || lowOutput.includes("already connected")) {
            const target = normalizeTarget(document.getElementById('ip')?.value || '');
            if (!markDeviceConnected(target)) return;
            if (connectionTimeout !== null) {
                clearTimeout(connectionTimeout);
                connectionTimeout = null;
            }
            syncConnectionUi();
            resetTuningDefaultSyncState();
            resetThermalZoneMetrics();
            const statusEl = document.getElementById('link-status');
            if (statusEl) { statusEl.innerText = "[Connected]"; statusEl.style.color = "#00ff66"; }
            const statusDot = document.querySelector('.status-dot');
            if (statusDot) { statusDot.style.background = '#18ca70'; statusDot.style.boxShadow = '0 0 10px rgba(24,202,112,.65)'; }
            
            if (!consoleBox.innerText.includes("Device is connected and ready")) {
                consoleBox.innerText += `[TPTS] Device is successfully connected and ready for actions.\n`;
                trimConsoleLog(consoleBox);
                consoleBox.scrollTop = consoleBox.scrollHeight;
            }

            const currentTarget = normalizeTarget(document.getElementById('ip') ? document.getElementById('ip').value : '');
            if (currentTarget) {
                sendAdb(['DEVICE_STAY_AWAKE', currentTarget, 'connection']);
                appendConsole('[TPTS] Preparing device runtime (iotools/msr)...');
                sendAdb(['PREPARE_DEVICE', currentTarget]);
                appendConsole('[TPTS] Reading fan inventory (ectool pwmgetnumfans)...');
                requestFanInventory(currentTarget);
                setTimeout(() => requestFanInventory(currentTarget), 1200);
                requestDeviceProfile(currentTarget);
                requestNetworkStatus(currentTarget);
                if (!isLocalTarget(currentTarget)) requestDeviceAutoTuneStatus(currentTarget);
                prefetchThermalJsonReference(currentTarget);
                setTimeout(() => requestTuningDefaults(true), 350);
                // Dashboard runs continuously at 1s from connect (independent of the button).
                liveMonitorEarliestStart = Date.now() + 1300;
                setTimeout(() => {
                    if (isDeviceConnected && !isPipelineRunning && !deviceAutoTuneStatusTarget && monitorTimer === null) {
                        startLiveTelemetryLoop();
                        renderMonitorButton(false);
                        appendConsole('[TPTS] Dashboard live (cards, 1s). Press Start Monitoring to draw curves.');
                    }
                }, 1300);
            }

            const tuningTab = document.getElementById('sidebar-tuning');
            const autoTuneTab = document.getElementById('sidebar-autotune');
            if ((tuningTab && !tuningTab.hidden) || (autoTuneTab && !autoTuneTab.hidden)) {
                clearTuningUserEditedFlags();
                setTimeout(() => requestTuningDefaults(true), 350);
                setTimeout(() => {
                    if (!hasSyncedTuningDefaults) requestTuningDefaults(true);
                }, 900);
            }

            // Auto-bootstrap Android backend when connected via ADB (non-local)
            if (!isLocalTarget(currentTarget) && currentTarget) {
                appendConsole('[TPTS] ADB link established. Bootstrapping Android backend...');
                sendAdb(['BOOTSTRAP_ANDROID', currentTarget]);
            }
        }
    }
};

function warnBackendVersion(backendVersion) {
    const message = `[TPTS] Backend version ${backendVersion || 'unknown (older build)'} does not match dashboard ${TPTS_APP_VERSION}. Close the backend window and run start.bat again.`;
    appendConsole(message);
    const statusEl = document.getElementById('link-status');
    if (statusEl) {
        statusEl.innerText = '[Backend outdated - rerun start.bat]';
        statusEl.style.color = '#ff6672';
    }
    alert(message);
}

socket.onopen = () => {
    appendConsole(`[TPTS] WebSocket connected (${wsHost}).`);
    // Builds older than the version handshake never announce themselves.
    setTimeout(() => { if (!backendVersionChecked) warnBackendVersion(''); }, 3000);
    tryAutoConnectLocal();
};

socket.onerror = () => {
    appendConsole('[TPTS] WebSocket error. If running in pure web mode, start backend first.');
};

socket.onclose = () => {
    appendConsole('[TPTS] WebSocket closed.');
};

window.addEventListener('load', () => {
    initChart();
    initPowerChart();
    preparePureWebMode();
    renderFanControlInputs();
    renderVerifyWorkloadOptions();
    toggleStressWorkloadOptions();
    syncConnectionUi();
    document.querySelectorAll('[data-metric]').forEach((input) => input.addEventListener('change', syncDashboardMetrics));
    syncDashboardMetrics();
    ['tune-pl1', 'tune-pl2'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', () => {
            el.dataset.userEdited = "1";
            if (id === 'tune-pl1') syncAutoTuneStartHint();
        });
    });

    if (socket.readyState === 1) {
        tryAutoConnectLocal();
    }
});