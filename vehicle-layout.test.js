'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EventEmitter = require('events');
const { ClusterRender } = require(require('path').join(process.env.IDRIVE_APPS, 'native/cluster-render/js/cluster_render_client'));
const { initial, ranges, sample, update } = require(require('path').join(process.env.SIMULATOR_DIR, 'profiles.js'));
const { catalog, defaults, dataCard, tyreCard, geometry } = require('./settings');
const { Canvas } = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const { GHistory } = require('./g-history');
const widget = require('./widget');
const {SWEEP_MS, SWEEP_FRAME_MS} = require('./framework/widgets/runtime');
let tick, modeChanged, client, probe, ambientLight, exitCode, renders = 0;
let probeWake, feedSocket, feedWake, sweepWake, mainTick;
let now = 10000, probeNow = 0, fixture, renderedSample;
let paint = () => {};
let sampleData = data => data;
const watched = new Map(), handlers = {}, warnings = [];
const offered = new Set();
let withdrawals = 0;
class TestClient extends ClusterRender {
    constructor(name) { super(name); client = this; this.uploads = []; this.wireBytes = 0; }
    connect() {
        this.ready = true;
        this.sock = { write: bytes => { this.wireBytes += bytes.length; return true; } };
    }
    close() { this.ready = false; }
    reconnect() {
        this.close();
        this.emit('disconnected');
        this._event({ ev: 'hello', targets: ['widget'] });
    }
    pixels(ref, rects, data) {
        this.uploads.push({ ref, rects, data: Buffer.from(data) });
        return super.pixels(ref, rects, data);
    }
    layerState(ref, state) { this._event({ ev: 'layer', ref, state }); }
    refuse(ref) { this._event({ ev: 'error', op: 'layer', ref, reason: 'test refusal' }); }
    _send(msg) {
        if (msg.op === 'layer') {
            assert.equal(msg.prewarm, 1, 'replacement keeps offer alive before its first frame');
            offered.add(msg.ref);
        }
        if (msg.op === 'drop') {
            offered.delete(msg.ref);
            if (!offered.size) withdrawals++;
        }
    }
}
class TestFeed extends EventEmitter {
    constructor() { super(); this.layouts = []; }
    setEncoding() {}
    write(line) {
        assert(line.endsWith('\n'));
        this.layouts.push(JSON.parse(line));
    }
    destroy() { this.emit('close'); }
    state(state, revision) {
        const line = JSON.stringify({type:'state', revision, state, width:0, height:0, fps:0}) + '\n';
        this.emit('data', line.slice(0, 12));
        this.emit('data', line.slice(12));
    }
    layout() { return this.layouts[this.layouts.length - 1]; }
}
const context = {
    require(name) {
        if (name === 'net') return { createConnection(socket) {
            assert.equal(socket, context.process.env.CARPLAY_FEED_SOCK || '/var/opt/id8-widgets/state/carplay-feed.sock');
            return feedSocket = new TestFeed();
        } };
        if (name === './state') return { appState: () => ({ boot: 'test', load: () => null, save() {} }) };
        if (name.endsWith('/cluster_render_client')) return { ClusterRender: TestClient };
        if (name.endsWith('/widget.js')) return Object.assign({}, widget, {
            createData(storage) { return fixture || widget.createData(storage); },
            render(canvas, sample, settings) {
                renderedSample = sample;
                renders++;
                widget.render(canvas, sampleData(sample), settings);
                paint(canvas);
            },
            createAmbientLight() {
                return ambientLight = {
                    start() { this.started = true; },
                    update(config) { this.config = config; },
                    shutdown() { this.stopped = true; }
                };
            },
            createDiagProbe() {
                probe = {
                    visible: [], power: [], coexistence: [], observed: [], started: false, stopped: false,
                    setVisible(value) { this.visible.push(value); },
                    setPowerState(value) { this.power.push(value); },
                    setCoexistence(enabled, interval) { this.coexistence.push([enabled, interval]); },
                    observeStatus(key, value) { this.observed.push([key, value]); },
                    start(subscription) { this.started = subscription; },
                    stop() { this.stopped = true; },
                    ticks: 0, due: null,
                    tick() { this.ticks++; },
                    nextDueInMs() { return this.due === null ? null : Math.max(0, this.due - probeNow); }
                };
                return probe;
            }
        });
        if (name.endsWith('/signals')) return { watch: async (iface, instance, fields, log, opts) => {
            watched.set(iface, { instance, fields, opts });
            if (fields.statusDisplayKombi) modeChanged = fields.statusDisplayKombi;
            if (fields.statusSwitchDriveDynamicSport2) throw Error('test missing FES config');
            if (fields.basicDataSet) return { error: 'test BasicDataSet unavailable', shutdown: async () => {} };
            if (fields.AngleAcceleratorPedal) throw Error('test accelerator pedal unavailable');
            if (fields.StatusExtDiag) fields.StatusExtDiag({ statusConnectionHSFZ: 1 });
            if (fields.tasuModeStatus) fields.tasuModeStatus(0);
            return { shutdown: async () => {} };
        } };
        if (name.endsWith('/canvas')) return require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
        return name.startsWith('./') ? require(path.join(__dirname, name)) : require(name);
    },
    Date: {now: () => now}, module: { exports: {} }, __dirname, Buffer, console: { log() {}, error(message) { warnings.push(message); } },
    process: { env: {}, uptime: () => now / 1000, on(name, fn) { handlers[name] = fn; }, exit(code) { exitCode = code; } },
    setImmediate,
    setInterval(fn, ms) {
        assert.strictEqual(ms, 100);
        mainTick = fn;
        tick = () => { mainTick(); advanceSweep(); };
        return 1;
    },
    clearInterval() {},
    setTimeout(fn, ms) {
        if (fn.name === 'connect') return feedWake = {fn, ms};
        if (fn.name === 'frame' || fn.name === 'beginSweep') return sweepWake = {fn, at: now + ms};
        if (ms === 1000) return; // Shutdown deadline.
        assert(!probeWake, 'at most one probe wake can be pending');
        return probeWake = { fn, ms };
    },
    clearTimeout(timer) {
        if (!timer || timer === feedWake) return;
        if (timer === sweepWake) { sweepWake = undefined; return; }
        if (timer.fn.name === 'frame' || timer.fn.name === 'beginSweep') return;
        assert.strictEqual(timer, probeWake);
        probeWake = undefined;
    }
};
function advanceSweep() {
    if (!sweepWake || sweepWake.at > now) return;
    const {fn} = sweepWake;
    sweepWake = undefined;
    fn();
}
(async () => {
    for (const {key} of catalog) {
        assert(Number.isFinite(sample(update(initial, {demo:false}), 0)[key]), key + ' manual initial value');
        const values = [0, 5, 10, 30, 60].map(t => sample(initial, t)[key]);
        assert(values.every(Number.isFinite) && new Set(values).size > 1, key + ' changing demo values');
        if (key !== 'gTotal') {
            assert(values.every(v => v >= ranges[key][0] && v <= ranges[key][1]), key + ' demo range');
            assert.equal(sample(update(initial, {[key]:ranges[key][0], demo:false}), 0)[key], ranges[key][0]);
        }
    }
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, './framework/widgets/runtime.js'), 'utf8'), context);
    context.module.exports.run(__dirname, 'widget');
    for (let i = 0; i < 30 && !modeChanged; i++) await Promise.resolve();
    assert(modeChanged, 'shared runtime establishes mode subscription');

    function assertReconnectFrame(previous) {
        const before = client.uploads.length;
        client.reconnect();
        tick(); tick();
        assert.strictEqual(client.uploads.length, before + 1, 'ready resends a static frame once');
        const upload = client.uploads[before];
        assert.strictEqual(upload.ref, previous.ref);
        assert.strictEqual(upload.rects, null);
        assert.deepStrictEqual(upload.data, previous.data);
    }

    modeChanged({ statusDisplayInstrumentPackM: 1 });
    const coldRoad = client.uploads[0].ref;
    client.layerState(coldRoad, 'waiting');
    modeChanged({ statusDisplayInstrumentPackM: 2 });
    client.refuse(client.uploads[1].ref);
    assert(client.layers.has(coldRoad), 'a refused replacement keeps the cold-start offer');
    modeChanged({ statusDisplayInstrumentPackM: 1 });
    modeChanged({ statusDisplayInstrumentPackM: 2 });
    modeChanged({ statusDisplayInstrumentPackM: 1 });
    modeChanged({ statusDisplayInstrumentPackM: 2 });
    const coldSport = client.uploads[client.uploads.length - 1];
    assert(client.layers.has(coldRoad), 'the cold-start layer stays until the replacement is shown');
    assert.strictEqual(withdrawals, 0, 'repeated switches before shown keep an offer alive');
    client.layerState(coldSport.ref, 'waiting');
    assertReconnectFrame(coldSport);
    client.layerState(coldSport.ref, 'shown');
    assert(!client.layers.has(coldRoad));

    let current = coldSport.ref;
    for (const mode of [1, 2, 1, 3, 1]) {
        const beforeChange = client.uploads.length;
        modeChanged({ statusDisplayInstrumentPackM: mode });
        assert.equal(client.uploads.length - beforeChange, 1, 'first frame is immediate on a mode switch');
        const upload = client.uploads[beforeChange], ref = upload.ref;
        assert.strictEqual(upload.rects, null);
        assert.equal(withdrawals, 0, 'switching modes must not leave widget with zero layers');
        if (current) {
            client.layerState(ref, 'waiting');
            assert(client.layers.has(current), 'keep the old layer while the server readies the new one');
        }
        const layer = client.layers.get(ref);
        const expectedLayout = mode === 1 ? [590, 270, 1040, 514] : [690, 270, 840, 456];
        assert.deepStrictEqual([layer.opts.x, layer.opts.y, layer.opts.w, layer.opts.h], expectedLayout);
        assert.deepStrictEqual([layer.iw, layer.ih], expectedLayout.slice(2));
        assert.equal(layer.opts.fps, 30);
        assert(layer.have, 'replacement receives rendered pixels');
        client.layerState(ref, 'shown');
        current = ref;
        assert.equal(client.layers.size, 1, 'shown confirmation releases the old layer');
        const beforeTicks = renders;
        for (let i = 0; i < 10; i++) tick();
        assert.equal(renders - beforeTicks, mode === 1 ? 5 : 10);
        assert.equal(client.uploads.length - beforeChange, 1, 'identical frames need no upload');
    }

    modeChanged({ statusDisplayInstrumentPackM: 2 });
    const refused = client.uploads[client.uploads.length - 1].ref;
    client.refuse(refused);
    assert(!client.layers.has(refused));
    assert(client.layers.has(current), 'an asynchronous server refusal keeps the accepted layer');
    tick();
    const replacement = client.uploads[client.uploads.length - 1];
    assert.notStrictEqual(replacement.ref, refused, 'a refusal allows a fresh attempt');
    assert.strictEqual(replacement.rects, null, 'a rebuilt layer starts with a whole frame');
    client.layerState(refused, 'shown');
    assert(client.layers.has(current), 'late events for refused layers do not complete the handoff');
    client.layerState(replacement.ref, 'shown');
    assert(!client.layers.has(current));
    assert.strictEqual(withdrawals, 0);

    const expected = Buffer.from(replacement.data);
    const stride = client.layers.get(replacement.ref).iw;
    const a = (3 * stride + 10) * 4, b = (5 * stride + 12) * 4;
    const farX = stride - 20, c = (4 * stride + farX) * 4;
    expected[a + 1] ^= 0xFF;
    expected[b + 3] ^= 0xFF;
    expected[c] ^= 0xFF;
    const cropOffset = 72 * stride * 4;
    paint = cv => { cv.d[cropOffset + a + 1] ^= 0xFF; cv.d[cropOffset + b + 3] ^= 0xFF; cv.d[cropOffset + c] ^= 0xFF; };
    tick();
    const dirty = client.uploads[client.uploads.length - 1];
    assert.strictEqual(dirty.ref, replacement.ref);
    assert.strictEqual(JSON.stringify(dirty.rects), JSON.stringify([
        { x: 10, y: 3, w: 3, h: 3 }, { x: farX, y: 4, w: 1, h: 1 }
    ]));
    const rows = [3, 4, 5].map(y => expected.slice((y * stride + 10) * 4, (y * stride + 13) * 4));
    rows.push(expected.slice(c, c + 4));
    assert.deepStrictEqual(dirty.data, Buffer.concat(rows), 'patch contains contiguous rows of RGBA');
    assert.deepStrictEqual(client.layers.get(replacement.ref).image, expected, 'the client reconstructs the whole image');
    paint = () => {};
    tick();
    assert.deepStrictEqual(client.layers.get(replacement.ref).image, replacement.data, 'cleared pixels are also uploaded');
    const unchanged = client.uploads.length;
    tick();
    assert.strictEqual(client.uploads.length, unchanged);
    assertReconnectFrame(replacement);

    const sport = Object.assign({}, initial, { mode: 'sport' });
    let frame = 0, peakBytes = 0;
    const history = new GHistory(() => frame * 100);
    sampleData = () => {
        const data = sample(sport, frame / 10);
        return Object.assign(data, history.sample(data.gLat, data.gLong, data.valid));
    };
    const recentBytes = [];
    for (; frame < 50; frame++) {
        const before = client.wireBytes;
        tick();
        recentBytes.push(client.wireBytes - before);
        if (recentBytes.length > 10) recentBytes.shift();
        const bytesInWindow = recentBytes.reduce((sum, bytes) => sum + bytes, 0);
        peakBytes = Math.max(peakBytes, bytesInWindow);
        assert(bytesInWindow <= 5500 * 1024,
            'SPORT demo data stays within the one-second upload budget');
    }
    const preferences = require('./settings').defaults();
    handlers.message({type: 'widget-settings', config: preferences});
    assert.strictEqual(ambientLight.config, preferences);
    const configuredFrame = client.uploads[client.uploads.length - 1];
    assert(!configuredFrame.data.equals(replacement.data), 'settings IPC immediately changes the real widget output');
    const savedShape = client.layers.get(configuredFrame.ref);
    assert.equal(savedShape.opts.w, 840, 'settings do not replace the registered widget or resize its target');
    for (const type of ['data', 'g']) {
        const custom = require('./settings').defaults();
        custom.modes.sport.columns = Array.from({length: 3}, () => type === 'data'
            ? {type: 'data', metrics: ['oil', 'coolant', 'boost', 'fuelRail']} : {type: 'g'});
        custom.modes.sport.primary = null;
        handlers.message({type: 'widget-settings', config: custom});
        const bytes = [];
        for (let i = 0; i < 30; i++) {
            const before = client.wireBytes;
            tick(); frame++;
            bytes.push(client.wireBytes - before);
            if (bytes.length > 10) bytes.shift();
            assert(bytes.reduce((a, b) => a + b, 0) <= 5500 * 1024, 'configured cards fit the one-second upload budget');
        }
    }
    for (const interval of [240, 1080, 1560, 2400]) {
        handlers.message({type: 'widget-settings', config: Object.assign({}, preferences, {obdCoexistence: true, obdIntervalMs: interval})});
        assert.deepStrictEqual(probe.coexistence.pop(), [true, interval]);
    }
    handlers.message({type: 'widget-settings', config: undefined});
    assert.deepStrictEqual(probe.coexistence.pop(), [false, undefined]);
    sampleData = data => data;

    await new Promise(setImmediate);
    assert(probe.started);
    assert(ambientLight.started, 'ambient status observation starts independently of the settings');
    assert(warnings.some(w => w.includes('missing FES')) && warnings.some(w => w.includes('BasicDataSet unavailable')));
    assert(warnings.some(w => w.includes('accelerator pedal unavailable')), 'missing new optional provider leaves the existing probe active');
    assert(watched.has('de.bmw.infotainment.vehicle.CDS') && watched.has('de.bmw.infotainment.vehicle.TPMS'));
    const cds = watched.get('de.bmw.infotainment.vehicle.CDS').fields;
    assert(cds.statusEngineTemperature && cds.statusEngineSpeed2 && cds.statusBattery2);
    const vehicle = watched.get('de.bmw.infotainment.vehicle.Vehicle2').fields;
    assert(vehicle.statusCarSpeed2 && vehicle.statusDisplayKombi, 'mode and speed share the Vehicle2 proxy');
    assert(watched.get('de.bmw.chassis.SteeringAngle').fields.ActualSteeringAngleDriver);
    assert(watched.get('de.bmw.infrastructure.EnvironmentalInformation').fields.ExteriorTemperature);
    assert(watched.get('de.bmw.infotainment.KombiIF').fields.statusRangeTankStatus);
    const tasu = watched.get('com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu');
    assert.strictEqual(tasu.instance, 'SystemFunctionsInternalTasuInst1');
    assert.strictEqual(tasu.opts, undefined, 'TASU keeps its subscription without polling');
    assert.strictEqual(watched.get('de.bmw.infrastructure.ActivationWireExtDiag').opts.pollMs, 2000);
    assert.deepStrictEqual(probe.observed, [['extDiagStatus', { statusConnectionHSFZ: 1 }], ['tasuModeStatus', 0]]);
    client.emit('target', 'widget1', 'shown');
    client.emit('target', 'widget', 'shown');
    client.emit('target', 'widget', 'offered');
    client.emit('target', 'widget', 'shown');
    client.emit('disconnected');
    assert.deepStrictEqual(probe.visible, [false, false, true, false, true, false], 'only this target in shown state enables the probe');
    handlers.message({ type: 'power-state', state: 'FULL_ON_USER_ON' });
    handlers.message({ type: 'power-state', state: 'SHUTDOWN_MODE_USER_OFF' });
    handlers.message({ type: 'power-state', state: 'FULL_ON_USER_ON' });
    handlers.disconnect();
    assert.deepStrictEqual(probe.power, ['FULL_ON_USER_ON', 'SHUTDOWN_MODE_USER_OFF', 'FULL_ON_USER_ON', null]);
    tick();
    assert.strictEqual(probeWake, undefined, 'an idle probe schedules no wake');
    probeNow = 0;
    probe.due = 25;
    probe.onLiveFailure();
    const wake = probeWake;
    assert.strictEqual(wake.ms, 25, 'a diagnostic failure arms the wake before the next main tick');
    tick();
    assert.strictEqual(probeWake, wake);
    probeWake = undefined;
    const beforeWake = { ticks: probe.ticks, renders };
    probeNow = 15;
    wake.fn();
    assert.strictEqual(probe.ticks, beforeWake.ticks + 1);
    assert.strictEqual(renders, beforeWake.renders, 'a probe wake does not render');
    assert.strictEqual(probeWake.ms, 10, 'wake callback renews the remaining sub-100ms deadline');
    handlers.SIGTERM();
    assert.strictEqual(probeWake, undefined, 'shutdown cancels the pending wake');
    assert(probe.stopped);
    assert(ambientLight.stopped);
    for (let i = 0; i < 20 && exitCode === undefined; i++) await Promise.resolve();
    assert.strictEqual(exitCode, 0);

    modeChanged = null;
    context.module.exports.run(__dirname, 'widget1');
    for (let i = 0; i < 30 && !modeChanged; i++) await Promise.resolve();
    modeChanged({ statusDisplayInstrumentPackM: 1 }); tick();
    assert.equal(Array.from(client.layers.values())[0].opts.target, 'widget1', 'same UI runs on a second registered target');
    async function verifyReveal(mode, name, config) {
        const sport = mode === 'sport', step = sport ? 100 : 200;
        const start = now, state = Object.assign({}, initial, {mode});
        const history = new GHistory(() => now);
        let snapshot;
        function advanceData() {
            const live = sample(state, (now - start) / 1000);
            snapshot = Object.freeze(Object.assign(live, history.sample(live.gLat, live.gLong, live.valid)));
        }
        advanceData();
        fixture = {snapshot: () => snapshot};
        modeChanged = null;
        context.module.exports.run(__dirname, 'widget');
        for (let i = 0; i < 30 && !modeChanged; i++) await Promise.resolve();
        if (config) handlers.message({type:'widget-settings', config});
        modeChanged({statusDisplayInstrumentPackM: sport ? 2 : 1});
        const openingCount = widget.backdropSpec(config) ? 2 : 1;
        const ref = client.uploads[openingCount - 1].ref, layer = client.layers.get(ref);
        const ambient = name === 'cyber' || name.startsWith('mecha');
        const frameTop = widget.frameTop(config, mode);
        const control = new Canvas(layer.iw, layer.ih + frameTop);
        const cropped = () => Buffer.from(control.d.subarray(frameTop * control.w * 4));
        const buckets = [];
        let lastBytes = 0, introPeak = 0, steadyPeak = 0;
        assert.strictEqual(renderedSample.intro, 0, 'prewarm prepares the opening sweep frame');
        client.layerState(ref, 'shown');
        client.emit('target', 'widget1', 'shown');
        assert.equal(client.uploads.length, openingCount);
        client.emit('target', 'widget', 'shown');
        assert.strictEqual(renderedSample.intro, 0);
        buckets.push({ms:0, bytes:client.wireBytes});
        lastBytes = client.wireBytes;
        const pause = require('./framework/widgets/runtime').sweepDelay(client.wireBytes);
        assert.strictEqual(sweepWake.at, start + pause);
        now = start + pause;
        advanceSweep();
        const schedule = [];
        for (let ms = 0; ms <= 5000; ms += 100) schedule.push(ms);
        const frames = Math.round(SWEEP_MS / SWEEP_FRAME_MS), sweepTimes = new Set([0]);
        for (let i = 1; i < frames; i++) sweepTimes.add(Math.round(i * SWEEP_MS / frames));
        schedule.push(...sweepTimes);
        for (const ms of Array.from(new Set(schedule)).sort((a, b) => a - b)) {
            now = start + pause + ms;
            if (ms && ms % 100 === 0) { advanceData(); mainTick(); }
            advanceSweep();
            if (ms === 400 || ms === 1200) {
                const before = renders;
                client.emit('target', 'widget', 'offered');
                client.emit('target', 'widget', 'shown');
                assert.equal(renders, before, 'widget navigation never restarts the sweep');
            }
            if (sweepTimes.has(ms) || ms >= SWEEP_MS && (ms - SWEEP_MS) % step === 0) {
                if (ms < SWEEP_MS) assert.equal(renderedSample.intro, ms / SWEEP_MS);
                else if (ambient) assert.deepStrictEqual(Object.assign({}, renderedSample),
                    Object.assign({}, snapshot, {ambientMs: context.process.uptime() * 1000}), 'ambient effects use the monotonic timestamp');
                else assert.strictEqual(renderedSample, snapshot, 'steady state passes the original snapshot through');
                // Reconstructing every normal draw also checks the final patch on the live layer.
                const expected = Object.assign({}, snapshot);
                if (ms < SWEEP_MS) expected.intro = ms / SWEEP_MS;
                if (ambient) expected.ambientMs = context.process.uptime() * 1000;
                widget.render(control, expected, config);
                assert(layer.image.equals(cropped()), mode + ' patch reconstruction at ' + ms);
            }
            // The first window includes the full prewarm upload and the target-shown patch.
            buckets.push({ms: ms + pause, bytes: client.wireBytes - lastBytes});
            lastBytes = client.wireBytes;
            while (buckets[0].ms <= ms + pause - 1000) buckets.shift();
            const bytes = buckets.reduce((a, b) => a + b.bytes, 0);
            if (ms < SWEEP_MS + 1000) introPeak = Math.max(introPeak, bytes);
            else steadyPeak = Math.max(steadyPeak, bytes);
            assert(bytes < 5500 * 1024, mode + ' ' + name + ' at ' + ms + ' ms: ' + bytes / 1024 + ' KiB/s');
        }
        const before = client.wireBytes;
        for (let i = 0; i < 10; i++) tick();
        assert.equal(client.wireBytes, before, 'unchanged data uploads zero bytes');
        if (ambient) {
            handlers.message({type:'widget-settings', config: Object.assign({}, config, {theme:'stock'})});
            const replacement = client.uploads[client.uploads.length - 1];
            assert.notStrictEqual(replacement.ref, ref, 'changing the crop opens a replacement image');
            assert.equal(client.layers.get(replacement.ref).ih, control.h - widget.frameTop(null, mode));
            assert(client.layers.has(ref), 'the full-height image remains until the replacement is visible');
            client.layerState(replacement.ref, 'shown');
            assert(!client.layers.has(ref));
            handlers.SIGTERM();
            return;
        }
        handlers.message({type:'power-state', state:'SLEEP_MODE_ALL_OFF'});
        client.emit('target', 'widget', 'shown');
        assert.strictEqual(renderedSample, snapshot);
        handlers.message({type:'power-state', state:'FULL_ON_USER_ON'});
        client.emit('target', 'widget', 'shown');
        assert.equal(renderedSample.intro, 0, 'the next ignition rearms first appearance');
        if (name === 'default') {
            modeChanged({statusDisplayInstrumentPackM:'KEINE_AENDERUNG'});
            const traffic = [client.wireBytes - before];
            let deferred = false;
            for (let ms = 100; ms <= 1800; ms += 100) {
                now += 100;
                const ink = [Math.min(ms / 100, 9), 0, 0, 255];
                paint = canvas => canvas.clear(ink);
                const previous = client.wireBytes;
                tick();
                traffic.push(client.wireBytes - previous);
                if (traffic.length > 10) traffic.shift();
                assert(traffic.reduce((a, b) => a + b, 0) <= 5500 * 1024, 'hard limit on full-surface changes');
                if (ms % step === 0 && ms < 900 && layer.image[0] !== ink[0]) deferred = true;
            }
            assert(deferred, 'excess traffic was coalesced');
            control.clear([9, 0, 0, 255]);
            assert(layer.image.equals(cropped()), 'latest pixels arrive after saturation');
            paint = () => {};
        }
        console.log(mode.toUpperCase() + ' ' + name + ' peak KiB/s: intro ' + (introPeak / 1024).toFixed(1) +
            ', steady ' + (steadyPeak / 1024).toFixed(1) + ', unchanged 0');
    }
    for (const mode of ['road', 'sport']) {
        await verifyReveal(mode, 'default', defaults());
        await verifyReveal(mode, 'legacy', undefined);
        await verifyReveal(mode, 'cyber', Object.assign(defaults(), {theme:'cyber'}));
        for (const theme of ['mecha', 'mecha_02', 'mecha_00', 'cyber_tunnel'])
            await verifyReveal(mode, theme, Object.assign(defaults(), {theme}));
        for (const count of [1, 2]) {
            const config = defaults();
            config.modes[mode].primary = 0;
            config.modes[mode].columns = Array.from({length:count}, () => ({type:'g'}));
            await verifyReveal(mode, count + ' large G', config);
        }
        for (const type of ['bars', 'compact', 'g', 'tyres']) {
            const config = defaults(), layout = config.modes[mode];
            layout.primary = null;
            layout.columns = [0, 1, 2].map(i => type === 'g' ? {type} : type === 'tyres' ? tyreCard() :
                dataCard(type === 'bars' ? ['rpm', 'boost', 'torque', 'pedal'] : catalog.slice(i * 7, i * 7 + 7).map(m => m.key)));
            await verifyReveal(mode, type, config);
        }
        const config = defaults();
        config.modes[mode].columns[1] = {type:'carplay'};
        await verifyReveal(mode, 'carplay', config);
    }
    fixture = undefined;
    modeChanged = null;
    context.process.env.CARPLAY_FEED_SOCK = '/custom/carplay.sock';
    context.module.exports.run(__dirname, 'arcade87');
    for (let i = 0; i < 30 && !modeChanged; i++) await Promise.resolve();
    feedSocket.emit('connect');
    const connected = feedSocket.layout();
    assert.equal(connected.target, 'arcade87');
    assert.equal(connected.visible, false);
    assert.equal(connected.rect, null);
    const config = defaults();
    config.modes.road.columns[0] = {type:'carplay'};
    config.modes.sport.columns[1] = {type:'carplay'};
    handlers.message({type:'widget-settings', config});
    modeChanged({statusDisplayInstrumentPackM:1});
    const road = Array.from(client.layers.entries())[0];
    assert.strictEqual(road[1].opts.target, 'arcade87');
    client.layerState(road[0], 'shown');
    const alpha = (entry, v) => entry[1].image[(entry[1].iw * (v.y - (entry[1].opts.w === 840 ? 72 : 94)) + v.x) * 4 + 3];
    const roadWindow = widget.carplayViewport('road', config);
    const roadCard = geometry('road', config.modes.road)[0];
    client.emit('target', 'arcade87', 'shown');
    const intro = feedSocket.layout();
    assert.strictEqual(intro.introActive, true);
    assert.strictEqual(intro.mode, 'road');
    assert.deepStrictEqual(intro.rect, {
        x:590 + roadCard.x + 6, y:176 + roadCard.y + 8, w:(roadCard.w - 12) & ~3, h:(roadCard.h - 14) & ~3
    });
    feedSocket.state('ready', intro.revision);
    assert.equal(alpha(road, roadWindow), 255, 'matching ready during intro stays opaque');
    now = sweepWake.at;
    advanceSweep();
    now += SWEEP_MS;
    tick(); tick();
    const live = feedSocket.layout();
    assert(!live.introActive && live.revision > intro.revision);
    feedSocket.state('ready', intro.revision);
    assert.equal(alpha(road, roadWindow), 255, 'stale ready cannot open the window');
    feedSocket.state('ready', live.revision);
    assert.equal(alpha(road, roadWindow), 0);
    const lastPixel = {x:roadWindow.x + roadWindow.w - 1, y:roadWindow.y + roadWindow.h - 1};
    assert.equal(alpha(road, lastPixel), 0, 'the ready layer opens the far corner of the expanded viewport');
    assert(alpha(road, {x:lastPixel.x + 1, y:lastPixel.y}) > 0, 'the rim outside the feed stays visible');
    feedSocket.state('waiting', live.revision);
    assert.equal(alpha(road, roadWindow), 255);
    feedSocket.state('ready', live.revision);
    assert.equal(alpha(road, roadWindow), 0);
    const moved = defaults();
    moved.modes.road.columns[2] = {type:'carplay'};
    moved.modes.sport.columns[1] = {type:'carplay'};
    handlers.message({type:'widget-settings', config:moved});
    const movedWindow = widget.carplayViewport('road', moved), movedLayout = feedSocket.layout();
    assert(movedLayout.revision > live.revision);
    feedSocket.state('ready', live.revision);
    assert.equal(alpha(road, movedWindow), 255);
    feedSocket.state('ready', movedLayout.revision);
    assert.equal(alpha(road, movedWindow), 0);
    modeChanged({statusDisplayInstrumentPackM:2});
    const sportLayer = Array.from(client.layers.entries()).find(entry => entry[0] !== road[0]);
    const sportWindow = widget.carplayViewport('sport', moved), sportLayout = feedSocket.layout();
    assert.equal(alpha(road, movedWindow), 255, 'old layer is opaque while replacement prewarms');
    assert.deepStrictEqual(sportLayout.rect, Object.assign({}, sportWindow, {x:690 + sportWindow.x, y:198 + sportWindow.y}));
    client.layerState(sportLayer[0], 'shown');
    feedSocket.state('ready', sportLayout.revision);
    assert.equal(alpha(sportLayer, sportWindow), 0);
    feedSocket.state('offline', sportLayout.revision);
    assert.equal(alpha(sportLayer, sportWindow), 255);
    feedSocket.state('ready', sportLayout.revision);
    now += 1000;
    tick(); // Allow the intro upload budget to expire before checking the reopened window.
    assert.equal(alpha(sportLayer, sportWindow), 0);
    feedSocket.destroy();
    assert.equal(alpha(sportLayer, sportWindow), 255, 'disconnect seals the window immediately');
    feedSocket.state('ready', sportLayout.revision);
    assert.equal(alpha(sportLayer, sportWindow), 255, 'the closed socket cannot reopen the window');
    assert.equal(feedWake.ms, 1000);
    now += feedWake.ms;
    feedWake.fn();
    feedSocket.emit('error', Error('feed unavailable'));
    assert.equal(feedWake.ms, 2000);
    now += feedWake.ms;
    feedWake.fn();
    feedSocket.emit('connect');
    const reconnected = feedSocket.layout();
    assert(reconnected.revision > sportLayout.revision);
    feedSocket.state('ready', sportLayout.revision);
    assert.equal(alpha(sportLayer, sportWindow), 255);
    feedSocket.state('ready', reconnected.revision);
    assert.equal(alpha(sportLayer, sportWindow), 0);
    handlers.message({type:'widget-sweep'});
    assert.strictEqual(feedSocket.layout().revision, reconnected.revision, 'preview does not renegotiate the live viewport');
    assert.equal(alpha(sportLayer, sportWindow), 0, 'a manual sweep leaves the feed visible');
    client.emit('target', 'arcade87', 'offered');
    assert.equal(alpha(sportLayer, sportWindow), 255);
    assert.strictEqual(feedSocket.layout().visible, false);
    assert.strictEqual(feedSocket.layout().rect, null);
    now += 2200;
    const aero=Object.assign(defaults(),{theme:'aerogp'});
    aero.modes.sport.columns[1]={type:'carplay'};
    modeChanged({statusDisplayInstrumentPackM:2});
    client.emit('target','arcade87','shown');
    handlers.message({type:'widget-settings',config:aero});
    const entries=Array.from(client.layers.entries());
    const bg=entries.find(pair=>pair[1].opts.w===1376);
    const hud=entries.find(pair=>pair[1].opts.z===1);
    assert.deepStrictEqual([bg[1].iw,bg[1].ih,bg[1].fps || bg[1].opts.fps],[688,313,1]);
    client.layerState(hud[0],'shown');
    const uploadCount=()=>client.uploads.filter(u=>u.ref===bg[0]).length;
    assert.strictEqual(uploadCount(),1);
    now+=SWEEP_MS;
    tick(); tick();
    assert.strictEqual(uploadCount(),1);
    const liveSlot=feedSocket.layout();
    feedSocket.state('ready',liveSlot.revision);
    const slot=widget.carplayViewport('sport',aero);
    assert.strictEqual(hud[1].image[4*(slot.y*hud[1].iw+slot.x)+3],0);
    const texel=4*(Math.floor((liveSlot.rect.y-166)/2)*688+Math.floor((liveSlot.rect.x-392)/2))+3;
    assert.strictEqual(bg[1].image[texel],0);
    feedSocket.state('waiting',liveSlot.revision);
    assert.strictEqual(bg[1].image[texel],255);
    assert(hud[1].image[4*(slot.y*hud[1].iw+slot.x)+3]>0);
    assert.strictEqual(uploadCount(),3);
    now+=2000;
    modeChanged({statusDisplayInstrumentPackM:1});
    assert.strictEqual(uploadCount(),3);
    handlers.message({type:'widget-settings',config:defaults()});
    assert(!client.layers.has(bg[0]));
    handlers.SIGTERM();
    console.log('PASS: CarPlay absolute layouts, intro, stale revision, waiting/offline, move, mode switch, visibility, disconnect and reconnect');
    console.log('PASS: expanded ROAD/SPORT geometry and cadence, cold-start layer continuity, reconnect full frames, dirty RGBA, bandwidth, refusal recovery, subscriptions, IPC gate and probe wake');
    console.log('SPORT peak one-second upload: ' + (peakBytes / 1024).toFixed(1) + ' KiB/s (limit 5500 KiB/s)');
})().catch(e => { console.error(e); process.exitCode = 1; });
