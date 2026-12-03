'use strict';
const {text, textWidth} = require('./font-draw');
const family = 'mecha-label';

// Upright punch-tool outlines on a 24 × 56 master. Interior contours are counters.
const outlines = {
    '0': ['5,0 19,0 24,5 24,51 19,56 5,56 0,51 0,5', '8,7 16,7 16,49 8,49'],
    '1': ['0,9 10,0 18,0 18,49 23,49 23,56 3,56 3,49 10,49 10,10 0,17'],
    '2': ['0,5 5,0 19,0 24,5 24,23 8,42 8,49 24,49 24,56 0,56 0,39 16,20 16,7 8,7 8,16 0,16'],
    '3': ['0,0 19,0 24,5 24,23 19,28 24,33 24,51 19,56 0,56 0,49 16,49 16,33 5,33 5,25 16,23 16,7 0,7'],
    '4': ['13,0 23,0 23,36 26,36 26,43 23,43 23,56 15,56 15,43 0,43 0,32', '7,36 15,36 15,15'],
    '5': ['0,0 24,0 24,7 8,7 8,22 19,22 24,27 24,51 19,56 0,56 0,49 16,49 16,30 0,30'],
    '6': ['5,0 23,0 23,7 8,7 8,23 19,23 24,28 24,51 19,56 5,56 0,51 0,5', '8,30 16,30 16,49 8,49'],
    '7': ['0,0 24,0 24,10 13,40 13,56 5,56 5,39 16,8 16,7 0,7'],
    '8': ['5,0 19,0 24,5 24,23 20,27 24,31 24,51 19,56 5,56 0,51 0,31 4,27 0,23 0,5', '8,7 16,7 16,23 8,23', '8,32 16,32 16,49 8,49'],
    '9': ['5,0 19,0 24,5 24,51 19,56 1,56 1,49 16,49 16,32 5,32 0,27 0,5', '8,7 16,7 16,25 8,25'],
    '.': ['0,49 6,49 6,56 0,56'], '-': ['0,26 16,26 16,32 0,32'],
    'g': ['3,27 14,27 18,31 18,52 14,56 1,56 1,51 12,51 12,46 3,46 0,43 0,30', '6,32 12,32 12,41 6,41']
};

// Trapezoids draw the concave outlines and negative spaces on the native convex rasterizer.
function cutFace(ch) {
    const paths = outlines[ch].map(p => p.split(' ').map(v => v.split(',').map(Number)));
    const ys = [].concat(...paths.map(p => p.map(v => v[1])));
    const stencil = /[0-9]/.test(ch);
    if (stencil) ys.push(15, 17, 40, 41);
    const rows = Array.from(new Set(ys)).sort((a,b) => a-b), faces = [];
    for (let i = 1; i < rows.length; i++) {
        const top = rows[i-1], bottom = rows[i], mid = (top+bottom)/2;
        if (stencil && (mid > 15 && mid < 17 || mid > 40 && mid < 41)) continue;
        const crossings = [];
        paths.forEach(path => path.forEach(([x,y], j) => {
            const [u,v] = path[(j+1)%path.length];
            if ((y > mid) === (v > mid)) return;
            const at = t => x+(u-x)*(t-y)/(v-y);
            crossings.push([at(top),at(mid),at(bottom)]);
        }));
        crossings.sort((a,b) => a[1]-b[1]);
        for (let j=0; j<crossings.length; j+=2) {
            const a=crossings[j], b=crossings[j+1];
            faces.push([[a[0],top],[b[0],top],[b[2],bottom],[a[2],bottom]]);
        }
    }
    return faces;
}
const faces = {};
Object.keys(outlines).forEach(ch => { faces[ch] = cutFace(ch); });
const advance = ch => ch === '.' ? 11 : ch === 'g' || ch === '-' ? 22 : 30;
function number(cv, value, x, baseline, size, color, opts) {
    const width = Array.from(value).reduce((sum,ch) => sum+advance(ch),0)-4;
    const k = Math.min(size/56, opts.limit/width);
    let pen = x-width*k*(opts.align === 'center' ? .5 : 1);
    for (const ch of value) {
        if (/\d/.test(ch)) {
            for (const y of [15,40]) cv.fillRect(pen,baseline+(y-56)*k,24*k,2*k,'#283239');
        }
        for (const face of faces[ch]) cv.convex(face.map(([u,v]) => [pen+u*k,baseline+(v-56)*k]),color);
        pen += advance(ch)*k;
    }
}
const labelWidth = (s,size) => textWidth(s.toUpperCase(),size,{font:family});
function label(cv,s,x,y,size,color,align='left',limit=Infinity) {
    size = Math.min(size,size*limit/labelWidth(s,size));
    text(cv,s.toUpperCase(),x,y,size,color,{font:family,align});
}
module.exports = {number,label,labelWidth};
