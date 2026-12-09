'use strict';

const {themeFor, isOem, unitPalettes, frameSkin, aeroSkin} = require('./themes');
const {color} = require('./settings');

const ice = '#68c1ff', blue = '#1860c4', crimson = '#e5202b';
const silver = '#c8d3e3', cold = '#56b8ff', warn = '#f0b05c', hot = '#ff423d';
const sportStrip = ['#6e101888', crimson, '#6e101888'];
const roadStrip = ['#1a355488', '#5cb8ff', '#1a355488'];
const tricolor = [ice, blue, crimson];
const roadFill = ['#dce6f2', '#ffffff'], sportFill = ['#b81822', '#ff3b45'];
const roadGoldFill = ['#b88424', '#ffd27d'];

const skins = {
    touge: {id:'touge', text:'#ffffff', low:'#6cc4ff', warn:'#ffb800', hot:'#ff2436', missing:'#a4b0be'},
    bayshore: {id:'bayshore', text:'#f4f8ff', low:'#78abff', warn:'#ff7080', hot:'#ff1e3c', missing:'#8fa3bc'},
    frame: frameSkin,
    stock: {id: 'stock', label: '#9ea8b8', unit: '#9ea8b8', text: '#ffffff', low: cold,
        warn, hot, cold, missing: '#596373', body: '#3e485a', inner: '#323b4c', outer: '#7a869c', tick: '#aab6ca',
        top: '#0d1017dc', bottom: '#05060ae6', edge: '#2c334299', emblem: tricolor, roadStrip, sportStrip,
        roadFill, sportFill, track: '#151922', trackTick: '#3e485a', dial: '#07090eb8', cross: '#1c212c'},
    stock_gold: {id: 'stock_gold', label: '#b8aa8e', unit: '#d6b267', text: '#edd087', low: '#dce3eb',
        warn: '#ff841a', hot: '#ff2b36', cold: '#dce3eb', missing: '#6b6356', body: '#4a3e2b', inner: '#332b1e',
        outer: '#a6823f', tick: '#d6b267', top: '#0d0c09dc', bottom: '#050504e8', edge: '#8f6d2f88',
        emblem: ['#ffd27d', '#b8862b', '#ff1e2d'], roadStrip: ['#5c431488', '#e5b34c', '#5c431488'],
        sportStrip: ['#6e101888', '#ff2430', '#6e101888'], roadFill: roadGoldFill, sportFill: roadGoldFill,
        track: '#262016', trackTick: '#594626', dial: '#090805b8', cross: '#2c2316'},
    cyber: {id: 'cyber', label: '#8cecff', unit: '#ffa3c9', text: '#d7fbff', low: '#3b9eff',
        warn: '#ffc857', hot: '#ff3b5c', cold: '#3b9eff', missing: '#a4b8d0'},
    mecha: {id: 'mecha', label: '#ff9429', unit: '#39ff6e', text: '#ffe8cc', low: '#4cc9ff',
        warn: '#ff9500', hot: '#ff1e2d', cold: '#4cc9ff', missing: '#92857c', body: '#bd6524',
        top: '#050506ee', bottom: '#020203f5', edge: '#ff7b004d', inner: '#39ff6e', outer: '#ff443a', tick: '#ff9429'},
    aerogp: aeroSkin
};
for (const id of Object.keys(unitPalettes)) {
    const p = unitPalettes[id];
    skins[id] = Object.assign({}, skins.mecha, {text:p.ink, warn:p.amber, hot:p.crimson});
}
// Unit 02's pale accent is too close to its telemetry ink for an alert.
Object.assign(skins.mecha_02, {warn: skins.mecha.warn, hot: skins.mecha.hot});
function skinFor(config) {
    const theme = themeFor(config);
    return skins[theme.id] || skins[theme.family];
}

function tintFor(key, value, config, skin = skins.stock) {
    const tint = color(key, value, config);
    return ({'#64bde9': skin.low, '#ff4d45': skin.hot, '#f0b46c': skin.warn,
        '#ffffff': skin.text, '#7890a6': skin.id === 'stock' ? '#7890a6' : skin.missing})[tint] || tint;
}

const clamp = t => Math.max(0, Math.min(t, 1));

function motion(t, id = 'stock') {
    const ease = value => value * value * (3 - 2 * value);
    const rise = ease(clamp(t / 0.44)), settle = ease(clamp((t - 0.54) / 0.46));
    return {
        rise, peak: t >= 0.44 && t < 0.54, settle, rings: rise,
        orbit: clamp((t - 0.07) / 0.37), orbitRadius: ease(clamp(t / 0.07)),
        wheels: [0.04, 0.12, 0.20, 0.28].map(start => ease(clamp((t - start) / 0.15))),
        flash: id === 'mecha' && t >= 0.44 && t < 0.52
    };
}

