'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AmbientLight, IFACE } = require('./ambient-light');
const { defaults, THEMES } = require('./settings');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-ambient-'));
const tick = () => new Promise(resolve => setImmediate(resolve));
const statusField = 'statusAmbientLightInteriorColour';
const controlField = 'ambientLightInteriorColour';
const config = (theme, ambientLightSync) => Object.assign(defaults(), {theme, ambientLightSync});
const status = (mode, menu, hue = 4095) => ({
    statusHueInteriorLighting: hue,
    statusMenuAmbientePanoramicRoofInteriorLighting: menu,
    statusHueValueLayer1IndividualGroup: 255,
    statusHueValueLayer2IndividualGroup: 255,
    statusHueValueLayer3IndividualGroup: 255,
    statusBrightnessValueBrightnessOffsetAmbientePanoramicRoofInteriorLighting: 255,
    statusModeAmbientePanoramicRoofInteriorLighting: mode,
    statusDynamicInteriorLighting: 3,
    statusDynamicAmbienteIinteriorLighting: 3
});

function harness(name, options = {}) {
    const directory = options.directory || fs.mkdtempSync(path.join(dir, name + '-'));
    const file = path.join(directory, name + '.jsonl');
    const writes = [];
    let availability, receive;
    const proxy = {
        getValue(field, timeout) {
            assert.strictEqual(field, statusField);
            assert.strictEqual(timeout, 3000);
            return options.read ? options.read() : Promise.resolve(status(1, 3));
        },
        setValue(name, payload, timeout) {
            assert.strictEqual(name, controlField);
            assert.strictEqual(timeout, 5000);
            writes.push(payload);
            return options.write ? options.write() : Promise.resolve();
        },
        shutdown() {}
    };
    const signals = {
        proxy(iface, instance) {
            assert.strictEqual(iface, 'de.bmw.infotainment.misc.ComfortFunctionIuK');
            assert.strictEqual(instance, '1');
            if (options.initError) throw Error('proxy failed');
            return Promise.resolve(proxy);
        },
        async on(p, name, handler) {
            assert.strictEqual(p, proxy);
            assert.strictEqual(name, statusField);
            if (options.subscribeError) throw Error('subscribe failed');
            receive = handler;
        },
        async onAvailable(p, handler) {
            assert.strictEqual(p, proxy);
            availability = handler;
            handler(!options.offline);
        },
        async set(p, name, payload, timeout) {
            if (options.waitForSet) await options.waitForSet();
            return p.setValue(name, payload, timeout);
        }
    };
    const light = new AmbientLight(signals, {warn: error => assert.fail(error)}, file);
    return {
        light, writes, file,
        available: value => availability(value),
        receive: value => receive(value),
        async save(theme, enabled) {
            light.update(config(theme, enabled));
            await tick();
        },
        async events() {
            await light.shutdown();
            return fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
        }
    };
}

function writtenSlots(harness) {
    return harness.writes.map(value => value.controlMenuAmbientePanoramicRoofInteriorLighting);
}

