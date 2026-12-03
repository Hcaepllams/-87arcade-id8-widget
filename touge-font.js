'use strict';
// A flat nib gives the figures squared terminals and continuous chamfered shoulders.
const paths = {
    0:[[3,1.4, 8,1.4, 10,3.6, 10,14, 8,16, 3,16, 1.7,14, 1.7,3.4, 3,1.4]],
    1:[[1.7,4.6, 6,1.4, 7,1.4, 7,16]],
    2:[[1.7,4.1, 4,1.4, 8,1.4, 10,3.4, 10,6, 1.7,13.5, 1.7,16, 10,16]],
    3:[[1.7,1.4, 8,1.4, 10,3.4, 10,6, 7,8.5, 4,8.5],[7,8.5, 10,10.7, 10,13.6, 7.7,16, 1.7,16]],
    4:[[8.8,16, 8.8,1.4, 7,1.4, 1.7,9.8, 1.7,11.1, 11,11.1]],
    5:[[10,1.4, 1.7,1.4, 1.7,8.1, 7.8,8.1, 10,10.2, 10,13.8, 7.8,16, 1.7,16]],
    6:[[9.5,1.4, 4.4,1.4, 1.7,4.6, 1.7,13.8, 3.8,16, 8,16, 10,13.8, 10,10.1, 8,8, 1.7,8]],
    7:[[1.7,1.4, 10,1.4, 10,3.1, 3.6,16]],
    8:[[4,1.4, 7.8,1.4, 10,3.5, 10,6, 7.6,8.5, 4,8.5, 1.7,6.2, 1.7,3.5, 4,1.4],[4,8.5, 1.7,10.8, 1.7,13.8, 3.9,16, 7.8,16, 10,13.8, 10,10.8, 7.6,8.5]],
    9:[[10,9.1, 4,9.1, 1.7,7, 1.7,3.5, 3.8,1.4, 7.8,1.4, 10,3.5, 10,12.8, 7.5,16, 2.2,16]],
    G:[[9.8,1.4, 4.3,1.4, 1.7,4.2, 1.7,13.7, 4,16, 10,16, 10,9, 6.5,9]],
    '-':[[2,9,7,9]], '.':[[1.6,15.9,2.1,15.9]]
};
const glyphs = {};
for (const ch of Object.keys(paths)) {
    const faces = [];
    let left = Infinity, right = -Infinity;
    for (const path of paths[ch]) for (let i=2; i<path.length; i+=2) {
        let x=path[i-2], y=path[i-1], u=path[i], v=path[i+1];
        if (u<x) { [x,u]=[u,x]; [y,v]=[v,y]; }
        const a=1.6, b=v>=y?1.35:-1.35;
        const face=[[x-a,y-b],[x+a,y-b],[u+a,v-b],[u+a,v+b],[u-a,v+b],[x-a,y+b]];
        for (const p of face) {
            p[0]+=(17.35-p[1])*.195; // 11 degrees forward, anchored at the baseline.
            left=Math.min(left,p[0]); right=Math.max(right,p[0]);
        }
        faces.push(face);
    }
    glyphs[ch]={faces,left,width:right-left};
}
function number(cv,str,x,bottom,height,color,limit,center) {
    const run=Array.from(str,ch=>glyphs[ch]);
    const units=run.reduce((n,g)=>n+g.width+1.4,-1.4);
    const scale=Math.min(height/17.35,limit/units);
    let pen=x-units*scale*(center?.5:1);
    for (const g of run) {
        for (const face of g.faces) cv.convex(face.map(p=>[pen+(p[0]-g.left)*scale,bottom+(p[1]-17.35)*scale]),color);
        pen+=(g.width+1.4)*scale;
    }
}
module.exports={number};
