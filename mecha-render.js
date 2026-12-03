'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const style = require('./cluster-draw');
const {catalog, capacity} = require('./settings');
const {number, label} = require('./mecha-font');
const {themeFor, unitPalettes} = require('./themes');
const metrics = new Map(catalog.map(m => [m.key,m]));
const assets = {}, scenes = {};
const fmt = (v,n) => Number.isFinite(v) ? v.toFixed(n) : '--';

function sections(mode,layout) {
    const sport = mode === 'sport', width = sport ? 760 : 1120;
    const inset = sport ? 12 : 19, gap = sport ? 7 : 14;
    const weights = layout.columns.map((card,i) => (card.type === 'tyres' ? 1.14 : 1) +
        (i === layout.primary ? .12 : 0));
    const sum = weights.reduce((a,b) => a+b), room = width-2*inset-gap*(weights.length-1);
    let x = inset;
    return weights.map((n,i) => {
        const w = i === weights.length-1 ? width-inset-x : Math.round(room*n/sum);
        const r = {x,w,y:sport ? 52 : 69,h:sport ? 488 : 567};
        x += w+gap;
        return r;
    });
}
function windowRect(r) {
    return {x:r.x+4,y:r.y+28,w:Math.floor((r.w-8)/4)*4,h:Math.floor((r.h-32)/4)*4};
}
const viewport = (mode,layout,i) => windowRect(sections(mode,layout)[i]);

function background(mode) {
    if (!assets[mode]) {
        const stem = './assets/themes/mecha-'+mode+'-bg', meta = require(stem+'.json');
        assets[mode] = {meta,base:zlib.inflateSync(fs.readFileSync(path.join(__dirname,stem+'.rgba.z')))};
    }
    return assets[mode];
}

// Stretch only the flat middle of the baked plate; all eight bevel edges stay crisp.
function plate(cv,s,x,y,width,height) {
    const w=Math.round(width), h=Math.round(height), d=Buffer.alloc(w*h*4);
    const source = (v,n) => v<9 ? v : v>=n-9 ? 96-n+v : 48;
    for (let row=0; row<h; row++) {
        const sy=source(row,h)*s.w;
        for (let col=0; col<w; col++) {
            const i=(sy+source(col,w))*4, j=(row*w+col)*4;
            d.writeUInt32LE(s.d.readUInt32LE(i),j);
        }
    }
    cv.blit({w,h,d},x,y);
}

function brackets(cv,x,y,rx,ry,length,width,color) {
    for (const dx of [-1,1]) for (const dy of [-1,1]) {
        const u=x+dx*rx,v=y+dy*ry;
        cv.polyline([[u-dx*length,v],[u,v],[u,v-dy*length]],width,color);
    }
}

function meter(cv,x,y,w,h,count,vertical,p) {
    const cells=[];
    for (let i=0; i<count; i++) {
        const a=Math.round(i*(vertical?h:w)/count), b=Math.round((i+1)*(vertical?h:w)/count);
        const box=vertical ? [x,y+h-b,w,b-a-2] : [x+a,y,b-a-2,h];
        const color=i/count>=.88 ? p.crimson : i/count>=.68 ? p.amber : p.green;
        cells.push({box,color});
        cv.fillRect(...box,'#33403D');
    }
    return cells;
}
function illuminate(cv,cells,fraction) {
    const count=Math.round(cells.length*fraction);
    for (let i=0; i<count; i++) {
        const {box,color}=cells[i];
        cv.fillRect(...box,color);
        if (box[2]>6 && box[3]>=5) cv.fillRect(box[0],box[1]+Math.floor(box[3]/2),box[2],1,'#172520');
    }
}