async function checkStockColor() {
    const stock = harness('stock');
    stock.light.update(config('stock', true));
    await stock.light.start();
    await tick();
    assert.strictEqual(stock.light.stockMenu, 3, 'learns from the initial BMW getter');
    assert.deepStrictEqual(stock.writes, [], 'starting on stock does not write');

    stock.receive(status(1, 4));
    stock.receive(status(1, 4));
    for (const invalid of [0, -1, 2.5, 255, '8', undefined]) stock.receive(status(1, invalid));
    assert.strictEqual(stock.light.stockMenu, 4);
    await stock.light.logTail;
    const stockFile = path.join(path.dirname(stock.file), 'ambient-stock-color.json');
    assert.strictEqual(fs.readFileSync(stockFile, 'utf8'), '{"menu":4}\n');
    assert.strictEqual(fs.statSync(stockFile).mode & 0o777, 0o600);

    await stock.save('mecha_02', true);
    stock.receive(status(1, 5));
    assert.strictEqual(stock.light.stockMenu, 4);
    const restore = stock.save('stock_gold', true);
    assert.deepStrictEqual(stock.light.pending, {theme: 'stock_gold', slot: 4});
    stock.receive(status(1, 5));
    assert.strictEqual(stock.light.stockMenu, 4, 'ignores themed notifications while restoration is pending');
    await restore;
    stock.receive(status(1, 4));
    assert.deepStrictEqual(writtenSlots(stock), [5, 4]);

    stock.receive(status(1, 3));
    await stock.light.logTail;
    assert.strictEqual(fs.readFileSync(stockFile, 'utf8'), '{"menu":3}\n');
    await stock.save('stock', true);
    await stock.save('stock_gold', true);
    assert.deepStrictEqual(writtenSlots(stock), [5, 4], 'switching between native themes does not write');
    await stock.save('cyber', true);
    stock.receive(status(1, 8));
    await stock.save('stock', true);
    await stock.save('calibrate', true);
    assert.deepStrictEqual(writtenSlots(stock), [5, 4, 8, 3]);
    await stock.save('cyber', false);
    stock.receive(status(1, 7));
    assert.strictEqual(stock.light.stockMenu, 7, 'learns BMW colors with sync off on a themed skin');
    assert.deepStrictEqual((await stock.events()).filter(entry => entry.event === 'stock_saved').map(entry => entry.menu),
        [3, 4, 3, 7]);
    assert.strictEqual(fs.readFileSync(stockFile, 'utf8'), '{"menu":7}\n');

    const restarted = harness('restarted', {directory: path.dirname(stock.file), read: () => Promise.resolve(status(1, 8))});
    assert.strictEqual(restarted.light.stockMenu, 7, 'loads the saved BMW color in the constructor');
    restarted.light.update(config('cyber', true));
    await restarted.light.start();
    await tick();
    assert.strictEqual(restarted.light.stockMenu, 7);
    await restarted.save('stock', true);
    assert.deepStrictEqual(writtenSlots(restarted), [7]);
    await restarted.light.shutdown();

    const unknown = harness('unknown', {read: () => Promise.resolve(null)});
    unknown.light.update(config('cyber', true));
    await unknown.light.start();
    await unknown.save('stock', true);
    assert.strictEqual(unknown.light.stockMenu, null);
    assert.strictEqual(unknown.light.pending, null);
    assert.deepStrictEqual(unknown.writes, []);
    await unknown.light.shutdown();

    const fallback = harness('fallback', {read: () => Promise.resolve(status(1, 6))});
    const fallbackFile = path.join(path.dirname(fallback.file), 'ambient-stock-color.json');
    for (const invalid of ['broken', 'null', '{"menu":255}']) {
        fs.writeFileSync(fallbackFile, invalid, {mode: 0o600});
        assert.strictEqual(new AmbientLight(null, null, fallback.file).stockMenu, null);
    }
    fallback.light.update(config('cyber', true));
    await fallback.light.start();
    await tick();
    assert.strictEqual(fallback.light.stockMenu, null);
    await fallback.save('mecha_02', true);
    fallback.receive(status(1, 5));
    assert.strictEqual(fallback.light.stockMenu, 6, 'captures the status before the first themed write');
    await fallback.save('stock', true);
    assert.deepStrictEqual(writtenSlots(fallback), [5, 6]);
    await fallback.light.shutdown();
}

