'use strict';
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const path = require('path');
const os = require('os');
const vm = require('vm');
const ipc = require('./telemetry-ipc');
const {fork, spawnSync} = require('child_process');
const EventEmitter = require('events');
const {VehicleData, definitions} = require('../../vehicle-data');
const {start} = require('./collector');
const releaseWorkspace = process.env.ARCADE_RELEASE_WORKSPACE;
const releaseApps = path.join(releaseWorkspace, 'apps');
const feeder = require(path.join(releaseWorkspace, 'private/nrf52840-rpm-bridge/mgu/mgu-rpm-feeder'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
    const deadline = Date.now() + 5000;
    while (!check()) { assert(Date.now() < deadline, 'timed out: ' + check); await delay(5); }
}
const noop = () => {};
const quiet = {open: noop, message: noop, close: noop};

async function testFraming(file) {
    const seen = [];
    const server = await ipc.listen(file, {
        open(send) { send({type: 'snapshot'}); },
        message(message) { seen.push(message); },
        close() {}
    });
    assert.strictEqual(fs.statSync(path.dirname(file)).mode & 511, 0o700);
    assert.strictEqual(fs.statSync(file).mode & 511, 0o600);
    const socket = net.connect(file);
    await new Promise(resolve => socket.once('data', resolve));
    const bytes = Buffer.from('"灯"\n1\n2\n{bad}\n3\n');
    socket.write(bytes.slice(0, 2));
    await new Promise(setImmediate);
    socket.write(bytes.slice(2));
    await new Promise(resolve => socket.once('close', resolve));
    assert.deepStrictEqual(seen, ['灯', 1, 2]);
    await server.close();
}

async function testBind(file) {
    async function occupied() {
        const error = await ipc.listen(file, quiet).then(() => null, e => e);
        assert(error && error.code === 'EADDRINUSE', error);
    }
    fs.writeFileSync(file, 'keep');
    await occupied();
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'keep');
    fs.renameSync(file, file + '.orig');
    fs.symlinkSync(file + '.orig', file);
    await occupied();
    assert(fs.lstatSync(file).isSymbolicLink());
    fs.unlinkSync(file);
    fs.unlinkSync(file + '.orig');
    const live = await ipc.listen(file, quiet);
    const ino = fs.statSync(file).ino;
    await occupied();
    assert.strictEqual(fs.statSync(file).ino, ino);
    await live.close();
    const result = spawnSync(process.execPath, ['-e',
        "require('net').createServer().listen(process.argv[1], () => process.kill(process.pid, 'SIGKILL'))", file]);
    assert.strictEqual(result.signal, 'SIGKILL');
    assert(fs.lstatSync(file).isSocket());
    // This host test runs without chown privileges. Change only the reported socket UID.
    const lstat = fs.lstatSync;
    try {
        fs.lstatSync = name => {
            const stat = lstat(name);
            if (name === file) stat.uid++;
            return stat;
        };
        await occupied();
    } finally { fs.lstatSync = lstat; }
    const recovered = await ipc.listen(file, quiet);
    await recovered.close();

    const dir = path.dirname(file);
    const fd = ipc.openDirectory(dir, process.getuid());
    assert.strictEqual(fs.fstatSync(fd).ino, fs.statSync(dir).ino);
    fs.closeSync(fd);
    assert.throws(() => ipc.openDirectory(dir, process.getuid() + 1));
    fs.chmodSync(dir, 0o777);
    assert.throws(() => ipc.openDirectory(dir, process.getuid()));
    fs.chmodSync(dir, 0o700);
    fs.symlinkSync(dir, file);
    assert.throws(() => ipc.openDirectory(file, process.getuid()));
    fs.unlinkSync(file);
}

async function testPeers(file) {
    let opened = 0, closed = 0, healthyMessages = 0, controls = 0, last;
    const server = await ipc.listen(file, {
        open(send) { opened++; send({type: 'snapshot'}); },
        message() { controls++; }, close() { closed++; }
    });
    const healthy = ipc.connect({message(msg) { healthyMessages++; last = msg.value; }});
    await until(() => healthyMessages === 1);
    const broken = net.connect(file);
    await new Promise(resolve => broken.once('data', resolve));
    broken.end('{"type":"control"}');
    await until(() => closed === 1);
    assert.strictEqual(controls, 0, 'incomplete line discarded');
    const bad = net.connect(file);
    await new Promise(resolve => bad.once('data', resolve));
    bad.end('{bad}\n{"type":"control"}\n');
    await until(() => closed === 2);
    assert.strictEqual(controls, 0);
    const slow = net.connect(file);
    slow.pause();
    await until(() => opened === 4);
    const payload = 'x'.repeat(8000);
    for (let i = 0; i < 2000 && closed === 2; i++) {
        const next = new Promise(resolve => setImmediate(resolve));
        server.broadcast({value: payload});
        await next;
    }
    await until(() => closed === 3);
    server.broadcast({value: 'end'});
    await until(() => last === 'end');
    assert.strictEqual(opened, 4, 'healthy peer stayed connected');
    slow.destroy();
    healthy.close();
    await server.close();
}

