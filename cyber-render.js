'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const style = require('./cluster-draw');
const {catalog, capacity} = require('./settings');
const {number, label, labelWidth} = require('./cyber-font');

const catalogByKey = new Map(catalog.map(m => [m.key, m]));
const wheels = ['FL', 'FR', 'RL', 'RR'];
let glass = {}, scenes = {};
const cyan = '#79eaff', pink = '#ffa3c9', light = '#d7fbff';
const quiet = '#aac3d7', redline = '#ff1e6e';
const plate = '#081222bc';
const ramp = ['#00f0ff', '#19cfff', '#4ca9ff', '#8b5cf6', '#bc50f2', '#f946ae', redline];
const fmt = (value, decimals) => Number.isFinite(value) ? value.toFixed(decimals) : '--';

function sections(mode, layout) {
    const sport = mode === 'sport', count = layout.columns.length;
    const x0 = sport ? 20 : 29, w = (sport ? 840 : 1040) - 2 * x0;
    const y = sport ? 72 : 94, h = (sport ? 504 : 582) - y;
    const order = layout.columns.map((_, i) => i);
    // The complete cockpit has dedicated positions; custom combinations keep their configured order.
    const roles = ['tyres', 'g', 'data'].map(type => layout.columns.findIndex(card => card.type === type));
    const cockpit = roles.every(i => i >= 0);
    if (cockpit) order.splice(0, 3, ...roles);
    const weights = order.map(i => {
        const type = layout.columns[i].type;
        const weight = type === 'tyres' ? 29 : type === 'g' ? (sport ? 34 : 39) : type === 'carplay' ? 43 : 33;
        return weight + (i === layout.primary && (!cockpit || type !== 'g') ? 9 : 0);
    });
    const gap = sport ? 7 : 10, usable = w - (count - 1) * gap, sum = weights.reduce((a, b) => a + b, 0);
    const rects = [];
    let x = x0;
    order.forEach((i, j) => {
        const width = j === count - 1 ? x0 + w - x : Math.floor(usable * weights[j] / sum);
        rects[i] = {x, y, w: width, h};
        x += width + gap;
    });
    return rects;
}

function windowRect({x, y, w, h}) {
    return {x: x + 7, y: y + 9, w: Math.floor((w - 14) / 4) * 4, h: Math.floor((h - 18) / 4) * 4};
}

function viewport(mode, layout, index) {
    return windowRect(sections(mode, layout)[index]);
}

function background(mode, theme) {
    const base = './assets/themes/cyber-', key = (theme === 'cyber_tunnel' ? 'tunnel-' : '') + mode;
    if (!glass[key]) {
        const file = base + key + '-bg';
        const meta = require(file + '.json');
        const bay = meta.tyreBay || require(base + mode + '-bg.json').tyreBay;
        glass[key] = {file: path.join(__dirname, file + '.rgba.z'),
            bay: {w: bay.w, h: bay.h, scale: bay.scale, d: zlib.inflateSync(Buffer.from(bay.rgba, 'base64'))}};
    }
    return glass[key];
}

function ribbon(cv, x, y, w, count, h) {
    const steps = [];
    const pitch = w / count;
    for (let i = 0; i < count; i++) {
        const left = x + i * pitch, progress = i / (count - 1);
        const skew = Math.min(pitch * 0.43, h * 0.23);
        const body = pitch * 0.75;
        const points = [[left, y], [left + skew, y - h], [left + skew + body, y - h], [left + body, y]];
        const color = ramp[Math.min(ramp.length - 1, Math.floor(progress * ramp.length))];
        cv.convex(points, '#122638');
        cv.line(...points[1], ...points[2], 0.75, '#25465a');
        steps.push({points, color});
    }
    return steps;
}

function lightRibbon(cv, steps, level, peak, tint) {
    const count = Math.round((level || 0) * steps.length);
    for (let i = 0; i < count; i++) {
        const {points, color} = steps[i];
        const hotTip = peak && i >= steps.length - Math.ceil(steps.length * 0.15);
        cv.convex(points, hotTip ? redline : tint || color);
        cv.line(...points[1], ...points[2], 0.8, hotTip ? '#ffd0e3' : '#e8ffffb0');
    }
}