function checkWireFormat(writes) {
    const dashboard = path.join(process.env.ARCADE_RELEASE_WORKSPACE, 'apps/club-dashboard');
    const spec = require(path.join(dashboard, 'someip-manifest')).proxies[IFACE];
    assert.deepStrictEqual(spec, {instances: '1', attributes: {
        statusAmbientLightInteriorColour: 'rs', ambientLightInteriorColour: 'w'
    }});
    const service = require(path.join(dashboard, 'someipInterfaces/de_bmw_infotainment_misc_ComfortFunctionIuK.json'));
    assert.strictEqual(service.serviceId, 0xb512);
    assert.deepStrictEqual(service.instances, {'1': 1});
    const read = service.fields[statusField], write = service.fields[controlField];
    assert.strictEqual(read.getter.id, 3);
    assert.strictEqual(read.event.id, 32771);
    assert.strictEqual(read.setter, undefined);
    assert.strictEqual(write.setter.id, 26);
    assert.strictEqual(write.getter, undefined);
    assert.strictEqual(write.event, undefined);
    for (const field of [read, write]) {
        assert.strictEqual(field.schema.t, 'Struct');
        assert.deepStrictEqual(field.schema.e.map(member => member.t), [
            'UInt16', 'UInt8', 'UInt8', 'UInt8', 'UInt8', 'UInt8', 'UInt8', 'UInt8', 'UInt8'
        ]);
    }
    const slots = [8, 8, 10, 5, 11, 11, 9, 5, 11, 4, 11];
    assert.strictEqual(writes.length, slots.length);
    for (const [i, payload] of writes.entries()) {
        const members = write.schema.e;
        assert.deepStrictEqual(Object.keys(payload).sort(), members.map(member => member.n).sort());
        const bytes = Buffer.alloc(10);
        bytes.writeUInt16BE(payload[members[0].n], 0);
        members.slice(1).forEach((member, index) => bytes.writeUInt8(payload[member.n], index + 2));
        assert.deepStrictEqual(bytes, Buffer.from([0x0f, 0xff, slots[i], 0xff, 0xff, 0xff, 0xff, 3, 3, 3]));
    }
    console.log('ambient light: SOME/IP wire format OK');
}