function renderer() {
    const data = new VehicleData(() => ipc.nowUs() / 1000);
    const app = new EventEmitter();
    app.env = {CLUB_KIT: '/kit'};
    app.exit = noop;
    const display = new EventEmitter();
    display.connect = display.close = noop;
    const plugin = {createData: () => data};
    const context = {process: app, module: {exports: {}}, console, Buffer, setInterval, clearInterval, setTimeout, clearTimeout,
        require(name) {
            if (name === './state') return {appState: noop};
            if (name === '/widget/app.json') return {id: 'test', vehicle: 'widget'};
            if (name === '/widget/widget') return plugin;
            if (name === '/kit/canvas') return {};
            if (name.endsWith('/cluster_render_client')) return {ClusterRender: function () { return display; }};
            return require(name);
        }};
    require('vm').runInNewContext(fs.readFileSync(require.resolve('./runtime'), 'utf8'), context);
    context.module.exports.run('/widget', 'widget');
    return {data, show: () => display.emit('target', 'widget', 'shown'), close: () => app.emit('SIGTERM'),
        settings: config => app.emit('message', {type: 'widget-settings', config})};
}

function feederChild() {
    const data = feeder.telemetry(noop);
    const client = feeder.connectTelemetry({
        resetSamples() { data.resetSamples(); process.send({type: 'snapshot'}); },
        receive(field, value, at, restoring) {
            data.receive(field, value, at, restoring);
            // End the measurement after the production feeder decoder has applied the sample.
            const latency = ipc.nowUs() - Math.round(at * 1000);
            if (field === 'statusEngineSpeed2') process.send({type: 'rpm', latency,
                line: data.line(ipc.nowUs() / 1000), restoring});
        }
    });
    process.on('disconnect', () => client.close());
}

function nativeFixture() {
    const watches = new Map(), fields = {}, calls = [], ambient = [];
    let respond, fail = false;
    const signals = {
        async watch(iface, instance, handlers, log, opts) {
            assert(!watches.has(iface), iface + ' duplicate proxy');
            watches.set(iface, {instance, cadence: opts && opts.pollMs});
            Object.assign(fields, handlers);
            return {available: true, shutdown: noop, proxy: {
                callMethod() {
                    calls.push(ipc.nowUs());
                    if (fail) return 'ERROR';
                    const frame = Buffer.from([0,0,0,0,0,0,0x12,0,0,0x62,0x58,0x0f,104]);
                    setImmediate(() => respond({udsResponse: frame}));
                    return 0;
                }
            }};
        },
        async proxy(iface) {
            assert(iface.endsWith('.ComfortFunctionIuK'));
            return {shutdown: noop, getValue: async () => ({statusModeAmbientePanoramicRoofInteriorLighting: 1}),
                setValue(field, value) { ambient.push(value); }};
        },
        async on(proxy, field, cb) {
            if (field === 'sendTasuResponse') respond = cb;
        },
        async onAvailable(proxy, cb) { cb(true); },
        async set(proxy, field, value) { return proxy.setValue(field, value); },
        async call(proxy, ...args) { return proxy.callMethod(...args); }
    };
    return {signals, watches, fields, calls, ambient, failRequests() { fail = true; }};
}

async function snapshot() {
    return new Promise(resolve => {
        const client = ipc.connect({message(msg) {
            assert.strictEqual(msg.type, 'snapshot');
            assert.strictEqual(msg.v, 1);
            client.close();
            resolve(msg);
        }});
    });
}