function sectionTitle(cv, title, r, sport, color) {
    const x = r.x + 13, y = r.y + (sport ? 22 : 26);
    label(cv, title, x, y, sport ? 13 : 16, color, 'left', r.w - 26);
    cv.polyline([[x, y + 8], [r.x + r.w - 28, y + 8], [r.x + r.w - 15, y - 5]], 1, '#36566b');
    cv.line(x, y + 8, x + 32, y + 8, 1.5, color);
}

function bladeBank(cv, r, card, cap, sport) {
    sectionTitle(cv, 'TELEMETRY', r, sport, cyan);
    const shown = card.metrics.slice(0, cap), overflow = card.metrics.length - shown.length;
    if (!shown.length) label(cv, 'NO METRICS', r.x + r.w / 2, r.y + r.h / 2, 15, quiet, 'center');
    const lanes = cap / 7, rows = Math.ceil(shown.length / lanes), column = r.w / lanes;
    const height = (r.h - (overflow ? 62 : 42)) / rows;
    const top = r.y + 42;
    const plans = shown.map((key, i) => {
        const m = catalogByKey.get(key);
        const x = r.x + 8 + Math.floor(i / rows) * column, y = top + height * (i % rows);
        const w = column - 15, h = height - (height > 77 ? 12 : 6), cut = Math.min(15, h * 0.25);
        const shape = [[x + cut, y], [x + w, y], [x + w - cut, y + h], [x, y + h]];
        cv.convex(shape, plate);
        cv.polyline(shape.concat([shape[0]]), 1, '#243c54');
        cv.line(x + cut - 2, y + 6, x + 3, y + h - 8, 1.9, '#43bbd3');
        cv.line(x + w - cut - 19, y + h, x + w - cut, y + h, 1.5, '#a24d86');
        const labelLeft = x + cut + 6, unitRight = x + w - cut - 6;
        const compact = h < 85;
        const digitY = y + h * (compact ? .76 : .74);
        const unitSize = sport ? 9 : 12;
        const digitRight = compact ? unitRight : unitRight - labelWidth(m.unit, unitSize) - 5;
        const labelLimit = compact ? w * .40 : w - cut * 2 - 10;
        label(cv, m.label, labelLeft, y + (compact ? 17 : 25), sport ? 12 : 16, cyan, 'left', labelLimit);
        label(cv, m.unit, compact ? labelLeft : unitRight, compact ? y + 34 : digitY,
            unitSize, pink, compact ? 'left' : 'right');
        const level = ribbon(cv, x + cut + 4, y + h - 5, w - 2 * cut - 6, 16, compact ? 7 : 13);
        return {m, level, x: digitRight, y: digitY, size: Math.min(h * .54, 78),
            limit: digitRight - labelLeft - (compact ? labelLimit + 3 : 0)};
    });
    if (overflow) label(cv, '+' + overflow, r.x + r.w - 10, r.y + r.h - 4, 11, pink, 'right');
    return plans;
}

