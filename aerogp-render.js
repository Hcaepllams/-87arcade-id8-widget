'use strict';
const fs=require('fs'), path=require('path'), zlib=require('zlib');
const {applyFactoryPixels}=require('./themes');
const {catalog,capacity}=require('./settings');
const {motion,sweepLevel,fraction,tintFor,opacity}=require('./cluster-draw');
const {number,label}=require('./aerogp-font');
const metrics=new Map(catalog.map(m=>[m.key,m]));
let scenes={};
const pearl='#F1F6FF', mint='#56E9CC', muted='#A8C3DB', amber='#FFDC3D';
const spectrum=['#376BF2','#328DFF','#2DE6AF','#FFE041','#FFA231','#FB3450'];
function screen(meta,layout,i) {
    const names=layout.columns.length===1?['center']:layout.columns.length===2?['left','right']:['left','center','right'];
    return meta.regions[names[i]].rect;
}
function metadata(mode) {return require('./assets/themes/aerogp-'+mode+'-bg.json');}
function windowRect(r) {
    return {x:r.x,y:r.y,w:4*Math.floor(r.w/4),h:4*Math.floor(r.h/4)};
}
const viewport=(mode,layout,i)=>windowRect(screen(metadata(mode),layout,i));
function powerCurve(cv,rail,level,lit) {
    const count=20, step=rail.w/count;
    for(let i=0;i<count*level;i++) {
        const height=rail.h+(i>=16?1:0), width=Math.min(1,count*level-i)*(step-1.5);
        cv.fillRect(rail.x+i*step,rail.y-height,width,height,
            lit?spectrum[Math.min(5,Math.floor(i*6/count))]:'#1E3047');
    }
}
function header(cv,r,name) {
    label(cv,name,r.x+2,r.y+11,11,mint);
    const start=r.x+76;
    cv.line(start,r.y+7,r.x+r.w-3,r.y+7,1,'#315688');
}
function bus(cv,r,card,cap) {
    header(cv,r,'CORE');
    const keys=card.metrics.slice(0,cap), lanes=Math.ceil(keys.length/7)||1, rows=Math.ceil(keys.length/lanes);
    if(!rows) label(cv,'NO METRICS',r.x+4,r.y+36,12,muted);
    if(keys.length<card.metrics.length) label(cv,'+'+(card.metrics.length-keys.length),r.x+r.w-2,r.y+11,10,mint,'right');
    const pitch=(r.h-18)/rows,width=Math.floor(r.w/lanes);
    return keys.map((key,i)=>{
        const m=metrics.get(key), x=r.x+Math.floor(i/rows)*width, y=r.y+16+Math.floor((i%rows)*pitch);
        const compact=rows>3, size=Math.min(compact?21:32,pitch*(compact?.49:.53));
        cv.roundRect(x+1,y,width-2,Math.floor(pitch)-4,3,'#060B16BD');
        label(cv,m.label,x+6,y+(compact?14:18),compact?10:13,muted,'left',width*.42);
        label(cv,m.unit,x+width-3,y+(compact?12:14),compact?8:10,muted,'right',width*.13);
        const rail={x:x+3,y:Math.floor(y+pitch-6),w:Math.min(width-7,compact?115:168),h:compact?2:4};
        powerCurve(cv,rail,1,false);
        return {m,x:x+width*(compact?.83:.96),y:compact?rail.y-4:rail.y-7,size,limit:width*(compact?.39:.78),rail};
    });
}
function datum(r) {return [Math.round(r.x+r.w/2),Math.round(r.y+r.h/2+8)];}
const chassisDatum=(mode,layout,i)=>datum(screen(metadata(mode),layout,i));
function tyres(cv,r,card,car) {
    header(cv,r,'GRIP');
    const [x,y]=datum(r);
    cv.blit(car,x-Math.floor(car.w/2),y-Math.floor(car.h/2));
    const w=Math.floor((r.w-car.w)/2)-8;
    const pods=['FL','FR','RL','RR'].map((id,i)=>{
        const side=i%2?1:-1,cy=Math.round(y+(i<2?-.27:.27)*car.h);
        const left=side<0?r.x+2:r.x+r.w-w-2, top=cy-29;
        cv.roundRect(left,top-3,w,62,3,'#060B16BD');
        label(cv,id,left+1,top+9,10,mint);
        cv.line(left+22,top+6,left+w-2,top+6,1,'#315688');
        const keys=[];
        if(card.pressure) keys.push(metrics.get('pressure'+id));
        if(card.temperature) keys.push(metrics.get('tyre'+id));
        const readings=keys.map((m,j)=>{
            const bottom=top+29+j*18;
            label(cv,m.unit,left+w,bottom,8,muted,'right');
            return {m,x:left+w-20,y:bottom,size:16,limit:w-21};
        });
        return {readings,pressure:card.pressure?'pressure'+id:null,heat:'tyre'+id,bar:[left,top+54,w],wheels:(i<2?[.23,.37]:[.78]).map(f=>[
            Math.round(x+side*car.w*(i<2?.43:.41)-car.w*.047),Math.round(y+(f-.5)*car.h-car.h*.035),
            Math.round(car.w*.094),Math.round(car.h*.07)])};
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
function attitude(cv,r) {
    header(cv,r,'G-SCOPE');
    const x=Math.round(r.x+r.w/2), y=Math.round(r.y+r.h*.47);
    const rad=Math.floor(Math.min(r.w*.32,(r.h-66)/2));
    for(const k of [.5,1]) arc(cv,x,y,rad*k,0,360,1,k===1?'#548FFF':mint);
    for(let i=0;i<32;i++) {
        const a=i*Math.PI/16, dx=Math.cos(a), dy=Math.sin(a),len=i%4?2:6;
        cv.line(x+dx*(rad-len),y+dy*(rad-len),x+dx*rad,y+dy*rad,1,i%4?mint:amber);
    }
    cv.line(x-rad,y,x+rad,y,1,'#3665AB');
    cv.line(x,y-rad,x,y+rad,1,'#3665AB');
    label(cv,'0.5',x+5,y-rad/2+9,8,muted);
    label(cv,'1.0 G',x+rad+3,y+3,8,muted,'left',r.w/2-rad-5);
    const directions=[['FWD','gLong',-1],['AFT','gLong',1],['L','gLat',1],['R','gLat',-1]].map(([s,key,sign],i)=>{
        const u=r.x+(i+.5)*r.w/4;
        label(cv,s,u,r.y+r.h-19,9,muted,'center');
        return {key,sign,x:u,y:r.y+r.h-2,size:14,limit:r.w/4-5};
    });
    return {x,y,rad,directions};
}
function compose(cv,mode,layout,meta) {
    const car=Object.assign({},meta.chassis,{d:zlib.inflateSync(Buffer.from(meta.chassis.rgba,'base64'))});
    const bay=meta.regions.bay.rect, cx=bay.x+bay.w/2;
    const total={x:cx+49,y:bay.y+bay.h*.49,size:bay.h*.41,limit:110};
    label(cv,'TOTAL G',cx-14,total.y-4,13,mint,'right');
    const visor=meta.regions.visor.rect;
    label(cv,'AI-87',visor.x+visor.w*.16,visor.y+visor.h*.53,Math.min(12,visor.w*.052),pearl);
    return layout.columns.map((card,i)=>{
        const r=screen(meta,layout,i);
        let plan;
        if(card.type==='tyres') plan=tyres(cv,r,card,car);
        else if(card.type==='g') plan={g:attitude(cv,r)};
        else if(card.type==='data') plan={bank:bus(cv,r,card,capacity(mode,layout,i))};
        else {
            const hole=windowRect(r);
            label(cv,'MAP WAITING',r.x+r.w/2,r.y+r.h/2,13,muted,'center');
            plan={hole};
        }
        if(i===0) plan.total=total;
        return plan;
    });
}
function build(cv,mode,config,key) {
    const stem='./assets/themes/'+config.theme+'-'+mode+'-bg';
    const meta=require(stem+'.json'),base=zlib.inflateSync(fs.readFileSync(path.join(__dirname,stem+'.rgba.z')));
    const layout=config.modes[mode],display=new cv.constructor(cv.w,cv.h);
    display.d.set(base);
    let plans=meta.plans;
    if (JSON.stringify([layout.primary, layout.columns]) === meta.factory.key) {
        applyFactoryPixels(base, meta.factory);
        display.d.set(base);
        plans = meta.factory.plans;
    } else if(JSON.stringify(layout.columns)!==JSON.stringify(meta.columns)||layout.primary!==meta.primary) {
        const restore=zlib.inflateSync(Buffer.from(meta.restore,'base64'));
        for(let i=0;i<base.length;i++) display.d[i]^=restore[i];
        plans=compose(display,mode,layout,meta);
        base.set(display.d);
    }
    return {key,base,display,plans,p:meta.palette,regions:meta.regions};
}
function visor(cv,r,anim,ms,hot) {
    const cx=Math.round(r.x+r.w/2), cy=Math.round(r.y+r.h*.37), radius=Math.round(r.h*.19);
    const color=hot?amber:'#5BFFE0', time=(ms||0)/1000;
    cv.circle(cx,cy,radius,hot?'#541E23':'#0C4038');
    arc(cv,cx,cy,radius,0,360,1.4,color);
    arc(cv,cx,cy,radius*.72,0,360,1,hot?'#EE5145':'#32BD99');
    cv.circle(cx,cy,radius*.46,color);
    cv.circle(cx+2,cy-2,2,'#FFFCEE');
    for(const side of [-1,1]) {
        const x=cx+side*(radius+6);
        cv.convex([[x-3,cy],[x,cy-2],[x+3,cy],[x,cy+2]],side<0?amber:'#FF4257');
        cv.line(x+side*5,cy,x+side*11,cy,1,hot?amber:'#517FFF');
    }
    cv.fillRect(cx-2,cy+3,4,1,opacity('#F8FFF5',.55+.4*Math.cos(time*4)));
    const step=Math.min(11,Math.max(4,Math.floor(r.w/30))), bottom=Math.floor(r.y+r.h*.94), levels=Math.max(2,Math.floor(r.h*.36/2));
    for(let i=0;i<11;i++) {
        const offset=i-5, envelope=1-.075*Math.abs(offset);
        const live=.48+.27*Math.sin(time*3+i*.92)+.20*Math.sin(time*5.1-i*.53);
        const height=levels*envelope*(hot?(anim?1:.88+.12*Math.sin(time*5+i)):live);
        for(let j=0;j<height;j++) {
            const color=hot?(j>=levels*.55?amber:'#FF5242'):j>=levels*.73?amber:j>=levels*.43?'#67EFD4':mint;
            cv.fillRect(cx+offset*step-step/2+1,bottom-j*2,step-2,1,opacity(color,Math.min(1,height-j)));
        }
    }
}
function switches(cv,bay,mode,hot,ms) {
    const w=Math.floor((bay.w-22)/3), gap=5, y=Math.round(bay.y+bay.h*.61), h=Math.floor(bay.h*.37);
    ['CIRCUIT','AERO','BOOST'].forEach((s,i)=>{
        const x=Math.round(bay.x+bay.w/2+(i-1)*(w+gap)-w/2);
        const active=[mode==='road',mode==='sport',hot][i];
        const color=['#73DCFF',mint,amber][i], dim=i===2?'#955457':'#557072';
        cv.roundRect(x,y,w,h,3,active?['#285579','#1B5E43','#9C4237'][i]:'#273236');
        cv.roundRect(x+2,y+2,w-4,h-5,2,active?['#123749','#103F2E','#582723'][i]:'#131C1F');
        cv.fillRect(x+5,y+4,3,h-10,active?color:dim);
        label(cv,s,x+w/2+1,y+h*.70,Math.min(13,h*.57),active?color:dim,'center',w-30);
        if(i===2) cv.circle(x+w-8,y+h/2,2,opacity(hot?amber:mint,ms===null?.64:.58+.40*Math.cos(ms/380)));
    });
}
function render(cv,data,config,draw,mode,skin) {
    const key=JSON.stringify(config);
    if(!scenes[mode]||scenes[mode].key!==key) scenes[mode]=build(cv,mode,config,key);
    const {display,base,plans,p}=scenes[mode], scene=scenes[mode];
    const anim=data.intro<1?motion(data.intro):null,ms=Number.isFinite(data.ambientMs)&&!anim?data.ambientMs:null;
    const total=data.valid&&Number.isFinite(data.gLat)&&Number.isFinite(data.gLong)?Math.hypot(data.gLat,data.gLong):null;
    const value=k=>k==='gTotal'?total:data.valid?data[k]:null;
    // Sample the numeric layer once per ignition. The instruments still settle to live inputs.
    if(!anim || data.intro<scene.lastIntro) scene.ignitionDigits=null;
    scene.lastIntro=data.intro;
    const digits=scene.ignitionDigits || [];
    function digit(q,v,n,c,align,suffix='',alert) {
        digits.push([(Number.isFinite(v)?v.toFixed(n):'--')+suffix,q,c,align,alert]);
    }
    function reading(q) {
        const v=value(q.m.key), tint=tintFor(q.m.key,v,config,skin);
        digit(q,v,q.m.decimals,Number.isFinite(v)?pearl:skin.missing,'right','',
            tint!==skin.text && tint!==skin.missing?tint:null);
    }
    if(!scene.ignitionDigits) for(const plan of plans) {
        if(plan.bank) plan.bank.forEach(reading);
        if(plan.pods) plan.pods.forEach(pod=>pod.readings.forEach(reading));
        if(plan.total) digit(plan.total,total,2,amber,'center','g');
        if(plan.g) {
            for(const q of plan.g.directions) {
                const v=value(q.key);
                digit(q,Number.isFinite(v)?Math.max(0,v*q.sign):null,2,pearl,'center','g');
            }
        }
    }
    if(anim) scene.ignitionDigits=digits;
    const status=data.valid?'':data.stale?'DATA STALE':'NO DATA';
    const signature=status+digits.map(([s,q,c,align,alert])=>s+c+(alert||'')).join('|');
    if(scene.signature!==signature) {
        display.d.set(base);
        if(status) label(display,status,scene.regions.bay.rect.x+5,scene.regions.bay.rect.y+12,9,p[1]);
        for(const [s,q,c,align,alert] of digits) {
            number(display,s,q.x,q.y,q.size,c,align,q.limit);
            if(alert) display.fillRect(q.x+1,q.y-q.size*.65,2,q.size*.45,alert);
        }
        scene.signature=signature;
    }
    cv.d.set(display.d);
    if(cv._onText) for(const [s,q,c,a] of digits) cv._onText(s,q.x,q.y,q.size,c,{align:a,font:'aerogp',limit:q.limit});
    const hot=!!anim||value('boost')>=1.2;
    visor(cv,scene.regions.visor.rect,anim,ms,hot);
    switches(cv,scene.regions.bay.rect,mode,hot,ms);
    for(const plan of plans) {
        if(plan.bank) for(const {m,rail} of plan.bank) {
            powerCurve(cv,rail,sweepLevel(fraction(value(m.key),m.min,m.max),anim),true);
        }
        if(plan.pods) {
            plan.pods.forEach(({pressure,heat,wheels,bar},i)=>{
                const live=fraction(value(heat),0,100)||0;
                const level=anim?anim.wheels[i]*(1-anim.settle)+live*anim.settle:live;
                const heatColor=level<.2?'#51CEE5':level<.60?mint:level<.85?spectrum[3]:spectrum[5];
                for(const wheel of wheels) cv.roundRect(wheel[0],wheel[1],wheel[2],wheel[3],2,opacity(heatColor,level));
                const [bx,by,bw]=bar, end=bw*level;
                if(pressure) cv.fillRect(bx,by-4,bw*sweepLevel(fraction(value(pressure),0,4),anim),1,mint);
                if(end>0) cv.convex([[bx,by+3],[bx+end*.12,by+1],[bx+end*.40,by],
                    [bx+end,by-1],[bx+end*.92,by+2],[bx+end*.68,by+3]],heatColor);
            });
            if(hot) {
                const {x,y,w,h}=plan.scan, tail=y+h/2-1;
                const length=w*(.15+.12*(anim?anim.rise:1));
                for(const side of [-1,1]) {
                    const u=x+side*w*.11;
                    cv.convex([[u-w*.065,tail],[u+w*.065,tail],[u,tail+length+3]],'#1668FF70');
                    cv.convex([[u-w*.05,tail],[u+w*.05,tail],[u,tail+length]],'#387BFF');
                    cv.convex([[u-w*.028,tail],[u+w*.028,tail],[u,tail+length*.72]],'#FFAF43');
                }
            }
            if(ms!==null) {
                const {x,y,w,h}=plan.scan;
                const pos=(ms%4200)/4200;
                const sy=Math.round(y+(pos-.5)*(h-6));
                cv.fillRect(x-w*.40,sy,w*.80,1,'#67F4E8C0');
                cv.fillRect(x-3,sy,6,1,amber);
            }
        }
        if(plan.g) {
            const g=plan.g,{x,y,rad}=g;
            const trail=!anim && data.gTrail || [];
            for(let i=1;i<trail.length;i++) {
                const prev=trail[i-1], cur=trail[i];
                const a=draw.gPosition(prev.lat,prev.long,x,y,rad), b=draw.gPosition(cur.lat,cur.long,x,y,rad);
                cv.line(a[0],a[1],b[0],b[1],2,opacity('#FA6551',.85-.7*cur.age/2000));
            }
            if(total!==null||anim) {
                let [u,v]=total!==null?draw.gPosition(data.gLat,data.gLong,x,y,rad):[x,y];
                if(anim) {
                    const a=anim.orbit*Math.PI*2, reach=anim.rise*rad;
                    u=(x+Math.sin(a)*reach)*(1-anim.settle)+u*anim.settle;
                    v=(y-Math.cos(a)*reach)*(1-anim.settle)+v*anim.settle;
                }
                const dx=u-x,dy=v-y, length=Math.hypot(dx,dy)||1;
                const reach=Math.min(30,length), tx=u-dx/length*reach,ty=v-dy/length*reach;
                cv.line(x,y,tx,ty,1,'#59DDA69C');
                cv.convex([[tx,ty],[u-dy/length*4,v+dx/length*4],[u+dy/length*4,v-dx/length*4]],'#FF5239');
                cv.circle(u,v,7,'#FF303680');
                cv.circle(u,v,4.5,'#FFCF46');
                cv.circle(u,v,2.8,'#FFF8EB');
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

module.exports={release,render,compose,chassisDatum,viewport};
