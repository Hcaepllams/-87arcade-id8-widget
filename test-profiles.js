'use strict';
// G87 M2 source rectangles and the matching position in the illustrated cluster.
const layouts = {
    road: { name: 'ROAD', layout: 4, x: 590, y: 176, w: 1040, h: 608 },
    sport: { name: 'M SPORT', layout: 5, x: 690, y: 198, w: 840, h: 528 }
};
const visibleWindows = {
    road: { x: 400, y: 170, w: 1360, h: 618, displayX: 400 },
    sport: { x: 685, y: 196, w: 849, h: 534, displayX: 265 }
};
const ranges = {
    speed: [0, 320, 1], rpm: [0, 8000, 50], oil: [-20, 160, 1], coolant: [-20, 140, 1],
    gLat: [-1.5, 1.5, 0.01], gLong: [-1.5, 1.5, 0.01],
    iat: [-20, 120, 1], gearbox: [-20, 150, 1], boost: [-0.5, 3, 0.01], oilPressure: [0, 10, 0.1], fuelRail: [0, 400, 1],
    torque: [-100, 700, 1], power: [0, 450, 1], pedal: [0, 100, 1], steer: [-540, 540, 1],
    outside: [-30, 60, 0.1], battery: [0, 100, 1], tank: [0, 55, 1], range: [0, 650, 1],
    pressureFL: [0, 4, 0.01], pressureFR: [0, 4, 0.01], pressureRL: [0, 4, 0.01], pressureRR: [0, 4, 0.01],
    tyreFL: [-20, 120, 1], tyreFR: [-20, 120, 1], tyreRL: [-20, 120, 1], tyreRR: [-20, 120, 1]
};
const initial = { mode: 'road', demo: true, missing: false, stale: false, hidden: false,
    speed: 86, rpm: 2850, oil: 98, coolant: 92, gLat: 0.23, gLong: -0.12,
    iat: 35, gearbox: 82, boost: 1.15, oilPressure: 4.2, fuelRail: 170,
    torque: 310, power: 310 * 2850 / 9549, pedal: 58, steer: 27,
    outside: 18.5, battery: 84, tank: 41, range: 452,
    pressureFL: 2.35, pressureFR: 2.36, pressureRL: 2.51, pressureRR: 2.50,
    tyreFL: 36, tyreFR: 37, tyreRL: 39, tyreRR: 38 };
function update(state, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Invalid state');
    const out = Object.assign({}, state);
    Object.keys(patch).forEach(k => {
        const v = patch[k];
        if (k === 'mode') { if (!Object.prototype.hasOwnProperty.call(layouts, v)) throw Error('Invalid layout'); }
        else if (['demo', 'missing', 'stale', 'hidden'].indexOf(k) >= 0) { if (typeof v !== 'boolean') throw Error('Invalid flag'); }
        else if (Object.prototype.hasOwnProperty.call(ranges, k)) { if (typeof v !== 'number' || !Number.isFinite(v) || v < ranges[k][0] || v > ranges[k][1]) throw Error('Out of range: ' + k); }
        else throw Error('Unknown setting: ' + k);
        out[k] = v;
    });
    return out;
}
function sample(state, seconds) {
    const s = Object.assign({}, state);
    if (s.demo) {
        s.speed = Math.round(86 + 18 * Math.sin(seconds / 6));
        s.rpm = Math.round(2900 + 800 * Math.sin(seconds / 4));
        s.gLat = 0.65 * Math.sin(seconds / 2);
        s.gLong = 0.35 * Math.cos(seconds / 3);
        s.oil = Math.round(98 + 3 * Math.sin(seconds / 20));
        s.coolant = Math.round(92 + 2 * Math.sin(seconds / 17));
        s.iat = Math.round(35 + 4 * Math.sin(seconds / 13));
        s.gearbox = Math.round(82 + 2 * Math.sin(seconds / 19));
        s.boost = 0.85 + 0.55 * Math.sin(seconds / 4);
        s.oilPressure = 3.8 + 0.7 * Math.sin(seconds / 5);
        s.fuelRail = Math.round(170 + 25 * Math.sin(seconds / 4));
        s.pedal = 48 + 32 * Math.sin(seconds / 4);
        s.torque = 530 * s.pedal / 100 - 30;
        s.power = Math.max(0, s.torque) * s.rpm / 9549;
        s.steer = s.gLat * 120;
        s.outside = 18.5 + 1.5 * Math.sin(seconds / 50);
        s.battery = 84 + 2 * Math.sin(seconds / 60);
        s.tank = 41 - 2 * (1 - Math.cos(seconds / 90));
        s.range = 11 * s.tank + 7 * Math.sin(seconds / 25);
        ['FL', 'FR', 'RL', 'RR'].forEach((wheel, i) => {
            s['pressure' + wheel] = initial['pressure' + wheel] + 0.09 * Math.sin(seconds / 27 + i / 3);
            s['tyre' + wheel] = initial['tyre' + wheel] + 3 * Math.sin(seconds / 34 + i / 3);
        });
    }
    s.gTotal = Math.hypot(s.gLat, s.gLong);
    s.valid = !s.missing && !s.stale;
    return s;
}
module.exports = { layouts, visibleWindows, ranges, initial, update, sample };
