"use strict";
const assert = require('assert');
const { Canvas } = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const { render } = require('./render');
const { carplayViewport } = require('./widget');
const { text, textWidth } = require('./font-draw');
const { defaults, geometry, capacity, dataCard, tyreCard, catalog, validate } = require('./settings');
const { layouts, initial, sample } = require(require('path').join(process.env.SIMULATOR_DIR, 'profiles.js'));
const { GHistory } = require('./g-history');
const { skinFor, tintFor } = require('./cluster-draw');
const labelAtlas = require('./assets/fonts/arcade-label.json');
for (const face of labelAtlas.sizes) for (const ch of 'CARPLAYWAITING') assert(face.glyphs[ch.charCodeAt(0)]);
let frames = 0;
for (const theme of ['stock', 'stock_gold']) for (const mode of ['road', 'sport']) for (const count of [1, 2, 3]) {
    for (const primary of [null, ...Array.from({length: count}, (_, i) => i)]) {
        for (const type of ['data', 'tyres', 'g', 'carplay']) {
            const config = defaults(), layout = config.modes[mode];
            config.theme = theme;
            layout.columns = Array.from({length: count}, (_, i) => type === 'tyres' ? tyreCard() :
                type === 'g' || (type === 'carplay' && i === (primary === null ? count - 1 : primary)) ? {type} : dataCard(['oil', 'coolant', 'boost']));
            layout.primary = primary;
            const {cv, ops, staticText} = trace(mode);
            cv._onText = (s, x, y, size, color, opts) => {
                assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(size));
                assert(y + layouts[mode].y >= 270 && y < cv.h, 'text remains below navigation and above bottom edge');
                const width = textWidth(s, size, opts);
                const left = opts && opts.align === 'right' ? x - width : opts && opts.align === 'center' ? x - width / 2 : x;
                assert(left >= 0 && left + width <= cv.w, 'complete text remains in the widget');
            };
            const data = sample(Object.assign({}, initial, {mode, demo: false}), 0);
            render(cv, data, config);
            assert(cv.d.some(Boolean));
            assert(!cv.d.subarray(0, (mode === 'sport' ? 72 : 94) * cv.w * 4).some(Boolean));
            const rects = geometry(mode, layout);
            rects.forEach((r, i) => { assert(r.x >= 0 && r.x + r.w <= cv.w); assert(capacity(mode, layout, i) >= 3); });
            if (theme === 'stock_gold' && type !== 'tyres') {
                const r = rects[Math.floor(count / 2)], marks = ops.filter(([op]) => op === 'mark');
                assert.equal(marks.length, 1);
                assert.equal(marks[0][2] + marks[0][1].w / 2, r.x + r.w / 2);
                assert.equal(marks[0][3], r.y + r.h - 80);
                assert.equal(marks[0][3] + marks[0][1].h, r.y + r.h - 2);
                const pixels = marks[0][1].d;
                assert(pixels.some((v, i) => i % 4 === 3 && v && pixels[i - 2] > pixels[i - 1]));
                assert(!pixels.some((v, i) => i % 4 === 3 && v && pixels[i - 2] < pixels[i - 1]));
            } else if (theme === 'stock_gold') {
                const marks = ops.filter(([op]) => op === 'mark');
                assert.equal(marks.length, rects.length);
                for (const [i, r] of rects.entries()) {
                    const [, mark, x, y] = marks[i];
                    assert(x >= r.x && x + mark.w <= r.x + r.w);
                    assert.equal(y + mark.h / 2, r.y + r.h / 2);
                    const panels = ops.filter(([op, px, , w]) => (op === 'ramp' || op === 'panel') &&
                        px > r.x && px + w < r.x + r.w);
                    assert.deepStrictEqual(panels.map(([op, , py]) => [op, py]), [['ramp', r.y + 1]]);
                }
            }
            const window = carplayViewport(mode, config);
            if (type === 'carplay') {
                const {x, y, w, h} = window, offset = (x, y) => (y * cv.w + x) * 4;
                const i = layout.columns.findIndex(card => card.type === 'carplay'), r = rects[i];
                const footer = theme === 'stock_gold' && i === Math.floor(count / 2) ? 82 : 0;
                assert.equal(x, r.x + 6);
                assert.equal(y, r.y + 8);
                assert(w % 4 === 0 && r.w - w >= 12 && r.w - w <= 15);
                assert(h % 4 === 0 && r.h - h - footer >= 14 && r.h - h - footer <= 17);
                const carplayLabels = staticText.filter(([s]) => s === 'CARPLAY' || s === 'WAITING');
                assert.deepStrictEqual(carplayLabels.map(([s]) => s), ['CARPLAY', 'WAITING']);
                for (const [, labelX, labelY, , , opts] of carplayLabels) {
                    assert.equal(labelX, x + w / 2);
                    assert.equal(opts.align, 'center');
                    assert(Math.abs(labelY - y - h / 2) <= 60);
                }
                const placeholder = cv.d.slice();
                const ready = Object.assign({}, data, {carplayState: 'ready'});
                render(cv, ready, config);
                for (let row = y; row < y + h; row++) {
                    assert(!cv.d.subarray(offset(x, row), offset(x + w, row)).some(Boolean), 'all viewport RGBA bytes are zero');
                    for (let col = x; col < x + w; col++) assert.equal(placeholder[offset(col, row) + 3], 255);
                }
                assert(cv.d[offset(x + w / 2, r.y + 1) + 3] > 0, 'the top accent stays visible');
                assert(cv.d[offset(x - 1, y + h / 2) + 3] > 0, 'the side rim stays visible');
                for (const intro of [{intro: 0.5}, {introActive: true}]) {
                    render(cv, Object.assign({}, ready, intro), config);
                    assert.equal(cv.d[offset(x, y) + 3], 255, 'intro keeps an opaque viewport');
                }
                render(cv, Object.assign({}, data, {carplayState: 'waiting'}), config);
                assert.deepStrictEqual(cv.d, placeholder);
            } else assert.strictEqual(window, null);
            for (const hidden of [Object.assign({}, data, {valid: false}), Object.assign({}, data, {oil: null})]) render(cv, hidden, config);
            frames++;
        }
    }
}
console.log('PASS: ' + frames + ' configured layouts, all card types, navigation clearance and missing values');

