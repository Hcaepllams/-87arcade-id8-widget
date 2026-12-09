"use strict";
const { catalog, geometry, capacity } = require('./settings');
const style = require('./cluster-draw');
const { text, textWidth } = require('./font-draw');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const {themeFor, isOem, unitPalettes} = require('./themes');
const calibrate = require('./calibrate-render');
const aero = require('./aerogp-render');
const roadSkins = {touge: require('./touge-render'), bayshore: require('./bayshore-render')};
const frame = require('./frame-render');
const mecha = require('./mecha-render');
const cyber = require('./cyber-render');
const metrics = new Map(catalog.map(m => [m.key, m]));
const wheels = ['FL', 'FR', 'RL', 'RR'];
let cache = {};
const num = {font: 'num', align: 'right'};
const rightAlign = {align: 'right'};
const centerAlign = {align: 'center'};
const dim = '#9ea8b8', muted = '#7890a6';
const fmt = (v, n) => Number.isFinite(v) ? v.toFixed(n) : '--';

function dataCard(layer, card, r, cap, sport, skin) {
    const visible = card.metrics.slice(0, cap), overflow = card.metrics.length - visible.length;
    if (!visible.length) {
        text(layer, 'NO METRICS', r.x + r.w / 2, r.y + r.h / 2 + 6, 16, muted, centerAlign);
        return {readings: [], bottom: r.y + r.h / 2 + 8};
    }

    const across = cap / 7, rows = Math.ceil(visible.length / across), width = r.w / across;
    const topPad = sport ? 8 : 16, botPad = overflow ? 20 : topPad;
    const available = r.h - topPad - botPad;
    const spread = rows <= 4 && available / rows >= 88;
    const row = spread ? available / rows : Math.min(sport ? 51 : 62, available / rows);
    const slots = across === 1 && rows >= 5 ? 7 : rows;
    const top = r.y + topPad + (available - Math.min(available, row * slots)) / 2;
    const labelSize = sport ? 15 : 16, unitSize = spread && !sport ? 18 : sport ? 14 : 15;
    const dense = across > 1 && visible.length > 7;
    const size = dense ? (sport ? 34 : 38) : spread ? (sport ? 38 : 56) : (sport ? 38 : 42);
    const inset = sport ? 14 : 18;
    const readings = visible.map((key, i) => {
        const m = metrics.get(key);
        const x = r.x + Math.floor(i / rows) * width + inset;
        const y = top + i % rows * row;
        const right = x + width - inset * 2;
        const baseline = y + (spread ? row / 2 + 4 : row / 2 + size * 0.34);
        const labelY = baseline - (spread ? size * 0.22 : size * 0.19);
        const numberRight = right - textWidth(m.unit, unitSize) - 5;
        const numberWidth = numberRight - x - textWidth(m.label, labelSize) - 16;
        text(layer, m.label, x, labelY, labelSize, skin.label);
        text(layer, m.unit, right, spread ? baseline : labelY, unitSize, skin.unit, rightAlign);
        const wideTrack = spread && across === 1;
        const compactWidth = dense ? 90 : Math.max(90, Math.round((right - x) * 0.46));
        const barWidth = wideTrack ? right - x : Math.min(numberRight - x, compactWidth);
        const barX = (wideTrack ? right : numberRight) - barWidth;
        const barY = Math.round(spread ? y + row * 0.70 : baseline + 3);
        const barHeight = skin.id === 'aerogp' ? 7 : isOem(skin) && !spread ? 3 : 5;
        if (!spread && rows >= 5 && i % rows) layer.fillRect(x, Math.round(y), right - x, 1, '#ffffff14');
        style.track(layer, barX, barY, barWidth, barHeight, skin);
        if (m.key === 'boost') layer.fillRect(Math.round(barX - m.min / (m.max - m.min) * barWidth),
            barY - 2, 1, barHeight + 4, skin.id === 'stock_gold' ? '#8a7a58' : '#8da9c2');
        if (skin.id === 'mecha') layer.fillRect(x - 7, labelY - 8, 3, 3, skin.unit);
        return {m, barX, baseline, numberRight, numberWidth, size, barY, barWidth, barHeight};
    });

    if (overflow) {
        const s = '+' + overflow, right = r.x + r.w - inset, y = r.y + r.h - 6;
        const w = textWidth(s, 13) + 12;
        layer.roundRect(right - w, y - 11, w, 15, 5, '#13283a');
        text(layer, s, right - 6, y, 13, '#9bd7f4', rightAlign);
    }
    return {readings, bottom: overflow ? r.y + r.h : top + row * rows};
}

