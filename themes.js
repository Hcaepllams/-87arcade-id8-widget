'use strict';
const {THEMES} = require('./settings');
const byId = new Map(THEMES.map(theme => [theme.id, theme]));
function themeFor(config) {
    return byId.get(config && config.theme) || THEMES[0];
}
// RGB cube corners in the order red, green, blue, yellow, magenta, cyan.
// Interpolating between adjacent corners preserves steel texture and antialiased edges.
const unitPalettes = {
    mecha_02: {
        steel:[.60,-.28,-.18], cube:[[255,60,72],[255,176,43],[180,35,57],[251,69,65],[222,46,65],[255,197,95]],
        ink:'#FFF5EE', green:'#FFBB46', amber:'#F64F52', crimson:'#FFE7E5',
        stripe:'#7A202C', stripeLight:'#FFBB46', beam:'#FFBF52', pulse:[255,184,67,-7,-109,19],
        envelope:'#C86A76', core:'#FFF2DF'
    },
    mecha_00: {
        steel:[-.25,.14,.57], cube:[[246,73,88],[91,228,255],[65,106,171],[255,175,70],[86,134,195],[168,241,255]],
        ink:'#F4FBFF', green:'#83E9FF', amber:'#FFB347', crimson:'#F4495A',
        stripe:'#38768A', stripeLight:'#FFB347', beam:'#91EDFF', pulse:[104,213,250,107,36,5],
        envelope:'#728FBE', core:'#F2FCFF'
    }
};

const frameSkin = {id:'frame', text:'#F4FAFF', low:'#83CEFF', warn:'#FFBC55', hot:'#FF535E', missing:'#93A8B6'};
const aeroSkin = {id: 'aerogp', label: '#7cdfff', unit: '#ffc436', text: '#F2F8FF', low: '#48b8ff',
        warn: '#ffb800', hot: '#ff2e4c', cold: '#48b8ff', missing: '#788fa3', body: '#249dc6',
        top: '#040a18ea', bottom: '#020610f4', edge: '#00b8ff66', inner: '#00d4ff', outer: '#ffc436', tick: '#7cdfff'};
function applyFactoryPixels(dest, factory) {
    const runs = require('zlib').inflateSync(Buffer.from(factory.pixels, 'base64'));
    for (let i = 0; i < runs.length;) {
        const offset = runs.readUInt32LE(i), end = i + 8 + runs.readUInt32LE(i + 4);
        dest.set(runs.subarray(i + 8, end), offset);
        i = end;
    }
}
module.exports = {applyFactoryPixels, themeFor, unitPalettes, frameSkin, aeroSkin};
