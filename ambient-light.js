'use strict';
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const IFACE = 'de.bmw.infotainment.misc.ComfortFunctionIuK';
const STATUS = 'statusAmbientLightInteriorColour';
const NATIVE_THEMES = new Set(['stock', 'stock_gold']);
const SLOTS = new Map([
    ['cyber', 8], ['cyber_tunnel', 8],
    ['mecha', 10], ['mecha_02', 5], ['mecha_00', 11],
    ['frame_78', 11], ['frame_zero', 9], ['frame_uni', 5],
    ['aerogp', 11], ['touge', 4], ['bayshore', 11]
]);
const MAX_LOG_BYTES = 32 * 1024;
const stat = promisify(fs.stat);
const appendFile = promisify(fs.appendFile);
const writeFile = promisify(fs.writeFile);

function validMenu(menu) {
    return Number.isInteger(menu) && menu > 0 && menu < 255;
}

function payload(slot) {
    return {
        controlHueInteriorLighting: 0x0fff,
        controlMenuAmbientePanoramicRoofInteriorLighting: slot,
        controlHueValueLayer1IndividualGroup: 0xff,
        controlHueValueLayer2IndividualGroup: 0xff,
        controlHueValueLayer3IndividualGroup: 0xff,
        controlBrightnessValueBrightnessOffsetAmbientePanoramicRoofInteriorLighting: 0xff,
        controlModeAmbientePanoramicRoofInteriorLighting: 3,
        controlDynamicInteriorLighting: 3,
        controlDynamicAmbienteInteriorLighting: 3
    };
}

class AmbientLight {
    constructor(signals, log, file = '/var/opt/id8-widgets/state/ambient-light.jsonl') {
        this.signals = signals;
        this.log = log;
        this.file = file;
        this.stockFile = path.join(path.dirname(file), 'ambient-stock-color.json');
        this.stockMenu = null;
        try {
            const {menu} = JSON.parse(fs.readFileSync(this.stockFile, 'utf8'));
            if (validMenu(menu)) this.stockMenu = menu;
        } catch (error) {
            // A missing or unreadable file leaves the stock color unknown.
        }
        this.logTail = Promise.resolve();
        this.available = false;
    }

    record(event, details) {
        const line = JSON.stringify(Object.assign({time: new Date().toISOString(), event}, details)) + '\n';
        this.logTail = this.logTail.then(async () => {
            const size = await stat(this.file).then(info => info.size, error => {
                if (error.code === 'ENOENT') return 0;
                throw error;
            });
            const save = size + Buffer.byteLength(line) > MAX_LOG_BYTES ? writeFile : appendFile;
            await save(this.file, line, {mode: 0o600});
        }).catch(error => {
            if (error.code !== 'ENOENT') this.log.warn('ambient light log: ' + error.message);
        });
    }

    rememberStock(menu) {
        if (!validMenu(menu) || menu === this.stockMenu) return;
        this.stockMenu = menu;
        this.record('stock_saved', {menu});
        this.logTail = this.logTail.then(() => writeFile(this.stockFile,
            JSON.stringify({menu}) + '\n', {mode: 0o600})).catch(() => {});
    }

    failure(event, error, target) {
        this.record(event, Object.assign({error: String(error).slice(0, 512)}, target));
    }

    async start() {
        if (this.stopped) return;
        try {
            this.proxy = await this.signals.proxy(IFACE, '1');
            if (this.stopped) { await this.proxy.shutdown(); return; }
        } catch (error) {
            this.failure('init_error', error);
            return;
        }
        try {
            await this.signals.on(this.proxy, STATUS, value => this.observe(value, 'notify'),
                {warn: error => this.failure('status_error', error)});
        } catch (error) {
            this.failure('subscribe_error', error);
        }
        if (this.stopped) return;
        try {
            await this.signals.onAvailable(this.proxy, available => this.setAvailable(available),
                {warn: error => this.failure('availability_error', error)});
        } catch (error) {
            this.failure('availability_error', error);
        }
    }

    setAvailable(available) {
        if (this.stopped || available === this.available) return;
        this.available = available;
        if (!available) {
            this.reading = null;
            return;
        }
        const token = this.reading = {};
        setImmediate(() => this.read(token));
    }

