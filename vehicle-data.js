'use strict';
const { GHistory } = require('./g-history');
const combustionStates = ['MOTOR_STEHT', 'MOTOR_STARTET', 'MOTOR_LAEUFT', 'MOTOR_IM_AUSLAUF'];
const gTtl = 2000;
const sportField = 'statusSwitchDriveDynamicSport2';
// Read-only SOME/IP fields, verified against this car's interface catalog and M Vitals scaling.
const definitions = [
    ['de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', 6000, [
        ['oil', 'temperatureEngineOilDrive', 1, -48, 255, -48, 170],
        ['coolant', 'temperatureEngineDrive', 1, -48, 255, -48, 160]]],
    ['de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', gTtl, [
        ['gLong', 'longitudinalAccelerationCentreOfGravity', 0.002 / 9.80665, -65 / 9.80665, 65535, -4, 4]]],
    ['de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', gTtl, [
        ['gLat', 'lateralAccelerationCentreOfGravity', 0.002 / 9.80665, -65 / 9.80665, 65535, -4, 4]]],
    ['de.bmw.infotainment.vehicle.TPMS', 'statusTyrePressure', 25000,
        ['FL', 'FR', 'RL', 'RR'].map(w => ['pressure' + w, 'actualValuePressureTyre' + w + 'H', 0.1, 0, 65532, 0.1, 6])],
    ['de.bmw.infotainment.vehicle.TPMS', 'statusTyreTemperature', 25000,
        ['FL', 'FR', 'RL', 'RR'].map(w => ['tyre' + w, 'actualValueTemperatureTyre' + w + 'H', 1, -40, 65535, -40, 150])],
    ['de.bmw.infotainment.drivingexcitement.FES', sportField, 6000,
        [['boost', 'displayBoostPressure', 0.01, 0, 255, -0.5, 4]], { optional: true }],
    ['de.bmw.infrastructure.analytics.BasicDataSet', 'basicDataSet', 10000,
        [['gearbox', 'valueTemperatureTransmissionOil', 1, -48, 255, -40, 160],
            ['combustion', 'statusCombustionEngine', 1, 0, 4, 0, 3]], { optional: true, rejectStuckZero: true }],
    ['de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', 6000,
        [['rpm', 'actualValueRPMEngineCrankshaft', 0.25, 0, 65535, 0, 10000]], { optional: true }],
    ['de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', 6000,
        [['speed', 'speedVehicleCentreOfGravity', 0.015625, 0, 65535, 0, 400]], { optional: true }],
    ['de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', 6000,
        [['torque', 'actualValueTorqueCrankshaft', 0.5, -1023.5, 4095, -1023.5, 1023.5]], { optional: true }],
    ['de.bmw.powertrain.AcceleratorPedal', 'AngleAcceleratorPedal', 6000,
        [['pedal', 'actualValueAngleAcceleratorPedal', 0.025, 0, 65536, -2, 102]], { optional: true, subscriptionOnly: true, validQualifiers: [1] }],
    ['de.bmw.chassis.SteeringAngle', 'ActualSteeringAngleDriver', 6000,
        [['steer', 'actualValueSteeringAngleDriver', 0.04395, 0, 65536, -900, 900, true]], { optional: true, subscriptionOnly: true, validQualifiers: [1, 2, 9, 10] }],
    ['de.bmw.infrastructure.EnvironmentalInformation', 'ExteriorTemperature', 25000,
        [['outside', 'temperatureExterior', 0.5, -40, 255, -40, 87]], { optional: true, subscriptionOnly: true }],
    ['de.bmw.infotainment.vehicle.CDS', 'statusBattery2', 25000,
        [['battery', 'conditionBatteryChargingCondition', 1, 0, 151, 0, 100]], { optional: true }],
    ['de.bmw.infotainment.KombiIF', 'statusRangeTankStatus', 25000, [
        ['tank', 'fluidLevelFuelTank', 1, 0, 255, 0, 100],
        ['range', 'range', 1, 0, 4095, 0, 4094]], { optional: true }]
];
const tripFields = new Set(['statusLateralAccelerationMassCenter', 'statusLongitudinalAccelerationMassCenter',
    sportField, 'basicDataSet', 'statusEngineSpeed2']);
const diagRanges = { iat: [-40, 150], oilPressure: [-0.5, 15], fuelRail: [0, 450], gearbox: [-40, 170], boost: [-1, 4] };
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const expired = (entry, now) => !!entry && now - entry.at > entry.ttl;