function viewport(r) {
    return {x: r.x + 6, y: r.y + 8, w: Math.floor((r.w - 12) / 4) * 4, h: Math.floor((r.h - 14) / 4) * 4};
}

const goldFooterHeight = 82; // 42 px wordmark, 18 px of glow and 2 px of inset on each side.
function goldFooterIndex(layout, skin) {
    return skin.id === 'stock_gold' && !layout.columns.some(card => card.type === 'tyres')
        ? Math.floor(layout.columns.length / 2) : -1;
}

function carplayViewport(mode, config) {
    if (config && config.theme === 'calibrate') return null;
    const layout = config && config.modes[mode];
    const index = layout ? layout.columns.findIndex(card => card.type === 'carplay') : -1;
    if (index < 0) return null;
    const skin = style.skinFor(config), family = skin.id;
    if (roadSkins[family]) return roadSkins[family].viewport(mode, layout, index);
    if (family === 'aerogp') return aero.viewport(mode, layout, index);
    if (family === 'frame') return frame.viewport(mode, layout, index);
    if (family === 'mecha') return mecha.viewport(mode, layout, index);
    if (family === 'cyber') return cyber.viewport(mode, layout, index);
    const r = geometry(mode, layout)[index];
    if (index === goldFooterIndex(layout, skin)) r.h -= goldFooterHeight;
    return viewport(r);
}

function carplayCard(layer, r) {
    const v = viewport(r), x = v.x + v.w / 2, y = v.y + v.h / 2;
    layer.fillRect(v.x, v.y, v.w, v.h, '#0a0d13');
    text(layer, 'CARPLAY', x, y - 52, 16, dim, centerAlign);
    for (let n = -2; n <= 2; n++) {
        layer.fillRect(x - 48, y + n * 16, 97, 1, '#1b2430');
        layer.fillRect(x + n * 16, y - 48, 1, 97, '#1b2430');
    }
    layer.polyline([[x, y - 21], [x + 15, y + 15], [x, y + 8], [x - 15, y + 15], [x, y - 21]], 2, muted);
    text(layer, 'WAITING', x, y + 60, 15, dim, centerAlign);
    return {viewport: v};
}

function goldTyreCard(layer, card, r, sport, draw) {
    const x = r.x + r.w / 2, y = r.y + r.h / 2;
    const markW = Math.min(170, Math.round(r.w * 0.62)), markH = Math.round(markW * 178 / 425);
    draw.drawWordmark(layer, markW, y - markH / 2, x, {gold: true});

    const size = Math.min(sport ? 48 : 66, Math.floor(r.w / 4.15));
    const labelSize = sport ? 12 : 13, both = card.pressure && card.temperature;
    const halfCenter = (r.h + markH + 36) / 4; // Center each row between the card edge and the 18 px halo.
    const labelGap = size * (both ? 0.82 : 0.92);
    const readingGap = both ? size * 0.65 : 0;
    const corners = wheels.map((wheel, i) => {
        const cx = x + (i % 2 ? 1 : -1) * r.w / 4;
        const cy = y + (i < 2 ? -1 : 1) * halfCenter;
        const labelY = cy + (labelSize * 0.72 - labelGap - readingGap) / 2;
        const keys = card.pressure ? ['pressure' + wheel] : [];
        if (card.temperature) keys.push('tyre' + wheel);
        const readings = keys.map((key, j) => {
            const m = metrics.get(key), font = j ? Math.round(size * 0.66) : size;
            const unitSize = Math.round(font * 0.32), unitWidth = textWidth(m.unit, unitSize);
            const baseline = labelY + labelGap + j * readingGap;
            return {m, baseline, font, x: cx, unitSize, unitWidth, width: r.w / 2 - 20 - unitWidth - 4};
        });
        text(layer, wheel, cx - (readings[0].unitWidth + 4) / 2, labelY, labelSize, '#9e8a64', centerAlign);
        return readings;
    });
    return {corners, centered: true};
}