const groups = [
    ['oil', 'coolant', 'gearbox', 'iat', 'outside', 'pressureFL', 'tyreFL'],
    ['oilPressure', 'fuelRail', 'boost', 'rpm', 'speed', 'power', 'torque'],
    ['pedal', 'steer', 'battery', 'tank', 'range', 'pressureRR', 'tyreRR']
];
function fullConfig(mode, count) {
    const config = defaults(), layout = config.modes[mode];
    layout.primary = null;
    layout.columns = groups.map(dataCard);
    if (count === 20) layout.columns[2].metrics.pop();
    return validate(config);
}
function trace(mode) {
    const ops = [], staticText = [], liveText = [];
    class ObservedCanvas extends Canvas {
        constructor(w, h) {
            super(w, h);
            this._onText = (...args) => staticText.push(args);
        }
        card(...args) { ops.push(['card', ...args]); super.card(...args); }
        quad(...args) { ops.push(['quad', ...args]); super.quad(...args); }
        arc(...args) { ops.push(['arc', ...args]); super.arc(...args); }
        line(...args) { ops.push(['line', ...args]); super.line(...args); }
        roundRect(...args) { ops.push(['panel', ...args]); super.roundRect(...args); }
        strokeRoundRect(...args) { ops.push(['stroke', ...args]); super.strokeRoundRect(...args); }
        rampRect(...args) { ops.push(['ramp', ...args]); super.rampRect(...args); }
        fillRect(...args) { ops.push(['fill', ...args]); super.fillRect(...args); }
        blit(...args) { ops.push(['mark', ...args]); super.blit(...args); }
    }
    const cv = new ObservedCanvas(layouts[mode].w, layouts[mode].h);
    cv._onText = (...args) => liveText.push(args);
    return {cv, ops, staticText, liveText};
}
function bounds([s, x, y, size, tint, opts]) {
    const w = textWidth(s, size, opts);
    const left = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
    return {left, right: left + w, top: y - size, bottom: y + size * 0.25};
}
for (const mode of ['road', 'sport']) {
    for (const count of [20, 21]) {
        const config = fullConfig(mode, count), layout = config.modes[mode];
        const {cv, ops, staticText, liveText} = trace(mode);
        const data = sample(Object.assign({}, initial, {mode, demo:false, boost:-0.5, rpm:7500, speed:300, steer:-540, torque:-100}), 0);
        render(cv, data, config);
        assert.equal(liveText.length, count);
        assert.equal(staticText.length, count * 2);
        assert.equal(ops.filter(([kind]) => kind === 'card').length, 3);
        assert.equal(ops.filter(op => op[0] === 'fill' && op[5] === '#ffffff14').length, count - 3, 'one divider between compact rows');
        assert.equal(ops.filter(op => op[0] === 'panel' && op[6] === '#151922').length, count, 'compact rows each have a cached track');
        assert(!ops.some(([kind]) => kind === 'mark'), 'wordmark leaves the full middle card clear');
        const rects = geometry(mode, layout);
        let i = 0;
        rects.forEach((r, c) => {
            let end = r.y;
            for (const key of layout.columns[c].metrics) {
                const m = catalog.find(metric => metric.key === key);
                assert.equal(staticText[i * 2][0], m.label);
                assert.equal(liveText[i][0], data[key].toFixed(m.decimals));
                const [label, value, unit] = [staticText[i * 2], liveText[i], staticText[i * 2 + 1]].map(bounds);
                assert(label.left > r.x && label.right < value.left && value.right < unit.left && unit.right < r.x + r.w,
                    mode + ' separates label, number and unit for ' + key);
                const top = Math.min(label.top, value.top, unit.top);
                assert(top >= end, mode + ' keeps readings in separate rows');
                end = Math.max(label.bottom, value.bottom, unit.bottom);
                assert(end < r.y + r.h);
                i++;
            }
        });
    }
}
{
    const mode = 'sport', config = defaults(), layout = config.modes[mode];
    const keys = catalog.slice(0, 12).map(m => m.key);
    layout.primary = null;
    layout.columns = [dataCard(keys)];
    const data = sample(Object.assign({}, initial, {mode, demo:false, rpm:7500, boost:-0.5}), 0);
    const wide = trace(mode);
    render(wide.cv, data, validate(config));
    assert.equal(wide.liveText.length, 12);
    assert.equal(new Set(wide.staticText.filter((_, i) => i % 2 === 0).map(args => args[1])).size, 2);
    layout.columns = [layout.columns[0], dataCard([]), {type:'g'}];
    layout.primary = 2;
    const narrow = trace(mode), narrowed = validate(config);
    assert.deepStrictEqual(narrowed.modes.sport.columns[0].metrics, keys);
    render(narrow.cv, data, narrowed);
    assert(narrow.staticText.some(([s, , , , tint]) => s === '+5' && tint === '#9bd7f4'));
    assert(!narrow.staticText.some(([s]) => s === 'RPM'));
    const empty = narrow.staticText.find(([s]) => s === 'NO METRICS');
    const rect = geometry(mode, layout)[1];
    assert.equal(empty[1], rect.x + rect.w / 2);
    assert.equal(empty[5].align, 'center');
    assert.equal(narrow.ops.filter(([kind]) => kind === 'mark').length, 1, 'the empty middle card has room for the mark');
    layout.columns = [dataCard(['boost', 'rpm', 'oilPressure', 'fuelRail', 'pressureFL', 'tyreRR', 'outside']), dataCard([]), {type:'g'}];
    const extremes = trace(mode);
    render(extremes.cv, data, validate(config));
    for (const [i, expected] of ['-0.50','7500'].entries()) {
        const value = extremes.liveText[i];
        assert.equal(value[0], expected);
        assert(bounds(extremes.staticText[i * 2]).right < bounds(value).left);
        assert(bounds(value).right < bounds(extremes.staticText[i * 2 + 1]).left);
    }
    assert.equal(extremes.liveText[0][3], 38, 'the wider SPORT card fits the full-size boost reading');
    narrowed.modes.sport.columns = [narrowed.modes.sport.columns[0]];
    narrowed.modes.sport.primary = null;
    const restored = trace(mode);
    render(restored.cv, data, validate(narrowed));
    assert.deepStrictEqual(restored.staticText, wide.staticText, 'widening again restores all original readings and clears the badge');
}
for (const mode of ['road', 'sport']) {
    const config = defaults(), layout = config.modes[mode], chart = trace(mode);
    layout.columns = [tyreCard(), {type:'g'}, dataCard(['boost'])];
    layout.primary = 1;
    const data = Object.assign({}, initial, {mode, valid:true, gLat:0, gLong:1.4,
        gEnvelope:[{lat:0,long:1.4}, {lat:1.4,long:0}, {lat:0,long:-1.4}]});
    render(chart.cv, data, validate(config));
    const circle = chart.ops.find(op => op[0] === 'arc' && op[7] === '#7a869c');
    const [, cx, cy, inner, outer] = circle;
    const radius = (inner + outer) / 2;
    const total = chart.liveText.find(([s, x, , size]) => s === '1.40g' && x === cx && size >= 36);
    const r = geometry(mode, layout)[1], directions = chart.liveText.filter(([s, , , size]) => s.endsWith('g') && size === 14);
    assert.equal(directions.length, 4);
    for (const reading of directions.concat([total])) {
        const box = bounds(reading);
        assert(box.left > r.x && box.right < r.x + r.w && box.top > r.y && box.bottom < r.y + r.h);
    }
    assert(bounds(directions[0]).bottom < cy - radius);
    assert(bounds(directions[1]).top > cy + radius);
    if (mode === 'sport') {
        assert.deepStrictEqual(geometry(mode, layout).map(({x, w}) => [layouts.sport.x + x, w]),
            [[744, 221], [975, 310], [1295, 223]]);
        assert(Math.abs(radius - 96.91) < 0.01);
        const left = bounds(directions[2]), right = bounds(directions[3]);
        assert(directions[2][0] === '0.00g' && directions[3][0] === '0.00g');
        assert(left.left - r.x >= 9 - 1e-6 && r.x + r.w - right.right >= 9 - 1e-6);
        assert(cx - radius - left.right >= 15.99 && right.left - cx - radius >= 15.99);
        const zero = trace(mode);
        render(zero.cv, Object.assign({}, data, {gLong:0, gLat:0}), validate(config));
        assert(zero.liveText.some(([s, x, , size, , opts]) => s === '0.00g' && x === cx && size === 38 && opts.align === 'center'));
    }
    assert(bounds(total).top > bounds(directions[1]).bottom && bounds(total).top > cy + radius + 15,
        'total G clears the outer ring, envelope, point halo and bottom direction');
    assert.equal(chart.ops.filter(op => op[0] === 'line' && op[6] === '#aab6ca').length, 4, 'four cardinal notches');
    assert.equal(chart.ops.filter(op => op[0] === 'panel' && op[6] === '#c8d3e3').length, 4, 'four normal tyre capsules');
    assert.equal(chart.ops.filter(op => op[0] === 'quad').length, mode === 'sport' ? 3 : 0);
    assert.equal(chart.ops.filter(([kind]) => kind === 'mark').length, 1);
    if (mode === 'road') {
        const tick = chart.ops.find(op => op[0] === 'fill' && op[5] === '#8da9c2');
        const bar = chart.ops.find(op => op[0] === 'panel' && op[6] === '#151922');
        assert.equal(tick[1], Math.round(bar[1] + bar[3] * (0.8 / 3.8)), 'boost scale marks 0 bar');
    }
    for (const stale of [false, true]) {
        render(chart.cv, Object.assign({}, data, {valid:false,stale}), validate(config));
        const alert = chart.liveText[chart.liveText.length - 1];
        assert.equal(alert[0], stale ? 'DATA STALE' : 'NO DATA');
        assert(bounds(alert).top >= r.y + r.h && bounds(alert).bottom < chart.cv.h);
    }
}
console.log('PASS: 20/21 compact readings, two subcolumns, value fitting, overflow badge, empty card, wheel capsules, boost tick, G-chart separation and alerts');

