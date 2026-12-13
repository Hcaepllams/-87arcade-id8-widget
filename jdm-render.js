'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const {catalog, capacity, geometry} = require('./settings');
const {clearSportGutter} = require('./hero-scene');
const {text, textWidth, releaseFont} = require('./font-draw');
const {fraction, motion, sweepLevel, tintFor} = require('./cluster-draw');
const metrics = new Map(catalog.map(m => [m.key,m]));
const themes = path.join(__dirname,'assets/themes');

function hole(r) {
    return {x:r.x+5,y:r.y+34,w:4*Math.floor((r.w-10)/4),h:4*Math.floor((r.h-40)/4)};
}
function point(x,y,r,angle) {
    const a = angle*Math.PI/180;
    return [x+r*Math.sin(a), y-r*Math.cos(a)];
}
function ticks(cv,x,y,r,start,span,count,color) {
    for (let i=0;i<=count;i++) {
        const a=start+span*i/count, major=i%5===0;
        cv.line(...point(x,y,r-(major?8:4),a),...point(x,y,r,a),major?1.6:1,color);
    }
}
function skin(style) {
    const id=style.id, labelFont=id+'-label';
    let scenes={}, last=new WeakMap();
    function label(cv,s,x,y,size,color,align='left',limit=Infinity) {
        const opts={font:labelFont,align};
        text(cv,s,x,y,Math.min(size,size*limit/textWidth(s,size,opts)),color,opts);
    }
    function compose(cv,mode,layout,meta) {
        const sport=mode==='sport', rects=geometry(mode,layout);
        const mid=style.header(cv,mode,label);
        const car={w:meta.carWidth,h:meta.carHeight};
        if(layout.columns.some(c=>c.type==='tyres'))
            car.d=zlib.inflateSync(fs.readFileSync(path.join(themes,id+'-'+mode+'-car.rgba.z')));
        const cards=layout.columns.map((card,i)=>{
            const r=rects[i], cx=r.x+r.w/2;
            if (style.frame) style.frame(cv,r.x,r.y,r.w,r.h);
            else cv.fillRect(r.x,r.y,r.w,r.h,style.panel);
            if (!style.frame) cv.fillRect(r.x,r.y,r.w,29,style.cap);
            cv.fillRect(r.x+9,r.y+28,r.w-18,1,style.rule);
            label(cv,style.titles[card.type],r.x+12,r.y+21,sport?14:17,style.paper);
            if(card.type==='carplay') {
                const v=hole(r);
                cv.fillRect(v.x,v.y,v.w,v.h,style.cap);
                label(cv,'MAP WAITING',cx,v.y+v.h/2,14,style.trim,'center');
                return {r,hole:v};
            }
            if(card.type==='tyres') {
                const x=Math.round(cx-car.w/2),y=Math.round(r.y+(r.h+29-car.h)/2);
                cv.blit(car,x,y);
                const pods=['FL','FR','RL','RR'].map((name,j)=>{
                    const left=j%2===0, side=left?-1:1, axis=x+car.w/2;
                    const w=Math.min(x-r.x,r.x+r.w-x-car.w)-13;
                    const slot=axis+side*(car.w/2+5+w/2);
                    const center=y+car.h*(j<2?.24:.76);
                    const keys=[];
                    if(card.pressure) keys.push('pressure'+name);
                    if(card.temperature) keys.push('tyre'+name);
                    const line=sport?34:43, top=center-(keys.length*line+16)/2;
                    cv.fillRect(slot-w/2,top,w,17,style.cap);
                    label(cv,name,slot,top+13,12,style.trim,'center');
                    const readings=keys.map((key,k)=>{
                        const baseline=top+16+(k+1)*line;
                        label(cv,metrics.get(key).unit,slot,baseline,10,style.trim,'center');
                        return {key,x:slot,y:baseline-11,size:sport?20:27,limit:w-4,center:true};
                    });
                    return {readings,heat:'tyre'+name,x:left?x-4:x+car.w+1,y:Math.round(center-13)};
                });
                return {r,car:{x,y,w:car.w,h:car.h},pods};
            }
            if(card.type==='g') {
                const rad=Math.floor(Math.min(r.w*.40,r.h*.225)), cy=Math.round(r.y+50+rad);
                style.gFace(cv,cx,cy,rad,label);
                const y=cy+rad+32;
                const directions=['FWD','AFT','L','R'].map((s,j)=>{
                    const u=r.x+r.w*(j+.5)/4;
                    label(cv,s,u,y,sport?10:12,style.trim,'center');
                    return {x:u+Math.min(26,r.w/8-3),y:y+22,size:sport?13:16,limit:Math.min(52,r.w/4-6)};
                });
                const w=Math.min(r.w-24,212), bottom=r.y+r.h-10;
                if(style.frame) style.frame(cv,cx-w/2,bottom-62,w,62);
                else {
                    cv.fillRect(cx-w/2,bottom-62,w,62,style.rule);
                    cv.fillRect(cx-w/2+1,bottom-61,w-2,60,style.cap);
                }
                label(cv,'TOTAL G',cx,bottom-44,13,style.trim,'center');
                return {r,g:{x:cx,y:cy,rad,directions,total:{x:cx,y:bottom-7,size:32,limit:w*.70,center:true}}};
            }
            const keys=card.metrics.slice(0,capacity(mode,layout,i));
            const lanes=Math.ceil(keys.length/7)||1, rows=Math.ceil(keys.length/lanes);
            const top=r.y+38, excess=card.metrics.length-keys.length;
            const pitch=(r.h-48-(excess?16:0))/rows;
            if(!rows) label(cv,'NO METRICS',cx,r.y+r.h/2,14,style.trim,'center');
            if(excess) label(cv,'+'+excess,r.x+r.w-8,r.y+r.h-5,11,style.trim,'right');
            const bank=keys.map((key,j)=>{
                const w=(r.w-16)/lanes, x=r.x+8+Math.floor(j/rows)*w, y=top+(j%rows)*pitch;
                return Object.assign({key},style.instrument(cv,x,y,w-3,pitch-5,metrics.get(key),!sport&&rows<=4,label));
            });
            return {r,bank};
        });
        return {cards,mid};
    }
    function build(cv,mode,config,key) {
        const stem=path.join(themes,id+'-'+mode+'-bg'), meta=require(stem+'.json');
        const factory=mode==='road'&&key===meta.factory.key;
        const base=zlib.inflateSync(fs.readFileSync(stem+(factory?'.factory.rgba.z':'.rgba.z')));
        if(factory) return {key,base,plan:meta.factory.plans,token:{}};
        const layer=new cv.constructor(cv.w,cv.h);
        layer.d.set(base);
        if(mode==='sport') clearSportGutter(layer);
        const plan=compose(layer,mode,config.modes[mode],meta);
        return {key,base:layer.d,plan,token:{}};
    }
    function render(cv,data,config,draw,mode,palette) {
        if(id==='touge') palette=Object.assign({},palette,{text:style.paper});
        const layout=config.modes[mode],key=JSON.stringify([layout.primary,layout.columns]);
        if(!scenes[mode]||scenes[mode].key!==key) scenes[mode]=build(cv,mode,config,key);
        const scene=scenes[mode], prev=last.get(cv), initial=!prev||prev.token!==scene.token;
        const state=initial?{token:scene.token,cards:[]}:prev;
        if(initial) { cv.d.set(scene.base); last.set(cv,state); }
        function restore(r) {
            if(initial) return;
            for(let y=r.y; y<r.y+r.h; y++) {
                const o=(y*cv.w+r.x)*4;
                cv.d.set(scene.base.subarray(o,o+r.w*4),o);
            }
        }
        const anim=data.intro<1?motion(data.intro):null, ms=anim?data.intro*1200:data.ambientMs||0;
        const valid=data.valid, total=valid&&Number.isFinite(data.gLat)&&Number.isFinite(data.gLong)?Math.hypot(data.gLat,data.gLong):null;
        const value=k=>k==='gTotal'?total:valid?data[k]:null;
        function digits(q,v,decimals,color,suffix='') {
            const s=Number.isFinite(v)?v.toFixed(decimals):'--';
            style.number(cv,s+suffix,q.x,q.y,q.size,color,q.limit,q.center);
            if(cv._onText) cv._onText(s+suffix,q.x,q.y,q.size,color,{align:q.center?'center':'right',font:id,limit:q.limit});
        }
        function reading(q) {
            const m=metrics.get(q.key), v=value(q.key);
            digits(q,v,m.decimals,tintFor(q.key,v,config,palette));
        }
        const mid=scene.plan.mid;
        if(id==='touge') restore({x:28,y:Math.floor(mid)-10,w:46,h:21});
        else restore({x:Math.floor(cv.w/2)-100,y:Math.floor(mid)-6,w:202,h:14});
        restore({x:cv.w-50,y:Math.floor(mid)-9,w:24,h:18});
        style.lights(cv,mid,ms,anim||valid&&style.warning(data,config));
        scene.plan.cards.forEach((q,index)=>{
            const fields=q.bank || (q.pods && [].concat(...q.pods.map(p=>p.readings))) || [];
            const signature=fields.map(f=>[value(f.key),tintFor(f.key,value(f.key),config,palette)]).join('/');
            const stamp=[signature,valid, data.intro, q.g?data.gLat:null, q.g?data.gLong:null,
                q.hole?data.carplayState:null, q.hole?data.keepCarplay:null,q.hole?data.introActive:null,
                q.car&&Math.abs(value('gLat'))>.35, q.pods?q.pods.map(p=>value(p.heat)).join('/'):null].join('|');
            const changed=state.cards[index]!==stamp || !!cv._onText;
            state.cards[index]=stamp;
            if(changed) restore(q.r);
            else if(q.car) {
                if(id==='touge') return;
                // Only the two tail lamps pulse while chassis telemetry is stationary.
                const c=q.car;
                restore({x:c.x,y:c.y+Math.floor(c.h*.87),w:c.w,h:Math.ceil(c.h*.10)});
            } else if(q.g) {
                const g=q.g,r=g.rad+1;
                restore({x:Math.floor(g.x)-r,y:g.y-r,w:2*r+2,h:2*r+1});
            } else return;
            if(q.bank) for(const row of q.bank) {
                reading(row);
                const m=metrics.get(row.key);
                style.indicator(cv,row,sweepLevel(fraction(value(row.key),m.min,m.max),anim));
            }
            if(q.car) {
                if(changed) q.pods.forEach((pod,index)=>{
                    const car=q.car, inset=Math.round(car.w*.038);
                    const wheelX=car.x+(index%2===0?inset:car.w-inset)-1;
                    const halfHeight=Math.round(car.h*.049);
                    for(const row of pod.readings) {
                        reading(row);
                        const y=pod.y+13+(row.key.startsWith('pressure')?-halfHeight:1);
                        cv.fillRect(wheelX,y,3,halfHeight,tintFor(row.key,value(row.key),config,palette));
                    }
                    const level=sweepLevel(fraction(value(pod.heat),0,100),anim);
                    style.heat(cv,pod,level);
                });
                style.carMotion(cv,q.car,anim||valid&&Math.abs(data.gLat)>.35,ms);
            }
            if(q.g) {
                const g=q.g, unit=id==='touge'?'G':'g';
                if(changed) [value('gLong'),value('gLong'),value('gLat'),value('gLat')].forEach((v,i)=>{
                    digits(g.directions[i],Number.isFinite(v)?Math.max(0,v*[-1,1,1,-1][i]):null,2,style.paper,unit);
                });
                if(changed) digits(g.total,total,2,style.trim,unit);
                if(total!==null||anim) {
                    let [px,py]=total===null?[g.x,g.y]:draw.gPosition(data.gLat,data.gLong,g.x,g.y,g.rad-14);
                    if(anim) {
                        const a=anim.orbit*2*Math.PI, r=(g.rad-14)*anim.rise;
                        px=px*anim.settle+(g.x+r*Math.sin(a))*(1-anim.settle);
                        py=py*anim.settle+(g.y-r*Math.cos(a))*(1-anim.settle);
                    }
                    style.target(cv,g,px,py,total,ms,data,draw,anim);
                }
            }
            if(q.hole && data.carplayState==='ready' && (!anim||data.keepCarplay) && !data.introActive) {
                const v=q.hole;
                for(let y=v.y;y<v.y+v.h;y++) cv.d.fill(0,(y*cv.w+v.x)*4,(y*cv.w+v.x+v.w)*4);
            }
        });
        restore({x:cv.w-120,y:cv.h-16,w:120,h:16});
        if(!valid) label(cv,data.stale?'DATA STALE':'NO DATA',cv.w-14,cv.h-4,11,style.paper,'right');
    }
    return {render,compose,viewport:(mode,layout,i)=>hole(geometry(mode,layout)[i]),
        release(){scenes={};last=new WeakMap();releaseFont(labelFont);}};
}
module.exports={skin,point,ticks};