async function testFesPolling() {
    const native = nativeFixture(), watch = native.signals.watch;
    const g = 'statusSwitchDriveDynamicSport2', torque = 'statusActualValueTorque2';
    const requests = new Map([[g, []], [torque, []]]), events = new Map();
    let tick;
    const proxy = {
        init: async () => {},
        isAvailable: () => true,
        subscribe({name, onReceive}) { events.set(name, onReceive); },
        getValue(field, timeout) {
            assert.strictEqual(timeout, 3000);
            return new Promise(resolve => requests.get(field).push(resolve));
        }
    };
    const file = require.resolve(path.join(process.env.IDRIVE7_APPS, 'kit/runtime/signals'));
    const context = {module: {exports: {}}, __dirname: path.dirname(file), setImmediate,
        setInterval(fn, ms) { assert.strictEqual(ms, 500); tick = fn; },
        require(name) {
            if (name === 'someip') return {buildProxy: async () => proxy};
            if (name === 'fs') return {readFileSync: file => fs.readFileSync(
                path.join(releaseApps, 'club-dashboard/someipInterfaces', path.basename(file)))};
            return require(name);
        }};
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
    native.signals.watch = (iface, ...args) => iface.endsWith('.FES') ?
        context.module.exports.watch(iface, ...args) : watch(iface, ...args);
    const close = await start(releaseApps, native.signals, noop);
    const sample = (lat, long) => ({displayLateralAcceleration: lat, displayLongitudinalAcceleration: long});
    const power = native.fields.powerStateDetailed;
    const flush = () => new Promise(setImmediate);
    const poll = async () => { tick(); await flush(); };
    const latest = async field => (await snapshot()).fields.find(sample => sample.field === field);

    assert.strictEqual((await snapshot()).power, null);
    power('WELCOME_SCREEN');
    power('SIGNAL_INVALID');
    assert.strictEqual((await snapshot()).power.value, 'WELCOME_SCREEN');
    power('FULL_ON_USER_ON');

    requests.get(torque)[0]({actualValueTorqueCrankshaft: 2200});
    await flush();
    await poll();
    await poll();
    assert.strictEqual(requests.get(g).length, 1, 'slow FES getter stays single flight');
    assert.strictEqual(requests.get(torque).length, 2, 'torque keeps polling independently');
    events.get(g)(sample(180, 210));
    const pushed = await latest(g);
    requests.get(g)[0](sample(50, 370));
    await flush();
    assert.deepStrictEqual(await latest(g), pushed, 'late read cannot replace the event or its timestamp');

    await poll();
    assert.strictEqual(requests.get(g).length, 2);
    const view = renderer();
    await until(() => view.data.snapshot().gLat === 0.2);
    power('SHUTDOWN_MODE_USER_OFF');
    power('FULL_ON_USER_ON');
    await until(() => view.data.snapshot().gLat === null);
    requests.get(g)[1](sample(50, 370));
    await flush();
    assert.strictEqual(await latest(g), undefined, 'pre-trip poll cannot repopulate the snapshot');
    assert.strictEqual(view.data.snapshot().gLat, null);
    await poll();
    requests.get(g)[2](sample(190, 220));
    await until(() => view.data.snapshot().gLat === 0.1);
    assert.deepStrictEqual(view.data.snapshot().gEnvelope, [{lat: 0, long: 0}, {lat: 0.1, long: 0.2}]);
    view.close();
    await close();
    console.log('PASS FES single flight, event precedence and new-trip G envelope');
}

