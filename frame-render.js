'use strict';
const fs=require('fs'), path=require('path'), zlib=require('zlib');
const {catalog,capacity}=require('./settings');
const {motion,sweepLevel,fraction,tintFor,opacity}=require('./cluster-draw');
const {number,label}=require('./frame-font');
const metrics=new Map(catalog.map(m=>[m.key,m]));
let scenes={};
function sections(mode,layout) {
    const sport=mode==='sport', w=sport?840:1040, inset=sport?12:18, gap=sport?8:16;
    const weights=layout.columns.map((c,i)=>1+(c.type==='tyres'?.17:0)+(i===layout.primary?.1:0));
    const sum=weights.reduce((a,b)=>a+b), room=w-2*inset-gap*(weights.length-1);
    let x=inset;
    return weights.map((n,i)=>{
        const width=i===weights.length-1?w-inset-x:Math.round(room*n/sum);
        const rect={x,w:width,y:sport?88:114,h:sport?420:470};
        x+=width+gap;
        return rect;
    });
}
function windowRect(r) {
    return {x:r.x+3,y:r.y+12,w:4*Math.floor((r.w-6)/4),h:4*Math.floor((r.h-15)/4)};
}
const viewport=(mode,layout,i)=>windowRect(sections(mode,layout)[i]);
function bracket(cv,x,y,w,h,p) {
    cv.fillRect(x,y,w,h,'#090A10C7');
    cv.line(x+6,y,x+w-6,y,1,p[0]);
    for (const side of [-1,1]) {
        const a=side<0?x:x+w-1;
        cv.polyline([[a-side*8,y],[a,y+5],[a,y+14]],1.4,p[1]);
        cv.polyline([[a,y+h-11],[a,y+h-4],[a-side*5,y+h-1],[a-side*15,y+h-1]],1,p[0]);
    }
}
function bus(cv,r,card,cap,p,sport) {
    const keys=card.metrics.slice(0,cap), lanes=Math.ceil(keys.length/7)||1, rows=Math.ceil(keys.length/lanes);
    const pitch=Math.min((r.h-35)/rows,sport?115:146), width=Math.floor(r.w/lanes)-4;
    const start=r.y+Math.round((r.h-rows*pitch)/2);
    if (!rows) label(cv,'NO METRICS',r.x+8,r.y+45,12,p[1]);
    if (keys.length<card.metrics.length) label(cv,'+'+(card.metrics.length-keys.length),r.x+r.w,r.y+r.h,10,p[1],'right');
    return keys.map((key,i)=>{
        const m=metrics.get(key), x=r.x+Math.floor(i/rows)*(width+4), y=start+Math.round((i%rows)*pitch);
        const h=Math.floor(pitch)-(sport?7:12), compact=h<90;
        bracket(cv,x,y,width,h,p);
        label(cv,m.label,x+9,y+(compact?17:28),compact?10:15,'#DFEAF4','left',width*(compact?.48:.7));
        label(cv,m.unit,compact?x+9:x+width-10,y+(compact?33:28),compact?9:11,p[1],compact?'left':'right');
        const rail={x:x+10,y:y+h-8,w:width-20,color:p[i%3]};
        cv.fillRect(rail.x,rail.y,rail.w,2,'#425061');
        for(let j=0;j<=10;j++) cv.fillRect(rail.x+Math.round((rail.w-1)*j/10),rail.y+2,1,3,p[0]);
        return {m,x:x+width-10,y:y+h-16,size:compact?Math.min(29,h*.53):Math.min(57,h*.48),
            limit:width*(compact?.47:.85),rail};
    });
}
function datum(r) {return [Math.round(r.x+r.w/2),Math.round(r.y+r.h*.49)];}
function chassisDatum(mode,layout,i) {return datum(sections(mode,layout)[i]);}
function tyres(cv,r,card,car,p,sport) {
    const [x,y]=datum(r);
    cv.line(r.x+6,y,r.x+r.w-6,y,1,'#91B7CA83');
    cv.line(x,y-car.h/2-20,x,y+car.h/2+20,1,p[0]);
    for(let j=-3;j<=3;j++) cv.line(x-4,y+j*car.h/6,x+4,y+j*car.h/6,1,p[1]);
    cv.blit(car,x-Math.floor(car.w/2),y-Math.floor(car.h/2));
    const w=Math.min(sport?75:96,Math.floor((r.w-car.w)/2)-8), row=sport?32:41;
    const pods=['FL','FR','RL','RR'].map((id,i)=>{
        const side=i%2?1:-1,cy=Math.round(y+(i<2?-.29:.29)*car.h);
        const keys=[];
        if(card.pressure) keys.push(metrics.get('pressure'+id));
        if(card.temperature) keys.push(metrics.get('tyre'+id));
        const h=26+row*keys.length, top=Math.round(cy-h/2);
        const left=x+side*(Math.ceil(car.w/2)+7)-(side<0?w:0);
        bracket(cv,left,top,w,h,p);
        label(cv,id,left+6,top+14,10,p[1]);
        const readings=keys.map((m,j)=>{
            const bottom=top+17+(j+1)*row;
            label(cv,m.unit,left+w-6,bottom,8,p[1],'right');
            return {m,x:left+w-6,y:bottom-11,size:sport?17:25,limit:w-12};
        });
        return {readings,heat:'tyre'+id,bar:[left+5,top+h-5,w-10],wheel:[x+side*(car.w/2-3)-2,cy-10,4,20]};
    });
    return {pods,scan:{x,y,w:car.w,h:car.h}};
}
function arc(cv,x,y,r,start,end,width,color) {
    const points=[],n=Math.max(2,Math.ceil(Math.abs(end-start)/5));
    for(let i=0;i<=n;i++) {
        const a=(start+(end-start)*i/n)*Math.PI/180;
        points.push([x+Math.cos(a)*r,y+Math.sin(a)*r]);
    }
    cv.polyline(points,width,color);
}
function attitude(cv,r,p,sport) {
    const x=Math.round(r.x+r.w/2), y=Math.round(r.y+r.h*.39), rad=Math.floor(Math.min(r.w*.39,r.h*.23));
    cv.circle(x,y,rad+6,'#090A10C7');
    for(const side of [0,180]) {
        for(const rr of [rad,rad-5,rad*.61]) arc(cv,x,y,rr,side-59,side+59,rr===rad?2:1,rr===rad?p[0]:'#657F92');
        for(let a=-54;a<=54;a+=9) {
            const t=(a+side)*Math.PI/180, dx=Math.cos(t),dy=Math.sin(t),len=a%18===0?8:4;
            cv.line(x+dx*(rad-7),y+dy*(rad-7),x+dx*(rad-7-len),y+dy*(rad-7-len),1,p[1]);
        }
    }
    for(let j=-3;j<=3;j++) for(const side of [-1,1]) {
        const u=x+side*(j===0?rad*.65:j%2?15:25),v=y+j*rad*.18;
        cv.line(x+side*5,v,u,v,1,j===0?p[1]:'#72909D');
        cv.line(u,v,u,v+2,1,p[0]);
    }
    label(cv,'1.0 G',x,y-rad+7,9,p[1],'center');
    const base=y+rad+35;
    cv.fillRect(r.x+2,base-25,r.w-4,38,'#090A10C7');
    const directions=[['FWD','gLong',-1],['AFT','gLong',1],['L','gLat',1],['R','gLat',-1]].map(([s,key,sign],i)=>{
        const u=r.x+(i+.5)*r.w/4;
        label(cv,s,u,base-11,9,p[1],'center');
        return {key,sign,x:u,y:base+8,size:sport?13:16,limit:r.w/4-6};
    });
    const w=Math.min(r.w-22,220), h=sport?64:80, top=r.y+r.h-h;
    bracket(cv,x-w/2,top,w,h,p);
    label(cv,'TOTAL G',x,top+15,10,p[1],'center');
    return {x,y,rad,directions,total:{x,y:top+h-8,size:sport?32:43,limit:w-20}};
}
function compose(cv,mode,layout,meta) {
    const p=meta.palette,car=Object.assign({},meta.chassis,{d:zlib.inflateSync(Buffer.from(meta.chassis.rgba,'base64'))});
    const rects=sections(mode,layout),sport=mode==='sport';
    return layout.columns.map((card,i)=>{
        const r=rects[i];
        cv.fillRect(r.x,r.y-(sport?16:20),sport?88:110,sport?21:25,'#090A10C7');
        label(cv,{tyres:'CHASSIS',g:'ATTITUDE',data:'CORE BUS',carplay:'CARPLAY'}[card.type],
            r.x+4,r.y,sport?13:16,'#F0F7FF');
        cv.line(r.x,r.y+6,r.x+r.w-1,r.y+6,1,p[0]);
        if(card.type==='tyres') return tyres(cv,r,card,car,p,sport);
        if(card.type==='g') return {g:attitude(cv,r,p,sport)};
        if(card.type==='data') return {bank:bus(cv,r,card,capacity(mode,layout,i),p,sport)};
        const hole=windowRect(r);
        cv.fillRect(hole.x,hole.y,hole.w,hole.h,'#090A10');
        label(cv,'MAP WAITING',hole.x+hole.w/2,hole.y+hole.h/2,14,p[1],'center');
        return {hole};
    });
}
function build(cv,mode,config,key) {
    const stem='./assets/themes/'+config.theme.replace('_','-')+'-'+mode+'-bg';
    const meta=require(stem+'.json'),base=zlib.inflateSync(fs.readFileSync(path.join(__dirname,stem+'.rgba.z')));
    const layout=config.modes[mode],display=new cv.constructor(cv.w,cv.h);
    const patch=meta.underlay;
    display.d.set(base);
    display.copyRows({w:patch.w,h:patch.h,d:zlib.inflateSync(Buffer.from(patch.rgba,'base64'))},patch.x,patch.y);
    const plans=compose(display,mode,layout,meta);
    base.set(display.d);
    return {key,base,display,plans,p:meta.palette};
}
function heading(cv,p,ms,sport) {
    const y=sport?18:22, left=cv.w/2-100,shift=Math.floor(ms/130)%40;
    cv.fillRect(left,y,200,8,'#101B26');
    for(let i=-5;i<5;i++) for(let j=0;j<4;j++){
        const x=100+i*40+j*10+shift;
        if(x>=0&&x<200) cv.fillRect(left+x,y,1,j?3:7,j?p[0]:p[1]);
    }
}
function signature(cv,g,p,theme,ms) {
    const {x,y,rad}=g,t=(1+Math.sin(ms*Math.PI/1500))/2;
    for(const side of [-1,1]) {
        if(theme==='frame_78') {
            for(const sy of [-1,1]) {
                const u=x+side*rad*.52,v=y+sy*rad*.85;
                cv.line(u,v,u+side*5,v-sy*4,2,opacity(p[1],.3+.7*t));
            }
        } else {
            const u=x+side*(rad+3);
            cv.fillRect(u,y-14,2,28,opacity(p[0],theme==='frame_uni'?.25+.65*t:.35));
            if(theme==='frame_zero') cv.fillRect(u-1,y-14+Math.round(t*22),4,5,p[0]);
        }
    }
}
function render(cv,data,config,draw,mode,skin) {
    const key=JSON.stringify(config);
    if(!scenes[mode]||scenes[mode].key!==key) scenes[mode]=build(cv,mode,config,key);
    const {display,base,plans,p}=scenes[mode], scene=scenes[mode];
    const anim=data.intro<1?motion(data.intro):null,ms=Number.isFinite(data.ambientMs)&&!anim?data.ambientMs:null;
    const total=data.valid&&Number.isFinite(data.gLat)&&Number.isFinite(data.gLong)?Math.hypot(data.gLat,data.gLong):null;
    const value=k=>k==='gTotal'?total:data.valid?data[k]:null;
    const digits=[];
    function digit(q,v,n,c,align,suffix='') {digits.push([(Number.isFinite(v)?v.toFixed(n):'--')+suffix,q,c,align]);}
    function reading(q) {const v=value(q.m.key);digit(q,v,q.m.decimals,tintFor(q.m.key,v,config,skin),'right');}
    for(const plan of plans) {
        if(plan.bank) plan.bank.forEach(reading);
        if(plan.pods) plan.pods.forEach(pod=>pod.readings.forEach(reading));
        if(plan.g) {
            for(const q of plan.g.directions) {
                const v=value(q.key);
                digit(q,Number.isFinite(v)?Math.max(0,v*q.sign):null,2,skin.text,'center','g');
            }
            digit(plan.g.total,total,2,skin.text,'center','g');
        }
    }
    const status=data.valid?'':data.stale?'DATA STALE':'NO DATA';
    const signatureKey=digits.map(d=>d[0]+d[2]).join('/')+status;
    if(scene.digits!==signatureKey) {
        display.d.set(base);
        for(const [s,q,c,a] of digits) number(display,s,q.x,q.y,q.size,c,a,q.limit,p[1]);
        if(status) label(display,status,cv.w-12,cv.h-3,10,p[1],'right');
        scene.digits=signatureKey;
    }
    cv.d.set(display.d);
    if(cv._onText) for(const [s,q,c,a] of digits) cv._onText(s,q.x,q.y,q.size,c,{align:a,font:'frame',limit:q.limit});
    if(ms!==null) heading(cv,p,ms,mode==='sport');
    for(const plan of plans) {
        if(plan.bank) for(const {m,rail} of plan.bank) {
            const level=sweepLevel(fraction(value(m.key),m.min,m.max),anim),w=Math.round(rail.w*level);
            if(w>0) {
                cv.fillRect(rail.x,rail.y,w,2,rail.color);
                for(let n=10;n<w;n+=10) cv.fillRect(rail.x+n,rail.y,1,2,'#273440');
                cv.fillRect(rail.x+w-2,rail.y-2,2,6,'#EDF8FF');
            }
        }
        if(plan.pods) {
            plan.pods.forEach(({heat,wheel,bar},i)=>{
                const live=fraction(value(heat),0,100)||0;
                const level=anim?anim.wheels[i]*(1-anim.settle)+live*anim.settle:live;
                cv.fillRect(...wheel,opacity(p[0],level));
                for(let n=0;n<Math.round(level*10);n++) for(const dy of [0,2])
                    cv.fillRect(bar[0]+n*bar[2]/10,bar[1]+dy,Math.max(1,bar[2]/10-2),1,p[1]);
            });
            if(ms!==null) {
                const {x,y,w,h}=plan.scan, row=Math.floor(y-h/2+3+(ms%6800)/6800*(h-7));
                cv.fillRect(x-w/2+2,row,w-4,2,opacity(p[0],.55));
                cv.fillRect(x-w/2+2,row+1,w-4,1,p[0]);
            }
        }
        if(plan.g) {
            const g=plan.g,{x,y,rad}=g;
            if(ms!==null) signature(cv,g,p,config.theme,ms);
            if(total!==null||anim) {
                let [u,v]=total!==null?draw.gPosition(data.gLat,data.gLong,x,y,rad-9):[x,y];
                if(anim) {
                    const a=anim.orbit*Math.PI*2, reach=anim.rise*(rad-9);
                    u=(x+Math.sin(a)*reach)*(1-anim.settle)+u*anim.settle;
                    v=(y-Math.cos(a)*reach)*(1-anim.settle)+v*anim.settle;
                    for(const side of [0,180]) arc(cv,x,y,rad-3,side-58,side-58+116*anim.rise,1.5,opacity(p[1],1-anim.settle));
                }
                cv.convex([[u,v-7],[u+8,v+5],[u-8,v+5]],p[0]);
                cv.polyline([[u-8,v+5],[u,v-7],[u+8,v+5]],2,'#F4FAFF');
                cv.convex([[u-4,v+5],[u,v+1],[u+4,v+5]],'#182331');
            }
        }
        if(plan.hole&&data.carplayState==='ready'&&(!anim||data.keepCarplay)&&!data.introActive) {
            const {x,y,w,h}=plan.hole;
            for(let j=y;j<y+h;j++) cv.d.fill(0,(j*cv.w+x)*4,(j*cv.w+x+w)*4);
        }
    }
}
function release() {
    scenes = {};
}

module.exports={release,render,chassisDatum,viewport};
