'use strict';

const {color, THEMES} = require('./settings');

const ice = '#68c1ff', blue = '#1860c4', crimson = '#e5202b';
const silver = '#c8d3e3', cold = '#56b8ff', warn = '#f0b05c', hot = '#ff423d';
const sportStrip = ['#6e101888', crimson, '#6e101888'];
const roadStrip = ['#1a355488', '#5cb8ff', '#1a355488'];
const tricolor = [ice, blue, crimson];
const roadFill = ['#dce6f2', '#ffffff'], sportFill = ['#b81822', '#ff3b45'];

const skins = {
    stock: {id: 'stock', label: '#9ea8b8', unit: '#9ea8b8', text: '#ffffff', low: cold,
        warn, hot, cold, missing: '#596373', body: '#3e485a', inner: '#323b4c', outer: '#7a869c', tick: '#aab6ca'},
    cyber: {id: 'cyber', label: '#4ee8ff', unit: '#ff4da6', text: '#e6fcff', low: '#4ee8ff',
        warn: '#ffd43b', hot: '#ff2a6d', cold: '#4ee8ff', missing: '#7a91a5', body: '#259cb5',
        top: '#060913e8', bottom: '#03050cf0', edge: '#00e5ff66', inner: '#00e5ff', outer: '#ff4da6', tick: '#6dedff'},
    mecha: {id: 'mecha', label: '#ff9429', unit: '#39ff6e', text: '#ffe8cc', low: '#4cc9ff',
        warn: '#ff9500', hot: '#ff1e2d', cold: '#4cc9ff', missing: '#92857c', body: '#bd6524',
        top: '#050506ee', bottom: '#020203f5', edge: '#ff7b004d', inner: '#39ff6e', outer: '#ff443a', tick: '#ff9429'},
    aerogp: {id: 'aerogp', label: '#7cdfff', unit: '#ffc436', text: '#f2f9ff', low: '#48b8ff',
        warn: '#ffb800', hot: '#ff2e4c', cold: '#48b8ff', missing: '#788fa3', body: '#249dc6',
        top: '#040a18ea', bottom: '#020610f4', edge: '#00b8ff66', inner: '#00d4ff', outer: '#ffc436', tick: '#7cdfff'}
};
function skinFor(config) {
    const theme = config && config.theme;
    return skins[THEMES.some(item => item.id === theme) ? theme : THEMES[0].id];
}

function tintFor(key, value, config, skin = skins.stock, anim) {
    if (anim && anim.peak) return skin.hot;
    if (anim && anim.settle === 0) return skin.text;
    const tint = color(key, value, config);
    return ({'#64bde9': skin.low, '#ff4d45': skin.hot, '#f0b46c': skin.warn,
        '#ffffff': skin.text, '#7890a6': skin.id === 'stock' ? '#7890a6' : skin.missing})[tint] || tint;
}

const clamp = t => Math.max(0, Math.min(t, 1));

function motion(t, id = 'stock') {
    const orbit = clamp((t - 0.05) / 0.39);
    const charge = id === 'mecha' ? 1 - Math.pow(1 - orbit, 3.8)
        : id === 'aerogp' ? orbit * orbit * (3 - 2 * orbit) : 1 - Math.pow(1 - orbit, 2.5);
    const decay = clamp((t - 0.56) / 0.44);
    const rebound = id === 'stock' ? 0.20 : id === 'aerogp' ? 0.10 : 0.14;
    const settle = 1 - Math.pow(1 - decay, 2.2) * (1 + rebound * Math.sin(decay * Math.PI * 3));
    const snap = value => id === 'cyber' ? Math.round(value * 18) / 18 : value;
    return {
        rise: snap(charge), peak: t >= 0.44 && t <= 0.58, settle: snap(settle), rings: charge, orbit,
        wheels: [0.05, 0.15, 0.25, 0.35].map(start => 0.12 + 0.87 * clamp((t - start) / 0.19)),
        flash: id === 'mecha' && t >= 0.44 && t < 0.52
    };
}

function sweepValue(value, min, max, anim) {
    if (!anim) return value;
    const live = Number.isFinite(value);
    if (!live && anim.settle >= 0.92) return null;
    const peak = min + (max - min) * anim.rise;
    return peak + ((live ? value : min) - peak) * anim.settle;
}