function staticLayer(cv, mode, config, draw, skin) {
    const layer = new cv.constructor(cv.w, cv.h), sport = mode === 'sport';
    const layout = config.modes[mode], rects = geometry(mode, layout);
    const gold = skin.id === 'stock_gold', footer = goldFooterIndex(layout, skin);
    const cards = layout.columns.map((card, i) => {
        const rect = rects[i], r = i === footer ? Object.assign({}, rect, {h: rect.h - goldFooterHeight}) : rect;
        const x = r.x + r.w / 2, bottom = r.y + r.h;
        style.card(layer, rect, card.type !== 'carplay' && sport &&
            i === (layout.primary === null ? Math.floor(rects.length / 2) : layout.primary), skin);
        const goldTyres = gold && card.type === 'tyres';
        if (isOem(skin)) style.accent(layer, rect, sport, skin);
        if (card.type === 'carplay') return carplayCard(layer, r);
        if (card.type === 'data') return dataCard(layer, card, r, capacity(mode, layout, i), sport, skin);
        if (card.type === 'tyres') {
            if (goldTyres) return goldTyreCard(layer, card, r, sport, draw);
            const top = r.y + 18, row = (bottom - 86 - top) / 2, y = top + row;
            const body = style.chassis(layer, x, y, Math.min(1.35, row / 145), skin);
            const size = Math.min(sport ? 40 : 56, Math.floor(r.w / 5)), both = card.pressure && card.temperature;
            const corners = wheels.map((wheel, index) => {
                const x = r.x + r.w * (index % 2 ? 0.75 : 0.25);
                const y = top + (Math.floor(index / 2) + 0.5) * row;
                const keys = card.pressure ? ['pressure' + wheel] : [];
                if (card.temperature) keys.push('tyre' + wheel);
                if (!isOem(skin)) text(layer, wheel, x, y - size - 8, 14, skin.label, centerAlign);
                return keys.map((key, j) => {
                    const m = metrics.get(key);
                    const font = j === 0 ? size : Math.round(size * 0.68);
                    const unitSize = Math.max(14, Math.round(font * 0.4)), unitWidth = textWidth(m.unit, unitSize);
                    const baseline = y + (both ? (j === 0 ? -4 : size * 0.60) : size * 0.35);
                    const width = r.w / 2 - 14;
                    const groupWidth = Math.min(width, textWidth(m.kind === 'pressure' ? '3.2' : '95', font, num) + 3 + unitWidth);
                    const unitX = x + groupWidth / 2 - unitWidth;
                    text(layer, m.unit, unitX, baseline, unitSize, skin.unit);
                    return {m, baseline, font, right: unitX - 3, width: width / 2 + groupWidth / 2 - unitWidth - 3};
                });
            });
            return {body, corners};
        }
        if (card.type !== 'g') return {};
        const directionSize = 14, directionGap = 11;
        const side = textWidth('4.00g', directionSize, num) + directionGap + 14;
        const top = r.y + 42, chartBottom = bottom - 112;
        const radius = Math.min(r.w / 2 - side, (chartBottom - top) / 2), y = (top + chartBottom) / 2;
        style.dial(layer, x, y, radius, skin);
        text(layer, '1g', x + radius * 0.4, y - radius * 0.65, 14, skin.id === 'stock' ? '#93afc7' : skin.label);
        return {x, y, radius, totalY: bottom - 23, totalSize: sport ? 38 : 44, directionSize, directionGap};
    });
    const tyre = layout.columns.findIndex(c => c.type === 'tyres');
    if (footer >= 0) {
        const r = rects[footer];
        draw.drawWordmark(layer, 100, r.y + r.h - goldFooterHeight + 20, r.x + r.w / 2, {gold: true});
    } else if (!gold && tyre >= 0) {
        const r = rects[tyre], width = Math.min(150, Math.floor(r.w * 0.7));
        draw.drawWordmark(layer, width, r.y + r.h - Math.ceil(width * 178 / 425) - 12, r.x + r.w / 2);
    } else if (!gold) {
        const center = Math.floor(rects.length / 2), r = rects[center];
        if (layout.columns[center].type === 'data' && r.y + r.h - cards[center].bottom >= 56) {
            draw.drawWordmark(layer, 100, r.y + r.h - 50, r.x + r.w / 2);
        }
    }
    const base = layer.d.slice();
    for (const plan of cards) {
        if (plan.radius) style.rings(layer, plan.x, plan.y, plan.radius, 1, skin);
    }
    return {pixels: layer.d, base, cards};
}

