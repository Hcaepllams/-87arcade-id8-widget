'use strict';
const {text, textWidth} = require('./font-draw');

const LABEL = 'cyber-label';
const GHOST = '#0d2230';
const SLANT = Math.tan(Math.PI / 18);
const digits = {
    '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg',
    '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg'
};

const bevel = (x, y, w, h, cut, vertical) => vertical
    ? [[x, y + cut], [x + w / 2, y], [x + w, y + cut],
        [x + w, y + h - cut], [x + w / 2, y + h], [x, y + h - cut]]
    : [[x, y + h / 2], [x + cut, y], [x + w - cut, y],
        [x + w, y + h / 2], [x + w - cut, y + h], [x + cut, y + h]];
const segments = {
    a: bevel(6, 0, 38, 8, 5), b: bevel(39, 6, 9, 34, 5, true),
    c: bevel(39, 41, 9, 33, 5, true), d: bevel(6, 72, 38, 8, 5),
    e: bevel(2, 41, 9, 33, 5, true), f: bevel(2, 6, 9, 34, 5, true),
    g: bevel(6, 36, 38, 8, 5)
};
const dots = {'.': [bevel(3, 71, 11, 9, 3)], ':': [bevel(3, 24, 11, 9, 3), bevel(3, 49, 11, 9, 3)]};
const signs = {'-': [segments.g], '+': [segments.g, bevel(20, 24, 9, 32, 4, true)]};
const advance = ch => ch === '.' || ch === ':' ? 17 : 54;

function width(value, size) {
    return (Array.from(value).reduce((sum, ch) => sum + advance(ch), 0) / 80 + SLANT) * size;
}

function number(cv, value, x, baseline, size, tint, opts = {}) {
    const {align = 'right', limit = Infinity, places = 0} = opts;
    const padding = ' '.repeat(Math.max(0, places - value.replace(/\./g, '').length));
    const display = padding + value;
    size = Math.min(size, size * limit / width(display, size));
    const w = width(display, size), k = size / 80;
    if (typeof cv._onText === 'function') cv._onText(value, x, baseline, size, tint, {font: 'cyber-vfd', align});
    let pen = x - (align === 'right' ? w : align === 'center' ? w / 2 : 0);
    for (const ch of display) {
        const g = ch === 'g', sy = g ? 0.66 : 1;
        const draw = (points, color, lit) => {
            const face = points.map(([u, v]) => {
                const y = g ? 27 + v * sy : v;
                return [pen + u * k + (80 - y) * k * SLANT, baseline - (80 - y) * k];
            });
            if (lit && size >= 24) {
                cv.polyline(face.concat([face[0]]), 2, tint + '32');
            }
            cv.convex(face, color);
            if (lit && size >= 21) cv.line(...face[1], ...face[2], 0.75, '#f1ffffa8');
        };
        if (digits[ch] || ch === ' ') {
            for (const key of digits['8']) draw(segments[key], GHOST, false);
        }
        if (digits[ch] || g) {
            for (const key of digits[ch] || digits['9']) draw(segments[key], tint, true);
        } else if (ch !== ' ') {
            for (const points of dots[ch] || signs[ch]) draw(points, tint, true);
        }
        pen += advance(ch) * k;
    }
}

function label(cv, value, x, baseline, size, color, align = 'left', limit = Infinity) {
    const s = value.toUpperCase();
    size = Math.min(size, size * limit / textWidth(s, size, {font: LABEL}));
    text(cv, s, x, baseline, size, color, {font: LABEL, align});
}

const labelWidth = (value, size) => textWidth(value.toUpperCase(), size, {font: LABEL});

module.exports = {number, label, labelWidth};
