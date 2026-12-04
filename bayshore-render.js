'use strict';
const {skin,point,ticks}=require('./jdm-render'), {number}=require('./bayshore-font');
const blue='#2d7cff',white='#f4f8ff',red='#ff1e3c',metal='#8fa3bc',navy='#071428';
function header(cv,mode,label) {
    const y=mode==='sport'?8:11,h=mode==='sport'?33:41;
    const x=18,w=cv.w-36,mid=y+h/2;
    cv.fillRect(x,y,w,h,'#28384b');
    for(let j=2;j<h-2;j+=3) cv.fillRect(x+2,y+j,w-4,1,j%2?'#344559':'#2f4053');
    cv.fillRect(x,y,w,1,metal);
    cv.fillRect(x,y+h-3,w,3,'#133880');
    label(cv,'WANGAN MIDNIGHT // S30Z',x+15,mid+6,20,white,'left',cv.w/2-120-x);
    cv.fillRect(cv.w/2-100,mid-4,200,10,navy);
    label(cv,'BOOST PEAK',cv.w-55,mid+5,16,white,'right');
    return mid;
}
function lights(cv,mid,ms,lit) {
    const left=cv.w/2-99,shift=ms*.045%39;
    for(let n=0;n<5;n++) {
        const x=left+n*39+shift;
        cv.fillRect(x,mid,4,2,'#4784bc');
        cv.fillRect(x+2,mid-1,2,2,'#c8ebff');
    }
    cv.roundRect(cv.w-47,mid-4,17,8,2,lit?red:'#743145');
    if(lit) cv.fillRect(cv.w-44,mid-2,11,2,'#ffd8da');
}
function bezel(cv,x,y,r) {
    cv.circle(x,y,r+2,'#182431');
    cv.arc(x,y,r-2,r+1,0,360,metal);
    cv.arc(x,y,r-2,r+1,35,195,'#566a80');
    cv.arc(x,y,r-1,r+1,272,330,'#d6e1ef');
    cv.circle(x,y,r-3,navy);
}
function gFace(cv,x,y,r,label) {
    bezel(cv,x,y,r+2);
    ticks(cv,x,y,r-4,0,360,80,white);
    for(const ratio of [.5,1]) cv.arc(x,y,(r-14)*ratio-1,(r-14)*ratio,0,360,'#385880');
    for(const side of [-1,1]) {
        cv.line(x+side*6,y,x+side*(r-14),y,1,'#486484');
        cv.line(x,y+side*6,x,y+side*(r-14),1,'#486484');
    }
    label(cv,'1.0 G',x,y-r*.60,11,metal,'center');
}
function instrument(cv,x,y,w,h,m,large,label) {
    const cy=y+h/2;
    cv.fillRect(x,y,w,1,'#526479');
    if(large) {
        const rad=Math.min(59,Math.floor(h*.43),Math.floor(w*.22)),cx=x+rad+6;
        bezel(cv,cx,cy,rad);
        ticks(cv,cx,cy,rad-6,-120,240,40,white);
        cv.arc(cx,cy,rad-6,rad-3,63,120,red);
        label(cv,m.unit,cx,cy+rad*.56,Math.min(13,rad*.25),metal,'center');
        const space=w-2*rad-22, right=x+w-5;
        label(cv,m.label,right,cy-11,Math.min(19,h*.18),white,'right',space);
        return {dial:{x:cx,y:cy,r:rad},x:right,y:cy+Math.min(40,h*.30),size:Math.min(48,h*.37),limit:space};
    }
    label(cv,m.label,x+4,cy-1,13,white,'left',w*.46);
    label(cv,m.unit,x+4,cy+13,10,metal);
    const bar={x:x+5,y:y+h-6,w:w-10};
    cv.fillRect(bar.x,bar.y,bar.w,3,'#4a5e73');
    for(let i=0;i<=24;i++) cv.fillRect(bar.x+i*(bar.w-1)/24,bar.y-2,1,i%4?3:6,metal);
    return {x:x+w-4,y:cy+10,size:Math.min(31,h*.51),limit:w*.5,bar};
}
function indicator(cv,q,level) {
    if(level===null) return;
    if(q.dial) {
        const {x,y,r}=q.dial, a=-120+level*240;
        const tip=point(x,y,r-9,a),tail=point(x,y,-r*.13,a);
        cv.line(...tail,...tip,4.5,'#8b263c');
        cv.line(...tail,...tip,2.1,red);
        cv.line(x,y,...tip,1,'#ff8a91');
        cv.circle(x,y,3.7,metal);
        cv.circle(x,y,2,'#28364b');
    } else {
        const b=q.bar,x=b.x+level*(b.w-1);
        cv.convex([[x-3,b.y-6],[x+3,b.y-6],[x,b.y+4]],red);
        cv.fillRect(x,b.y-5,1,8,'#ff9baa');
    }
}
module.exports=skin({id:'bayshore',number,header,lights,gFace,instrument,indicator,
    paper:white,trim:'#bbd6ff',panel:'#081628cf',cap:'#111f30',rule:metal,
    titles:{tyres:'CHASSIS // TYRE',g:'LATERAL // G-DIAL',data:'TURBO // VITALS',carplay:'CARPLAY'},
    warning:(d,c)=>d.boost>=(c.thresholds.boost||{high:1.8}).high,
    carMotion(cv,car,slip,ms) {
        const {x,y,w,h}=car,band=Math.round(133+108*(1+Math.sin(ms*Math.PI/1500))/2);
        for(const side of [-1,1]) for(const off of [.13,.30]) {
            const u=x+w/2+side*w*off,v=y+h*(off===.13?.915:.902);
            cv.line(u,v,u+side*w*.13,v-1.5,3.4,[band,30,60,255]);
            cv.line(u,v,u+side*w*.13,v-1.5,1,'#ff8a93');
        }
    },
    heat(cv,p,level) {
        cv.fillRect(p.x,p.y,3,27,'#233a57');
        cv.fillRect(p.x,p.y+27-27*level,3,27*level,blue);
    },
    target(cv,g,x,y,total,ms,data,draw,anim) {
        const trail=anim?[]:data.gTrail||[];
        for(let i=1;i<trail.length;i++) {
            const at=p=>draw.gPosition(p.lat,p.long,g.x,g.y,g.rad-14);
            cv.line(...at(trail[i-1]),...at(trail[i]),1.7,[255,30,60,Math.round(150*(1-trail[i].age/2000))]);
        }
        cv.circle(x,y,6,'#ff1e3c42');
        cv.circle(x,y,3.7,red);
        cv.circle(x,y,1.5,'#ffd5df');
    }
});