function tyreBay(cv, r, card, sport, bay) {
    sectionTitle(cv, 'TYRE STATUS', r, sport, cyan);
    const x = Math.round(r.x + r.w / 2), y = Math.round(r.y + (r.h + 36) / 2);
    cv.blit(bay, x - bay.w / 2, y - bay.h / 2);
    const k = bay.scale, gap = sport ? 4 : 6;
    const podWidth = Math.min((r.w - 148 * k) / 2 - gap - 2, sport ? 64 : 90);
    const stats = wheels.map((wheel, i) => {
        const side = i % 2 ? 1 : -1, sy = y + (i < 2 ? -87 : 89) * k;
        const points = [[56, -19], [60, -22], [70, -22], [74, -17], [74, 17], [70, 21], [56, 21]]
            .map(([px, py]) => [x + side * px * k, sy + py * k]);
        cv.convex(points, '#15283b');
        cv.polyline(points.concat([points[0]]), 1, '#49748e');
        const sx = x + side * (74 * k + gap + podWidth / 2);
        const left = sx - podWidth / 2, right = sx + podWidth / 2;
        const space = podWidth - 8, font = sport ? 10 : 12;
        const keys = [];
        if (card.pressure) keys.push(catalogByKey.get('pressure' + wheel));
        if (card.temperature) keys.push(catalogByKey.get('tyre' + wheel));
        const row = sport ? 39 : 59, top = sy - (22 + keys.length * row + 12) / 2;
        const bottom = top + 22 + keys.length * row + 12;
        cv.convex([[left + 6, top], [right, top], [right, bottom - 7], [right - 7, bottom], [left, bottom], [left, top + 6]],
            plate);
        label(cv, wheel, sx, top + 15, font, cyan, 'center');
        const readings = keys.map((m, j) => {
            const dy = top + 19 + (j + 1) * row;
            label(cv, m.unit, right - 5, dy, sport ? 8 : 10, pink, 'right');
            return {m, x: sx + space / 2, y: dy - (sport ? 11 : 14),
                size: sport ? 24 : 40, limit: space};
        });
        const level = ribbon(cv, sx - space / 2, bottom - 3, space - 2, 8, sport ? 6 : 8);
        return {points, readings, level, heat: keys[keys.length - 1]};
    });
    return stats;
}

function ringParts(r, radius) {
    return Array.from({length: 64}, (_, i) => {
        const a = i / 64 * Math.PI * 2;
        return [r.x + Math.sin(a) * radius, r.y - Math.cos(a) * radius];
    });
}

function radar(cv, r, sport) {
    sectionTitle(cv, 'G FORCE', r, sport, cyan);
    const x = r.x + r.w / 2, y = r.y + r.h * .40, radius = Math.min(r.w * .37, r.h * .21);
    const ring = {x, y, radius};
    const outer = ringParts(ring, radius), inner = ringParts(ring, radius * .50);
    const hex = Array.from({length: 7}, (_, i) => {
        const a = i * Math.PI / 3;
        return [x + Math.cos(a) * radius * 1.12, y + Math.sin(a) * radius * 1.12];
    });
    cv.convex(hex.slice(0, -1), plate);
    cv.polyline(hex, 1.3, '#33546c');
    for (const points of [outer, inner]) cv.polyline(points.concat([points[0]]), 1.2, '#223851');
    for (let i = 0; i < 32; i++) {
        const a = i / 32 * Math.PI * 2, dx = Math.sin(a), dy = -Math.cos(a);
        const len = i % 4 === 0 ? 8 : 3;
        cv.line(x + dx * (radius + 3), y + dy * (radius + 3),
            x + dx * (radius + 3 + len), y + dy * (radius + 3 + len), 1, '#41627d');
    }
    cv.line(x - radius + 4, y, x + radius - 4, y, 1, '#335571');
    cv.line(x, y - radius + 4, x, y + radius - 4, 1, '#335571');
    cv.polyline([[x - 9, y - 9], [x + 9, y - 9], [x + 9, y + 9], [x - 9, y + 9], [x - 9, y - 9]], 1, '#537a91');
    label(cv, '1.0G', x + radius * .06, y - radius * .66, sport ? 8 : 10, quiet);
    label(cv, '0.5G', x + radius * .03, y - radius * .19, sport ? 8 : 10, quiet);
    const podW = Math.min(r.w * .82, sport ? 235 : 310);
    const baseline = r.y + r.h - (sport ? 25 : 31), podTop = baseline - (sport ? 79 : 99);
    const pod = [[x - podW / 2 + 15, podTop], [x + podW / 2, podTop], [x + podW / 2, baseline + 3],
        [x + podW / 2 - 13, baseline + 16], [x - podW / 2, baseline + 16], [x - podW / 2, podTop + 15]];
    cv.convex(pod, plate);
    cv.polyline(pod.concat([pod[0]]), 1.3, '#3e4a70');
    label(cv, 'TOTAL G', x, podTop + (sport ? 14 : 17), sport ? 9 : 11, cyan, 'center');
    const dirSize = sport ? 17 : 22, edge = r.w * .22;
    const sideY = y + radius * .82 + dirSize;
    const directions = [[x, y - radius - 14, 'center', -1, 'gLong'],
        [x, y + radius + dirSize + 10, 'center', 1, 'gLong'],
        [r.x + edge / 2, sideY, 'center', 1, 'gLat'],
        [r.x + r.w - edge / 2, sideY, 'center', -1, 'gLat']];
    return {x, y, radius, outer, inner, baseline, podW, directions, dirSize, edge, size: sport ? 57 : 75};
}