function telemetry(cv,r,card,cap,bg,sport) {
    const p=bg.p, shown=card.metrics.slice(0,cap);
    const lanes=Math.min(cap/7,Math.max(1,Math.ceil(shown.length/7)));
    const rows=Math.ceil(shown.length/lanes), column=r.w/lanes;
    const overflow=card.metrics.length-shown.length;
    const pitch=Math.min(sport?125:163,(r.h-43-(overflow?19:0))/rows);
    if (!rows) label(cv,'NO METRICS',r.x+8,r.y+60,13,p.ink);
    if (overflow) label(cv,'+'+overflow,r.x+r.w-5,r.y+r.h,11,p.amber,'right');
    return shown.map((key,i) => {
        const m=metrics.get(key), x=Math.round(r.x+Math.floor(i/rows)*column), y=Math.round(r.y+39+(i%rows)*pitch);
        const w=Math.floor(column)-5,h=Math.floor(pitch)-(sport?6:11), compact=h<95;
        plate(cv,bg.armor,x,y,w,h);
        cv.fillRect(x+2,y+9,4,h-18,i%3===0?p.amber:p.green);
        const head=compact?11:16, lh=y+(compact?18:27);
        label(cv,'['+m.label+']',x+13,lh,head,p.ink,'left',w*(compact?.48:.67));
        label(cv,m.unit,compact?x+14:x+w-13,compact?lh+16:lh,compact?9:12,p.amber,compact?'left':'right');
        const mw=Math.min(w-28,sport?155:215), mh=compact?5:9;
        const cells=meter(cv,x+14,y+h-mh-7,mw,mh,Math.min(24,Math.floor(mw/4)),false,p);
        return {m,x:x+w-14,y:y+h-mh-14,size:Math.min(compact?31:60,h*.51),limit:w*(compact?.43:.86),cells};
    });
}
function tyreBay(cv,r,card,bg,sport) {
    const {car,p}=bg, x=Math.round(r.x+r.w/2), y=Math.round(r.y+r.h*.51);
    cv.blit(car,x-Math.floor(car.w/2),y-Math.floor(car.h/2));
    brackets(cv,x,y,car.w/2+3,car.h/2+8,sport?10:16,3,p.amber);
    for (const sign of [-1,1]) {
        const bx=x+sign*(car.w/2+3);
        cv.line(bx,y-car.h/2-8,bx-sign*7,y-car.h/2-8,3,p.green);
    }
    const podW=Math.min(sport?68:96,Math.floor((r.w-car.w)/2)-8);
    const pods=['FL','FR','RL','RR'].map((name,i) => {
        const dx=i%2?1:-1, sy=Math.round(y+(i<2?-.285:.285)*car.h);
        const wx=Math.round(x+dx*(car.w/2-4));
        const keys=[];
        if (card.pressure) keys.push(metrics.get('pressure'+name));
        if (card.temperature) keys.push(metrics.get('tyre'+name));
        const row=sport?36:48,h=24+keys.length*row,top=Math.round(sy-h/2);
        const left=dx<0 ? x-Math.ceil(car.w/2)-7-podW : x+Math.ceil(car.w/2)+7;
        plate(cv,bg.armor,left,top,podW,h);
        const gaugeX=dx<0 ? left+4 : left+podW-9;
        const right=left+podW-(dx<0?5:13),limit=podW-18;
        label(cv,name,right,top+16,sport?10:13,p.green,'right');
        const readings=keys.map((m,j) => {
            const by=top+21+(j+1)*row;
            label(cv,m.unit,right,by-2,9,p.amber,'right');
            return {m,x:right,y:by-14,size:sport?20:29,limit};
        });
        const cells=meter(cv,gaugeX,top+9,5,h-18,10,true,p);
        return {readings,cells,heat:'tyre'+name,wheel:[wx-3,sy-(sport?10:15),6,sport?20:30]};
    });
    label(cv,'THERMAL // LOCK',x,y+car.h/2+31,sport?10:13,p.green,'center');
    return {pods,scan:{x,y,w:car.w,h:car.h}};
}
function radar(cv,r,bg,sport) {
    const p=bg.p,x=Math.round(r.x+r.w/2),y=Math.round(r.y+r.h*.39);
    const rad=Math.floor(Math.min(r.w*.36,r.h*.205)),edge=rad+12,cut=Math.round(edge*.52);
    const oct=[];
    for (const [a,b] of [[-cut,-edge],[cut,-edge],[edge,-cut],[edge,cut],[cut,edge],[-cut,edge],[-edge,cut],[-edge,-cut]])
        oct.push([x+a,y+b]);
    cv.convex(oct,p.armor);
    cv.polyline(oct.concat([oct[0]]),2,p.violet);
    for (const scale of [.5,1]) {
        const points=[];
        for (let i=0;i<=80;i++) {
            const a=i*Math.PI/40;
            points.push([x+Math.cos(a)*rad*scale,y+Math.sin(a)*rad*scale]);
        }
        cv.polyline(points,scale===1?1.6:1,scale===1?'#62A78A':'#4C786B');
    }
    cv.line(x-rad,y,x+rad,y,1,'#547367');
    cv.line(x,y-rad,x,y+rad,1,'#547367');
    for (let i=-9;i<=9;i++) {
        const delta=rad*i/10,len=i%5===0?5:2;
        cv.line(x+delta,y-len,x+delta,y+len,1,p.green);
        cv.line(x-len,y+delta,x+len,y+delta,1,p.green);
    }
    label(cv,'1.0G',x+7,y-rad+16,9,p.ink);
    label(cv,'0.5G',x+5,y-rad*.5+13,9,p.ink);
    brackets(cv,x,y,edge-2,edge-2,12,3,p.green);
    const directions=[[-1,'gLong','FWD'],[1,'gLong','AFT'],[1,'gLat','L'],[-1,'gLat','R']].map(([sign,key,title],i)=>{
        const cx=r.x+(i+.5)*r.w/4,baseline=y+edge+(sport?45:53);
        label(cv,title,cx,baseline-22,10,p.green,'center');
        return {sign,key,x:cx,y:baseline,size:sport?15:19,limit:r.w/4-4};
    });
    const w=Math.min(r.w-12,250),h=sport?82:103,bottom=r.y+r.h-5,top=bottom-h;
    plate(cv,bg.armor,x-w/2,top,w,h);
    brackets(cv,x,top+h/2,w/2-4,h/2-4,12,3,p.amber);
    label(cv,'[TOTAL G]',x,top+20,13,p.amber,'center');
    return {x,y,rad,edge,directions,total:{x,y:bottom-9,size:sport?44:59,limit:w-24}};
}
function compose(display,mode,layout,meta) {
    const decode = a => ({w:a.w,h:a.h,d:zlib.inflateSync(Buffer.from(a.rgba,'base64'))});
    const p=meta.palette,bg={car:decode(meta.chassis),armor:decode(meta.armor),p};
    const rects=sections(mode,layout),sport=mode==='sport';
    const titles={tyres:'THERMAL BAY',g:'G VECTOR',data:'TELEMETRY CORE',carplay:'MAP'};
    const plans=layout.columns.map((card,i)=>{
        const r=rects[i];
        display.fillRect(r.x,r.y,5,17,p.green);
        label(display,titles[card.type],r.x+12,r.y+17,sport?16:20,p.ink);
        display.line(r.x,r.y+25,r.x+r.w-4,r.y+25,1,'#8A7696');
        if (card.type==='tyres') return tyreBay(display,r,card,bg,sport);
        if (card.type==='g') return {radar:radar(display,r,bg,sport)};
        if (card.type==='data') return {bank:telemetry(display,r,card,capacity(mode,layout,i),bg,sport)};
        const hole=windowRect(r);
        display.fillRect(hole.x,hole.y,hole.w,hole.h,'#100E19');
        label(display,'MAP WAITING',hole.x+hole.w/2,hole.y+hole.h/2,15,p.ink,'center');
        return {hole};
    });
    return plans;
}

