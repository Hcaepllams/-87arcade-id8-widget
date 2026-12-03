'use strict';
// Regenerate the factory settings overlay without changing either baked background.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const {Canvas} = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const {defaults} = require('../settings');

const families = process.argv[2] ? [process.argv[2]] : ['mecha', 'aerogp'];
for (const family of families) for (const mode of ['road', 'sport']) {
    const stem = path.join(__dirname, '../assets/themes', family + '-' + mode + '-bg');
    const meta = require(stem + '.json'), layout = defaults().modes[mode];
    const baked = zlib.inflateSync(fs.readFileSync(stem + '.rgba.z'));
    const restore = zlib.inflateSync(Buffer.from(meta.restore || meta.preset.underlay, 'base64'));
    const canvas = new Canvas(meta.width, meta.height);
    for (let i = 0; i < baked.length; i++) canvas.d[i] = baked[i] ^ restore[i];
    const plans = require('../' + family + '-render').compose(canvas, mode, layout, meta);
    const bytes = Buffer.from(canvas.d.buffer, canvas.d.byteOffset, canvas.d.byteLength);
    // Each run stores its byte offset, byte length, then the replacement RGBA pixels.
    const runs = [];
    for (let i = 0; i < bytes.length;) {
        const start = i;
        while (i < bytes.length && bytes.readUInt32LE(i) !== baked.readUInt32LE(i)) i += 4;
        if (i === start) { i += 4; continue; }
        const header = Buffer.alloc(8);
        header.writeUInt32LE(start, 0);
        header.writeUInt32LE(i - start, 4);
        runs.push(header, bytes.slice(start, i));
    }
    meta.factory = {key: JSON.stringify([layout.primary, layout.columns]), plans,
        pixels: zlib.deflateSync(Buffer.concat(runs), {level: 9}).toString('base64')};
    fs.writeFileSync(stem + '.json', JSON.stringify(meta) + '\n');
}