function render(cv, data, config, draw) {
    const mode = data.mode === 'sport' ? 'sport' : 'road';
    if (config.theme === 'calibrate') return calibrate.render(cv, mode);
    const skin = style.skinFor(config);
    if (roadSkins[skin.id]) return roadSkins[skin.id].render(cv, data, config, draw, mode, skin);
    if (skin.id === 'aerogp') return aero.render(cv, data, config, draw, mode, skin);
    if (skin.id === 'frame') return frame.render(cv, data, config, draw, mode, skin);
    if (skin.id === 'mecha') return mecha.render(cv, data, config, draw, mode, skin);
    if (skin.id === 'cyber') return cyber.render(cv, data, config, draw, mode, skin);
    const signature = JSON.stringify(config) + '/' + cv.w + 'x' + cv.h;
    if (!cache[mode] || cache[mode].signature !== signature) {
        cache[mode] = Object.assign(staticLayer(cv, mode, config, draw, skin), {signature});
    }
    const {pixels, base, cards} = cache[mode];
    const anim = data.intro < 1 && style.motion(data.intro, skin.id);
    const partialRings = anim && anim.rings < 1;
    cv.d.set(partialRings ? base : pixels);
    const sample = key => !data.valid ? null : key === 'gTotal'
        ? Number.isFinite(data.gLat) && Number.isFinite(data.gLong) ? Math.hypot(data.gLat, data.gLong) : null : data[key];

    config.modes[mode].columns.forEach((card, index) => {
        const plan = cards[index];
        if (card.type === 'data') {
            for (const {m, barX, baseline, numberRight, numberWidth, size, barY, barWidth, barHeight} of plan.readings) {
                const value = sample(m.key);
                const number = fmt(value, m.decimals), tint = style.tintFor(m.key, value, config, skin);
                let font = size;
                while (textWidth(number, font, num) > numberWidth) font--;
                text(cv, number, numberRight, baseline, font, tint, num);
                const level = style.sweepLevel(style.fraction(value, m.min, m.max), anim);
                style.bar(cv, barX, barY, barWidth, barHeight, level, tint, mode === 'sport', skin, anim);
            }
        } else if (card.type === 'tyres') {
            wheels.forEach((wheel, i) => {
                const pressure = sample('pressure' + wheel), temperature = sample('tyre' + wheel);
                const p = style.tintFor('pressure' + wheel, pressure, config, skin);
                const t = style.tintFor('tyre' + wheel, temperature, config, skin);
                if (plan.body) style.wheel(cv, plan.body, i, p, t, anim, skin);
                for (const {m, baseline, font, right, width, x, unitSize, unitWidth} of plan.corners[i]) {
                    const isPressure = m.kind === 'pressure';
                    const number = fmt(isPressure ? pressure : temperature, m.decimals);
                    let size = font;
                    while (textWidth(number, size, num) > width) size--;
                    const tint = isPressure ? p : t;
                    if (plan.centered) {
                        const unitX = x + (textWidth(number, size, num) - unitWidth + 4) / 2;
                        text(cv, number, unitX - 4, baseline, size, tint, num);
                        text(cv, m.unit, unitX, baseline, unitSize, skin.unit);
                    } else text(cv, number, right, baseline, size, tint, num);
                }
            });
        } else if (card.type === 'g') {
            if (partialRings) style.rings(cv, plan.x, plan.y, plan.radius, anim.rings, skin);
            draw.gMeter(cv, data, plan, anim, skin);
        } else if (card.type === 'carplay' && data.carplayState === 'ready' && (!anim || data.keepCarplay) && !data.introActive) {
            const {x, y, w, h} = plan.viewport;
            for (let row = y; row < y + h; row++) {
                const start = (row * cv.w + x) * 4;
                cv.d.fill(0, start, start + w * 4);
            }
        }
    });
    if (!data.valid) text(cv, data.stale ? 'DATA STALE' : 'NO DATA', cv.w - (mode === 'sport' ? 22 : 48), cv.h - 4,
        14, skin.id === 'stock' ? '#ff4d45' : skin.hot, {align: 'right', spacing: 1});
}
let backdrop;
function renderBackdrop(cv, config) {
    const theme = themeFor(config);
    if (isOem(theme)) return false;
    const {id, family} = theme;
    if (family === 'calibrate') return calibrate.renderBackdrop(cv);
    if (!backdrop) {
        const stem = family === 'mecha' ? family : id.replace('_', '-');
        backdrop = zlib.inflateSync(fs.readFileSync(path.join(__dirname, 'assets/themes', stem + '-backdrop.rgba.z')));
        if (unitPalettes[id]) mecha.tintLayer(backdrop, unitPalettes[id]);
    }
    cv.d.set(backdrop);
    return true;
}
function release() {
    backdrop = null;
    cache = {};
    for (const renderer of [calibrate, aero, frame, mecha, cyber, roadSkins.touge, roadSkins.bayshore]) renderer.release();
}
module.exports = { release, renderBackdrop, render, carplayViewport };
