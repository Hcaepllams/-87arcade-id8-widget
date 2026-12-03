'use strict';
// Continuous milled strokes. Fractional numerals sit on the same baseline at reduced cap height.
const strokes = {
    0:[[2,0,7,0,9,2,9,13,7,15,2,15,0,13,0,2,2,0]],
    1:[[1,4,5,0,5,15],[2,15,9,15]], 2:[[0,3,2,0,7,0,9,2,9,5,0,14,0,15,9,15]],
    3:[[0,0,7,0,9,2,9,5,7,7,3,7],[7,7,9,9,9,13,7,15,0,15]],
    4:[[7,15,7,0,6,0,0,9,0,10,10,10]], 5:[[9,0,0,0,0,7,7,7,9,9,9,13,7,15,0,15]],
    6:[[8,0,3,0,0,3,0,13,2,15,7,15,9,13,9,9,7,7,0,7]],
    7:[[0,0,9,0,9,2,3,15]], 8:[[2,0,7,0,9,2,9,5,7,7,2,7,0,5,0,2,2,0],[2,7,0,9,0,13,2,15,7,15,9,13,9,9,7,7]],
    9:[[9,8,2,8,0,6,0,2,2,0,7,0,9,2,9,12,6,15,1,15]], g:[[9,6,2,6,0,8,0,11,2,12,9,12],[9,6,9,14,7,16,1,16]], '-':[[1,8,8,8]]
};
function number(cv,str,right,bottom,height,color,limit,center) {
    const dot=str.indexOf('.');
    const scales=Array.from(str,(ch,i)=>dot>=0 && i>dot ? .74 : 1);
    const advance=(ch,i)=>(ch==='.'?4:13)*scales[i];
    const units=Array.from(str).reduce((sum,ch,i)=>sum+advance(ch,i),0);
    const k=Math.min(height/17,limit/units);
    let x=right-k*units;
    if (center) {
        // Centre the painted strokes, including the smaller fractional suffix and round caps.
        let min=Infinity, max=-Infinity, pen=0;
        Array.from(str).forEach((ch,i)=>{
            const s=scales[i];
            if(ch==='.') { min=Math.min(min,pen); max=Math.max(max,pen+2*s); }
            else for(const path of strokes[ch]) for(let j=0;j<path.length;j+=2) {
                min=Math.min(min,pen+(path[j]+1.4-1.225)*s);
                max=Math.max(max,pen+(path[j]+1.4+1.225)*s);
            }
            pen+=advance(ch,i);
        });
        x=right-(min+max)*k/2;
    }
    Array.from(str).forEach((ch,i)=>{
        const s=k*scales[i], y=bottom-1.2*s;
        if(ch==='.') cv.fillRect(x,y-1.7*s,2*s,2*s,color);
        else for(const path of strokes[ch]) {
            const pts=[];
            for(let j=0;j<path.length;j+=2) pts.push([x+(path[j]+1.4)*s,y+(path[j+1]-15)*s]);
            cv.polyline(pts,2.45*s,color);
        }
        x+=advance(ch,i)*k;
    });
}
module.exports={number};