function fraction(value, min, max) {
    return Number.isFinite(value) ? clamp((value - min) / (max - min)) : null;
}

function opacity(color, alpha) {
    if (alpha >= 1) return color;
    return color + Math.round(255 * alpha).toString(16).padStart(2, '0');
}

function cutCorners(x, y, w, h, cut) {
    return [[x + cut, y], [x + w - cut, y], [x + w, y + cut], [x + w, y + h - cut],
        [x + w - cut, y + h], [x + cut, y + h], [x, y + h - cut], [x, y + cut], [x + cut, y]];
}

function card(cv, r, emblem, skin = skins.stock) {
    const {x, y, w, h} = r;
    if (skin.id === 'stock') {
        cv.card(x, y, w, h, 10, [[0, '#0d1017dc'], [1, '#05060ae6']]);
        cv.strokeRoundRect(x, y, w, h, 10, 1, '#2c334299');
        if (emblem) tricolor.forEach((color, i) => {
            const left = x + 14 + 5 * i, top = y + 7;
            cv.quad([[left + 3, top], [left + 7, top], [left + 4, top + 6], [left, top + 6]], color);
        });
        return;
    }
    const radius = skin.id === 'cyber' ? 2 : 9;
    cv.card(x, y, w, h, radius, [[0, skin.top], [1, skin.bottom]]);
    if (skin.id === 'mecha') {
        // Clear the four chamfers from the rectangular gradient.
        for (let row = 0; row < 12; row++) for (const dy of [row, h - 1 - row]) {
            const i = ((y + dy) * cv.w + x) * 4, n = (12 - row) * 4;
            cv.d.fill(0, i, i + n);
            cv.d.fill(0, i + w * 4 - n, i + w * 4);
        }
        cv.polyline(cutCorners(x + 1, y + 1, w - 2, h - 2, 12), 1.4, '#ff7b00cc');
        cv.polyline(cutCorners(x + 5, y + 5, w - 10, h - 10, 10), 1, skin.edge);
        for (let i = -38; i <= 38; i += 9) {
            const mid = x + w / 2 + i;
            cv.quad([[mid, y + 2], [mid + 5, y + 2], [mid + 2, y + 6], [mid - 3, y + 6]], '#ff9429b0');
        }
    } else if (skin.id === 'cyber') {
        cv.strokeRoundRect(x, y, w, h, radius, 1, skin.edge);
        for (let row = 8; row < h - 5; row += 5) cv.fillRect(x + 5, y + row, w - 10, 1, '#49dfff09');
        for (const [cx, dx] of [[x + 2, 1], [x + w - 3, -1]]) {
            for (const [cy, dy] of [[y + 2, 1], [y + h - 3, -1]]) {
                cv.polyline([[cx + 13 * dx, cy], [cx, cy], [cx, cy + 11 * dy]], 1.5, dx === dy ? skin.inner : skin.unit);
            }
        }
    } else {
        cv.strokeRoundRect(x, y, w, h, radius, 1, skin.edge);
        cv.strokeRoundRect(x + 4, y + 4, w - 8, h - 8, 6, 1, '#00b8ff30');
        for (const dx of [-1, 1]) {
            const tip = x + w / 2 + dx * (w / 2 - 15);
            cv.polyline([[tip - dx * 76, y + 1], [tip - dx * 16, y + 1], [tip - dx * 5, y + 9], [tip, y + 9]], 2, skin.inner);
            for (let i = 0; i < 2; i++) {
                const point = tip - dx * (9 + i * 8);
                cv.polyline([[point - dx * 4, y + 4], [point, y + 8], [point - dx * 4, y + 12]], 1.5, skin.unit);
            }
        }
    }
}

function accent(cv, r, sport) {
    cv.rampRect(r.x + 10, r.y + 1, r.w - 20, 2, 1, sport ? sportStrip : roadStrip);
}