for (const mode of ['road', 'sport']) {
    const config = defaults(), different = defaults();
    different.thresholds.battery = {low:50, high:100};
    const warm = trace(mode), data = sample(Object.assign({}, initial, {mode}), 5);
    render(warm.cv, data, config);
    const first = Buffer.from(warm.cv.d), ops = warm.ops.length, labels = warm.staticText.length;
    render(warm.cv, data, config);
    assert.equal(warm.staticText.length, labels, 'unchanged config reuses cached labels');
    assert(!warm.ops.slice(ops).some(op => op[0] === 'mark' || op[0] === 'line' || op[0] === 'card'),
        'no panels, wordmark or guides repaint on a cache hit');
    assert(first.equals(Buffer.from(warm.cv.d)));
    render(warm.cv, data, different);
    assert.equal(warm.staticText.length, labels * 2, 'changed config invalidates the scene');
    assert(first.equals(Buffer.from(warm.cv.d)), 'an unrelated setting leaves pixels identical');

    const cv = new Canvas(warm.cv.w, warm.cv.h);
    function measure(rebuild) {
        const start = process.hrtime();
        for (let i = 0; i < 40; i++) render(cv, data, rebuild && i % 2 === 0 ? different : config);
        const [s, ns] = process.hrtime(start);
        return (s * 1000 + ns / 1e6) / 40;
    }
    measure(true); measure(false);
    const uncached = measure(true), cached = measure(false);
    console.log(mode.toUpperCase() + ' 40-frame mean: rebuild ' + uncached.toFixed(3) + ' ms/frame, cached ' + cached.toFixed(3) +
        ' ms/frame (' + (uncached / cached).toFixed(2) + 'x)');
}