class VehicleData {
    constructor(clock, storage) {
        this.clock = clock || Date.now;
        this.values = {};
        this.diagValues = {};
        this.passive = {};
        this.tripAt = -Infinity;
        this.history = new GHistory(this.clock, storage);
    }
    powerState(state, at = this.clock()) {
        if (this.history.powerState(state)) {
            this.tripAt = at;
            delete this.values.gLat;
            delete this.values.gLong;
            delete this.values.fesG;
            delete this.values.gearbox;
            delete this.values.combustion;
            delete this.values.rpm;
            delete this.passive.gearbox;
            return true;
        }
    }
    resetSamples() {
        this.values = {};
        this.passive = {};
        this.diagValues = {};
    }
    receive(field, payload, at = this.clock(), sample) {
        // Parent power IPC can arrive before buffered socket fields from the preceding trip.
        if (at < this.tripAt && tripFields.has(field)) return;
        const def = definitions.find(d => d[1] === field);
        if (!def) return;
        if (field === sportField && payload) {
            const {displayLateralAcceleration: lat, displayLongitudinalAcceleration: lon} = payload;
            if (Number.isFinite(lat) && Number.isFinite(lon) && lat !== 4095 && lon !== 4095) {
                // IC_Widget_GMeter moves right/down above 200. This widget draws positive gLat left.
                this.values.fesG = {lat: (200 - lat) * 0.01, long: (lon - 200) * 0.01, at, ttl: gTtl};
            }
        }
        const options = def[4];
        for (const [key, member, factor, offset, invalid, min, max, signed16] of def[3]) {
            const memberValue = payload && payload[member];
            const raw = key === 'combustion' && typeof memberValue === 'string' ? combustionStates.indexOf(memberValue) : memberValue;
            const validQualifiers = options && options.validQualifiers;
            const qualifier = validQualifiers && payload && payload['qualifier' + member[0].toUpperCase() + member.slice(1)];
            const qualified = !validQualifiers || validQualifiers.includes(qualifier) ||
                (typeof qualifier === 'string' && /^SIGNALWERT_IST_GUELTIG(?:_|$)/.test(qualifier));
            let value = null;
            if (qualified && Number.isFinite(raw) && (raw >= 0 || signed16 && raw >= -32768) && raw < invalid) {
                const count = signed16 && raw >= 32768 ? raw - 65536 : raw;
                const scaled = count * factor + offset;
                if (inRange(scaled, min, max)) value = scaled;
            }
            if (options && options.optional) {
                const observation = this.passive[key] || (this.passive[key] = { firstRaw: null, everValid: false });
                if (sample && sample.gearboxEverValid && key === 'gearbox') observation.everValid = true;
                if (observation.firstRaw === null && Number.isFinite(raw)) observation.firstRaw = raw;
                if (options.rejectStuckZero && key === 'gearbox' && value === 0 && !observation.everValid) value = null;
                if (value !== null) observation.everValid = true;
                observation.raw = Number.isFinite(raw) ? raw : null;
            }
            this.values[key] = { value, at, ttl: sample && sample.ttlMs !== undefined ? sample.ttlMs : def[2] };
        }
    }
    receiveDiag(key, value, ttlMs, at = this.clock()) {
        if (!Object.prototype.hasOwnProperty.call(diagRanges, key)) return;
        const [min, max] = diagRanges[key];
        this.diagValues[key] = { value: inRange(value, min, max) ? value : null, at, ttl: ttlMs || 8000 };
    }
    clearDiag() {
        if (!Object.keys(this.diagValues).length) return;
        this.diagValues = {};
        if (this.onDiagCleared) this.onDiagCleared();
    }
    passiveStatus() {
        const now = this.clock();
        const status = key => {
            const entry = this.values[key];
            const stale = expired(entry, now);
            const value = entry && !stale ? entry.value : null;
            return Object.assign({ seen: !!entry, value, valid: value !== null, stale }, this.passive[key]);
        };
        return { FES: status('boost'), BasicDataSet: status('gearbox') };
    }
    engine() {
        const now = this.clock();
        const read = key => {
            const entry = this.values[key];
            return entry && !expired(entry, now) ? entry.value : null;
        };
        return {rpm: read('rpm'), combustion: read('combustion')};
    }
    snapshot(mode) {
        const now = this.clock(), result = { mode, valid: false, stale: false };
        for (const def of definitions) for (const [key] of def[3]) {
            const entry = this.values[key];
            const stale = expired(entry, now);
            result[key] = entry && !stale ? entry.value : null;
            if (stale && key !== 'combustion') result.stale = true;
        }
        const fes = this.values.fesG;
        if (fes && (result.gLat === null || result.gLong === null)) {
            if (expired(fes, now)) result.stale = true;
            else {
                result.gLat = fes.lat;
                result.gLong = fes.long;
            }
        }
        for (const key of Object.keys(diagRanges)) {
            const entry = this.diagValues[key];
            const stale = expired(entry, now);
            if (result[key] == null) result[key] = entry && !stale ? entry.value : null;
            if (stale) result.stale = true;
        }
        result.power = Number.isFinite(result.torque) && Number.isFinite(result.rpm) ? Math.max(0, result.torque) * result.rpm / 9549 : null;
        result.gTotal = Number.isFinite(result.gLat) && Number.isFinite(result.gLong) ? Math.hypot(result.gLat, result.gLong) : null;
        result.valid = Object.keys(result).some(key => key !== 'combustion' && typeof result[key] === 'number');
        return Object.assign(result, this.history.sample(result.gLat, result.gLong, result.valid));
    }
}
module.exports = { definitions, VehicleData, tripFields };
