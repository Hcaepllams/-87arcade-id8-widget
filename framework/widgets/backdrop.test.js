'use strict';
const assert = require('assert');
const {backdropSpec, updateBackdrop, uploadFrame} = require('./runtime');
const {Canvas} = require(require('path').join(process.env.IDRIVE7_APPS, 'kit/runtime/canvas'));
const spec = {x:21, y:13, w:12, h:8, iw:8, ih:3};
assert.deepStrictEqual(backdropSpec({backdropSpec:() => spec}), spec);
assert.deepStrictEqual(backdropSpec({backdropSize:() => ({w:14,h:9})}), {x:0,y:0,w:2240,h:896,iw:14,ih:9});

const canvas = new Canvas(spec.iw, spec.ih).clear('#ffffff');
const layer = {canvas, spec, clean:Buffer.from(canvas.d)};
const cut = {x:19, y:15, w:7, h:4};
assert.strictEqual(updateBackdrop(layer, cut, () => false), false);
assert.strictEqual(layer.cutout, undefined);
assert(updateBackdrop(layer, cut, () => true));
function check(x0,y0,x1,y1) {
    for (let y=0;y<canvas.h;y++) for (let x=0;x<canvas.w;x++) {
        const inside = x>=x0 && y>=y0 && x<x1 && y<y1;
        assert.strictEqual(canvas.d[(y*canvas.w+x)*4+3],inside ? 0 : 255);
    }
}
check(0,0,4,3);
updateBackdrop(layer,{x:29,y:16,w:50,h:50},()=>true);
check(5,1,8,3);
updateBackdrop(layer,{x:3,y:16,w:1,h:5},()=>true);
check(0,0,0,0);
updateBackdrop(layer,null,()=>assert.fail('unchanged texels uploaded'));

const sparse = {canvas:new Canvas(600,240)};
uploadFrame(sparse,()=>true);
for (let y=6;y<240;y+=50) for (let x=5;x<600;x+=55) sparse.canvas.fillRect(x,y,1,1,'#ffffff');
uploadFrame(sparse, (ref, rects) => {
    assert(rects && rects.length <= 16);
    return true;
});
console.log('PASS: offset, nonuniform scale, clipped holes, rejected uploads, and sparse frame rectangle bound');