// Native atlas blits must match the kit's sampling at subpixel glyph origins.
{
    const reference = new Canvas(200, 80), fast = new Canvas(200, 80);
    for (const offset of [0, 0.25, 0.5, 0.75]) {
        reference.clear(); fast.clear();
        const args = ['-2.40g', 177 + offset, 66 + offset, 56, '#56b8ff9a', {font:'num', align:'right'}];
        text({_blit:reference._blit.bind(reference)}, ...args);
        text(fast, ...args);
        assert(Buffer.from(reference.d).equals(Buffer.from(fast.d)));
    }
}
{
    const config = defaults(), mode = 'sport', display = trace(mode);
    config.thresholds.tyrePressure = {low:2.1, high:2.9};
    config.thresholds.tyreTemp = {low:20, high:85};
    const data = Object.assign({}, initial, {mode, valid:true, tyreFR:18, pressureRL:1.9, tyreRR:90});
    render(display.cv, data, config);
    const capsules = display.ops.filter(op => op[0] === 'panel' && op[3] < 6);
    assert.deepStrictEqual(capsules.map(op => op[6]), ['#c8d3e3', '#56b8ff', '#f0b05c', '#ff423d']);
    render(display.cv, Object.assign({}, data, {intro:0.24}), config);
    const glow = display.ops.filter(op => op[0] === 'panel' && op[3] < 6).slice(-4).map(op => parseInt(op[6].slice(7) || 'ff', 16));
    assert(glow[0] > glow[1] && glow[1] > glow[2] && glow[2] > glow[3], 'front axle lights before rear');
}
for (const mode of ['road', 'sport']) {
    const config = defaults(), display = trace(mode);
    const layout = config.modes[mode];
    layout.primary = 1;
    layout.columns = [tyreCard(), {type:'g'}, dataCard(['boost'])];
    const data = Object.assign({}, initial, {mode, valid:true, boost:0.55});
    render(display.cv, data, config);
    const track = display.ops.find(op => op[0] === 'panel' && op[6] === '#151922');
    const readings = display.liveText.filter(([, , , , , opts]) => opts.font === 'num');
    const tick = () => display.ops.filter(op => op[0] === 'fill' && op[3] === 2 && op[4] === 9).pop();
    for (const time of [0, 0.24, 0.48, 0.99]) {
        display.ops.length = 0;
        display.liveText.length = 0;
        render(display.cv, Object.assign({}, data, {intro:time}), config);
        assert.deepStrictEqual(display.liveText.filter(([, , , , , opts]) => opts.font === 'num'), readings);
        if (time === 0) assert(!tick(), 'the opening track has no moving tip');
        if (time === 0.48) assert.equal(tick()[1], track[1] + track[3] - 2, 'the bar reaches full scale');
        const arcs = display.ops.filter(op => op[0] === 'arc' && ['#323b4c', '#7a869c'].includes(op[7]));
        assert.equal(arcs.length, time === 0.24 ? 2 : 0);
        assert(arcs.every(op => op[5] === 0 && op[6] > 0 && op[6] < 360));
    }
    for (const count of [1, 3]) {
        delete config.thresholds.tyreTemp;
        delete config.thresholds.tyrePressure;
        layout.columns = Array.from({length:count}, () => tyreCard());
        layout.primary = count === 3 ? 1 : null;
        const tyre = trace(mode);
        render(tyre.cv, Object.assign({}, data, {tyreFL:-40, tyreFR:150}), config);
        const capsules = tyre.ops.filter(op => op[0] === 'panel' && op[6] === '#c8d3e3');
        for (let i = 0; i < count; i++) {
            const front = capsules[i * 4], rear = capsules[i * 4 + 3];
            const scale = front[3] / 5, centerY = front[2] + 26 * scale;
            for (const reading of tyre.liveText.slice(i * 8, (i + 1) * 8)) {
                text({_blit(atlas, sx, sy, w, h, x, y, k) {
                    assert(x + w * k < front[1] || x > rear[1] + rear[3] ||
                        y + h * k < centerY - 38 * scale || y > centerY + 38 * scale,
                    mode + ' tyre glyph clears the chassis: ' + reading[0]);
                }}, ...reading);
            }
        }
    }
}

