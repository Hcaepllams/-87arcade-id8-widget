'use strict';
const {skin}=require('./jdm-render'), {number}=require('./touge-font');
const ink='#080a0e', paper='#ffffff', amber='#ffb800', red='#ff2436', rim='#b8c4d0';

function frame(cv,x,y,w,h) {
    const cut=10;
    const outline=[[x+cut,y+1],[x+w-1,y+1],[x+w-1,y+h-cut],[x+w-cut,y+h-1],[x+1,y+h-1],[x+1,y+cut]];
    cv.convex(outline,ink);
    cv.polyline(outline.concat([outline[0]]),1,paper);
    cv.polyline([[x+1,y+cut+10],[x+1,y+cut],[x+cut,y+1],[x+cut+25,y+1]],2,amber);
    cv.line(x+w-cut-20,y+h-1,x+w-cut,y+h-1,2,amber);
}
function chevron(cv,x,y,h,color) {
    for(const side of [-1,1]) cv.quad([[x,y+side*h],[x+5,y+side*h],[x+11,y],[x+6,y]],color);
}
function header(cv,mode,label) {
    const sport=mode==='sport', top=sport?4:6, bottom=sport?66:88;
    const mid=top+(sport?20:25), x=18, right=cv.w-x;
    cv.convex([[x+12,top+1],[right,top+1],[right,2*mid-top-10],[right-10,2*mid-top],
        [x,2*mid-top],[x,top+13]],ink);
    cv.line(x+12,top+1,right,top+1,1,paper);
    cv.polyline([[x,2*mid-top],[x+202,2*mid-top],[x+209,2*mid-top-7],[x+251,2*mid-top-7]],2,amber);
    // Leave the panorama visible between the nameplate and the registration marks.
    for(const side of [-1,1]) {
        const start=side<0?x:right-31;
        cv.line(start,bottom-1,start+31,bottom-1,1,paper);
    }
    label(cv,'TOUGE // STAGE 87',83,mid+7,sport?21:24,paper);
    for(let n=0;n<5;n++) {
        const u=cv.w/2-37+n*16;
        cv.quad([[u,mid+5],[u+3,mid+5],[u+12,mid-5],[u+9,mid-5]],n===3?amber:paper);
    }
    label(cv,'REV WARN',cv.w-56,mid+5,16,paper,'right');
    return mid;
}
function lights(cv,mid,ms,lit) {
    for(let i=0;i<3;i++) {
        const pulse=Math.round(180+75*Math.cos(ms*Math.PI/1200-i*.65));
        chevron(cv,29+i*14,mid,8,[pulse,Math.round(pulse*184/255),0,255]);
    }
    cv.circle(cv.w-37,mid,6,lit?red:'#783641');
    cv.circle(cv.w-37,mid,3.2,lit?amber:'#ea9a40');
}
function gFace(cv,x,y,r,label) {
    cv.circle(x,y,r+3,paper);
    cv.circle(x,y,r,ink);
    cv.circle(x,y,r-2,rim);
    cv.circle(x,y,r-4,'#546e85');
    // The lip casts a narrow shadow above the water. Keep the reflection under the scale.
    const water=r-6;
    for(let row=-water;row<water;row++) {
        const dy=row+.5, span=Math.sqrt(water*water-dy*dy);
        const t=(dy/water+1)/2, light=.75*t+.25*Math.sin(Math.PI*t);
        cv.fillRect(x-span,y+row,2*span,1,
            [Math.round(121+86*light),Math.round(161+67*light),Math.round(188+56*light),255]);
    }
    for(const offset of [0,3,9]) {
        cv.arc(x+.07*r,y-.03*r,r-17-offset,r-16-offset,107,154,'#e9f8ff99');
    }
    for (const ratio of [.5,1]) {
        const rad=(r-14)*ratio;
        cv.arc(x,y,rad-.8,rad,0,360,'#bfd8ef');
        label(cv,ratio.toFixed(1)+'G',x+5,y-rad+13,11,ink);
    }
    for(const side of [-1,1]) {
        cv.line(x+side*4,y,x+side*(r-9),y,2.2,'#4f6a8066');
        cv.line(x,y+side*4,x,y+side*(r-9),2.2,'#4f6a8066');
        cv.line(x+side*4,y,x+side*(r-9),y,1,paper);
        cv.line(x,y+side*4,x,y+side*(r-9),1,paper);
    }
    for(const inset of [8,12,17]) cv.arc(x,y,r-inset-1,r-inset,208,254,'#e6f4ff');
}
function segment(cv,b,i,color) {
    const pitch=b.w/24, x=b.x+i*pitch, y=b.y, slant=b.h*.54, width=pitch*.76;
    cv.quad([[x,y+b.h],[x+width,y+b.h],[x+width+slant,y],[x+slant,y]],color);
}
function instrument(cv,x,y,w,h,m,large,label) {
    const mid=y+h/2, right=x+w-8;
    label(cv,m.label,x+6,large?y+21:mid-1,large?19:15,paper,'left',w*(large?.72:.46));
    label(cv,m.unit,large?right:x+6,large?y+21:mid+13,large?14:11,amber,large?'right':'left');
    const bar={x:x+6,y:Math.round(y+h-(large?14:9)),w:w-17,h:large?9:5};
    for(let i=0;i<24;i++) segment(cv,bar,i,'#38404b');
    return {x:right,y:large?mid+23:mid+9,size:large?Math.min(49,h*.38):Math.min(30,h*.49),
        limit:w*(large?.90:.48),bar};
}
function indicator(cv,q,level) {
    for(let i=0;i<Math.round(24*level);i++) segment(cv,q.bar,i,i<15?paper:i<20?amber:red);
}
module.exports=skin({id:'touge',number,header,lights,frame,gFace,instrument,indicator,
    paper,trim:amber,cap:ink,rule:'#495361',
    titles:{tyres:'TYRE // GRIP',g:'CUP // G-BALANCE',data:'ENGINE // SPEC',carplay:'CARPLAY'},
    warning:(d,c)=>d.boost>=(c.thresholds.boost||{high:1.8}).high || d.rpm>=(c.thresholds.rpm||{high:6800}).high,
    carMotion(cv,car,slip) {
        if(!slip) return;
        const {x,y,w,h}=car;
        for(const side of [-1,1]) for(let i=0;i<3;i++) {
            const u=x+w/2+side*(w*.31+4*i), v=y+h*.90-3*i;
            cv.triangle([[u,v],[u+side*2.7,v+1],[u+side*(9+2*i),v+20-i*2]],i===1?amber:paper);
        }
    },
    heat(cv,p,level) {
        for(let i=0;i<7;i++) cv.fillRect(p.x,p.y+24-i*4,3,3,
            i>=Math.round(7*level)?'#38404b':i<4?paper:amber);
    },
    target(cv,g,x,y,total,ms) {
        const phase=(ms%1800)/1800, hot=total>.75;
        const r=7+phase*(hot?6:3);
        cv.arc(x,y,r-1,r,0,360,hot?red:'#eef9ff');
        cv.arc(x,y,r+1,r+2,228,313,hot?amber:'#effaffcc');
        if(hot) cv.arc(x,y,6,7,0,360,amber);
        cv.circle(x,y,4.6,ink);
        cv.circle(x,y,3.7,red);
        cv.circle(x,y,1.8,amber);
    }
});
