'use strict';
const {text, textWidth} = require('./font-draw');

// Closed contours on a 20 × 28 master. Scan bands preserve the counters.
const outlines = {
    '0':['40 g0 k4 ko gs 4s 0o 04','65 e5 f6 fm en 6n 5m 56'],
    '1':['09 90 e0 en kn ks 4s 4n 9n 97 0e'],
    '2':['04 40 g0 k4 kd gg 6i 5j 5n kn ks 0s 0h 4d ed fc f6 e5 65 56 59 09'],
    '3':['00 g0 k4 kb hd kg ko gs 0s 0n en fm fh eg 7g 7b eb fa f6 e5 05'],
    '4':['c0 i0 ii ki ko io is ds do 0o 0i','6i di d7'],
    '5':['00 k0 k5 55 5b gb kf ko gs 0s 0n en fm fh eg 0g'],
    '6':['04 40 j0 j5 65 56 5b gb kf ko gs 4s 0o','5g 5m 6n en fm fh eg'],
    '7':['00 k0 k6 bg 9m 9s 4s 4l 6f e5 05'],
    '8':['40 g0 k4 kb hd kg ko gs 4s 0o 0g 3d 0b 04','65 e5 f6 fa eb 6b 5a 56','6g eg fh fm en 6n 5m 5h'],
    '9':['40 g0 k4 ko gs 1s 1n en fm fg 4g 0c 04','65 e5 f6 fb 6b 5a 56'],
    'g':['36 e6 ea 5a 4b 4m 5n an aj 7j 7f ef er 3r 0o 09'],
    '.':['0n 5n 5s 0s'], '-':['0c cc ch 0h']
};
const faces = {};
Object.keys(outlines).forEach(ch => {
    const loops=outlines[ch].map(s=>s.split(' ').map(pair=>Array.from(pair,c=>parseInt(c,36))));
    const rows=Array.from(new Set([1].concat(...loops.map(loop=>loop.map(p=>p[1]))))).sort((a,b)=>a-b);
    const bands=faces[ch]=[];
    for (let i=1;i<rows.length;i++) {
        const top=rows[i-1], bot=rows[i], mid=(top+bot)/2, edges=[];
        for (const loop of loops) loop.forEach(([x,y],j)=>{
            const [u,v]=loop[(j+1)%loop.length];
            if ((y>mid)===(v>mid)) return;
            const at=h=>x+(u-x)*(h-y)/(v-y);
            edges.push([at(top),at(bot)]);
        });
        edges.sort((a,b)=>a[0]+a[1]-b[0]-b[1]);
        for (let j=0;j<edges.length;j+=2) {
            const l=edges[j],r=edges[j+1];
            bands.push([[l[0],top],[r[0],top],[r[1],bot],[l[1],bot]]);
        }
    }
});
const advance = c => c==='.'?9:c==='-'?16:c==='g'?17:24;
function number(cv,s,x,y,size,color,align,limit,accent) {
    const width=Array.from(s).reduce((sum,c)=>sum+advance(c),-4), k=Math.min(size/28,limit/width);
    let pen=x-width*k*(align==='center'?.5:1);
    for (const ch of s) {
        // Sample each output row once so adjacent contour bands have no internal seams.
        for (const [lt,rt,rb,lb] of faces[ch]) {
            const top=y+(lt[1]-28)*k,bottom=y+(lb[1]-28)*k;
            for(let row=Math.ceil(top-.5);row<Math.ceil(bottom-.5);row++) {
                const t=(row+.5-top)/(bottom-top);
                const left=lt[0]+(lb[0]-lt[0])*t,right=rt[0]+(rb[0]-rt[0])*t;
                cv.fillRect(pen+left*k,row,(right-left)*k,1,lb[1]===1?accent:color);
            }
        }
        pen+=advance(ch)*k;
    }
}
function label(cv,s,x,y,size,color,align='left',limit=Infinity) {
    const opts={font:'frame-label',align};
    text(cv,s.toUpperCase(),x,y,Math.min(size,size*limit/textWidth(s.toUpperCase(),size,opts)),color,opts);
}
module.exports={number,label};