async function main() {
    await checkStockColor();
    const regular = harness('regular');
    regular.light.update(defaults());
    await regular.light.start();
    await tick();
    await regular.save('cyber', false);
    await regular.save('stock', false);
    assert.deepStrictEqual(regular.writes, []);
    regular.receive(status(1, 8));
    regular.receive(status(1, 8));
    regular.receive(status(1, 8, 42));
    await regular.save('stock', true);
    regular.receive(status(1, 3));
    const other = config('stock', true);
    other.ignitionSweep = false;
    regular.light.update(other);
    await tick();
    assert.deepStrictEqual(writtenSlots(regular), [8], 'enabling sync on stock restores the remembered color once');
    for (const theme of THEMES.slice(1, -1)) await regular.save(theme.id, true);
    await regular.save('calibrate', true);
    if (process.env.ARCADE_RELEASE_WORKSPACE) checkWireFormat(regular.writes.slice(1));
    else console.log('SKIP: SOME/IP wire format requires ARCADE_RELEASE_WORKSPACE');
    const records = await regular.events();
    const observed = records.filter(entry => entry.event === 'status');
    assert.deepStrictEqual(observed.map(entry => [entry.mode, entry.menu, entry.bytes.hue]),
        [[1, 3, 4095], [1, 8, 4095], [1, 8, 42], [1, 3, 4095]]);
    assert.strictEqual(records.filter(entry => entry.event === 'set_ok').length, regular.writes.length);
    assert(records.every(entry => Number.isFinite(Date.parse(entry.time))));

    const off = harness('off', {read: () => Promise.resolve(status(0, 3))});
    off.light.update(defaults());
    await off.light.start();
    await off.save('mecha_02', true);
    assert.deepStrictEqual(off.writes, []);
    off.receive(status(1, 3));
    await off.save('mecha_02', true);
    assert.deepStrictEqual(off.writes, [], 'an OEM menu change alone does not trigger a write');
    assert((await off.events()).some(entry => entry.event === 'skipped_off' && entry.slot === 5));

    const delayed = harness('delayed', {offline: true});
    await delayed.save('cyber', true);
    await delayed.light.start();
    delayed.available(true);
    await tick();
    assert.deepStrictEqual(delayed.writes, [], 'startup with a saved opt-in establishes a baseline');
    delayed.available(false);
    await delayed.save('touge', true);
    await delayed.save('mecha', true);
    assert.deepStrictEqual(delayed.writes, []);
    delayed.available(true);
    await tick();
    assert.strictEqual(delayed.writes.length, 1);
    assert.strictEqual(delayed.writes[0].controlMenuAmbientePanoramicRoofInteriorLighting, 10);
    delayed.available(false);
    await delayed.save('touge', true);
    await delayed.save('calibrate', true);
    delayed.available(true);
    await tick();
    delayed.available(false);
    await delayed.save('touge', true);
    await delayed.save('touge', false);
    delayed.available(true);
    await tick();
    assert.strictEqual(delayed.writes.length, 1);
    assert((await delayed.events()).some(entry => entry.event === 'waiting_for_status'));

    let finishRead;
    const stale = harness('stale', {read: () => new Promise(resolve => { finishRead = resolve; })});
    stale.light.update(defaults());
    await stale.light.start();
    await stale.save('cyber', true);
    stale.receive(status(0, 3));
    finishRead(status(1, 3));
    await tick();
    assert.deepStrictEqual(stale.writes, [], 'a delayed getter cannot override a newer OFF event');
    assert((await stale.events()).some(entry => entry.event === 'skipped_off'));

    let runSet, finishWrite;
    const queued = harness('queued', {
        waitForSet: () => new Promise(resolve => { runSet = resolve; }),
        write: () => new Promise(resolve => { finishWrite = resolve; })
    });
    queued.light.update(defaults());
    await queued.light.start();
    await queued.save('cyber', true);
    await queued.save('cyber', false);
    runSet();
    await tick();
    await queued.save('mecha', true);
    queued.receive(status(0, 3));
    runSet();
    await tick();
    assert.deepStrictEqual(queued.writes, [], 'OFF and disabling both cancel a queued native write');
    queued.receive(status(1, 3));
    await queued.save('touge', true);
    await queued.save('stock', true);
    runSet();
    await tick();
    assert.deepStrictEqual(queued.writes, [], 'switching to stock cancels the queued themed write');
    await tick(); // The cancelled write schedules the stock flush for the next turn.
    runSet();
    await tick();
    assert.deepStrictEqual(writtenSlots(queued), [3]);
    assert.deepStrictEqual(queued.light.pending, {theme: 'stock', slot: 3});
    queued.receive(status(1, 4));
    assert.strictEqual(queued.light.stockMenu, 3, 'ignores a themed notification during the stock write');
    finishWrite();
    await tick();
    assert.strictEqual(queued.light.pending, null);
    await queued.save('cyber', true);
    queued.light.update(undefined);
    runSet();
    await tick();
    assert.deepStrictEqual(writtenSlots(queued), [3], 'clearing settings cancels a queued native write');
    assert((await queued.events()).some(entry => entry.event === 'skipped_off' && entry.slot === 10));

    const failing = harness('failure', {
        read: () => Promise.reject(Error('getter timed out')),
        write: () => Promise.reject(Error('setValue failed'))
    });
    failing.light.update(defaults());
    await failing.light.start();
    await failing.save('cyber', true);
    await failing.save('cyber', true);
    assert.strictEqual(failing.writes.length, 1);
    const errors = await failing.events();
    assert(errors.some(entry => entry.event === 'get_error' && /getter timed out/.test(entry.error)));
    assert(errors.some(entry => entry.event === 'status_unknown'));
    assert(errors.some(entry => entry.event === 'set_error' && /setValue failed/.test(entry.error)));

    const init = harness('init', {initError: true});
    await init.light.start();
    assert((await init.events()).some(entry => entry.event === 'init_error' && /proxy failed/.test(entry.error)));
    const subscription = harness('subscribe', {subscribeError: true});
    await subscription.light.start();
    await tick();
    const subEvents = await subscription.events();
    assert(subEvents.some(entry => entry.event === 'subscribe_error'));
    assert(subEvents.some(entry => entry.event === 'status'));

    const bounded = harness('bounded');
    fs.writeFileSync(bounded.file, Buffer.alloc(32768));
    await bounded.light.start();
    await tick();
    assert((await bounded.events()).some(entry => entry.event === 'status'));
    assert(fs.statSync(bounded.file).size <= 32768);
    const noDirectory = harness('ambient', {directory: path.join(dir, 'missing')});
    await noDirectory.light.start();
    await tick();
    await noDirectory.light.shutdown();
    assert.strictEqual(noDirectory.light.stockMenu, 3);
    assert(!fs.existsSync(noDirectory.file));
    console.log('ambient light: stock color persistence and restoration, OFF guard, error isolation and log cap OK');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).then(() => {
    for (const name of fs.readdirSync(dir)) {
        const directory = path.join(dir, name);
        for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
        fs.rmdirSync(directory);
    }
    fs.rmdirSync(dir);
});
