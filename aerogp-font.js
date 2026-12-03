'use strict';
const {text, textWidth} = require('./font-draw');

// Racing masters use quadratic turns. Coordinates are in a 16 by 22 cap box.
const paths = {
    '0': [[5,2],[12,2],[15,2,14,7],[12,17],[11,20,8,20],[4,20],[1,20,2,16],[4,5],[4,3,5,2]],
    '1': [[3,7],[8,2],[11,2],[11,20]],
    '2': [[1,6],[2,2,6,2],[12,2],[15,2,14,6],[14,8,11,10],[4,14],[1,16,1,20],[14,20]],
    '3': [[1,2],[12,2],[15,2,14,6],[14,9,9,11],[5,11],[11,11],[15,11,14,15],[13,20,9,20],[1,20]],
    '4': [[10,2],[2,13],[2,14],[15,14],null,[12,5],[12,20]],
    '5': [[15,2],[3,2],[2,10],[10,10],[15,10,14,15],[13,20,9,20],[1,20]],
    '6': [[14,2],[7,2],[3,2,2,8],[1,15],[0,20,5,20],[9,20],[14,20,14,14],[15,10,10,10],[3,10]],
    '7': [[1,2],[15,2],[14,5],[5,20]],
    '8': [[5,11],[1,10,2,6],[2,2,6,2],[11,2],[16,2,14,7],[13,10,9,11],[5,11],[1,12,1,16],[0,20,5,20],[10,20],[14,20,14,16],[15,12,9,11]],
    '9': [[2,20],[8,20],[13,20,14,14],[15,7],[16,2,11,2],[6,2],[2,2,2,7],[1,11,6,11],[13,11]],
    'g': [[13,3],[6,3],[2,3,2,8],[1,15],[0,20,5,20],[12,20],[13,12],[8,12]],
    '-': [[3,12],[11,12]]
};
const glyphs = {};
Object.keys(paths).forEach(ch => {
    const strokes = [[]];
    for (const segment of paths[ch]) {
        if (!segment) { strokes.push([]); continue; }
        const line = strokes[strokes.length-1];
        if (segment.length === 2) line.push(segment);
        else {
            const a = line[line.length-1], [cx,cy,x,y] = segment;
            for (let i=1;i<=6;i++) {
                const t=i/6, u=1-t;
                line.push([u*u*a[0]+2*u*t*cx+t*t*x,u*u*a[1]+2*u*t*cy+t*t*y]);
            }
        }
    }
    glyphs[ch]=strokes;
});
const advance = ch => ch==='.'?7:ch==='g'?15:20;
function number(cv,s,x,y,size,color,align,limit) {
    const units=Array.from(s).reduce((w,ch)=>w+advance(ch),3);
    const scale=Math.min(size/22,limit/units);
    let pen=x-units*scale*(align==='center'?.5:1);
    for (const ch of s) {
        const k=scale*(ch==='g'&&size>18?.70:1);
        if (ch==='.') cv.convex([[pen,y],[pen+4*k,y],[pen+5*k,y-4*k],[pen+k,y-4*k]],color);
        else for (const stroke of glyphs[ch]) {
            const pts=stroke.map(([u,v])=>[pen+(u+.249*(22-v))*k,y+(v-22)*k]);
            cv.polyline(pts,Math.max(1,k*(ch==='g'?2.8:3.9)),color);
            if (size>=21) for(let i=1;i<stroke.length;i++)
                if(stroke[i][1]===2 && stroke[i-1][1]===2)
                    cv.line(pts[i-1][0],pts[i-1][1]-k,pts[i][0],pts[i][1]-k,k*.65,'#BDFAFF');
        }
        pen+=advance(ch)*scale;
    }
}
function label(cv,s,x,y,size,color,align='left',limit=Infinity) {
    const opts={font:'aerogp-label',align},str=s.toUpperCase();
    text(cv,str,x,y,Math.min(size,size*limit/textWidth(str,size,opts)),color,opts);
}
module.exports={number,label};