function tintLayer(d,{cube,steel}) {
    for (let i=0;i<d.length;i+=4) {
        const r=d[i],g=d[i+1],b=d[i+2];
        const lo=Math.min(r,g,b),hi=Math.max(r,g,b),mid=r+g+b-lo-hi;
        const primary=cube[hi===r?0:hi===g?1:2];
        const secondary=cube[lo===b?3:lo===g?4:5];
        const shadow=lo*(1-hi/255);
        for (let c=0;c<3;c++) {
            const chroma=(primary[c]*(hi-mid)+secondary[c]*(mid-lo))/255;
            d[i+c]=Math.min(255,Math.round(lo+steel[c]*shadow+chroma));
        }
    }
}

function build(cv,mode,config) {
    const bg=background(mode), {preset,palette}=bg.meta, layout=config.modes[mode];
    const display=new cv.constructor(cv.w,cv.h), variant=unitPalettes[config.theme];
    let plans,base;
    if (preset.key===JSON.stringify([layout.primary,layout.columns])) {
        plans=preset.plans;
        base=bg.base;
    } else {
        if (!bg.clean) {
            // Restore the original hangar behind the baked instruments for movable slots.
            bg.clean=zlib.inflateSync(Buffer.from(preset.underlay,'base64'));
            for (let i=0;i<bg.clean.length;i++) bg.clean[i]^=bg.base[i];
        }
        display.d.set(bg.clean);
        plans=compose(display,mode,layout,bg.meta);
        base=display.d.slice();
    }
    const p=Object.assign({stripe:'#2B201C',stripeLight:palette.amber,beam:null,
        pulse:[85,235,154,163,-53,-86],envelope:'#7F6997',core:'#FFF6C8'},palette,variant);
    if (variant) {
        display.d.set(base);
        tintLayer(display.d,variant);
        const head=mode==='sport'?36:44;
        const top=Math.floor((head-13)/2), badge=(top*cv.w+223)*4;
        display.fillRect(163,top,131,13,Array.from(display.d.subarray(badge,badge+4)));
        label(display,themeFor(config).en,224,top+13,13,p.ink,'center');
        stripes(display,p,head/2-4,0);
        base=display.d.slice();
        // The preset plans are shared by every unit. Copy before changing live meter colors.
        if (plans===preset.plans) plans=JSON.parse(JSON.stringify(plans));
        for (const plan of plans) for (const meter of plan.bank||plan.pods||[])
            for (const cell of meter.cells)
                cell.color=cell.color===palette.green?p.green:cell.color===palette.amber?p.amber:p.crimson;
    }
    p.beamGlow=p.beam?p.beam+'38':'#51EC9F38';
    p.beamCore=p.beam?p.beam+'CA':'#79FFBCCA';
    p.halo=variant?p.green+'45':'#FFB34545';
    return {plans,p,display,base};
}
function stripes(cv,p,top,shift) {
    for (let j=0;j<8;j++) {
        cv.fillRect(12,top+j,126,1,p.stripe);
        for (let x=-12;x<126;x+=13) {
            const left=x+(13-(shift+j)%13)%13;
            const a=Math.max(0,left),b=Math.min(126,left+6);
            if (b>a) cv.fillRect(12+a,top+j,b-a,1,p.stripeLight);
        }
    }
}

