'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm'), EventEmitter = require('events');
const { sweepDelay, createUploadBudget, UPLOAD_BYTES_PER_SECOND, SWEEP_MS, SWEEP_FRAME_MS } = require('./runtime');
const { Canvas } = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const { VehicleData } = require('../../vehicle-data');
const { defaults } = require('../../settings');

async function launch(ignitionSweep, dual, blockAfterBackground, initialPower = 'FULL_ON_USER_ON') {
    let now = 100000, wallOffset = 0, renderer, timer, sweep;
    const data = new VehicleData(() => now);
    const frames = [], uploads = [];
    let message;
    let nextRef = 0;
    class Renderer extends EventEmitter {
        constructor() { super(); renderer = this; this.ready = true; }
        connect() {}
        image() { return ++nextRef; }
        drop() {}
        set() {}
        pixels(ref, rects, pixels) {
            uploads.push({at:now, bytes:pixels.length, ref});
            if (blockAfterBackground && pixels.length === 1120*448*4) this.blocked = true;
            return true;
        }
    }
    const app = new EventEmitter();
    app.env = {CLUB_KIT: '/kit'};
    app.uptime = () => now / 1000;
    app.send = () => {};
    const field = (field, value) => message({type: 'field', field, value, tUs: now * 1000});
    const plugin = {
        backdropSpec: config => dual && config.theme === 'aerogp' ? {x:10,y:20,w:448,h:448,iw:1120,ih:448} : null,
        renderBackdrop: cv => { cv.d.fill(1); return true; },
        supportsSweep: config => config.theme !== 'calibrate',
        createData: () => data,
        render(canvas, data, config) { if (dual) canvas.d.fill(config.theme.charCodeAt(0)); frames.push({at: now, intro: data.intro, theme: config && config.theme}); }
    };
    const runtime = vm.runInNewContext('(function(require, module) {' +
        fs.readFileSync(path.join(__dirname, 'runtime.js'), 'utf8') + '\n})', {
        process: app, console: {log() {}, error(e) { throw e; }}, Buffer, Date: {now: () => now + wallOffset},
        setInterval(fn, ms) { assert.strictEqual(ms, 100); timer = fn; },
        setTimeout(fn, ms) { assert(fn.name === 'beginSweep' || ms <= 40); return sweep = {fn, at: now + ms}; },
        clearTimeout(id) { if (sweep === id) sweep = null; }
    });
    const module = {exports: {}};
    runtime(name => {
        if (name === '/widget/app.json') return {id: 'sweep', preferences: 'settings.js', vehicle: 'widget.js'};
        if (name === '/widget/widget.js') return plugin;
        if (name === './state') return {appState() {}};
        if (name === '/kit/canvas') return {Canvas};
        if (name === './telemetry-ipc') return {
            nowUs: () => now * 1000, displayMode: require('./telemetry-ipc').displayMode,
            connect(handlers) { message = handlers.message; return {send() {}, close() {}}; }
        };
        if (name.endsWith('/cluster_render_client')) return {ClusterRender: Renderer};
        return require(name);
    }, module);
    module.exports.run('/widget', 'widget');
    await new Promise(setImmediate);
    if (initialPower) {
        message({type: 'snapshot', v: 1, fields: [], diag: [],
            power: {value: initialPower, tUs: now * 1000}, mode: {value: 'road', tUs: now * 1000}});
    }
    const config = defaults();
    config.ignitionSweep = ignitionSweep;
    const update = () => app.emit('message', {type: 'widget-settings', config: JSON.parse(JSON.stringify(config))});
    const show = state => renderer.emit('target', 'widget', state);
    const mode = () => field('statusDisplayKombi', {statusDisplayInstrumentPackM: 1});
    const elapsed = ms => {
        const end = now + ms;
        while (sweep && sweep.at <= end) {
            const pending = sweep;
            sweep = null;
            now = pending.at;
            pending.fn();
        }
        now = end;
        mode();
        timer();
    };
    mode();
    frames.length = 0;
    show('shown');
    assert(!frames.length, 'waits for the saved preference before first display');
    update();
    return {
        data, setWallOffset(ms) { wallOffset = ms; },
        restore(samples) {
            message({type: 'snapshot', v: 1, fields: samples.map(([field, value, age]) =>
                ({field, value, tUs: (now - age) * 1000})), diag: [], power: null,
                mode: {value: 'road', tUs: now * 1000}});
        },
        config, frames, update, show, elapsed, uploads, layerCount: () => nextRef,
        wake: () => sweep, drain: () => { renderer.blocked = false; },
        latest: () => frames[frames.length - 1],
        preview: () => app.emit('message', {type: 'widget-sweep'}),
        power: state => app.emit('message', {type: 'power-state', state}),
        rpm: n => field('statusEngineSpeed2', {actualValueRPMEngineCrankshaft: 4 * n}),
        engine: statusCombustionEngine => field('basicDataSet', {statusCombustionEngine})
    };
}

