'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');

function stem(theme, mode) {
    return path.join(__dirname, 'assets/themes', theme.replace('_', '-') + '-' + mode);
}
function pixels(file) {
    return zlib.inflateSync(fs.readFileSync(file + '.rgba.z'));
}
function hero(theme, mode) {
    const size = require('./assets/themes/hero-sizes.json')[theme][mode];
    return {w:size.w, h:size.h, d:pixels(stem(theme, mode) + '-car')};
}
function factoryKey(layout) {
    return JSON.stringify([layout.primary, layout.columns]);
}
// The offline baker uses the very same clean background and movable-card painter.
function paint(display, theme, mode, layout, compose) {
    const source = stem(theme.split('_')[0] === 'mecha' ? 'mecha' : theme, mode) + '-bg';
    display.d.set(pixels(source));
    return compose(display, mode, layout, require(source + '.json'), theme);
}
function build(cv, theme, mode, layout, compose) {
    const file = stem(theme, mode) + '-bg';
    const factory = require(file + '.json').factory;
    const display = new cv.constructor(cv.w, cv.h);
    if (factory.key === factoryKey(layout))
        return Object.assign({base:pixels(file + '.factory'), display}, factory.scene);
    const scene = paint(display, theme, mode, layout, compose);
    return Object.assign({base:display.d.slice(), display}, scene);
}
module.exports = {hero, paint, build, factoryKey};