function track(cv, x, y, w, h, skin = skins.stock) {
    if (skin.id === 'cyber') {
        for (let i = 0; i < 18; i++) {
            const start = Math.round(w * i / 18), end = Math.round(w * (i + 1) / 18);
            cv.fillRect(x + start, y, end - start - 2, h, '#0e1f2c');
        }
    } else if (skin.id === 'mecha') {
        cv.fillRect(x, y, w, h, '#241409');
        for (let i = 0; i <= 12; i++) cv.fillRect(x + Math.round((w - 1) * i / 12), y - 2, 1, h + 4, '#69401f');
    } else if (skin.id === 'aerogp') {
        cv.roundRect(x, y, w, h, 2, '#081c2b');
        for (let i = 1; i < 9; i++) cv.line(x + w * i / 9, y + h, x + w * i / 9 + 3, y, 1, '#245669');
    } else {
        cv.roundRect(x, y, w, h, 2, '#151922');
        for (const tick of [0.25, 0.5, 0.75]) cv.fillRect(Math.round(x + w * tick), y - 1, 1, h + 2, '#3e485a');
    }
}

function bar(cv, x, y, w, h, level, tint, sport, skin = skins.stock, anim) {
    if (!Number.isFinite(level)) return;
    const width = Math.round(level * w);
    const high = tint === skin.hot || anim && anim.peak;
    if (skin.id === 'cyber') {
        const count = Math.round(level * 18);
        const ramp = ['#35eeff', '#46cbfb', '#818eff', '#bb65ee', '#ff4da6', '#ff2a6d'];
        for (let i = 0; i < count; i++) {
            const start = Math.round(w * i / 18), end = Math.round(w * (i + 1) / 18);
            cv.fillRect(x + start, y, end - start - 2, h,
                i === count - 1 ? '#ffffff' : high && i >= 13 ? skin.hot : ramp[Math.floor(i / 3)]);
        }
    } else if (skin.id === 'mecha') {
        if (!width) return;
        const end = high || level >= 0.85 ? skin.hot : level <= 0.75 && !anim ? skin.unit : '#ff9429';
        cv.rampRect(x, y, width, Math.floor(h / 2), 0, ['#913700', '#ff9429', skin.hot], x, w);
        cv.rampRect(x, y + Math.ceil(h / 2), width, Math.floor(h / 2), 0, ['#44240f', '#bd5216', skin.hot], x, w);
        for (let i = 1; i < 12 && i / 12 < level; i++) cv.fillRect(x + Math.round(w * i / 12), y, 1, h, '#0d0806a0');
        diamond(cv, x + Math.min(w - 2, width), y + h / 2, 3.5, anim && anim.flash ? '#ffffff' : end);
    } else if (skin.id === 'aerogp') {
        if (!width) return;
        cv.rampRect(x, y, width, h, 2, ['#007cba', '#00d4ff', '#ffb800', skin.hot], x, w);
        for (let i = 1; i < 9 && i / 9 < level; i++) {
            const tick = x + w * i / 9;
            cv.line(tick, y + h - 1, Math.min(tick + 3, x + width - 1), y, 1, '#02061099');
        }
        cv.roundRect(x + Math.max(0, width - 4), y - 1, Math.min(width, 4), h + 2, 2, '#fff3cc');
    } else {
        if (anim) cv.rampRect(x, y, width, h, 2, sport ? sportFill : ['#dce6f2', '#ffffff', '#ffffff', skin.hot], x, w);
        else if (tint === '#ffffff') cv.rampRect(x, y, width, h, 2, sport ? sportFill : roadFill, x, w);
        else cv.roundRect(x, y, width, h, 2, tint);
        cv.fillRect(x + Math.min(w - 2, Math.max(0, width - 1)), y - 2, 2, h + 4, '#ffffff');
    }
}

function diamond(cv, x, y, size, color) {
    cv.quad([[x, y - size], [x + size, y], [x, y + size], [x - size, y]], color);
}

function chassis(cv, x, y, scale, skin = skins.stock) {
    const line = pts => cv.polyline(pts.map(p => [x + p[0] * scale, y + p[1] * scale]), 1.25, skin.body);
    for (const side of [-1, 1]) {
        line([[0, -38], [10 * side, -37], [15 * side, -32], [17 * side, -19],
            [16 * side, 4], [17 * side, 21], [15 * side, 34], [11 * side, 38], [0, 38]]);
        line([[8 * side, -31], [12 * side, -21]]);
        if (skin.id === 'cyber') line([[side * 16, -29], [side * 24, -29], [side * 24, -11], [side * 16, -11]]);
        if (skin.id === 'mecha') line([[side * 10, -6], [side * 21, 0], [side * 17, 14]]);
        if (skin.id === 'aerogp') {
            line([[side * 11, -26], [side * 24, -30], [side * 25, -23], [side * 17, -16]]);
            line([[side * 11, 22], [side * 24, 17], [side * 25, 26], [side * 14, 29]]);
        }
    }
    line([[-14, -17], [-8, -19], [8, -19], [14, -17], [10, -8], [-10, -8], [-14, -17]]);
    line([[-10, -8], [-11, 12], [-14, 22], [-9, 25], [9, 25], [14, 22], [11, 12], [10, -8]]);
    line([[-11, 12], [11, 12]]);
    line([[-11, 32], [11, 32]]);
    return {x, y, scale};
}