async function testCollector(file) {
    const apps = path.dirname(path.dirname(file)), power = [];
    fs.symlinkSync(path.resolve(__dirname, '../..'), path.join(apps, 'club-dashboard'));
    const native = nativeFixture();
    const close = await start(apps, native.signals, msg => power.push(msg));
    for (const [iface, name, , , options] of definitions) {
        assert(native.fields[name]);
        const expected = options && options.subscriptionOnly ? undefined : /\.(CDS2|FES)$/.test(iface) ? 500 : /TPMS$/.test(iface) ? 10000 : 2000;
        assert.deepStrictEqual(native.watches.get(iface), {instance: '1', cadence: expected});
    }
    assert.deepStrictEqual(native.watches.get('de.bmw.infotainment.lifecycle.lifecycle.Lifecycle'), {instance: 'Front', cadence: 2000});
    assert.deepStrictEqual(native.watches.get('com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'),
        {instance: 'SystemFunctionsInternalTasuInst1', cadence: undefined});
    assert.strictEqual(native.watches.get('de.bmw.infrastructure.ActivationWireExtDiag').cadence, 2000);
    const fields = native.fields;
    const rpm = value => fields.statusEngineSpeed2({actualValueRPMEngineCrankshaft: value * 4});
    fields.basicDataSet({valueTemperatureTransmissionOil: 49});
    fields.basicDataSet({valueTemperatureTransmissionOil: 48});
    rpm(700);
    fields.statusDisplayKombi({statusDisplayInstrumentPackM: 1});
    fields.statusDisplayKombi({statusDisplayInstrumentPackM: 'KEINE_AENDERUNG'});
    const first = await snapshot();
    const sample = first.fields.find(s => s.field === 'statusEngineSpeed2');
    assert.strictEqual(sample.ttlMs, 6000);
    assert.strictEqual(first.mode.value, 'road');
    const view = renderer();
    const child = fork(__filename, ['feeder'], {stdio: 'inherit'});
    const childExit = new Promise(resolve => child.once('exit', resolve));
    const messages = [];
    child.on('message', msg => messages.push(msg));
    await until(() => view.data.engine().rpm === 700 && messages.length === 2);
    assert.strictEqual(view.data.passiveStatus().BasicDataSet.value, 0);
    assert(messages[1].restoring && messages[1].line.startsWith('T 700 '));
    assert.strictEqual((await snapshot()).fields.find(s => s.field === sample.field).tUs, sample.tUs);
    view.settings({theme: 'stock'});
    view.settings({theme: 'cyber', ambientLightSync: true, obdCoexistence: true, obdIntervalMs: 240});
    await until(() => native.ambient.length === 1);
    view.show();
    await delay(250);
    assert.strictEqual(native.calls.length, 0, 'shown alone cannot start UDS');
    fields.powerStateDetailed('FULL_ON_USER_ON');
    assert.strictEqual(power[0].state, 'FULL_ON_USER_ON');
    await until(() => view.data.snapshot().iat === 30);
    const diag = (await snapshot()).diag[0];
    assert.strictEqual(diag.ttlMs, 20000);
    assert.strictEqual(diag.value, 30);
    native.failRequests();
    await until(() => view.data.snapshot().iat === null);
    assert.deepStrictEqual((await snapshot()).diag, []);

    const sportField = 'statusSwitchDriveDynamicSport2';
    fields[sportField]({displayLateralAcceleration: 220, displayLongitudinalAcceleration: 210});
    assert((await snapshot()).fields.some(s => s.field === sportField));
    fields.powerStateDetailed('SHUTDOWN_MODE_USER_OFF');
    let count = native.calls.length;
    await delay(300);
    assert.strictEqual(native.calls.length, count);
    fields.powerStateDetailed('FULL_ON_USER_ON');
    assert(!(await snapshot()).fields.some(s => s.field === sportField));
    await until(() => native.calls.length > count);
    view.close();
    await delay(40);
    count = native.calls.length;
    await delay(450);
    assert.strictEqual(native.calls.length, count, 'renderer disconnect revokes UDS while feeder stays connected');

    const secondView = renderer();
    const latencies = [];
    for (let i = 0; i < 1000; i++) {
        const reply = new Promise(resolve => child.once('message', resolve));
        rpm(1000 + i);
        const ack = await reply;
        assert(ack.type === 'rpm' && !ack.restoring && ack.line.startsWith('T ' + (1000 + i) + ' '));
        latencies.push(ack.latency);
    }
    await until(() => secondView.data.engine().rpm === 1999);
    latencies.sort((a, b) => a - b);
    assert(latencies[0] >= 0);
    console.log('collector -> feeder (1000 live RPM samples, microseconds): p50=%d p99=%d max=%d',
        latencies[499], latencies[989], latencies[999]);

    secondView.settings({theme: 'stock', obdCoexistence: true, obdIntervalMs: 240});
    secondView.show();
    await close();
    // Two failed connects before the new listener appears must still produce one connection per client.
    await delay(2150);
    const replacement = nativeFixture();
    const closeAgain = await start(apps, replacement.signals, noop);
    replacement.fields.powerStateDetailed('FULL_ON_USER_ON');
    await until(() => messages.filter(m => m.type === 'snapshot').length === 2 && replacement.calls.length);
    assert.strictEqual(secondView.data.engine().rpm, null, 'snapshot replaces missing fields');
    await until(() => secondView.data.snapshot().iat === 30);
    assert.strictEqual(secondView.data.snapshot().iat, 30, 'renderer reconnect resends shown and settings');
    assert.strictEqual((await snapshot()).diag[0].ttlMs, 20000);
    replacement.fields.statusEngineSpeed2({actualValueRPMEngineCrankshaft: 3200});
    await until(() => messages[messages.length - 1].line && messages[messages.length - 1].line.startsWith('T 800 '));
    secondView.close();
    child.disconnect();
    assert.strictEqual(await childExit, 0);
    await closeAgain();
}

async function main() {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-'));
    const file = process.env.ID8_TELEMETRY_SOCKET = path.join(tmp, 'state', 'v.sock');
    process.env.ID8_DIAG_LOG = path.join(tmp, 'diag');
    try {
        await testFraming(file);
        await testBind(file);
        await testPeers(file);
        await testCollector(file);
        await testFesPolling();
        console.log('PASS framing, socket ownership and recovery, per-peer backpressure, renderer and feeder, power, diagnostic clear and reconnect');
    } finally {
        const dashboard = path.join(tmp, 'club-dashboard');
        if (fs.existsSync(dashboard)) fs.unlinkSync(dashboard);
        if (fs.existsSync(process.env.ID8_DIAG_LOG)) fs.unlinkSync(process.env.ID8_DIAG_LOG);
        if (!fs.existsSync(file)) { fs.rmdirSync(path.dirname(file)); fs.rmdirSync(tmp); }
    }
}

if (process.argv[2] === 'feeder') feederChild();
else {
    const deadline = setTimeout(() => { console.error('collector suite timed out'); process.exit(1); }, 20000);
    main().then(() => clearTimeout(deadline), error => { console.error(error); process.exit(1); });
}