function gGraphics(cv, p, data, total, anim, draw) {
    const {x, y, radius} = p, ringStep = anim ? anim.rings * 64 : 64;
    for (let i = 0; i < Math.floor(ringStep); i++) {
        const j = (i + 1) % 64, tint = (i >> 4) % 2 ? '#b45c9b' : '#5cddf2';
        cv.line(...p.outer[i], ...p.outer[j], 1.8, tint);
        cv.line(...p.inner[i], ...p.inner[j], 1.15, i < 32 ? '#5863a8' : '#49859d');
    }
    if (Number.isFinite(total) || anim) {
        const pos = (lat, lon) => draw.gPosition(lat, lon, x, y, radius);
        const live = Number.isFinite(total) ? pos(data.gLat, data.gLong) : [x, y];
        let cursor = live, tail = [x, y];
        if (anim) {
            const a = anim.orbit * Math.PI * 2, distance = radius * anim.orbitRadius;
            const from = [x + Math.sin(a) * distance, y - Math.cos(a) * distance];
            cursor = from.map((v, i) => v + (live[i] - v) * anim.settle);
            const earlier = Math.max(0, a - .24), tailRadius = distance * (1 - anim.settle);
            tail = [x + Math.sin(earlier) * tailRadius, y - Math.cos(earlier) * tailRadius];
        } else {
            const envelope = (data.gEnvelope || []).map(point => pos(point.lat, point.long));
            if (envelope.length > 1) cv.polyline(envelope.concat([envelope[0]]), 1, '#535294');
            const trail = data.gTrail || [];
            for (let i = 1; i < trail.length; i++) {
                const [a, b] = [trail[i - 1], trail[i]];
                cv.line(...pos(a.lat, a.long), ...pos(b.lat, b.long), 2, style.opacity('#f37ac2', 0.18 + .55 * (1 - b.age / 2000)));
            }
        }
        cv.line(...tail, ...cursor, 1.4, '#d480bd82');
        cv.circle(...cursor, 14, '#ff57ba36');
        style.diamond(cv, ...cursor, 7, anim && anim.peak ? '#ff5a9d' : pink);
        style.diamond(cv, ...cursor, 3, light);
    }
}

function staticLayer(cv, mode, config, draw) {
    const layer = new cv.constructor(cv.w, cv.h), sport = mode === 'sport';
    const bg = background(mode, config.theme);
    layer.d.set(zlib.inflateSync(fs.readFileSync(bg.file)));
    draw.drawWordmark(layer, sport ? 68 : 82, 7, sport ? 66 : 79);
    label(layer, mode + ' // TELEMETRY', cv.w - (sport ? 24 : 32), sport ? 26 : 32,
        sport ? 12 : 15, cyan, 'right');
    const layout = config.modes[mode], rects = sections(mode, layout);
    const plans = layout.columns.map((card, i) => {
        const r = rects[i];
        if (card.type === 'tyres') {
            const bay = bg.bay;
            const x = Math.round(r.x + r.w / 2), y = Math.round(r.y + (r.h + 36) / 2);
            return {tyres: tyreBay(layer, r, card, sport, bay), scan: {x, y, scale: bay.scale}};
        }
        if (card.type === 'g') return {radar: radar(layer, r, sport)};
        if (card.type === 'data') return {readings: bladeBank(layer, r, card, capacity(mode, layout, i), sport)};
        const hole = windowRect(r);
        layer.fillRect(hole.x, hole.y, hole.w, hole.h, '#080e1a');
        label(layer, 'MAP WAITING', hole.x + hole.w / 2, hole.y + hole.h / 2, 15, quiet, 'center', hole.w - 24);
        return {hole};
    });
    const floor = [];
    rects.forEach((r, i) => {
        const {scan, radar} = plans[i], left = r.x + 4, right = r.x + r.w - 4;
        if (radar) {
            const top = radar.baseline - (sport ? 79 : 99);
            floor.push({left, right: radar.x - radar.podW / 2 - 4, top},
                {left: radar.x + radar.podW / 2 + 4, right, top});
        } else {
            floor.push({left, right, top: scan ? scan.y + 174 * bg.bay.scale : r.y + r.h + 2});
        }
    });
    return {base: layer.d.slice(), display: layer, plans, floor};
}