for (const mode of ['road', 'sport']) {
    const config = defaults(), sport = mode === 'sport', cv = new Canvas(layouts[mode].w, layouts[mode].h);
    const data = sample(Object.assign({}, initial, {mode}), 3), steps = 14;
    render(cv, data, config);
    const steady = Buffer.from(cv.d);
    let previous, renderMs = 0;
    for (let i = 0; i <= steps; i++) {
        const start = process.hrtime();
        render(cv, Object.assign({}, data, {intro:i / steps}), config);
        const elapsed = process.hrtime(start);
        renderMs += elapsed[0] * 1000 + elapsed[1] / 1e6;
        const frame = Buffer.from(cv.d);
        if ([2, 5, 9, 13].includes(i)) assert(!frame.equals(previous), mode + ' advances between phases');
        if (i === steps) assert(frame.equals(steady), 'completion matches the steady-state frame');
        for (const r of geometry(mode, config.modes[mode])) {
            const offset = ((r.y + 20) * cv.w + r.x + 6) * 4;
            assert(frame.slice(offset, offset + 4).equals(steady.slice(offset, offset + 4)), 'stable obsidian background');
        }
        previous = frame;
    }
    console.log(mode.toUpperCase() + ' intro mean (' + (steps + 1) + ' frames including lock-in): ' +
        (renderMs / (steps + 1)).toFixed(3) + ' ms/frame');
    render(cv, Object.assign({}, data, {intro:1.2}), config);
    assert(steady.equals(Buffer.from(cv.d)));
}
console.log('PASS: ROAD and SPORT sweep phases advance and converge byte-for-byte');

