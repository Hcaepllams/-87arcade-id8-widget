'use strict';
const path = require('path');
const ipc = require('./telemetry-ipc');
const {powerSleeping} = require('./lifecycle');

async function start(appsRoot, signals, sendPower, log = {info: console.log, warn: console.error}) {
    const app = path.join(appsRoot, 'club-dashboard');
    const {VehicleData, definitions, tripFields} = require(path.join(app, 'vehicle-data'));
    const {DiagProbe, EXT_DIAG, TASU, TASU_INSTANCE} = require(path.join(app, 'diag-probe'));
    const {AmbientLight, IFACE} = require(path.join(app, 'ambient-light'));
    const data = new VehicleData(() => ipc.nowUs() / 1000);
    const ttls = new Map(definitions.map(def => [def[1], def[2]]));
    ttls.set('statusDisplayKombi', 6000);
    ttls.set('powerStateDetailed', 10000);
    const fields = new Map(), diag = new Map(), shown = new Set(), subscriptions = [];
    let power = null, mode = null, wake, timer;
    let tripEpoch = 0;
    const pollEpoch = field => tripFields.has(field) ? tripEpoch : undefined;
    const probe = process.env.ID8_DIAG_PROBE === '0' ? null : new DiagProbe({
        passiveStatus: () => data.passiveStatus(),
        receiveDiag(key, value, ttlMs) {
            const sample = {type: 'diag', key, value, ttlMs, tUs: ipc.nowUs()};
            diag.set(key, sample);
            server.broadcast(sample);
        },
        clearDiag() {
            diag.clear();
            server.broadcast({type: 'diag-clear', tUs: ipc.nowUs()});
        }
    }, signals, log);
    const ambient = new AmbientLight(signals, log);
    function scheduleWake() {
        const due = probe.nextDueInMs();
        if (due !== null && !wake) wake = setTimeout(() => { wake = null; tick(); }, due);
    }
    function tick() { probe.tick(); scheduleWake(); }

    const server = await ipc.listen(ipc.socketPath(), {
        open(send) {
            const samples = Array.from(fields.values(), field => {
                const sample = Object.assign({ttlMs: ttls.get(field.field)}, field);
                if (field.field === 'basicDataSet') sample.gearboxEverValid = data.passiveStatus().BasicDataSet.everValid;
                return sample;
            });
            send({type: 'snapshot', v: 1, tUs: ipc.nowUs(), fields: samples,
                diag: Array.from(diag.values()), power, mode});
        },
        message(msg, peer) {
            if (!msg || msg.type !== 'control') return;
            if (msg.shown === true) shown.add(peer);
            else shown.delete(peer);
            if (probe) {
                probe.setVisible(shown.size > 0);
                probe.setCoexistence(msg.obdCoexistence === true, msg.obdIntervalMs);
                clearTimeout(wake); wake = null;
                tick();
            }
            ambient.update(msg);
        },
        close(peer) {
            if (shown.delete(peer) && probe) probe.setVisible(shown.size > 0);
        }
    });

    function publish(iface, instance, field, value) {
        const sample = {type: 'field', iface, instance, field, value, tUs: ipc.nowUs()};
        fields.set(field, sample);
        server.broadcast(sample);
        return sample.tUs;
    }
    ambient.onStatus = value => publish(IFACE, '1', 'statusAmbientLightInteriorColour', value);

    async function watch(iface, instance, handlers, pollMs, optional) {
        const callbacks = {};
        for (const field of Object.keys(handlers)) callbacks[field] = value =>
            handlers[field](value, publish(iface, instance, field, value));
        try {
            const sub = await signals.watch(iface, instance, callbacks, log, pollMs ? {pollMs, pollEpoch} : undefined);
            subscriptions.push(sub);
            if (sub.error) throw Error(sub.error);
            if (optional && sub.available === false) log.warn(iface + ': provider currently unavailable');
            return sub;
        } catch (error) {
            if (!optional) throw error;
            log.warn(iface + ': ' + error.message);
        }
    }

    await watch('de.bmw.infotainment.lifecycle.lifecycle.Lifecycle', 'Front', {
        powerStateDetailed(value, tUs) {
            if (powerSleeping(value) !== undefined) power = {value, tUs, ttlMs: 10000};
            if (data.powerState(value, tUs / 1000)) {
                tripEpoch++;
                tripFields.forEach(field => fields.delete(field));
            }
            if (probe) probe.setPowerState(value);
            sendPower({type: 'power-state', state: value, tUs});
        }
    }, 2000, false);

    const groups = new Map();
    for (const [iface, field, , , options] of definitions) {
        const group = groups.get(iface) || {handlers: {}, optional: true, eventOnly: true};
        group.handlers[field] = (value, tUs) => data.receive(field, value, tUs / 1000);
        group.optional = group.optional && !!(options && options.optional);
        group.eventOnly = group.eventOnly && !!(options && options.subscriptionOnly);
        groups.set(iface, group);
    }
    const vehicle = groups.get('de.bmw.infotainment.vehicle.Vehicle2');
    vehicle.optional = false;
    vehicle.handlers.statusDisplayKombi = (value, tUs) => {
        mode = {value: ipc.displayMode(mode && mode.value, value), tUs, ttlMs: 6000};
    };
    for (const [iface, group] of groups) {
        const cadence = group.eventOnly ? 0 : /\.(CDS2|FES)$/.test(iface) ? 500 : /TPMS$/.test(iface) ? 10000 : 2000;
        await watch(iface, '1', group.handlers, cadence, group.optional);
    }
    if (probe) {
        await watch(EXT_DIAG, '1', {
            StatusExtDiag: v => probe.observeStatus('extDiagStatus', v)
        }, 2000, true);
        const tasu = await watch(TASU, TASU_INSTANCE, {
            tasuModeStatus: v => probe.observeStatus('tasuModeStatus', v)
        }, 0, true);
        probe.onLiveFailure = scheduleWake;
        await probe.start(tasu);
        timer = setInterval(tick, 100);
    }
    await ambient.start();
    return async function close() {
        clearInterval(timer);
        clearTimeout(wake);
        if (probe) probe.stop();
        await Promise.all([server.close(), ambient.shutdown()].concat(subscriptions.map(sub => sub.shutdown())));
    };
}

if (require.main === module) {
    const kit = process.env.WIDGET_MANAGER_KIT || path.join(__dirname, 'source/javascript/kit');
    const ready = start(process.argv[2], require(path.join(kit, 'signals')), msg => {
        if (process.connected) process.send(msg);
    });
    ready.catch(error => { console.error(error.stack); process.exit(1); });
    let stopping = false;
    async function stop() {
        if (stopping) return;
        stopping = true;
        const close = await ready;
        await close();
        process.exit(0);
    }
    process.once('disconnect', stop);
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
}
module.exports = {start};
