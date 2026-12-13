'use strict';
const fs=require('fs'), path=require('path'), zlib=require('zlib');
const {catalog,capacity,sportLeft}=require('./settings');
const {motion,sweepLevel,fraction,tintFor,opacity}=require('./cluster-draw');
const {number,label}=require('./aerogp-font');
const {releaseFont}=require('./font-draw');
const metrics=new Map(catalog.map(m=>[m.key,m]));
let scenes={};
const pearl='#F1F6FF', mint='#56E9CC', muted='#A8C3DB', amber='#FFDC3D';
const spectrum=['#376BF2','#328DFF','#2DE6AF','#FFE041','#FFA231','#FB3450'];
function screen(meta,mode,layout,i) {
    const names=layout.columns.length===1?['center']:layout.columns.length===2?['left','right']:['left','center','right'];
    const name=names[i], r=meta.regions[name].rect;
    if(mode==='road'||name==='right') return r;
    const shift=sportLeft-meta.regions.left.rect.x;
    return Object.assign({},r,{x:r.x+shift,w:name==='center'?r.w-shift:r.w});
}
function metadata(mode) {return require('./assets/themes/aerogp-'+mode+'-bg.json');}
function windowRect(r) {
    return {x:r.x+8,y:r.y+8,w:4*Math.floor((r.w-16)/4),h:4*Math.floor((r.h-16)/4)};
}
const viewport=(mode,layout,i)=>windowRect(screen(metadata(mode),mode,layout,i));
function powerCurve(cv,rail,level,lit) {
    const count=20, step=rail.w/count;
    for(let i=0;i<count*level;i++) {
        const height=rail.h+(i>=16?1:0), width=Math.min(1,count*level-i)*(step-1.5);
        cv.fillRect(rail.x+i*step,rail.y-height,width,height,
            lit?spectrum[Math.min(5,Math.floor(i*6/count))]:'#1E3047');
    }
}
function header(cv,r,name) {
    label(cv,name,r.x+8,r.y+20,15,mint);
    const start=r.x+104;
    cv.line(start,r.y+13,r.x+r.w-8,r.y+13,1,'#315688');
}
function bus(cv,r,card,cap) {
    header(cv,r,'CORE');
    const keys=card.metrics.slice(0,cap), lanes=Math.ceil(keys.length/7)||1, rows=Math.ceil(keys.length/lanes);
    if(!rows) label(cv,'NO METRICS',r.x+4,r.y+36,12,muted);
    if(keys.length<card.metrics.length) label(cv,'+'+(card.metrics.length-keys.length),r.x+r.w-8,r.y+20,10,mint,'right');
    const pitch=(r.h-32)/rows,width=Math.floor(r.w/lanes);
    return keys.map((key,i)=>{
        const m=metrics.get(key), x=r.x+Math.floor(i/rows)*width, y=r.y+28+Math.floor((i%rows)*pitch);
        const compact=rows>3, size=Math.min(compact?21:32,pitch*(compact?.49:.53));
        cv.roundRect(x+1,y,width-2,Math.floor(pitch)-4,3,'#060B16BD');
        label(cv,m.label,x+6,y+(compact?14:18),compact?10:13,muted,'left',width*.42);
        label(cv,m.unit,x+width-3,y+(compact?12:14),compact?8:10,muted,'right',width*.13);
        const rail={x:x+3,y:Math.floor(y+pitch-6),w:Math.min(width-7,compact?115:168),h:compact?2:4};
        powerCurve(cv,rail,1,false);
        return {m,x:x+width*(compact?.83:.96),y:compact?rail.y-4:rail.y-7,size,limit:width*(compact?.39:.78),rail};
    });
}
function datum(r) {
    const top=r.y+28, bottom=r.y+r.h-32;
    return [Math.round(r.x+r.w/2),Math.round((top+bottom)/2)-6];
}
const chassisDatum=(mode,layout,i)=>datum(screen(metadata(mode),mode,layout,i));
function tyres(cv,r,card,car) {
    header(cv,r,'GRIP');
    const [x,y]=datum(r);
    cv.blit(car,x-Math.floor(car.w/2),y-Math.floor(car.h/2));
    const w=(r.w-car.w)/2-9;
    const pods=['FL','FR','RL','RR'].map((id,i)=>{
        const side=i%2?1:-1, front=i<2;
        const cx=x+side*(car.w/2+5+w/2);
        const cy=y+car.h*((front?.26:.824)-.5);
        const keys=[];
        if(card.pressure) keys.push(metrics.get('pressure'+id));
        if(card.temperature) keys.push(metrics.get('tyre'+id));
        const pitch=car.w>100?41:34, top=Math.round(cy-(22+keys.length*pitch)/2);
        cv.roundRect(cx-w/2,top,w,22+keys.length*pitch,3,'#060B16BD');
        label(cv,id,cx,top+14,12,mint,'center');
        const readings=keys.map((m,j)=>{
            const bottom=top+16+(j+1)*pitch;
            label(cv,m.unit,cx,bottom,9,muted,'center');
            return {m,x:cx,y:bottom-10,size:pitch-13,limit:w-6,center:true};
        });
        // Axle centres and outside tyre edges measured on the cropped photograph.
        const wheels=(front?[.208,.309]:[.824]).map(f=>[
            Math.round(x+side*car.w*(front?.448:.478)-2),Math.round(y+(f-.5)*car.h),
            Math.round(car.h*(front?.067:.106))]);
        return {readings,pressure:card.pressure?'pressure'+id:null,heat:card.temperature?'tyre'+id:null,
            wheels,bar:[cx-w/2,top+19+keys.length*pitch,w]};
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
    const x=Math.round(r.x+r.w/2), y=Math.round(r.y+r.h*.40);
    const rad=Math.floor(Math.min(r.w*.38,r.h*.25));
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
        label(cv,s,u,r.y+r.h*.72,9,muted,'center');
        return {key,sign,x:u,y:r.y+r.h*.72+24,size:14,limit:r.w/4-5};
    });
    const bottom=r.y+r.h-12;
    label(cv,'TOTAL G',x,bottom-39,14,mint,'center');
    return {x,y,rad,directions,total:{x,y:bottom-3,size:32,limit:r.w-20}};
}
function compose(cv,mode,layout,meta) {
    const car=Object.assign({},meta.chassis);
    if(layout.columns.some(card=>card.type==='tyres'))
        car.d=zlib.inflateSync(fs.readFileSync(path.join(__dirname,'assets/themes/aerogp-'+mode+'-car.rgba.z')));
    const visor=meta.regions.visor.rect;
    label(cv,'ASURADA',visor.x+visor.w*.11,visor.y+visor.h*.53,Math.min(12,visor.w*.052),pearl);
    return layout.columns.map((card,i)=>{
        const r=screen(meta,mode,layout,i);
        let plan;
        if(card.type==='tyres') plan=tyres(cv,r,card,car);
        else if(card.type==='g') plan={g:attitude(cv,r)};
        else if(card.type==='data') plan={bank:bus(cv,r,card,capacity(mode,layout,i))};
        else {
            const hole=windowRect(r);
            label(cv,'MAP WAITING',r.x+r.w/2,r.y+r.h/2,13,muted,'center');
            plan={hole};
        }
        return plan;
    });
}
function build(cv,mode,config,key) {
    const stem='./assets/themes/'+config.theme+'-'+mode+'-bg';
    const meta=require(stem+'.json'), layout=config.modes[mode];
    const factory=mode==='road'&&JSON.stringify([layout.primary,layout.columns])===meta.factory.key;
    const file=stem+(factory?'.factory':'')+'.rgba.z';
    const base=zlib.inflateSync(fs.readFileSync(path.join(__dirname,file)));
    const display=new cv.constructor(cv.w,cv.h);
    display.d.set(base);
    let plans=factory?meta.factory.plans:meta.plans;
    if(!factory && (mode==='sport'||JSON.stringify(layout.columns)!==JSON.stringify(meta.columns)||layout.primary!==meta.primary)) {
        const restore=zlib.inflateSync(Buffer.from(meta.restore,'base64'));
        for(let i=0;i<base.length;i++) display.d[i]^=restore[i];
        if(mode==='sport') {
            const {left,center}=meta.regions, shift=sportLeft-left.rect.x;
            const seam=center.rect.x+Math.floor((center.rect.w-shift)/2);
            // Move the left seat and shorten the flat middle of the center seat.
            for(let y=left.rect.y;y<left.rect.y+left.rect.h;y++) {
                const row=4*y*cv.w;
                display.d.copyWithin(row+4*sportLeft,row+4*left.rect.x,row+4*seam);
                display.d.fill(0,row+4*left.rect.x,row+4*sportLeft);
            }
        }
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
        digit(q,v,q.m.decimals,Number.isFinite(v)?pearl:skin.missing,q.center?'center':'right','',
            tint!==skin.text && tint!==skin.missing?tint:null);
    }
    if(!scene.ignitionDigits) for(const plan of plans) {
        if(plan.bank) plan.bank.forEach(reading);
        if(plan.pods) plan.pods.forEach(pod=>pod.readings.forEach(reading));
        if(plan.g) {
            digit(plan.g.total,total,2,amber,'center','g');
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
        if(status) label(display,status,scene.regions.visor.rect.x+scene.regions.visor.rect.w*.68,scene.regions.visor.rect.y+15,9,p[1]);
        for(const [s,q,c,align,alert] of digits) {
            number(display,s,q.x,q.y,q.size,c,align,q.limit);
            if(alert) display.fillRect(q.x+(q.center?q.limit/2:1),q.y-q.size*.65,2,q.size*.45,alert);
        }
        scene.signature=signature;
    }
    cv.d.set(display.d);
    if(cv._onText) for(const [s,q,c,a] of digits) cv._onText(s,q.x,q.y,q.size,c,{align:a,font:'aerogp',limit:q.limit});
    const hot=!!anim||value('boost')>=1.2;
    visor(cv,scene.regions.visor.rect,anim,Math.floor(ms/300)*300,hot);
    for(const plan of plans) {
        if(plan.bank) for(const {m,rail} of plan.bank) {
            powerCurve(cv,rail,sweepLevel(fraction(value(m.key),m.min,m.max),anim),true);
        }
        if(plan.pods) {
            plan.pods.forEach(({pressure,heat,wheels,bar},i)=>{
                const live=fraction(value(heat),0,100)||0;
                const level=anim?anim.wheels[i]*(1-anim.settle)+live*anim.settle:live;
                const heatColor=level<.2?'#51CEE5':level<.60?mint:level<.85?spectrum[3]:spectrum[5];
                const psi=sweepLevel(fraction(value(pressure),0,4),anim);
                for(const [wx,wy,wh] of wheels) {
                    if(heat || anim) cv.roundRect(wx,wy-wh/2,4,wh,2,opacity(heatColor,.24+.64*level));
                    if(pressure || anim) cv.fillRect(wx+1,wy+wh/2-wh*psi,2,wh*psi,mint);
                }
                const [bx,by,bw]=bar, end=bw*level;
                if(pressure) cv.fillRect(bx,by-1,bw*psi,1,mint);
                if(end>0) cv.convex([[bx,by+3],[bx+end*.12,by+1],[bx+end*.40,by],
                    [bx+end,by-1],[bx+end*.92,by+2],[bx+end*.68,by+3]],heatColor);
            });
            if(hot) {
                const {x,y,w,h}=plan.scan, tail=y+h*(.894-.5);
                const length=w*(.15+.12*(anim?anim.rise:1));
                for(const side of [-1,1]) {
                    const u=x+side*w*.115;
                    cv.convex([[u-w*.048,tail],[u+w*.048,tail],[u,tail+length+3]],'#1668FF70');
                    cv.convex([[u-w*.039,tail],[u+w*.039,tail],[u,tail+length]],'#38C8FF');
                    cv.convex([[u-w*.028,tail],[u+w*.028,tail],[u,tail+length*.72]],'#FFAF43');
                }
            }
            if(ms!==null) {
                const {x,y,w,h}=plan.scan;
                const pos=(ms%4200)/4200;
                const sy=Math.round(y+(pos-.5)*(h-6));
                cv.fillRect(x-w*.065,sy,w*.13,1,'#67F4E8C0');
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
    releaseFont('aerogp-label');
}

module.exports={release,render,compose,chassisDatum,viewport};