for (const mode of ['road', 'sport']) {
    const config = Object.assign(defaults(), {theme:'stock_gold'});
    const {cv, ops, staticText, liveText} = trace(mode);
    const data = Object.assign({}, initial, {mode, valid:true, oil:45, coolant:90, iat:58, oilPressure:0.9,
        tyreFL:12, pressureFR:1.8, tyreRL:102});
    render(cv, data, config);
    const skin = skinFor(config), sport = mode === 'sport';
    assert.strictEqual(skin.cold, '#dce3eb');
    assert(ops.some(op => op[0] === 'card' && op[5] === 10 &&
        JSON.stringify(op[6]) === JSON.stringify([[0, '#0d0c09dc'], [1, '#050504e8']])));
    assert(ops.some(op => op[0] === 'ramp' && op[6][1] === (sport ? '#ff2430' : '#e5b34c')));
    const normalBar = ops.find(op => op[0] === 'ramp' && op[6].join() === '#b88424,#ffd27d');
    assert(normalBar, 'normal bar is champagne gold');
    if (sport) assert.equal(normalBar[4], 3);
    for (const tint of ['#8fa1b5', '#ff841a', '#ff2b36']) {
        const bar = ops.find(op => op[0] === 'panel' && op[5] === 2 && op[6] === tint);
        assert(bar, 'solid status bar uses ' + tint);
        if (sport) assert.equal(bar[4], 3);
        assert(ops.some(op => op[0] === 'fill' && op[2] === bar[2] - 2 &&
            op[3] === 2 && op[4] === bar[4] + 4 && op[5] === tint), 'matching bar tip');
    }
    assert(liveText.some(([s, , , , tint]) => s === '45' && tint === '#dce3eb'), 'cold number stays bright');
    const boostTrack = ops.filter(op => op[0] === 'panel' && op[6] === '#262016').pop();
    assert(boostTrack, 'warm empty track');
    assert(ops.some(op => op[0] === 'fill' && op[2] === boostTrack[2] - 2 &&
        op[3] === 1 && op[4] === boostTrack[4] + 4 && op[5] === '#8a7a58'), 'warm boost zero tick');
    if (sport) assert.deepStrictEqual(ops.filter(op => op[0] === 'quad').slice(0, 3).map(op => op[2]),
        ['#ffd27d', '#b8862b', '#ff1e2d']);
    const layout = config.modes[mode], index = layout.columns.findIndex(card => card.type === 'tyres');
    const r = geometry(mode, layout)[index], cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const marks = () => ops.filter(op => op[0] === 'mark');
    assert.equal(marks().length, 1);
    const [, mark, x, y] = marks()[0];
    assert.equal(x + mark.w / 2, cx);
    assert.equal(y + mark.h / 2, cy);
    assert(mark.d.some((v, i) => i % 4 === 3 && v > 230 && mark.d[i - 2] >= 242 && mark.d[i - 1] >= 215), 'tube has a warm white core');
    const alphaAt = (x, y) => mark.d[(y * mark.w + x) * 4 + 3];
    assert(Array.from({length: mark.h}, (_, y) => y).some(y => alphaAt(14, y) > 0), 'halo reaches into the padding');
    assert(!mark.d.some((v, i) => {
        const px = i / 4 | 0, x = px % mark.w, y = (px / mark.w) | 0;
        return v && (x === 0 || x === mark.w - 1 || y === 0 || y === mark.h - 1);
    }), 'halo falls to zero on every edge');
    assert.equal(mark.w, Math.min(170, Math.round(r.w * 0.62)) + 36);
    const tyreOps = ops.filter(([, x, , w]) => x >= r.x && x + w <= r.x + r.w);
    assert.deepStrictEqual(tyreOps.filter(([op]) => op === 'stroke').map(op => op.slice(1, 5)), [[r.x, r.y, r.w, r.h]]);
    assert.deepStrictEqual(tyreOps.filter(([op, , y]) => (op === 'panel' || op === 'ramp') &&
        y > cy - 4 && y < cy + 4), [], 'nothing crosses the card midline');
    assert.deepStrictEqual(tyreOps.filter(([op, , y]) => op === 'ramp' && y === r.y + 1).map(op => op[4]), [2]);
    const tyrePanels = () => ops.filter(([op, x, , w]) => (op === 'panel' || op === 'ramp') &&
        x > r.x && x + w < r.x + r.w);
    const readings = () => liveText.filter(([, x]) => x > r.x && x < r.x + r.w);
    function checkCorners(rowsPerWheel) {
        const labels = staticText.filter(([, , , , tint]) => tint === '#9e8a64'), values = readings();
        assert.deepStrictEqual(labels.map(([s]) => s), ['FL', 'FR', 'RL', 'RR']);
        assert.equal(values.length, 8 * rowsPerWheel);
        labels.forEach(([, x, labelY, labelSize], i) => {
            const top = i < 2 ? r.y : y + mark.h, bottom = i < 2 ? y : r.y + r.h;
            const first = i * rowsPerWheel * 2, lastY = values[first + rowsPerWheel * 2 - 1][2];
            const primary = bounds(values[first]);
            const groupX = cx + (i % 2 ? 1 : -1) * r.w / 4;
            assert(Math.abs((primary.left + primary.right) / 2 - x) < 1, 'label centers over the primary number');
            assert(labelY - labelSize >= top + 16 && lastY <= bottom - 16, 'readings clear the logo halo and card edges');
            assert(Math.abs((labelY - labelSize + lastY) / 2 - (top + bottom) / 2) <= 3, 'readings fill each half evenly');
            for (let j = first; j < first + rowsPerWheel * 2; j += 2) {
                const [number, unit] = [values[j], values[j + 1]];
                assert.equal(number[2], unit[2]);
                assert(Math.abs((bounds(number).left + bounds(unit).right) / 2 - groupX) < 1, 'number and unit stay centered as a group');
            }
        });
    }
    checkCorners(2);
    assert.deepStrictEqual(readings().filter((_, i) => i % 2 === 0).map(([, , , , tint]) => tint),
        [skin.text, skin.low, skin.warn, skin.text, skin.text, skin.hot, skin.text, skin.text]);
    assert.deepStrictEqual(tyrePanels().map(([op, , y]) => [op, y]), [['ramp', r.y + 1]]);
    const steady = Buffer.from(cv.d);
    render(cv, Object.assign({}, data, {intro:0.16}), config);
    render(cv, Object.assign({}, data, {intro:0.49}), config);
    assert.equal(tyrePanels().length, 1, 'the sweep adds no tyre status graphics');
    render(cv, Object.assign({}, data, {intro:1}), config);
    assert(steady.equals(Buffer.from(cv.d)));
    assert.equal(marks().length, 1, 'tyre data updates reuse the static wordmark');

    for (const pressure of [true, false]) {
        layout.columns[index] = {type:'tyres', pressure, temperature:!pressure};
        liveText.length = 0;
        staticText.length = 0;
        render(cv, Object.assign({}, data, {valid:false}), config);
        const unit = pressure ? 'bar' : '°C';
        assert.deepStrictEqual(readings().map(([s]) => s), ['--', unit, '--', unit, '--', unit, '--', unit]);
        checkCorners(1);
    }
}
for (const {id} of require('./settings').THEMES) {
    const config = defaults(), mode = 'road', display = trace(mode);
    config.theme = id;
    if (id === 'calibrate') {
        render(display.cv, {mode}, config);
        const steady = Buffer.from(display.cv.d);
        render(display.cv, {mode, intro: .5, ambientMs: 1000}, config);
        assert(steady.equals(Buffer.from(display.cv.d)));
        continue;
    }
    const skin = skinFor(config);
    const explicitColors = {
        stock: ['#ffffff', '#56b8ff', '#f0b05c', '#ff423d'],
        stock_gold: ['#edd087', '#dce3eb', '#ff841a', '#ff2b36'],
        touge: ['#ffffff', '#6cc4ff', '#ffb800', '#ff2436'],
        cyber: ['#d7fbff', '#3b9eff', '#ffc857', '#ff3b5c']
    };
    const expected = explicitColors[id === 'cyber_tunnel' ? 'cyber' : id] || [skin.text, skin.low, skin.warn, skin.hot];
    assert.strictEqual(new Set(expected).size, 4);
    const values = {coolant:91, oil:45, oilPressure:0.9, iat:58};
    config.modes.road.columns = [dataCard(Object.keys(values))];
    render(display.cv, Object.assign({mode, valid:true}, values), config);
    const normal = id === 'mecha' ? require('./assets/themes/mecha-road-bg.json').palette.ink : expected[0];
    Object.keys(values).forEach((key, i) => {
        const formatted = values[key].toFixed(key === 'oilPressure' ? 1 : 0);
        assert.strictEqual(tintFor(key, values[key], config, skin), expected[i], id + ' ' + key + ' tint');
        if (id === 'aerogp' && i > 0) {
            assert(display.ops.some(op => op[0] === 'fill' && op[3] === 2 && op[5] === expected[i]), key + ' alert');
        } else {
            const ink = id === 'aerogp' ? '#F1F6FF' : i === 0 ? normal : expected[i];
            assert(display.liveText.some(([s, , , , tint]) => s === formatted && tint === ink), id + ' ' + key + ' pixels');
        }
    });
    config.modes.road.columns = [tyreCard(), {type:'g'}, dataCard(['oil', 'rpm', 'boost', 'speed', 'gearbox'])];
    const missing = {mode, valid: false};
    for (const intro of [0, .24, .48, .75, .99]) {
        display.liveText.length = 0;
        render(display.cv, Object.assign({intro}, missing), config);
        const readings = display.liveText.map(([s]) => s);
        assert.equal(readings.filter(s => s === (id === 'touge' ? '--G' : '--g')).length, 5);
        assert.equal(readings.filter(s => s === '--').length, 13);
    }
}
console.log('PASS: all registered themes keep missing metric, G and tyre readings fixed throughout the sweep');

