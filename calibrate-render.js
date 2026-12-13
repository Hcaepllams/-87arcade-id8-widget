'use strict';
const {text} = require('./font-draw');
const {sportLeft} = require('./settings');

const yellow = '#FFEE00', cyan = '#00EEFF', magenta = '#FF00FF', white = '#FFFFFF';
const colors = ['#FF0000', '#FF8800', yellow, '#00FF44', cyan, magenta, white];
const areas = {
    road: {x:590, y:176, w:1040, h:608, safeX:14, safeY:94},
    sport: {x:690, y:198, w:840, h:528, safeX:sportLeft, safeY:72}
};

function corners(cv, x, y, w, h, length, stroke, color) {
    for (const right of [false, true]) for (const bottom of [false, true]) {
        cv.fillRect(right ? x+w-length : x, bottom ? y+h-stroke : y, length, stroke, color);
        cv.fillRect(right ? x+w-stroke : x, bottom ? y+h-length : y, stroke, length, color);
    }
}

function cross(cv, x, y, arm, stroke, color) {
    cv.fillRect(x-arm, y-stroke/2, 2*arm, stroke, color);
    cv.fillRect(x-stroke/2, y-arm, stroke, 2*arm, color);
}

function renderBackdrop(cv) {
    cv.clear('#000000');
    const grid = '#404850';
    for (let x=50; x<=1050; x+=50) cv.fillRect(x, 0, 1, cv.h, grid);
    for (let y=25; y<=425; y+=25) cv.fillRect(0, y, cv.w, 1, grid);
    colors.forEach((color, i) => {
        const n=i*25, w=cv.w-2*n, h=cv.h-2*n;
        cv.fillRect(n,n,w,2,color);
        cv.fillRect(n,n+h-2,w,2,color);
        cv.fillRect(n,n,2,h,color);
        cv.fillRect(n+w-2,n,2,h,color);
    });
    for (let x=50; x<=1050; x+=50) for (const y of [130,224,310])
        text(cv, String(x*2), x+3, y-2, 11, white);
    for (let y=25; y<=425; y+=25) for (const x of [300,560,800])
        text(cv, String(y*2), x-3, y-2, 10, white, {align:'right'});
    for (let y=40; y<=130; y+=10) {
        const tint = y%20 ? yellow : cyan;
        cv.fillRect(460, y, 200, 1, tint);
        text(cv, String(y*2), 462, y-1, 10, tint);
        text(cv, String(y*2), 658, y-1, 10, tint, {align:'right'});
    }
    cross(cv,560,224,30,4,yellow);
    for (const mode of Object.keys(areas)) {
        const r=areas[mode];
        corners(cv,r.x/2,r.y/2,r.w/2,r.h/2,16,3,yellow);
    }
    return true;
}

function dashed(cv,x,y,w,h,color) {
    for (let dx=0; dx<w; dx+=20) {
        const length=Math.min(12,w-dx);
        cv.fillRect(x+dx,y,length,2,color);
        cv.fillRect(x+dx,y+h-2,length,2,color);
    }
    for (let dy=0; dy<h; dy+=20) {
        const length=Math.min(12,h-dy);
        cv.fillRect(x,y+dy,2,length,color);
        cv.fillRect(x+w-2,y+dy,2,length,color);
    }
}

let overlays = {};
function render(cv, mode) {
    if (!overlays[mode]) {
        const r=areas[mode];
        cv.clear();
        dashed(cv,0,0,r.w,r.h,white);
        dashed(cv,r.safeX,r.safeY,r.w-r.safeX-(mode === 'sport' ? 12 : r.safeX),r.h-r.safeY,cyan);
        corners(cv,0,0,r.w,r.h,32,2,magenta);
        cross(cv,1120-r.x,448-r.y,60,2,magenta);
        const x=r.safeX+14, y=r.h-66;
        cv.fillRect(x,y,322,52,'#000000');
        text(cv,'CAL '+mode.toUpperCase()+' '+r.w+'x'+r.h,x+7,y+21,19,white);
        text(cv,'R0 O50 Y100 G150 C200 M250 W300',x+7,y+44,16,white);
        overlays[mode]=cv.d.slice();
    } else cv.d.set(overlays[mode]);
}
function release() {
    overlays = {};
}

module.exports={release,renderBackdrop,render};
