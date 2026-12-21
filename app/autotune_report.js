function reportEscape(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function reportChart(title, unit, samples, startedAt, finishedAt, series, phases) {
    const left = 64, right = 970, top = 20, bottom = 222;
    const duration = Math.max(1, finishedAt - startedAt);
    const finiteSamples = samples.filter((sample) => Number.isFinite(sample.t) && sample.t >= startedAt && sample.t <= finishedAt);
    const values = finiteSamples.flatMap((sample) => series.map((item) => item.value(sample))).filter(Number.isFinite);
    if (!values.length) return `<section class="chart"><h2>${reportEscape(title)}</h2><p>No data available.</p></section>`;
    let min = Infinity;
    let max = -Infinity;
    values.forEach((value) => { min = Math.min(min, value); max = Math.max(max, value); });
    const margin = max === min ? Math.max(Math.abs(max) * 0.05, 1) : (max - min) * 0.08;
    min -= margin;
    max += margin;
    const x = (time) => left + (time - startedAt) / duration * (right - left);
    const y = (value) => bottom - (value - min) / (max - min) * (bottom - top);
    const grid = Array.from({ length: 5 }, (_, i) => {
        const yy = top + (bottom - top) * i / 4;
        const value = max - (max - min) * i / 4;
        return `<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" class="grid"/><text x="${left - 8}" y="${yy + 4}" text-anchor="end">${value.toFixed(1)}</text>`;
    }).join('');
    const ticks = Array.from({ length: 5 }, (_, i) => {
        const xx = left + (right - left) * i / 4;
        return `<text x="${xx}" y="245" text-anchor="middle">${(duration * i / 240000).toFixed(1)}</text>`;
    }).join('');
    const boundaries = phases.filter((phase) => Number.isFinite(phase.startedAt) && phase.startedAt > startedAt && phase.startedAt < finishedAt)
        .map((phase) => `<line x1="${x(phase.startedAt).toFixed(1)}" y1="${top}" x2="${x(phase.startedAt).toFixed(1)}" y2="${bottom}" class="phase"/>`).join('');
    const paths = series.map((item) => {
        let last = null;
        let path = '';
        let points = 0;
        const starts = [];
        finiteSamples.forEach((sample) => {
            const value = item.value(sample);
            if (!Number.isFinite(value)) { last = null; return; }
            const xx = x(sample.t).toFixed(1);
            const yy = y(value).toFixed(1);
            const start = last === null || sample.t - last > 5000;
            path += `${start ? 'M' : 'L'}${xx} ${yy} `;
            if (start) starts.push(`<circle cx="${xx}" cy="${yy}" r="2" fill="${item.color}"/>`);
            last = sample.t;
            points++;
        });
        return points ? `<path d="${path}" fill="none" stroke="${item.color}" stroke-width="1.5"/>${starts.join('')}` : '';
    }).join('');
    const legend = series.map((item) => `<span><b style="color:${item.color}">&#9632;</b> ${reportEscape(item.label)}</span>`).join('');
    return `<section class="chart"><h2>${reportEscape(title)} (${reportEscape(unit)})</h2><svg viewBox="0 0 1000 260" role="img" aria-label="${reportEscape(title)}">${grid}${boundaries}${paths}${ticks}<text x="517" y="258" text-anchor="middle">Elapsed time (min)</text></svg><div class="legend">${legend}</div></section>`;
}

function reportPhasePower(samples, startedAt, finishedAt) {
    const phaseSamples = samples.filter((s) => Number.isFinite(s.t) && s.t >= startedAt && s.t < finishedAt);
    let energyJoules = 0;
    let coveredSeconds = 0;
    let peakWatts = null;
    phaseSamples.forEach((sample, index) => {
        if (!Number.isFinite(sample.pkg) || sample.pkg < 0) return;
        peakWatts = peakWatts === null ? sample.pkg : Math.max(peakWatts, sample.pkg);
        const previous = phaseSamples[index - 1];
        if (!previous || !Number.isFinite(previous.pkg) || previous.pkg < 0) return;
        const seconds = (sample.t - previous.t) / 1000;
        if (seconds <= 0 || seconds > 5) return;
        energyJoules += (previous.pkg + sample.pkg) / 2 * seconds;
        coveredSeconds += seconds;
    });
    return { energyJoules, coveredSeconds, peakWatts,
        averageWatts: coveredSeconds > 0 ? energyJoules / coveredSeconds : null };
}

function reportPhaseAnalysis(report) {
    const samples = Array.isArray(report.samples) ? report.samples : [];
    const phases = Array.isArray(report.phases) ? report.phases : [];
    const result = report.result || {};
    const number = (value, unit) => Number.isFinite(value) ? `${value.toFixed(2)} ${unit}` : 'Unavailable';
    const sections = [
        ['baseline', '1. Baseline Geekbench'],
        ['search', '3. Find PL1 MAX'],
        ['compare', '5. Geekbench at PL1 MAX'],
        ['profile', '7. Throttle profile']
    ].map(([kind, title]) => {
        const index = phases.findIndex((p) => p.kind === kind && Number.isFinite(p.startedAt));
        if (index < 0) {
            const reused = kind === 'baseline' && result.geekbench?.baseline;
            return `<section class="phase-analysis"><h2>${title}</h2><p>${reused
                ? 'Saved baseline scores were reused. No baseline workload or baseline power measurement was recorded during this session.'
                : 'This phase was not recorded in this session.'}</p></section>`;
        }
        const phase = phases[index];
        const end = Math.min(report.finishedAt, Number.isFinite(phase.finishedAt) ? phase.finishedAt
            : phases[index + 1]?.startedAt ?? report.finishedAt);
        const stats = reportPhasePower(samples, phase.startedAt, end);
        const phaseSamples = samples.filter((s) => s.t >= phase.startedAt && s.t < end);
        const power = phaseSamples.map((s) => s.pl1).filter(Number.isFinite);
        const rows = [
            ['Phase duration', number((end - phase.startedAt) / 60000, 'min')],
            ['Covered power intervals', number(stats.coveredSeconds, 's')],
            ['Time-weighted power estimate', number(stats.averageWatts, 'W')],
            ['Highest recorded power sample', number(stats.peakWatts, 'W')],
            ['Energy over covered intervals', stats.coveredSeconds > 0 ? number(stats.energyJoules, 'J') : 'Unavailable'],
            ['First / last PL1 reading', power.length ? `${number(power[0], 'W')} / ${number(power[power.length - 1], 'W')}` : 'Unavailable']
        ];
        const isWorkload = kind === 'search' || kind === 'profile';
        let interpretation = isWorkload
            ? 'Compare the requested PL1, recorded power, temperature limits and adjustment history; power below PL1 alone does not establish a thermal limit.'
            : 'Geekbench changes load across subtests. Short power peaks are not sustained PL1 or a separate performance result.';
        if (isWorkload && Number.isFinite(result.power?.pl1MaxWatts) && Number.isFinite(result.power?.pl1MinWatts)
            && result.power.pl1MaxWatts <= result.power.pl1MinWatts) {
            interpretation = 'PL1 MAX is not above the system PL1. There is no downward PL1 search range; this phase does not demonstrate a higher sustainable PL1 or a staircase response.';
        }
        if (kind === 'compare') interpretation += ' Score changes at the same PL1 must not be attributed to an increased power limit.';
        return `<section class="phase-analysis"><h2>${title}</h2>
            <table><tbody>${rows.map(([label, value]) => `<tr><th>${reportEscape(label)}</th><td>${reportEscape(value)}</td></tr>`).join('')}</tbody></table>
            <p>${reportEscape(interpretation)}</p>
            ${reportChart('Phase power and PL1', 'W', phaseSamples, phase.startedAt, end, [
                { label: 'Package power', color: '#1d4ed8', value: (s) => s.pkg },
                { label: 'PL1', color: '#b45309', value: (s) => s.pl1 }
            ], [])}
            <p class="note">Time is relative to this phase, excluding cooldowns. Energy is a trapezoidal estimate from recorded power samples, not a direct energy-counter measurement. Intervals over 5 seconds and invalid readings are excluded; no extrapolation fills missing time. Sensor values may be stale.</p></section>`;
    });
    return sections.join('');
}

function buildAutoTuneReportHtml(report) {
    const result = report.result || {};
    const samples = Array.isArray(report.samples) ? report.samples : [];
    const phases = Array.isArray(report.phases) ? report.phases : [];
    const start = report.startedAt;
    const end = report.finishedAt;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error('Invalid Auto Tune report times.');
    const time = (value) => Number.isFinite(value) ? new Date(value).toLocaleString() : '--';
    const elapsed = (value) => `${((value - start) / 60000).toFixed(1)} min`;
    const phaseRows = phases.map((phase) => `<tr><td>${reportEscape(phase.kind)}</td><td>${reportEscape(elapsed(phase.startedAt))}</td><td>${reportEscape(time(phase.startedAt))}</td></tr>`).join('');
    const chart = (title, unit, series) => reportChart(title, unit, samples, start, end, series, phases);
    const fanCount = samples.reduce((max, sample) => Math.max(max, Array.isArray(sample.fans) ? sample.fans.length : 0), 0);
    const fanColors = ['#7c3aed', '#b45309', '#0e7490', '#be123c'];
    const fans = Array.from({ length: fanCount }, (_, index) => ({
        label: `Fan ${index}`, color: fanColors[index % fanColors.length], value: (sample) => sample.fans?.[index]
    }));
    const event = (key, offset) => (sample) => sample[key] === 0 || sample[key] === 1 ? offset + sample[key] * 0.6 : null;
    const charts = [
        chart('Temperature', '°C', [
            { label: 'SoC / CPU', color: '#b91c1c', value: (s) => s.temp },
            { label: 'TSR0', color: '#0369a1', value: (s) => s.tsr0 },
            { label: 'TSR1', color: '#15803d', value: (s) => s.tsr1 }
        ]),
        chart('Power and effective PL1', 'W', [
            { label: 'Package power', color: '#1d4ed8', value: (s) => s.pkg },
            { label: 'PL1', color: '#b45309', value: (s) => s.pl1 }
        ]),
        chart('CPU frequency', 'GHz', [{ label: 'CPU', color: '#0e7490', value: (s) => s.cpuFreqGhz }]),
        chart('Fan speed', 'RPM', fans),
        chart('Limit events', 'lower = inactive, upper = active in each lane', [
            { label: 'TCC (0–0.6)', color: '#b91c1c', value: event('tcc', 0) },
            { label: 'PROCHOT (1–1.6)', color: '#7c3aed', value: event('prochot', 1) },
            { label: 'PL LIMIT (2–2.6)', color: '#b45309', value: event('powerLimit', 2) }
        ])
    ];
    const chartPages = charts.reduce((pages, chartHtml, index) => {
        if (index % 2 === 0) pages.push([]);
        pages[pages.length - 1].push(chartHtml);
        return pages;
    }, []).map((page) => `<section class="chart-page">${page.join('')}</section>`).join('');
    const status = result.status || (result.error ? `Stopped: ${result.error}` : result.stopped ? 'Stopped' : 'Complete');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TPTS Auto Tune Report</title><style>
        @page { size: A4; margin: 20mm; }
        * { box-sizing: border-box; }
        body { font: 11pt/1.6 Calibri, Arial, "Microsoft JhengHei", sans-serif; color: #172033; margin: 0; background: #e8edf2; }
        main { width: 210mm; max-width: calc(100% - 32px); margin: 32px auto; padding: 20mm; background: white; box-shadow: 0 3px 20px #17203318; }
        header { border-bottom: 2px solid #137c86; padding-bottom: 6mm; margin-bottom: 7mm; }
        .eyebrow { color: #137c86; font-size: 9pt; font-weight: bold; letter-spacing: 1.5px; }
        h1 { font-size: 26pt; line-height: 1.2; margin: 4mm 0 6mm; color: #17304d; }
        h2 { font-size: 16pt; line-height: 1.35; margin: 8mm 0 4mm; color: #17304d; break-after: avoid; }
        p { margin: 3mm 0; overflow-wrap: anywhere; }
        dl { margin: 0; display: grid; grid-template-columns: 24mm minmax(0, 1fr); gap: 1.5mm 4mm; }
        dt { font-weight: bold; color: #526477; } dd { margin: 0; overflow-wrap: anywhere; }
        pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 9pt/1.65 Consolas, "Microsoft JhengHei", monospace; padding: 5mm; margin: 0; background: #f3f6fa; border-left: 3px solid #137c86; }
        table { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: 10pt; }
        th, td { padding: 3mm; text-align: left; vertical-align: top; border-bottom: 1px solid #dce4ec; overflow-wrap: anywhere; }
        th { background: #edf3f8; color: #17304d; } thead { display: table-header-group; } tr { break-inside: avoid; }
        .chart-page { break-before: page; padding-top: 2mm; }
        .phase-analysis { break-before: page; padding-top: 2mm; }
        .chart { break-inside: avoid; margin: 0 0 10mm; }
        svg { display: block; width: 100%; height: auto; font-size: 13px; }
        .grid { stroke: #ddd; } .phase { stroke: #999; stroke-dasharray: 4 4; }
        .legend { display: flex; flex-wrap: wrap; gap: 2mm 5mm; font-size: 9pt; line-height: 1.5; }
        .note { color: #526477; font-size: 9pt; }
        footer { margin-top: 10mm; padding-top: 3mm; border-top: 1px solid #dce4ec; color: #526477; font-size: 9pt; }
        @media (max-width: 600px) { main { padding: 20px; margin: 16px auto; } h1 { font-size: 22pt; } }
        @media print {
            body { background: white; }
            main { width: auto; max-width: none; margin: 0; padding: 0; box-shadow: none; }
        }
    </style></head><body><main><header><div class="eyebrow">TPTS / THERMAL &amp; POWER TUNING SYSTEM</div><h1>Auto Tune Report</h1>
    <dl><dt>Device</dt><dd>${reportEscape(result.device?.product || '--')} / ${reportEscape(result.device?.platform || '--')}</dd>
    <dt>Started</dt><dd>${reportEscape(time(start))}</dd><dt>Ended</dt><dd>${reportEscape(time(end))}</dd><dt>Status</dt><dd>${reportEscape(status)}</dd></dl></header>
    <h2>Results</h2><pre>${reportEscape(report.summary || 'No summary available.')}</pre>
    <h2>Phase timeline</h2><table><thead><tr><th>Phase</th><th>Elapsed</th><th>Started</th></tr></thead><tbody>${phaseRows || '<tr><td colspan="3">No phases started.</td></tr>'}</tbody></table>
    <p>Samples: ${samples.length}. ${samples.length ? `First: ${reportEscape(elapsed(samples[0].t))}; last: ${reportEscape(elapsed(samples[samples.length - 1].t))}.` : 'No telemetry was recorded.'}</p>
    <h2>Reading this report</h2><p class="note">Select Save as PDF in the print dialog. Times are host local time. Dotted lines mark phase changes. Gaps indicate missing samples; unavailable values are not plotted. Values are the latest received readings and may be stale if a sensor stops reporting. PL1 may be a requested or last reported value rather than independently verified hardware readback.</p>
    ${chartPages}${reportPhaseAnalysis(report)}<footer>TPTS · Auto Tune Report</footer></main></body></html>`;
}
