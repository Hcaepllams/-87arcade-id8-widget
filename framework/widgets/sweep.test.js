'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm'), EventEmitter = require('events');
const { createUploadBudget, UPLOAD_BYTES_PER_SECOND, SWEEP_MS, SWEEP_FRAME_MS } = require('./runtime');
const { Canvas } = require('../../idrive7-apps/kit/runtime/canvas');
const { VehicleData, definitions } = require('../../apps/club-dashboard/vehicle-data');
const { defaults } = require('../../apps/club-dashboard/settings');

async function launch(ignitionSweep) {
    let now = 100000, renderer, timer, sweep;
    const frames = [], fields = {};
    class Renderer extends EventEmitter {
        constructor() { super(); renderer = this; this.ready = true; }
        connect() {}
        image(options) { assert.strictEqual(options.fps, 30); return 1; }
        pixels() { return true; }
    }
    const app = new EventEmitter();
    app.env = {CLUB_KIT: '/kit'};
    app.uptime = () => now / 1000;
    app.send = () => {};
    const kit = {watch: async (iface, instance, members) => { Object.assign(fields, members); return {}; }};
    const plugin = {
        signals: definitions,
        createData: () => new VehicleData(() => now),
        render(canvas, data, config) { frames.push({at: now, intro: data.intro, theme: config && config.theme}); }
    };
    const runtime = vm.runInNewContext('(function(require, module) {' +
        fs.readFileSync(path.join(__dirname, 'runtime.js'), 'utf8') + '\n})', {
        process: app, console: {log() {}, error(e) { throw e; }}, Buffer, Date: {now: () => now},
        setInterval(fn, ms) { assert.strictEqual(ms, 100); timer = fn; },
        setTimeout(fn, ms) { assert(ms <= 40); return sweep = {fn, at: now + ms}; },
        clearTimeout(id) { if (sweep === id) sweep = null; }
    });
    const module = {exports: {}};
    runtime(name => {
        if (name === '/widget/app.json') return {id: 'sweep', preferences: 'settings.js', vehicle: 'widget.js'};
        if (name === '/widget/widget.js') return plugin;
        if (name === './state') return {appState() {}};
        if (name === '/kit/canvas') return {Canvas};
        if (name === '/kit/signals') return kit;
        if (name.endsWith('/cluster_render_client')) return {ClusterRender: Renderer};
        return require(name);
    }, module);
    module.exports.run('/widget', 'widget');
    await new Promise(setImmediate);
    const config = defaults();
    config.ignitionSweep = ignitionSweep;
    const update = () => app.emit('message', {type: 'widget-settings', config: JSON.parse(JSON.stringify(config))});
    const show = state => renderer.emit('target', 'widget', state);
    const mode = () => fields.statusDisplayKombi({statusDisplayInstrumentPackM: 1});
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
        config, frames, update, show, elapsed,
        latest: () => frames[frames.length - 1],
        preview: () => app.emit('message', {type: 'widget-sweep'}),
        power: state => app.emit('message', {type: 'power-state', state}),
        rpm: n => fields.statusEngineSpeed2({actualValueRPMEngineCrankshaft: 4 * n}),
        engine: statusCombustionEngine => fields.basicDataSet({statusCombustionEngine})
    };
}

(async () => {
    const first = await launch(true);
    assert.strictEqual(first.latest().intro, 0);
    const count = first.frames.length, startedAt = first.latest().at;
    let last = 0;
    for (let ms = SWEEP_FRAME_MS; ms < SWEEP_MS; ms += SWEEP_FRAME_MS) {
        first.elapsed(SWEEP_FRAME_MS);
        assert.strictEqual(first.latest().intro, ms / SWEEP_MS);
        last = ms;
    }
    assert.strictEqual(first.frames.length, count + last / SWEEP_FRAME_MS, 'only the sweep clock draws while active');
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

    const ignition = await launch(true);
    ignition.elapsed(1400);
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