function sweepLevel(level, anim) {
    return anim ? anim.rise * (1 - anim.settle) + (level || 0) * anim.settle : level;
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
    if (isOem(skin)) {
        cv.card(x, y, w, h, 10, [[0, skin.top], [1, skin.bottom]]);
        cv.strokeRoundRect(x, y, w, h, 10, 1, skin.edge);
        if (emblem) skin.emblem.forEach((color, i) => {
            const left = x + 14 + 5 * i, top = y + 7;
            cv.quad([[left + 3, top], [left + 7, top], [left + 4, top + 6], [left, top + 6]], color);
        });
        return;
    }
    const radius = 9;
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

function accent(cv, r, sport, skin = skins.stock) {
    cv.rampRect(r.x + 10, r.y + 1, r.w - 20, 2, 1, sport ? skin.sportStrip : skin.roadStrip);
}

function track(cv, x, y, w, h, skin = skins.stock) {
    if (skin.id === 'mecha') {
        cv.fillRect(x, y, w, h, '#241409');
        for (let i = 0; i <= 12; i++) cv.fillRect(x + Math.round((w - 1) * i / 12), y - 2, 1, h + 4, '#69401f');
    } else if (skin.id === 'aerogp') {
        cv.roundRect(x, y, w, h, 2, '#081c2b');
        for (let i = 1; i < 9; i++) cv.line(x + w * i / 9, y + h, x + w * i / 9 + 3, y, 1, '#245669');
    } else {
        cv.roundRect(x, y, w, h, 2, skin.track || skins.stock.track);
        for (const tick of [0.25, 0.5, 0.75]) cv.fillRect(Math.round(x + w * tick), y - 1, 1, h + 2, skin.trackTick || skins.stock.trackTick);
    }
}

function bar(cv, x, y, w, h, level, tint, sport, skin = skins.stock, anim) {
    if (!Number.isFinite(level)) return;
    const width = Math.round(level * w);
    const high = tint === skin.hot || anim && anim.peak;
    if (skin.id === 'mecha') {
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
        if (!width && anim) return;
        const normal = tint === skin.text || anim && !anim.settle;
        const fill = sport ? skin.sportFill : skin.roadFill;
        const gold = skin.id === 'stock_gold';
        const solid = gold && tint === skin.low ? '#8fa1b5' : tint;
        if (normal) cv.rampRect(x, y, width, h, 2, fill, x, w);
        else cv.roundRect(x, y, width, h, 2, solid);
        const tip = gold ? (normal ? fill[1] : solid) : '#ffffff';
        cv.fillRect(x + Math.min(w - 2, Math.max(0, width - 1)), y - 2, 2, h + 4, anim && anim.peak ? skin.hot : tip);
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
    const live = [skin.hot, skin.warn, skin.cold].find(c => pressure === c || temperature === c) ||
        (pressure === skin.text || temperature === skin.text ? normal : skin.missing);
    const tint = anim && anim.peak ? skin.hot : anim && !anim.settle ? normal : live;
    const s = body.scale, front = i < 2;
    const x = body.x + (i % 2 ? 17 : -22) * s;
    const y = body.y + (front ? -26 : 15) * s;
    cv.roundRect(x, y, 5 * s, 13 * s, (isOem(skin) ? 2 : 1) * s,
        anim && !anim.peak ? opacity(tint, anim.wheels[i] * (1 - anim.settle) + anim.settle) : tint);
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
        cv.circle(x, y, r, skin.dial || '#060e1aea');
        if (skin.id === 'aerogp') {
            cv.arc(x, y, r * 0.78, r * 0.8, 102, 258, '#00d4ff55');
            cv.arc(x, y, r * 0.78, r * 0.8, 282, 360, '#ffb80065');
            cv.arc(x, y, r * 0.78, r * 0.8, 0, 78, '#ffb80065');
            for (const offset of [-0.42, -0.22, 0.22, 0.42]) {
                cv.line(x - 11, y + offset * r, x + 11, y + offset * r, 1, '#326584');
            }
        } else {
            const d = r * Math.SQRT1_2, tint = skin.cross || '#174058';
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
    const count = isOem(skin) ? 4 : skin.id === 'aerogp' ? 16 : 12;
    for (let i = 0; i < count && i / count <= progress; i++) {
        const theta = Math.PI * 2 * i / count, dx = Math.sin(theta), dy = -Math.cos(theta);
        const length = i % (count / 4) === 0 ? 5 : 2.5;
        cv.line(x + dx * (r - length), y + dy * (r - length), x + dx * r, y + dy * r, 2, skin.tick);
    }
}

module.exports = {skinFor, tintFor, motion, sweepLevel, fraction, opacity, card, accent, track, bar, chassis, wheel, dial, rings, diamond};