function ambient(cv, scene, sport, ms) {
    const start = sport ? 126 : 151, end = cv.w - (sport ? 320 : 380);
    const bend = Math.round(cv.w * .45), traceY = sport ? 18 : 21.6;
    const head = start + (end - start + 32) * (ms % 6200) / 6200;
    for (let i = 0; i < 32; i++) {
        const x = Math.round(head) - 31 + i;
        if (x < start || x > end) continue;
        const y = traceY + Math.max(0, Math.min(8, x - bend));
        const t = i / 31;
        cv.fillRect(x, y - 2, 1, 5, [48, 192, 244, 32 * t]);
        cv.fillRect(x, y, 1, 1.5, [237 - 125 * t, 82 + 167 * t, 252, 228 * Math.sqrt(t)]);
    }

    for (const plan of scene.plans) {
        if (!plan.scan) continue;
        const {x, y, scale} = plan.scan;
        const phase = (ms % 5400) / 5400, row = y + (phase * 272 - 136) * scale;
        const half = Math.round((40 + 10 * Math.sin(Math.PI * phase)) * scale);
        const gain = Math.min(1, phase * 14, (1 - phase) * 14);
        for (let i = 0; i < 4; i++)
            cv.fillRect(x - half, row - 4 + i, half * 2, 1, [52, 212, 238, gain * (8 + 11 * i)]);
        cv.fillRect(x - half, row, half * 2, 2, [103, 241, 255, 170 * gain]);
    }

    const bottom = cv.h - 16, horizon = Math.min(...scene.floor.map(s => s.top));
    for (let i = 0; i < 3; i++) {
        const depth = ((ms % 4600) / 4600 + i / 3) % 1;
        const y = horizon + (bottom - horizon) * depth * depth;
        for (const span of scene.floor) {
            // Only open floor within each column, clear of its lowest instrument.
            if (y < span.top) continue;
            const inset = (span.right - span.left) * .3 * (1 - depth);
            const x = span.left + inset, width = Math.min(span.right - inset, cv.w - 180) - x;
            if (width <= 0) continue;
            const gain = Math.min(1, (y - span.top) / 8, (bottom - y) / 9);
            cv.fillRect(x, y - 1, width, 3, [46, 178, 223, gain * 23]);
            cv.fillRect(x, y, width, 1, [85, 212, 243, gain * 150]);
        }
    }
}

