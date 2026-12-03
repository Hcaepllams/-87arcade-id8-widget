'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), Module = require('module');
const {Canvas} = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const {layouts, sample, initial} = require(require('path').join(process.env.SIMULATOR_DIR, 'profiles.js'));
const {THEMES, defaults, geometry} = require('./settings');

// Inspect the actual module roots in this process, without adding diagnostics to the vehicle.
const roots = {
    'render': '[staticPixels, titlePixels]', 'configured-render': '[cache, backdrop]',
    'font-draw': "['touge-label','bayshore-label'].map(k=>(families[k]||[]).map(f=>alpha.get(f)))",
    'touge-render': '[module.exports.sceneCache()]', 'bayshore-render': '[module.exports.sceneCache()]',
    'mecha-render': '[scenes]', 'cyber-render': '[glass, scenes]',
    'aerogp-render': '[scenes]', 'frame-render': '[scenes]', 'calibrate-render': '[overlays]'
};
const load = Module._extensions['.js'], inspect = {}, sections = {};
Module._extensions['.js'] = (mod, file) => {
    const name = path.basename(file, '.js');
    if (path.dirname(file) !== __dirname) return load(mod,file);
    if (name === 'jdm-render') {
        return mod._compile(fs.readFileSync(file,'utf8').replace('return {render,compose,viewport:',
            'return {sceneCache:()=>scenes,render,compose,viewport:'),file);
    }
    if (!roots[name]) return load(mod,file);
    const hasSections = ['cyber-render', 'mecha-render', 'frame-render'].indexOf(name) >= 0;
    mod._compile(fs.readFileSync(file, 'utf8') + '\nmodule.exports.inspect = () => ' + roots[name] + ';' +
        (hasSections ? 'module.exports.sections = sections;' : ''), file);
    if (hasSections) sections[name] = mod.exports.sections;
    inspect[name] = mod.exports.inspect;
};
const app = require('./widget');
Module._extensions['.js'] = load;

function buffers(object, found) {
    if (ArrayBuffer.isView(object)) found.add(object.buffer);
    else if (object && typeof object === 'object') Object.keys(object).forEach(k => buffers(object[k], found));
}
function resident() {
    const out = new Set();
    for (const key of Object.keys(inspect)) buffers(inspect[key](), out);
    return out;
}
const canvas = {};
for (const mode of ['road','sport']) canvas[mode] = new Canvas(layouts[mode].w, layouts[mode].h);
const config = defaults();
function draw(mode) {
    app.render(canvas[mode], Object.assign(sample(Object.assign({}, initial, {mode, demo:false}), 0), {intro:0}), config);
}
// The vehicle can prewarm stock before its saved settings arrive.
for (const mode of ['road','sport']) app.render(canvas[mode], Object.assign({}, initial, {mode, valid:true}));
for (const theme of THEMES) {
    config.theme = theme.id;
    const spec = app.backdropSpec(config);
    if (spec) app.renderBackdrop(new Canvas(spec.iw, spec.ih), config);
    for (const mode of ['road', 'sport']) {
        const sport = mode === 'sport', margin = sport ? 12 : 14;
        const layout = config.modes[mode], placement = layouts[mode];
        assert.strictEqual(app.frameTop(config, mode), theme.family ? 0 : 270 - placement.y);
        if (theme.id === 'calibrate') continue;
        let cards, topInset = 0, edge = 0;
        if (theme.family === 'aerogp') {
            const regions = require('./assets/themes/aerogp-' + mode + '-bg.json').regions;
            cards = ['left','center','right','bay'].map(k => regions[k].rect);
            topInset = edge = 5; // The baked glass extends five pixels outside its content.
        } else {
            const section = sections[theme.family + '-render'];
            cards = section ? section(mode, layout) : geometry(mode, layout);
            if (theme.family === 'frame') topInset = sport ? 16 : 20; // Column title plate.
        }
        for (const r of cards) {
            assert(r.y - topInset + placement.y >= 270 && r.y + r.h <= placement.h, theme.id + ' ' + mode);
            assert(r.x - edge >= margin && r.x + r.w + edge <= placement.w - margin, theme.id + ' ' + mode);
        }
    }
    if (theme.id==='touge' || theme.id==='bayshore') for (const mode of ['road','sport']) {
        const layout=config.modes[mode];
        layout.columns[0].saved={};
        draw(mode);
        delete layout.columns[0].saved;
    }
    draw('road');
    draw('sport');
    if (theme.family && theme.id !== 'calibrate') for (const mode of ['road','sport']) {
        const cv = canvas[mode], top = mode === 'road' ? 6 : 4;
        for (let i = 3; i < top * cv.w * 4; i += 4)
            assert.strictEqual(cv.d[i], 0, theme.id + ' ' + mode + ' top clearance');
    }
    const hot = resident();
    draw('road');
    draw('sport');
    const warmed = resident();
    assert.strictEqual(warmed.size, hot.size);
    for (const buf of warmed) assert(hot.has(buf));
    assert(hot.size);
    const bytes = Array.from(hot).reduce((n, buffer) => n + buffer.byteLength, 0);
    assert(bytes <= 10 * 1024 * 1024, theme.id + ' retained ' + bytes + ' RGBA bytes');
    if (process.argv.includes('--measure')) console.log(theme.id + '\t' + bytes);
    // Exercise the custom mecha underlay as well as the factory base.
    if (theme.id === 'mecha') {
        config.modes.road.primary = 0;
        draw('road');
        assert(inspect['mecha-render']()[0].mecharoad);
        config.modes.road.primary = null;
    }
    const old = resident(), next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    app.activate({theme:next.id});
    for (const buf of resident()) assert(!old.has(buf), theme.id + ' retained a pixel buffer');
}