for (const mode of ['road', 'sport']) {
    const config = defaults(), layout = config.modes[mode], sport = mode === 'sport';
    config.theme = 'cyber';
    const {cv, liveText} = trace(mode);
    const {width, height} = require('./assets/themes/cyber-' + mode + '-bg.json');
    const background = require('zlib').inflateSync(require('fs').readFileSync(
        require('path').join(__dirname, 'assets/themes/cyber-' + mode + '-bg.rgba.z')));
    assert.deepStrictEqual([width, height, background.length], [cv.w, cv.h, cv.w * cv.h * 4]);
    const data = sample(Object.assign({}, initial, {mode, demo: false}), 0);
    const metrics = ['oil', 'boost', 'oilPressure'];
    if (sport) metrics.push('coolant', 'gearbox', 'iat', 'fuelRail');
    layout.columns = [tyreCard(), {type:'g'}, dataCard(metrics)];
    layout.primary = 1;
    render(cv, data, config);
    // Check the approved sprite against the actual composited pixels, including dark glass.
    const {w:bodyW,h:bodyH,d:body} = require('./hero-scene').hero('cyber',mode);
    const [tyres, , bank] = require('./cyber-render').compose(new Canvas(cv.w,cv.h),mode,layout,{},'cyber').plans;
    const {scan} = tyres;
    assert.strictEqual(bodyH, sport ? 246 : 322);
    for (let y=0; y<bodyH; y++) for (let x=0; x<bodyW; x++) {
        const src=(y*bodyW+x)*4;
        if (body[src+3]!==255) continue;
        const dest=((scan.y-Math.floor(bodyH/2)+y)*cv.w+scan.x-Math.floor(bodyW/2)+x)*4;
        assert(cv.d[dest]===body[src] && cv.d[dest+1]===body[src+1] && cv.d[dest+2]===body[src+2]);
    }
    const steady = cv.d.slice(), readings = liveText.slice();
    const header = pixels => Buffer.from(pixels.subarray(0, (sport ? 40 : 48) * cv.w * 4));
    assert(!readings.some(([s]) => s === '2850') && readings.some(([s]) => s === '0.26g'));
    for (const intro of [0, .24, .48, .75, .99]) {
        liveText.length = 0;
        render(cv, Object.assign({intro}, data), config);
        assert.deepStrictEqual(liveText, readings, 'Cyber VFD readings follow live data only');
        assert(header(cv.d).equals(header(steady)), 'the whole header stays static');
        if (intro === .48) {
            assert.strictEqual(bank.readings.length, metrics.length);
            for (const {level} of bank.readings) {
                assert.strictEqual(level.length, 16);
                for (const {points} of level) {
                    const x = Math.floor(points.reduce((sum, p) => sum + p[0], 0) / 4);
                    const y = Math.floor((points[0][1] + points[1][1]) / 2);
                    const off = (y * cv.w + x) * 4;
                    assert(Math.max(cv.d[off], cv.d[off + 1], cv.d[off + 2]) > 200);
                }
            }
        }
    }
    render(cv, Object.assign({}, data, {rpm: 3050}), config);
    assert(Buffer.from(cv.d).equals(Buffer.from(steady)), 'RPM alone does not alter the cockpit');
    const cutX = 1534, cutY = 730;
    if (sport) for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
        if (cv.d[(y * cv.w + x) * 4 + 3]) assert(x + layouts.sport.x < cutX && y + layouts.sport.y < cutY);
    }
    for (const columns of [
        [{type:'carplay'}],
        [tyreCard(), {type:'carplay'}],
        [{type:'g'}, {type:'carplay'}, dataCard(['oil'])],
        [dataCard(catalog.slice(0, 14).map(m => m.key))]
    ]) {
        layout.columns = columns;
        const view = carplayViewport(mode, config);
        render(cv, Object.assign({}, data, {intro: .48, keepCarplay: true, carplayState:'ready'}), config);
        if (!view) continue;
        assert(view.w % 4 === 0 && view.h % 4 === 0);
        for (let y = view.y; y < view.y + view.h; y++) {
            assert(!cv.d.subarray((y * cv.w + view.x) * 4, (y * cv.w + view.x + view.w) * 4).some(Boolean));
        }
    }
}
console.log('PASS: Cyber static header, steady digits, full peak telemetry bars, compact placement and transparent CarPlay across one to three columns');

if (process.argv.includes('--review')) {
    const fs = require('fs'), path = require('path');
    const out = path.resolve(__dirname, '../../.impeccable/review');
    if (!fs.existsSync(out)) fs.mkdirSync(out);
    for (const [name, config, intro] of [
        ['road', defaults()], ['sport', defaults()], ['road-20metrics', fullConfig('road', 20)],
        ['sport-intro-30', defaults(), 0.30], ['sport-intro-65', defaults(), 0.65], ['road-intro-40', defaults(), 0.40]
    ]) {
        const mode = name.split('-')[0], cv = new Canvas(layouts[mode].w, layouts[mode].h);
        let t = 0, data;
        const history = new GHistory(() => t);
        for (; t <= 10500; t += 100) {
            data = sample(Object.assign({}, initial, {mode}), t / 1000);
            Object.assign(data, history.sample(data.gLat, data.gLong, data.valid));
        }
        render(cv, Object.assign({}, data, {intro}), validate(config));
        fs.writeFileSync(path.join(out, 'cluster-oem-' + name + '.png'), cv.png());
    }
    console.log('Wrote 6 Canvas PNGs to .impeccable/review');
}