function ambient(cv,plans,p,ms,sport) {
    stripes(cv,p,sport?14:18,Math.floor(ms/45)%13);
    for (const plan of plans) {
        if (plan.scan) {
            const {x,y,w,h}=plan.scan;
            const row=Math.round(y-h/2+5+(ms%5200)/5200*(h-10));
            cv.fillRect(x-w/2+2,row-3,w-4,3,p.beamGlow);
            cv.fillRect(x-w/2+2,row,w-4,2,p.beamCore);
        }
        if (plan.radar) {
            const {x,y,edge}=plan.radar,t=(1+Math.cos(ms*Math.PI/1150))/2;
            brackets(cv,x,y,edge-2,edge-2,9,2,[Math.round(p.pulse[0]+p.pulse[3]*t),
                Math.round(p.pulse[1]+p.pulse[4]*t),Math.round(p.pulse[2]+p.pulse[5]*t),255]);
        }
    }
}
function target(cv,g,data,total,anim,draw,p) {
    if (!Number.isFinite(total) && !anim) return;
    const {x,y,rad}=g;
    const pos=(lat,lon)=>draw.gPosition(lat,lon,x,y,rad);
    let [u,v]=Number.isFinite(total)?pos(data.gLat,data.gLong):[x,y];
    if (anim) {
        const a=anim.orbit*Math.PI*2, reach=anim.rise*rad;
        u=(x+Math.sin(a)*reach)*(1-anim.settle)+u*anim.settle;
        v=(y-Math.cos(a)*reach)*(1-anim.settle)+v*anim.settle;
    } else {
        const envelope=(data.gEnvelope||[]).map(pt=>pos(pt.lat,pt.long));
        if (envelope.length>1) cv.polyline(envelope.concat([envelope[0]]),1,p.envelope);
        const trail=data.gTrail||[];
        for (let i=1;i<trail.length;i++) cv.line(...pos(trail[i-1].lat,trail[i-1].long),
            ...pos(trail[i].lat,trail[i].long),1,style.opacity(p.green,.15+.4*(1-trail[i].age/2000)));
    }
    cv.line(x,y,u,v,1.5,p.green);
    style.diamond(cv,u,v,11,p.halo);
    style.diamond(cv,u,v,7,p.amber);
    style.diamond(cv,u,v,3,p.core);
}
function render(cv,data,config,draw,mode,skin) {
    const key=JSON.stringify(config), slot=config.theme+mode;
    if (!scenes[slot] || scenes[slot].key!==key) scenes[slot]=Object.assign(build(cv,mode,config),{key});
    const scene=scenes[slot],{plans,p,display}=scene;
    const total=data.valid&&Number.isFinite(data.gLat)&&Number.isFinite(data.gLong)?Math.hypot(data.gLat,data.gLong):NaN;
    const sample=k=>k==='gTotal'?total:data.valid?data[k]:null;
    const anim=data.intro<1?style.motion(data.intro,'mecha'):null;
    const digits=[];
    function reading(q) {
        const m=q.m,v=sample(m.key),t=style.tintFor(m.key,v,config,skin);
        digits.push([fmt(v,m.decimals),q,t===skin.text?p.ink:t,'right']);
    }
    plans.forEach(plan=>{
        if (plan.bank) plan.bank.forEach(reading);
        if (plan.pods) plan.pods.forEach(pod=>pod.readings.forEach(reading));
        if (plan.radar) {
            plan.radar.directions.forEach(q=>{
                const v=sample(q.key);
                digits.push([fmt(Number.isFinite(v)?Math.max(0,v*q.sign):NaN,2)+'g',q,p.ink,'center']);
            });
            digits.push([fmt(total,2)+'g',plan.radar.total,p.ink,'center']);
        }
    });
    const status=data.valid?'':data.stale?'DATA STALE':'NO DATA';
    const textKey=digits.map(([s,q,color])=>s+color).join('/')+status;
    if (textKey!==scene.textKey) {
        display.d.set(scene.base);
        digits.forEach(([s,q,color,align])=>number(display,s,q.x,q.y,q.size,color,{align,limit:q.limit}));
        if (status) label(display,status,cv.w-16,cv.h-3,10,p.amber,'right');
        scene.textKey=textKey;
    }
    cv.d.set(display.d);
    if (cv._onText) digits.forEach(([s,q,c,a])=>cv._onText(s,q.x,q.y,q.size,c,{font:'mecha-stencil',align:a}));
    if (!anim && Number.isFinite(data.ambientMs)) ambient(cv,plans,p,data.ambientMs,mode==='sport');
    plans.forEach(plan=>{
        if (plan.bank) plan.bank.forEach(({m,cells})=>illuminate(cv,cells,
            style.sweepLevel(style.fraction(sample(m.key),m.min,m.max),anim)));
        if (plan.radar) target(cv,plan.radar,data,total,anim,draw,p);
        if (plan.pods) plan.pods.forEach(({heat,cells,wheel,readings},i)=>{
            const live=style.fraction(sample(heat),0,100)||0;
            const level=anim?anim.wheels[i]*(1-anim.settle)+live*anim.settle:live;
            illuminate(cv,cells,level);
            const tints=readings.map(({m})=>style.tintFor(m.key,sample(m.key),config,skin));
            const tint=[skin.hot,skin.warn,skin.low].find(t=>tints.includes(t))||p.green;
            cv.fillRect(...wheel,style.opacity(level>.88?p.crimson:level>.68?p.amber:tint,Math.min(1,level*1.8)));
        });
        if (plan.hole && data.carplayState==='ready' && (!anim||data.keepCarplay) && !data.introActive) {
            const {x,y,w,h}=plan.hole;
            for (let j=y;j<y+h;j++) cv.d.fill(0,(j*cv.w+x)*4,(j*cv.w+x+w)*4);
        }
    });
}
module.exports={render,viewport,compose};