(async () => {
    const first = await launch(true);
    assert.strictEqual(first.latest().intro, 0);
    const pause = sweepDelay(first.uploads[0].bytes + 19);
    assert.strictEqual(pause, 738);
    first.elapsed(pause - 1);
    assert.strictEqual(first.latest().intro, 0);
    first.elapsed(1);
    const count = first.frames.length, startedAt = first.latest().at + pause;
    let last = 0, samples = 0;
    while (first.wake().at < startedAt + SWEEP_MS) {
        const at = first.wake().at - startedAt;
        assert(at - last >= 34 && at - last <= 40);
        first.elapsed(at - last);
        assert.strictEqual(first.latest().intro, at / SWEEP_MS);
        last = at;
        samples++;
    }
    assert.strictEqual(first.frames.length, count + samples, 'only the sweep clock draws while active');
    assert(SWEEP_MS - last >= 34 && SWEEP_MS - last <= 40, 'final sample has its own 30 Hz refresh');
    first.elapsed(SWEEP_MS - last);
    assert.strictEqual(first.latest().at - startedAt, 1200);
    assert.strictEqual(first.latest().intro, undefined, 'the final frame hands off to live data');
    first.elapsed(100);
    first.elapsed(100);
    assert.strictEqual(first.latest().intro, undefined, 'the final frame hands off to live data');

    const controls = await launch(false);
    assert.strictEqual(controls.latest().intro, undefined);
    controls.engine('MOTOR_STEHT');
    controls.engine('MOTOR_STARTET');
    assert.strictEqual(controls.latest().intro, undefined);
    controls.preview();
    assert.strictEqual(controls.latest().intro, 0, 'manual preview works with the ignition setting off');
    controls.elapsed(200);
    controls.config.theme = 'mecha';
    controls.update();
    assert.strictEqual(controls.latest().intro, 0, 'a theme change restarts preview immediately');
    assert.strictEqual(controls.latest().theme, 'mecha');
    controls.elapsed(200);
    controls.update();
    assert.strictEqual(controls.latest().intro, 200 / SWEEP_MS, 're-saving the same theme does not restart a preview');
    controls.show('hidden');
    const before = controls.frames.length;
    controls.preview();
    assert.strictEqual(controls.frames.length, before);
    controls.show('shown');
    controls.power('SHUTDOWN_MODE_USER_OFF');
    controls.preview();
    assert.strictEqual(controls.frames.length, before);

    for (const wake of ['ENTERTAINMENT_MODE_USER_ON', 'FULL_ON_USER_ON']) {
        for (const firstPower of [null, 'SIGNAL_INVALID', 'WELCOME_SCREEN']) {
            const cold = await launch(false, false, false, firstPower);
            for (const invalid of ['SIGNAL_INVALID', '', 255]) {
                cold.power(invalid);
                cold.elapsed(100);
                assert.strictEqual(cold.layerCount(), 0, String(firstPower) + ' followed by ' + invalid);
                assert.strictEqual(cold.uploads.length, 0);
            }
            cold.power(wake);
            assert.strictEqual(cold.layerCount(), 1, wake + ' creates the first layer');
        }
    }

    const ignition = await launch(true);
    ignition.elapsed(2400);
    ignition.rpm(0);
    ignition.engine('MOTOR_STARTET');
    assert.strictEqual(ignition.latest().intro, 0, 'the initial stopped engine can crank immediately');
    ignition.rpm(800);
    ignition.engine('MOTOR_LAEUFT');
    ignition.elapsed(1600);
    ignition.rpm(0);
    ignition.engine('MOTOR_STEHT');
    ignition.elapsed(3000);
    const cooldown = ignition.frames.length;
    ignition.rpm(800);
    assert.strictEqual(ignition.frames.length, cooldown, '15 second cooldown');
    ignition.engine('MOTOR_LAEUFT');
    ignition.elapsed(12000);
    ignition.rpm(0);
    ignition.engine(0);
    ignition.elapsed(2900);
    const shortStop = ignition.frames.length;
    ignition.rpm(800);
    assert.strictEqual(ignition.frames.length, shortStop, 'a short stop does not arm ignition');
    ignition.engine(2);
    ignition.rpm(0);
    ignition.elapsed(3000);
    const belowThreshold = ignition.frames.length;
    ignition.rpm(349);
    assert.strictEqual(ignition.frames.length, belowThreshold);
    ignition.rpm(350);
    assert.strictEqual(ignition.latest().intro, 0, 'RPM fallback detects a qualified stop/start');

    const restored = await launch(true);
    restored.elapsed(2400);
    restored.rpm(0);
    for (const age of [6001, 10]) {
        restored.restore([['statusEngineSpeed2', {actualValueRPMEngineCrankshaft: 3600}, age]]);
        assert.strictEqual(restored.data.engine().rpm, age > 6000 ? null : 900);
        restored.elapsed(100);
        assert.strictEqual(restored.latest().intro, undefined, 'snapshot is not a new ignition');
    }
    restored.rpm(900);
    assert.strictEqual(restored.latest().intro, undefined, 'first live sample after a running snapshot stays live');

    restored.restore([['statusEngineSpeed2', {actualValueRPMEngineCrankshaft: 3600}, 5990]]);
    restored.setWallOffset(-86400000);
    restored.elapsed(11);
    assert.strictEqual(restored.data.engine().rpm, null, 'wall-clock correction cannot revive expired telemetry');

    const blocked = await launch(false, true, true);
    blocked.elapsed(1100);
    blocked.config.theme = 'aerogp';
    blocked.update();
    assert(!blocked.wake());
    blocked.elapsed(1300);
    assert(!blocked.wake(), 'queued foreground cannot start the clock');
    blocked.drain();
    blocked.elapsed(100);
    assert.strictEqual(blocked.wake().at - blocked.latest().at, 950);

    const partial = await launch(false, true);
    partial.config.theme = 'aerogp';
    partial.update();
    assert.strictEqual(partial.uploads.length, 2, 'only the new background fits after stock');
    assert(!partial.wake());
    partial.elapsed(1000);
    assert.strictEqual(partial.uploads.length, 3);
    assert.strictEqual(partial.wake().at - partial.latest().at, 950, 'count both accepted layers across retries');

    const rapid = await launch(false, true);
    rapid.elapsed(1000);
    rapid.config.theme = 'aerogp';
    rapid.update();
    const stale = rapid.wake();
    assert.strictEqual(stale.at - rapid.latest().at, 950);
    rapid.elapsed(140);
    rapid.config.theme = 'cyber';
    rapid.update();
    assert(!rapid.wake(), 'foreground rejected by the shared JS budget');
    const held = rapid.uploads.length;
    rapid.elapsed(859);
    assert.strictEqual(rapid.uploads.length, held);
    stale.fn();
    assert(!rapid.wake(), 'a queued callback from an older generation is harmless');
    rapid.elapsed(1);
    assert.strictEqual(rapid.wake().at - rapid.latest().at, 738);
    const canceled = rapid.wake();
    rapid.preview();
    canceled.fn();
    rapid.elapsed(SWEEP_FRAME_MS);
    assert.strictEqual(rapid.latest().intro, SWEEP_FRAME_MS / SWEEP_MS);
    rapid.config.theme = 'calibrate';
    rapid.update();
    rapid.preview();
    assert(!rapid.wake());
    assert.strictEqual(rapid.latest().intro, undefined);
    rapid.elapsed(1000);
    rapid.config.theme = 'aerogp';
    rapid.update();
    const hidden = rapid.wake();
    rapid.show('hidden');
    hidden.fn();
    assert(!rapid.wake());

    let now = 0;
    const budget = createUploadBudget(() => true, () => now);
    budget.protectThrough(2400);
    assert(!budget.send(1, null, Buffer.alloc(UPLOAD_BYTES_PER_SECOND - 19)), 'the exact limit is rejected');
    assert(budget.send(1, null, Buffer.alloc(UPLOAD_BYTES_PER_SECOND - 20)));
    now = 999;
    assert(!budget.send(1, null, Buffer.alloc(1)));
    now = 1000;
    assert(budget.send(1, null, Buffer.alloc(1)));
    console.log('PASS: 1.2 s sweep at <= 40 ms, switch and manual preview, ignition debounce, cooldown and strict byte cap');
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