for (const theme of ['mecha','mecha_02','mecha_00','aerogp']) for (const mode of ['road','sport']) {
    const layout = config.modes[mode];
    config.theme = theme;
    const family = theme === 'aerogp' ? theme : 'mecha';
    const meta = require('./assets/themes/' + family + '-' + mode + '-bg.json');
    const owner = family === 'mecha' ? meta.preset : meta;
    const key = family === 'mecha' ? 'underlay' : 'restore', descriptor = Object.getOwnPropertyDescriptor(owner, key);
    Object.defineProperty(owner, key, {get() { assert.fail('factory layout restored the underlay'); }, configurable:true});
    draw(mode);
    Object.defineProperty(owner, key, descriptor);
    const expected = Buffer.from(canvas[mode].d);
    if (theme === 'aerogp') assert.strictEqual(inspect['aerogp-render']()[0][mode].plans,
        require('./assets/themes/aerogp-' + mode + '-bg.json').factory.plans);
    // Saved preferences are invisible and force the movable-layout compositor.
    layout.columns[0].saved = {};
    draw(mode);
    assert(expected.equals(Buffer.from(canvas[mode].d)), theme + ' ' + mode + ' factory pixels');
    delete layout.columns[0].saved;
}
for (const theme of ['touge','bayshore']) for (const mode of ['road','sport']) {
    config.theme=theme;
    const layout=config.modes[mode];
    draw(mode);
    const factory=inspect[theme+'-render']()[0][mode];
    const meta=require('./assets/themes/'+theme+'-'+mode+'-bg.json');
    assert.strictEqual(factory.plan,meta.factory.plans);
    const expected=Buffer.from(canvas[mode].d);
    layout.columns[0].saved={};
    draw(mode);
    assert.notStrictEqual(inspect[theme+'-render']()[0][mode].plan,meta.factory.plans);
    assert(expected.equals(Buffer.from(canvas[mode].d)),theme+' '+mode+' factory pixels');
    delete layout.columns[0].saved;
}
console.log('PASS: thirteen themes release their RGBA roots, warm ROAD/SPORT reuse, and factory/compose pixels match');