function render(cv, data, config, draw, mode, skin) {
    const signature = JSON.stringify(config) + '/' + cv.w + 'x' + cv.h;
    if (!scenes[mode] || scenes[mode].signature !== signature) {
        scenes[mode] = Object.assign(staticLayer(cv, mode, config, draw), {signature});
    }
    const scene = scenes[mode], {base, display, plans} = scene;
    const sample = key => data.valid ? data[key] : null;
    const total = data.valid && Number.isFinite(data.gLat) && Number.isFinite(data.gLong) ? Math.hypot(data.gLat, data.gLong) : NaN;
    const anim = data.intro < 1 ? style.motion(data.intro, 'cyber') : null;
    const readings = [];
    const push = (value, x, y, size, tint, limit, align, places) =>
        readings.push([value, x, y, size, tint, {limit, align, places}]);
    const metricValue = m => m.key === 'gTotal' ? total : sample(m.key);
    const metricDigits = (p, places) => {
        const v = metricValue(p.m);
        push(fmt(v, p.m.decimals), p.x, p.y, p.size, style.tintFor(p.m.key, v, config, skin), p.limit, 'right', places);
    };
    for (const plan of plans) {
        if (plan.readings) plan.readings.forEach(p => metricDigits(p, 3));
        if (plan.tyres) plan.tyres.forEach(p => p.readings.forEach(q => metricDigits(q, 2)));
        if (plan.radar) {
            const p = plan.radar;
            p.directions.forEach(([x, y, align, sign, key], i) => {
                const v = sample(key);
                push(fmt(Number.isFinite(v) ? Math.max(0, sign * v) : NaN, 2) + 'g',
                    x, y, p.dirSize, Number.isFinite(v) ? cyan : skin.missing, i < 2 ? p.podW : p.edge, align, 0);
            });
            push(fmt(total, 2) + 'g', p.x, p.baseline, p.size, Number.isFinite(total) ? light : skin.missing, p.podW - 24, 'center', 0);
        }
    }
    const status = data.valid ? '' : data.stale ? 'DATA STALE' : 'NO DATA';
    const textKey = readings.map(p => p[0] + p[4]).join('/') + status;
    if (scene.textKey !== textKey) {
        scene.textKey = textKey;
        display.d.set(base);
        readings.forEach(p => number(display, ...p));
        if (status) {
            const w = labelWidth(status, 12), x = cv.w - 48, y = cv.h - 19;
            display.fillRect(x - w - 6, y - 15, w + 12, 19, '#080e1a');
            label(display, status, x, y, 12, pink, 'right');
        }
    }
    cv.d.set(display.d);
    if (config.theme !== 'cyber_tunnel' && !anim && Number.isFinite(data.ambientMs)) ambient(cv, scene, mode === 'sport', data.ambientMs);
    if (typeof cv._onText === 'function') {
        readings.forEach(([value, x, y, size, tint, opts]) => cv._onText(value, x, y, size, tint, {font: 'cyber-vfd', align: opts.align}));
    }
    for (const plan of plans) {
        if (plan.readings) plan.readings.forEach(({m, level}) => {
            const v = metricValue(m), tint = style.tintFor(m.key, v, config, skin);
            lightRibbon(cv, level, style.sweepLevel(style.fraction(v, m.min, m.max), anim), anim && anim.peak,
                tint !== skin.text && tint !== skin.missing ? tint : null);
        });
        if (plan.radar) gGraphics(cv, plan.radar, data, total, anim, draw);
        if (plan.tyres) plan.tyres.forEach(({points, level, readings, heat}, i) => {
            const warning = readings.map(({m}) => style.tintFor(m.key, sample(m.key), config, skin));
            const tint = [skin.hot, skin.warn, skin.low].find(c => warning.includes(c)) ||
                (warning.includes(skin.text) ? cyan : skin.missing);
            const intensity = anim ? anim.wheels[i] * (1 - anim.settle) + anim.settle : 1;
            cv.convex(points, style.opacity(anim && anim.peak ? redline : tint, .70 * intensity));
            cv.line(...points[0], ...points[1], 1.3, style.opacity(light, intensity));
            const live = style.fraction(sample(heat.key), 0, heat.kind === 'temp' ? 100 : 4);
            lightRibbon(cv, level, anim ? intensity * (1 - anim.settle) + (live || 0) * anim.settle : live,
                anim && anim.peak, !anim ? tint : null);
        });
        if (plan.hole && data.carplayState === 'ready' && (!anim || data.keepCarplay) && !data.introActive) {
            const {x, y, w, h} = plan.hole;
            for (let row = y; row < y + h; row++) {
                const start = (row * cv.w + x) * 4;
                cv.d.fill(0, start, start + w * 4);
            }
        }
    }
}

function release() {
    glass = {};
    scenes = {};
}

module.exports = {release, render, viewport};