    async read(token) {
        if (this.reading !== token) return;
        const previous = this.status;
        try {
            const value = await this.proxy.getValue(STATUS, 3000);
            if (this.reading !== token) return;
            // A notification received during getValue is newer than the getter snapshot.
            if (this.status === previous && !this.observe(value, 'get')) this.record('get_empty');
        } catch (error) {
            if (this.reading === token) this.failure('get_error', error);
        }
        if (this.reading !== token) return;
        this.reading = null;
        this.flush();
    }

    observe(value, source) {
        if (this.stopped || !value) return false;
        if (this.onStatus) this.onStatus(value);
        const mode = value.statusModeAmbientePanoramicRoofInteriorLighting;
        if (typeof mode !== 'number') return false;
        const summary = {
            mode, menu: value.statusMenuAmbientePanoramicRoofInteriorLighting,
            bytes: {
                hue: value.statusHueInteriorLighting,
                groups: [value.statusHueValueLayer1IndividualGroup, value.statusHueValueLayer2IndividualGroup,
                    value.statusHueValueLayer3IndividualGroup],
                brightnessOffset: value.statusBrightnessValueBrightnessOffsetAmbientePanoramicRoofInteriorLighting,
                dynamic: value.statusDynamicInteriorLighting,
                dynamicAmbient: value.statusDynamicAmbienteIinteriorLighting
            }
        };
        const previous = this.status;
        this.status = summary;
        if (JSON.stringify(previous) !== JSON.stringify(summary)) this.record('status', Object.assign({source}, summary));
        if (!this.writing && !this.pending &&
            (!this.config || this.config.ambientLightSync !== true || NATIVE_THEMES.has(this.config.theme))) {
            this.rememberStock(summary.menu);
        }
        return true;
    }

    update(config) {
        const previous = this.config;
        this.config = config;
        if (!config || config.ambientLightSync !== true || config.theme === 'calibrate') {
            this.pending = null;
            return;
        }
        const native = NATIVE_THEMES.has(config.theme);
        if (native && previous && previous.theme !== config.theme && NATIVE_THEMES.has(previous.theme)) return;
        const slot = native ? this.stockMenu : SLOTS.get(config.theme);
        if (!slot) {
            this.pending = null;
            return;
        }
        if (!previous || (previous.ambientLightSync === true && previous.theme === config.theme)) return;
        if (!native && this.stockMenu === null && this.status && this.status.menu > 0) {
            this.rememberStock(this.status.menu);
        }
        this.pending = {theme: config.theme, slot};
        if (!this.available || this.reading) this.record('waiting_for_status', this.pending);
        setImmediate(() => this.flush());
    }

    skipIfOff(target) {
        if (!this.status || this.status.mode !== 0) return false;
        this.pending = null;
        this.record('skipped_off', target);
        return true;
    }

    async flush() {
        if (this.stopped || !this.available || this.reading || this.writing || !this.pending) return;
        const target = this.pending;
        if (this.skipIfOff(target)) return;
        let sent = false;
        // signals.set queues native work, so recheck the target and light state when that work runs.
        const proxy = {
            setValue: (field, value, timeout) => {
                if (this.stopped || this.pending !== target || !this.available || this.reading) return;
                if (this.skipIfOff(target)) return;
                if (!this.status) this.record('status_unknown', target);
                sent = true;
                return this.proxy.setValue(field, value, timeout);
            }
        };
        this.writing = true;
        try {
            const reply = await this.signals.set(proxy, 'ambientLightInteriorColour', payload(target.slot), 5000);
            if (sent) {
                if (this.pending === target) this.pending = null;
                this.record('set_ok', Object.assign({reply}, target));
            }
        } catch (error) {
            if (this.pending === target) this.pending = null;
            this.failure('set_error', error, target);
        }
        this.writing = false;
        if (this.pending && this.available && !this.reading) setImmediate(() => this.flush());
    }

    async shutdown() {
        this.stopped = true;
        this.reading = null;
        try {
            if (this.proxy) await this.proxy.shutdown();
        } catch (error) {
            this.failure('shutdown_error', error);
        }
        await this.logTail;
    }
}

module.exports = { AmbientLight, IFACE };
