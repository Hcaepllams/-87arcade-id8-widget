'use strict';
// Bake default layouts with the same compositors used for movable cards.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const {Canvas} = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const {defaults} = require('../settings');

const heroScene = require('../hero-scene');
const groups = {mecha:['mecha','mecha_02','mecha_00'], frame:['frame_78','frame_zero','frame_uni']};
const families = process.argv[2] ? (groups[process.argv[2]] || [process.argv[2]]) :
    ['cyber','cyber_tunnel'].concat(groups.mecha, groups.frame, ['aerogp','touge','bayshore']);
for (const family of families) for (const mode of ['road', 'sport']) {
    const style = family.split('_')[0];
    if (['cyber','mecha','frame'].includes(style)) {
        const dir = path.join(__dirname, '../assets/themes');
        const file = path.join(dir, family.replace('_','-') + '-' + mode + '-bg');
        const source = style === 'mecha' ? path.join(dir, 'mecha-' + mode + '-bg') : file;
        const {width,height} = require(source + '.json');
        const meta = source === file ? require(file + '.json') : {width,height};
        const canvas = new Canvas(width,height), layout = defaults().modes[mode];
        const scene = heroScene.paint(canvas,family,mode,layout,require('../'+style+'-render').compose);
        meta.factory = {key:heroScene.factoryKey(layout),scene};
        fs.writeFileSync(file + '.factory.rgba.z', zlib.deflateSync(canvas.d, {level:9}));
        fs.writeFileSync(file + '.json', JSON.stringify(meta) + '\n');
        continue;
    }
    const stem = path.join(__dirname, '../assets/themes', family + '-' + mode + '-bg');
    const meta = require(stem + '.json'), layout = defaults().modes[mode];
    const baked = zlib.inflateSync(fs.readFileSync(stem + '.rgba.z'));
    const clean = family === 'touge' || family === 'bayshore';
    const canvas = new Canvas(meta.width, meta.height);
    if (clean) canvas.d.set(baked);
    else {
        const restore = zlib.inflateSync(Buffer.from(meta.restore, 'base64'));
        for (let i = 0; i < baked.length; i++) canvas.d[i] = baked[i] ^ restore[i];
    }
    const plans = require('../' + family + '-render').compose(canvas, mode, layout, meta);
    const bytes = Buffer.from(canvas.d.buffer, canvas.d.byteOffset, canvas.d.byteLength);
    meta.factory = {key: JSON.stringify([layout.primary, layout.columns]), plans};
    fs.writeFileSync(stem + '.factory.rgba.z', zlib.deflateSync(bytes, {level:9}));
    fs.writeFileSync(stem + '.json', JSON.stringify(meta) + '\n');
}