function wheel(cv, body, i, pressure, temperature, anim, skin = skins.stock) {
    const normal = skin.id === 'stock' ? silver : skin.id === 'mecha' ? skin.unit : skin.inner;
    const tint = anim && anim.peak ? skin.hot : [skin.hot, skin.warn, skin.cold].find(c => pressure === c || temperature === c) ||
        (pressure === skin.text || temperature === skin.text ? normal : skin.missing);
    const s = body.scale, x = body.x + (i % 2 ? 17 : -22) * s, y = body.y + (i < 2 ? -26 : 15) * s;
    cv.roundRect(x, y, 5 * s, 13 * s, skin.id === 'stock' ? 2 * s : s,
        anim && !anim.peak ? opacity(tint, anim.wheels[i] + (1 - anim.wheels[i]) * anim.settle) : tint);
}

function dial(cv, x, y, r, skin = skins.stock) {
    if (skin.id === 'mecha') {
        const corners = cutCorners(x - r, y - r, r * 2, r * 2, r * 0.53);
        cv.convex(corners.slice(0, -1), '#0c0805');
        cv.polyline(corners, 1.4, skin.edge);
        for (let i = -4; i <= 4; i++) {
            cv.fillRect(x + i * r / 5, y - 3, 1, 7, '#7b461f');
            cv.fillRect(x - 3, y + i * r / 5, 7, 1, '#7b461f');
        }
    } else {
        cv.circle(x, y, r, skin.id === 'stock' ? '#07090eb8' : '#060e1aea');
        if (skin.id === 'aerogp') {
            cv.arc(x, y, r * 0.78, r * 0.8, 102, 258, '#00d4ff55');
            cv.arc(x, y, r * 0.78, r * 0.8, 282, 360, '#ffb80065');
            cv.arc(x, y, r * 0.78, r * 0.8, 0, 78, '#ffb80065');
            for (const offset of [-0.42, -0.22, 0.22, 0.42]) {
                cv.line(x - 11, y + offset * r, x + 11, y + offset * r, 1, '#326584');
            }
        } else {
            const d = r * Math.SQRT1_2, tint = skin.id === 'stock' ? '#1c212c' : '#174058';
            cv.line(x - d, y - d, x + d, y + d, 1, tint);
            cv.line(x - d, y + d, x + d, y - d, 1, tint);
        }
    }
    const axis = skin.id === 'stock' ? '#29303f' : opacity(skin.body, 0.55);
    cv.line(x - r, y, x + r, y, 1, axis);
    cv.line(x, y - r, x, y + r, 1, axis);
}

function rings(cv, x, y, r, progress, skin = skins.stock) {
    if (!progress) return;
    // Kit Canvas measures clockwise from twelve o'clock.
    cv.arc(x, y, r / 2 - 0.6, r / 2 + 0.6, 0, progress * 360, skin.inner);
    cv.arc(x, y, r - 0.8, r + 0.8, 0, progress * 360, skin.outer);
    const count = skin.id === 'stock' ? 4 : skin.id === 'aerogp' ? 16 : 12;
    for (let i = 0; i < count && i / count <= progress; i++) {
        const theta = Math.PI * 2 * i / count, dx = Math.sin(theta), dy = -Math.cos(theta);
        const length = i % (count / 4) === 0 ? 5 : 2.5;
        cv.line(x + dx * (r - length), y + dy * (r - length), x + dx * r, y + dy * r, 2, skin.tick);
    }
}

module.exports = {skinFor, tintFor, motion, sweepValue, fraction, opacity, card, accent, track, bar, chassis, wheel, dial, rings, diamond};
