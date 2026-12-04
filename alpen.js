/* 2Isar2Heat – the Tegernsee valley: boats, fishing, hunting with a scoped rifle, the BOB train, the passenger ship and the animals */
(window.IH_MODS=window.IH_MODS||[]).push(()=>(function(root){
'use strict';
const IH=root.IH,S=IH.sim,W=IH.world,G=S.G,P=S.player,TY=W.TY,RG=W.reg;
if(!RG)return;
const $=id=>document.getElementById(id);
const hypot=Math.hypot,clamp=(v,a,b)=>v<a?a:v>b?b:v,rand=(a,b)=>a+(b-a)*Math.random(),pick=a=>a[Math.floor(Math.random()*a.length)];
const wrapA=a=>{while(a>Math.PI)a-=Math.PI*2;while(a<-Math.PI)a+=Math.PI*2;return a};
const emit=(t,a,b,c,d)=>{const h=IH.on&&IH.on[t];if(h)h(a,b,c,d)};const sfx=(k,v,x,y)=>emit('sfx',k,v,x,y);
const toast=t=>emit('toast',t),banner=(a,b,c)=>emit('banner',a,b,c||'#ffc61a');
const fmt=n=>'$'+Math.round(n).toLocaleString('de-DE');
const A=IH.alpen={};
const inValley=(x,y)=>y>W.RY0+60;

/* ================= state (saved with the game) ================= */
const ST={rod:false,bait:0,license:false,rifle:false,ammo:0,catch:[],game:[],boats:[],book:{},best:{}};
A.state=()=>JSON.parse(JSON.stringify(ST));
A.load=s=>{Object.assign(ST,{rod:false,bait:0,license:false,rifle:false,ammo:0,catch:[],game:[],boats:[],book:{},best:{}},s||{});if(ST.ammo>0){P.ammo[9]=(P.ammo[9]||0)+ST.ammo;ST.ammo=0}boatsSpawned=false;scopeOff();fishStop()};
const save=()=>S.save();
A.gear=ST;

/* ================= fish and game ================= */
// habitat: L lake, R river; depth band; price per kg at the Fischerei
const FISH=[
  {id:'renke',name:'Renke',lat:'Coregonus',hab:'L',deep:[12,99],kg:[0.25,0.9],pk:11,w:5},
  {id:'saibling',name:'Seesaibling',lat:'Salvelinus umbla',hab:'L',deep:[20,99],kg:[0.3,1.4],pk:18,w:2.2},
  {id:'seeforelle',name:'Seeforelle',lat:'Salmo trutta lacustris',hab:'L',deep:[8,99],kg:[1.2,7],pk:20,w:0.6},
  {id:'hecht',name:'Hecht',lat:'Esox lucius',hab:'LR',deep:[0,14],kg:[1,9],pk:12,w:1.6},
  {id:'barsch',name:'Flussbarsch',lat:'Perca fluviatilis',hab:'LR',deep:[0,16],kg:[0.1,0.7],pk:14,w:4.5},
  {id:'brachse',name:'Brachse',lat:'Abramis brama',hab:'L',deep:[3,20],kg:[0.6,3.5],pk:4,w:2},
  {id:'aal',name:'Aal',lat:'Anguilla anguilla',hab:'LR',deep:[0,30],kg:[0.4,2.2],pk:19,w:0.4,night:4},
  {id:'waller',name:'Waller',lat:'Silurus glanis',hab:'L',deep:[6,99],kg:[6,38],pk:6,w:0.12,night:3},
  {id:'bachforelle',name:'Bachforelle',lat:'Salmo trutta fario',hab:'R',deep:[0,99],kg:[0.25,1.6],pk:17,w:3},
  {id:'aesche',name:'Äsche',lat:'Thymallus thymallus',hab:'R',deep:[0,99],kg:[0.3,1.3],pk:16,w:2},
  {id:'huchen',name:'Huchen',lat:'Hucho hucho',hab:'R',deep:[0,99],kg:[4,20],pk:15,w:0.15}];
const GAME={
  reh:{name:'Reh',kg:[14,24],pk:9,len:1.15,h:0.78,col:'#9a6a42',belly:'#d8c3a2',spd:11.5,alert:55,flee:42,hab:'edge',max:4},
  hirsch:{name:'Rothirsch',kg:[90,170],pk:11,len:2.0,h:1.25,col:'#7a4f30',belly:'#c9a984',spd:11,alert:75,flee:60,hab:'forest',max:2,antler:true,trophy:250},
  sau:{name:'Wildschwein',kg:[45,110],pk:7,len:1.45,h:0.82,col:'#3f3530',belly:'#4f4540',spd:9,alert:38,flee:26,hab:'forest',max:3,boar:true},
  fuchs:{name:'Fuchs',kg:[5,9],pk:0,pelt:45,len:0.75,h:0.38,col:'#c2662a',belly:'#efe3d2',spd:10,alert:45,flee:35,hab:'edge',max:2,fox:true},
  hase:{name:'Feldhase',kg:[3,5.5],pk:8,len:0.52,h:0.3,col:'#9c8264',belly:'#e8dccb',spd:13,alert:30,flee:22,hab:'open',max:3,hare:true},
  gams:{name:'Gams',kg:[25,42],pk:14,len:1.2,h:0.8,col:'#4a3a2c',belly:'#8a7660',spd:10,alert:85,flee:60,hab:'rock',max:3,horns:true,trophy:120},
  kuh:{name:'Kuh',kg:[550,700],pk:0,len:2.3,h:1.42,col:'#8a5a34',belly:'#f2eee6',spd:2.5,alert:0,flee:0,hab:'pasture',max:0,cow:true}};
A.GAME=GAME;

/* ================= shops ================= */
const BOATS=[{type:'ruderboot',name:'Ruderboot',price:350,desc:'Zwei Ruder, viel Ruhe. Zum Angeln auf dem See genau richtig.',col:'#e8ece9'},
  {type:'elektroboot',name:'Elektroboot',price:2400,desc:'Leise mit Sonnendach – auf dem Tegernsee fahren fast alle elektrisch.',col:'#f2f2ee'},
  {type:'motorboot',name:'Mahagoni-Motorboot',price:16000,desc:'Lackiertes Holz, Chrom und Leder. Die Sondergenehmigung ist inklusive.',col:'#8a4520'}];
S.SHOP.boot={title:'Bootsverleih',items:BOATS.map(b=>({id:b.type,name:b.name,desc:b.desc,price:b.price,have:()=>ST.boats.includes(b.type),buy:()=>{ST.boats.push(b.type);spawnBoat(b.type,true);save()}})).concat([
  {id:'holen',name:'Boot an diesen Steg holen',desc:'Deine Boote liegen ab jetzt hier am Steg.',price:20,need:()=>ST.boats.length?null:'Du hast noch kein Boot',buy:()=>{for(const t of ST.boats)spawnBoat(t,true)}}])};
S.SHOP.jagd={title:'Jagd & Fischerei',items:[
  {id:'rute',name:'Angelrute',desc:'Teleskoprute mit Rolle, Schnur und Pose. Angeln am Ufer, am Steg oder vom Boot.',price:90,have:()=>ST.rod,buy:()=>{ST.rod=true;ST.bait+=10;save()}},
  {id:'koeder',name:'20 Köder',desc:'Würmer und Maden. Ein Köder pro Wurf.',price:12,buy:()=>{ST.bait+=20;save()}},
  {id:'schein',name:'Jagdschein',desc:'Ohne Jagdschein ist jeder Schuss auf Wild Wilderei – und die Polizei weiß das.',price:600,have:()=>ST.license,buy:()=>{ST.license=true;save()}},
  {id:'gewehr',name:'Jagdgewehr mit Zielfernrohr',desc:'Repetierbüchse, 4- bis 12-fach. Zielen durchs Zielfernrohr.',price:2800,have:()=>ST.rifle,need:()=>ST.license?null:'Erst den Jagdschein kaufen',buy:()=>{ST.rifle=true;P.ammo[9]=(P.ammo[9]||0)+20;P.weapon=9;save()}},
  {id:'patronen',name:'20 Patronen',desc:'Kaliber .308, für alles vom Reh bis zum Hirsch.',price:60,need:()=>ST.rifle?null:'Erst ein Gewehr kaufen',buy:()=>{P.ammo[9]=(P.ammo[9]||0)+20;save()}}]};
const fishValue=f=>Math.round(f.kg*(FISH.find(q=>q.id===f.id)||{pk:8}).pk*(f.kg>=(FISH.find(q=>q.id===f.id)||{kg:[0,1]}).kg[1]*0.8?1.3:1));
const gameValue=g=>{const d=GAME[g.id];return Math.round((d.pelt||g.kg*d.pk)+(g.trophy?d.trophy||0:0))};
S.SHOP.fisch={title:'Fischerei',items:[{id:'verkauf',name:'Fang verkaufen',get desc(){return ST.catch.length?ST.catch.length+' Fische, '+ST.catch.reduce((s,f)=>s+f.kg,0).toFixed(1)+' kg: '+ST.catch.map(f=>f.name).filter((v,i,a)=>a.indexOf(v)===i).join(', '):'Deine Kühlbox ist leer.'},
  price:0,sell:()=>ST.catch.reduce((s,f)=>s+fishValue(f),0),buy:()=>{const v=ST.catch.reduce((s,f)=>s+fishValue(f),0);ST.catch.length=0;S.addMoney(v,P.x,P.y);save()}},
  {id:'buch',name:'Fangbuch',get desc(){const k=Object.keys(ST.book);return k.length?k.map(id=>{const f=FISH.find(q=>q.id===id);return(f?f.name:id)+' ×'+ST.book[id]+' (bester '+ST.best[id].toFixed(2)+' kg)'}).join(' · '):'Noch kein Fisch gefangen.'},price:0,info:true,buy:()=>{}},
  {id:'koeder2',name:'20 Köder',desc:'Würmer und Maden.',price:12,buy:()=>{ST.bait+=20;save()}}]};
S.SHOP.wild={title:'Wildbret',items:[{id:'verkauf',name:'Wild verkaufen',get desc(){return ST.game.length?ST.game.map(g=>g.name+' '+Math.round(g.kg)+' kg').join(', '):'Du hast kein Wild dabei.'},price:0,sell:()=>ST.game.reduce((s,g)=>s+gameValue(g),0),
  buy:()=>{const v=ST.game.reduce((s,g)=>s+gameValue(g),0);ST.game.length=0;S.addMoney(v,P.x,P.y);save()}}]};
const RAILF={dest:null};
S.SHOP.zug={title:'Bayerische Oberlandbahn',items:[]};
// train tickets: which ones depend on where you buy them
A.shopItems=kind=>{if(kind!=='zug')return null;const s=G.shopNear;if(!s)return[];
  const opts=s.st==='hbf'?[['gmund','Nach Gmund am Tegernsee',9],['tegernsee','Nach Tegernsee',12]]:s.st==='gmund'?[['hbf','Nach München Hbf',9],['tegernsee','Nach Tegernsee',3]]:[['hbf','Nach München Hbf',12],['gmund','Nach Gmund',3]];
  return opts.map(([id,name,price])=>({id,name,desc:id==='hbf'?'Über Holzkirchen, etwa eine Stunde – im Spiel ein paar Sekunden.':'Mit der BOB durchs Oberland, Halt am Bahnsteig.',price,buy:()=>{rideStart(s.st,id)}}))};
// ticket counters at the Hauptbahnhof and the two stations in the valley
{const hbf=W.rail?{x:322.5,y:640.2}:null;if(hbf)W.shops.push({k:'zug',name:'BOB-Fahrkarten',x:hbf.x,y:hbf.y,st:'hbf',reg:true});
 for(const st of RG.stations){const P0=st.pts[Math.floor(st.pts.length/2)];W.shops.push({k:'zug',name:'Bahnhof '+st.name,x:P0[0],y:P0[1],st:st.name==='Gmund'?'gmund':'tegernsee',reg:true})}}

/* ================= your boats: moored at the landing stages ================= */
let boatsSpawned=false;const myBoats=new Map();
function pierSpot(near,i){let best=null,bd=1e9;for(const p of RG.piers){const d=hypot(p.x-near.x,p.y-near.y);if(d<bd){bd=d;best=p}}if(!best)return null;
  const c=Math.cos(best.a),s=Math.sin(best.a),side=i%2?1:-1,along=best.len-7.5-Math.floor(i/2)*7;return{x:best.x+c*along-s*side*3.6,y:best.y+s*along+c*side*3.6,a:best.a}}
function spawnBoat(type,here){const old=myBoats.get(type);if(old&&S.cars.includes(old)&&!old.dead){if(old===P.inCar)return;S.cars.splice(S.cars.indexOf(old),1)}
  const i=ST.boats.indexOf(type),sp=pierSpot(here?(P.inCar||P):{x:1196,y:2972},Math.max(0,i));if(!sp)return;const B=BOATS.find(b=>b.type===type);
  const c=S.makeCar(type,sp.x,sp.y,sp.a,{parked:true,color:B?B.col:'#eeeeee'});c.keep=true;c.mine=true;c.open=true;S.cars.push(c);myBoats.set(type,c)}

/* ================= ambient traffic on the lake: the passenger ship, sailing boats ================= */
const amb={ship:null,sails:[],route:null,leg:0,wait:0};
function lakeRoute(){const order=['Gmund','Tegernsee','Rottach-Egern','Abwinkl','Bad Wiessee'];const pts=[];
  for(const n of order){const p=RG.piers.find(q=>q.name===n);if(!p)continue;const c=Math.cos(p.a),s=Math.sin(p.a);pts.push({x:p.x+c*(p.len+5),y:p.y+s*(p.len+5),stop:n});
    if(n==='Rottach-Egern')pts.push({x:1000,y:3380})}return pts}
function steerTo(c,tx,ty,spd){const want=Math.atan2(ty-c.y,tx-c.x),d=wrapA(want-c.a);c.ctl={gas:Math.abs(d)<1.2&&(c.spd||0)<spd,brake:(c.spd||0)>spd+0.8,steer:clamp(d*1.6,-1,1)}}
function lakeAmbient(dt){const near=hypot(P.x-1000,P.y-3000)<1400;
  if(!near){if(amb.ship&&!amb.ship.mine&&amb.ship!==P.inCar){const k=S.cars.indexOf(amb.ship);if(k>=0)S.cars.splice(k,1);amb.ship=null}for(const b of amb.sails){const k=S.cars.indexOf(b);if(k>=0&&b!==P.inCar)S.cars.splice(k,1)}amb.sails.length=0;return}
  if(!amb.route)amb.route=lakeRoute();
  if(!amb.ship||!S.cars.includes(amb.ship)||amb.ship.dead){const r=amb.route[0];const c=S.makeCar('schiff',r.x,r.y,0,{color:'#f4f4f2'});c.keep=true;c.boatAI=true;S.cars.push(c);amb.ship=c;amb.leg=1;amb.wait=8}
  const c=amb.ship;if(c.driver!=='player'&&!c.dead){const r=amb.route[amb.leg%amb.route.length];const d=hypot(r.x-c.x,r.y-c.y);
    if(amb.wait>0){amb.wait-=dt;c.ctl={brake:true}}else if(d<(r.stop?9:16)){if(r.stop){amb.wait=22;if(hypot(P.x-c.x,P.y-c.y)<120)sfx('horn',0.5,c.x,c.y)}amb.leg++}else steerTo(c,r.x,r.y,d<40&&r.stop?2.2:6)}
  while(amb.sails.length<3){const x=rand(880,1140),y=rand(2700,3350);if(!S.cars.some(o=>hypot(o.x-x,o.y-y)<30)&&W.waterMask[Math.floor(y)*W.MAP+Math.floor(x)]){const b=S.makeCar('segelboot',x,y,rand(-3,3),{color:pick(['#f4f4f2','#e9eef2','#1f3c5a'])});b.keep=true;b.boatAI=true;b.goal={x,y};amb.sails.push(b);S.cars.push(b)}else break}
  for(const b of amb.sails){if(b.driver==='player'||b.dead)continue;if(!b.goal||hypot(b.goal.x-b.x,b.goal.y-b.y)<15){for(let k=0;k<10;k++){const x=rand(860,1160),y=rand(2650,3400);if(W.waterMask[Math.floor(y)*W.MAP+Math.floor(x)]&&lineWet(b.x,b.y,x,y)){b.goal={x,y};break}}}steerTo(b,b.goal.x,b.goal.y,4)}}
function lineWet(x0,y0,x1,y1){const n=Math.ceil(hypot(x1-x0,y1-y0)/6);for(let i=1;i<=n;i++){const t=i/n;const x=x0+(x1-x0)*t,y=y0+(y1-y0)*t;for(const o of[-6,0,6])if(!W.waterMask[Math.floor(y+o)*W.MAP+Math.floor(x+o)])return false}return true}

/* ================= the BOB: shuttles between the Taubenberg tunnel and Tegernsee; you can ride it from the Hauptbahnhof ================= */
const R=RG.rail,TR={s:-60,dir:1,wait:0,phase:'tunnel',t:40,len:42,vis:false,spd:0,ride:null};A.train=TR;
const VMAX=21;
function trainStep(dt){
  // the schedule: out of the tunnel to Gmund (20 s), on to Tegernsee (75 s), back to Gmund, back into the tunnel (60 s)
  const stops=[R.sG,R.sT-3];
  if(TR.phase==='tunnel'){TR.vis=false;TR.t-=dt;if(TR.t<=0&&!(TR.ride&&TR.ride.pending)){TR.phase='run';TR.dir=1;TR.s=-TR.len-5;TR.target=stops[0];TR.spd=VMAX*0.7}return}
  TR.vis=true;
  if(TR.phase==='stop'){TR.spd=0;TR.t-=dt;if(TR.t<=0){TR.phase='run';if(TR.dir>0){TR.target=TR.s<stops[0]+5?stops[1]:null;if(!TR.target){TR.dir=-1;TR.target=stops[0]}}else{TR.target=TR.s>stops[0]+5?stops[0]:-TR.len-10}}return}
  // run towards the target, braking in time
  const rem=Math.abs(TR.target-TR.s),vb=Math.sqrt(2*0.9*Math.max(0,rem-1));const want=Math.min(VMAX,vb+0.5);TR.spd+=clamp(want-TR.spd,-1.6*dt,0.8*dt);
  TR.s+=TR.dir*TR.spd*dt;
  if((TR.dir>0&&TR.s>=TR.target)||(TR.dir<0&&TR.s<=TR.target)){TR.s=TR.target;TR.spd=0;
    if(TR.target<0){TR.phase='tunnel';TR.t=60;TR.vis=false;if(TR.ride)rideArrive();return}
    TR.phase='stop';TR.t=TR.target===stops[1]?75:20;if(TR.ride)rideArrive()}
  // whoever stands on the track gets hit
  if(TR.spd>1)for(const k of[0,TR.len*0.5,TR.len]){const p=railPt(TR.s-TR.dir*k);if(!p)continue;
    if(!P.inCar&&!TR.ride&&G.state==='play'&&hypot(P.x-p.x,P.y-p.y)<2.6){S.wasted?S.wasted('Vom Zug erfasst.'):null}
    for(const c of S.activeCars){if(c.t.boat||c.t.plane||(c.z||0)>2)continue;if(hypot(c.x-p.x,c.y-p.y)<2.4+c.t.wid/2){S.damageCar(c,40*dt*TR.spd,false,p.x,p.y);c.vx+=(c.x-p.x)*2;c.vy+=(c.y-p.y)*2}}}
}
function railPt(s){if(s<0||s>R.len)return null;return W.pointAt(R.pts,R.cum,s)}
// a car of the train at distance s along the line: the portal end lies in the tunnel (hidden)
A.trainCars=()=>{if(!TR.vis)return[];const out=[];const L=TR.len/2;for(let i=0;i<2;i++){const sc=TR.s-TR.dir*(i*L+L/2)+0;const a=railPt(sc-L*0.45),b=railPt(sc+L*0.45);if(!a||!b)continue;out.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,a:Math.atan2(b.y-a.y,b.x-a.x),len:L-0.6,front:i===0,dir:TR.dir})}return out};
// riding: a black fade, then you sit in the train as it rolls in (or out to the tunnel)
const fade=document.createElement('div');fade.style.cssText='position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .9s;z-index:40;display:flex;align-items:center;justify-content:center;color:#f1ede2;font:600 22px "Barlow Condensed",sans-serif;letter-spacing:.04em';document.body.appendChild(fade);
function fadeTo(on,txt){fade.textContent=txt||'';fade.style.opacity=on?'1':'0'}
function rideStart(from,to){if(TR.ride)return;G.paused=false;const sh=$('shop');if(sh)sh.hidden=true;
  TR.ride={from,to,pending:true};fadeTo(true,from==='hbf'?'Bayerische Oberlandbahn · München Hbf – Holzkirchen – Gmund – Tegernsee':to==='hbf'?'Bayerische Oberlandbahn · Richtung München Hbf':'Bayerische Oberlandbahn');
  sfx('beep',0.4);G.cut=true;P.hidden=true;
  setTimeout(()=>{
    if(from==='hbf'){TR.phase='run';TR.dir=1;TR.s=TR.len+75;TR.target=R.sG;TR.spd=VMAX;TR.vis=true;if(to==='tegernsee')TR.skipG=true}
    else{const here=from==='gmund'?R.sG:R.sT-3;TR.s=here;TR.spd=0;TR.vis=true;if(to==='hbf'){TR.phase='stop';TR.t=2;TR.dir=from==='gmund'?-1:-1}else{TR.phase='stop';TR.t=2;TR.dir=to==='tegernsee'?1:-1}}
    TR.ride.pending=false;TR.ride.on=true;fadeTo(false);banner('BOB','Nächster Halt: '+(to==='hbf'?'München Hbf':to==='gmund'?'Gmund':'Tegernsee'),'#7fb8ff')},1100)}
function rideArrive(){const r=TR.ride;if(!r||!r.on)return;const at=TR.target<0?'tunnel':Math.abs(TR.s-R.sG)<3?'gmund':'tegernsee';
  if(TR.skipG&&at==='gmund'){TR.t=6;return}
  if(at===r.to||(at==='tunnel'&&r.to==='hbf')){
    if(at==='tunnel'){fadeTo(true,'München Hauptbahnhof');setTimeout(()=>{const pf=W.rail.platforms[0];placeOn(pf[0]+30,(pf[1]+pf[3])/2);endRide();fadeTo(false)},1400);return}
    const st=RG.stations.find(s=>(at==='gmund'?'Gmund':'Tegernsee')===s.name);const q=st.pts[Math.floor(st.pts.length*0.6)];placeOn(q[0],q[1]);endRide();toast('Willkommen in '+(at==='gmund'?'Gmund am Tegernsee':'Tegernsee'))}
  else if(at==='gmund'){TR.t=8}}
// skip most of the ride: jump to just before the next stop (or the tunnel)
function rideSkip(){const r=TR.ride;if(!r)return;TR.skipped=true;const stops=[R.sG,R.sT-3];
  if(r.to==='hbf'){TR.skipG=true;TR.dir=-1;TR.target=-TR.len-10;TR.s=Math.min(TR.s,TR.len+90);TR.spd=10}
  else{const goal=r.to==='gmund'?stops[0]:stops[1];if(r.to==='tegernsee')TR.skipG=true;TR.dir=Math.sign(goal-TR.s)||1;TR.target=goal;TR.s=goal-TR.dir*35;TR.spd=9}fadeTo(true);setTimeout(()=>fadeTo(false),350)}
function placeOn(x,y){P.x=x;P.y=y;P.lx=x;P.ly=y;P.vx=P.vy=0;IH.cam.snap=true}
function endRide(){TR.ride=null;TR.skipG=false;TR.skipped=false;G.cut=false;P.hidden=false;S.save()}
A.riding=()=>!!(TR.ride&&TR.ride.on);

/* ================= animals ================= */
const animals=[];A.animals=animals;let spawnT=0,aid=0;
const habOK=(kind,x,y)=>{const g=W.at(x,y);if(!(g===TY.GRASS||g===TY.FIELD||g===TY.BANK||g===TY.PARK))return false;const t=W.terrainAt(x,y),f=RG.forestAt(x,y),sl=RG.slope(x,y);
  for(const T of RG.towns)if(hypot(x-T.x,y-T.y)<T.r+30)return false;
  switch(GAME[kind].hab){case'forest':return(f>0.5||t>3)&&t<130;case'edge':return t<40&&f>0.36&&f<0.62;case'open':return t<6&&f<0.5;case'rock':return t>75&&sl>0.35;case'pasture':return t<4&&f<0.45;default:return true}};
function spawnAnimal(kind,x,y){const d=GAME[kind];const a={id:++aid,kind,d,x,y,z:W.terrainAt(x,y),a:rand(-3,3),state:'graze',t:rand(1,5),anim:rand(0,6),spd:0,kg:rand(d.kg[0],d.kg[1]),hp:1,alertT:0};
  if(d.antler)a.tines=Math.floor(rand(3,7));animals.push(a);return a}
// cows: herds on the pastures round the farms (they belong to the farmers)
const PASTURES=[[1180,2150,6],[700,2420,5],[1470,3590,5],[560,2250,4],[1560,2200,5]];
function animalsStep(dt){
  const me=P.inCar||P;const here=inValley(me.x,me.y);
  spawnT-=dt;
  if(here&&spawnT<=0){spawnT=0.6;
    const live=animals.filter(a=>!a.dead);
    for(const k in GAME){const d=GAME[k];if(!d.max)continue;const n=live.filter(a=>a.kind===k).length;if(n>=d.max)continue;
      for(let tries=0;tries<6;tries++){const ang=rand(0,6.28),r=rand(110,280),x=me.x+Math.cos(ang)*r,y=me.y+Math.sin(ang)*r;if(y<W.RY0+40||x<20||x>W.MAP-20||y>W.MAPH-20)continue;if(habOK(k,x,y)){spawnAnimal(k,x,y);break}}}
    for(const[px,py,n]of PASTURES){if(hypot(me.x-px,me.y-py)>420)continue;if(animals.some(a=>a.kind==='kuh'&&a.home===px))continue;for(let i=0;i<n;i++){for(let k=0;k<8;k++){const x=px+rand(-40,40),y=py+rand(-40,40);if(habOK('kuh',x,y)){const c=spawnAnimal('kuh',x,y);c.home=px;c.hx=px;c.hy=py;break}}}}}
  for(let i=animals.length-1;i>=0;i--){const a=animals[i];const d=hypot(a.x-me.x,a.y-me.y);
    if(d>(a.kind==='kuh'?520:380)&&!(a.dead&&d<600)){animals.splice(i,1);continue}
    if(a.dead){a.deadT=(a.deadT||0)+dt;continue}
    stepAnimal(a,dt,d,me)}
}
function stepAnimal(a,dt,d,me){const D=a.d;a.t-=dt;
  // senses: you are noticed sooner when you run, drive or shoot; less when you keep still behind the scope
  let r=D.alert*(P.inCar?1.6:P.sprinting?1.4:scope.on?0.5:1);if(a.kind==='kuh')r=0;
  if(r&&d<r&&a.state!=='flee'){if(a.state!=='alert'){a.state='alert';a.t=rand(1.2,3)}if(d<D.flee*(P.inCar?1.5:1)||a.t<=0&&d<r*0.7){flee(a,me.x,me.y)}}
  if(a.state==='alert'){a.spd=0;a.look=Math.atan2(me.y-a.y,me.x-a.x);if(a.t<=0)a.state=d<r?'alert':'graze',a.t=rand(2,5)}
  else if(a.state==='graze'){a.spd=0;if(a.t<=0){a.state='walk';a.t=rand(2,6);a.a+=rand(-1.2,1.2);if(a.kind==='kuh'&&hypot(a.x-a.hx,a.y-a.hy)>35)a.a=Math.atan2(a.hy-a.y,a.hx-a.x)}}
  else if(a.state==='walk'){a.spd=a.kind==='kuh'?0.6:0.9;if(a.t<=0){a.state='graze';a.t=rand(3,9)}}
  else if(a.state==='flee'){a.spd=Math.min(D.spd,a.spd+D.spd*1.5*dt);if(a.t<=0){a.state='walk';a.t=2}
    if(D.boar&&a.angry&&d<20&&!P.inCar){a.a=Math.atan2(me.y-a.y,me.x-a.x);if(d<1.4&&(a.bite||0)<=0){a.bite=1.2;emit('hit');if(S.hurtPlayer)S.hurtPlayer(14,'boar');toast('Die Sau greift an!')}}}
  a.bite=(a.bite||0)-dt;
  if(a.spd>0){const nx=a.x+Math.cos(a.a)*a.spd*dt,ny=a.y+Math.sin(a.a)*a.spd*dt;const g=W.at(nx,ny);
    if(g===TY.WATER||g===TY.BUILD||g===TY.SOLID||g===TY.RAIL||g===TY.TRACK||(g===TY.ROAD&&a.state!=='flee')||ny<W.RY0+20){a.a+=rand(1.2,2.6)*(Math.random()<0.5?-1:1)}else{a.x=nx;a.y=ny}
    a.anim+=dt*a.spd*(a.d.hare?3.2:a.d.len<1?4:2.4)}
  a.z=W.terrainAt(a.x,a.y)}
function flee(a,fx,fy){if(a.kind==='kuh')return;a.state='flee';a.t=rand(5,9);a.a=Math.atan2(a.y-fy,a.x-fx)+rand(-0.5,0.5);if(a.kind==='sau'&&Math.random()<0.2)a.angry=true}
function scare(x,y,r){for(const a of animals)if(!a.dead&&hypot(a.x-x,a.y-y)<r)flee(a,x,y)}
A.scare=scare;

/* ================= the scope ================= */
const scope={on:false,yaw:0,pitch:0,fov:9,sway:0,hold:0,breath:1,cool:0};A.scope=scope;
const scUI=document.createElement('div');scUI.id='scopeUI';scUI.hidden=true;
scUI.innerHTML='<div class="scRing"></div><svg class="scX" viewBox="-100 -100 200 200"><line x1="-100" y1="0" x2="-8" y2="0"/><line x1="8" y1="0" x2="100" y2="0"/><line x1="0" y1="-100" x2="0" y2="-8"/><line x1="0" y1="8" x2="0" y2="100"/><circle r="1.4"/>'+[20,40,60].map(v=>'<line class="mil" x1="'+v+'" y1="-3" x2="'+v+'" y2="3"/><line class="mil" x1="-'+v+'" y1="-3" x2="-'+v+'" y2="3"/><line class="mil" x1="-3" y1="'+v+'" x2="3" y2="'+v+'"/>').join('')+'</svg>'+
  '<div class="scInfo"><b id="scZoom">4×</b><span id="scAmmo"></span><span id="scDist"></span></div><div class="scBtns"><button type="button" id="scIn">+</button><button type="button" id="scOut">−</button><button type="button" id="scHold">Atem<br>anhalten</button><button type="button" id="scFire">Schuss</button><button type="button" id="scClose">✕</button></div>';
document.body.appendChild(scUI);
const css=document.createElement('style');css.textContent=`#scopeUI{position:fixed;inset:0;z-index:30;touch-action:none;user-select:none;-webkit-user-select:none}
#scopeUI .scRing{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 0,rgba(0,0,0,0) calc(min(44vw,44vh) - 2px),rgba(0,0,0,.94) calc(min(44vw,44vh)),#000 calc(min(44vw,44vh) + 30px));pointer-events:none}
#scopeUI .scX{position:absolute;left:50%;top:50%;width:min(88vw,88vh);height:min(88vw,88vh);transform:translate(-50%,-50%);pointer-events:none;stroke:#111;stroke-width:.9;fill:#c22}
#scopeUI .scX .mil{stroke-width:.6}
#scopeUI .scInfo{position:absolute;left:18px;top:16px;color:#f1ede2;font:600 18px "Barlow Condensed",sans-serif;display:flex;flex-direction:column;gap:4px;text-shadow:0 1px 2px #000}
#scopeUI .scBtns{position:absolute;right:16px;bottom:18px;display:flex;flex-direction:column;gap:10px;align-items:flex-end}
#scopeUI button{min-width:64px;min-height:56px;border-radius:14px;border:2px solid rgba(255,255,255,.35);background:rgba(20,22,26,.78);color:#f1ede2;font:700 18px "Barlow Condensed",sans-serif;touch-action:none}
#scopeUI #scFire{min-width:96px;min-height:96px;border-radius:50%;background:rgba(180,40,30,.85);font-size:22px}
#scopeUI #scHold.on{background:rgba(60,120,200,.85)}
#alpAct{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(92px + env(safe-area-inset-bottom));z-index:12;display:flex;gap:10px}
#alpAct button{min-height:50px;padding:0 18px;border-radius:25px;border:2px solid rgba(255,255,255,.3);background:rgba(20,22,26,.82);color:#f1ede2;font:700 19px "Barlow Condensed",sans-serif;letter-spacing:.02em}
#fishUI{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(140px + env(safe-area-inset-bottom));z-index:13;width:min(420px,92vw);background:rgba(16,18,22,.88);border:1px solid rgba(255,255,255,.18);border-radius:16px;padding:12px 14px;color:#f1ede2;font:500 16px "Barlow Condensed",sans-serif}
#fishUI h4{margin:0 0 6px;font:700 20px "Barlow Condensed",sans-serif}
#fishUI .bar{height:14px;border-radius:7px;background:rgba(255,255,255,.12);position:relative;overflow:hidden;margin:6px 0}
#fishUI .bar i{position:absolute;left:0;top:0;bottom:0;background:#3ddc84;border-radius:7px}
#fishUI .bar.t i{background:linear-gradient(90deg,#3ddc84,#ffc61a 70%,#ff4136)}
#fishUI .bar .z{position:absolute;top:0;bottom:0;left:30%;width:45%;border-left:2px solid rgba(255,255,255,.5);border-right:2px solid rgba(255,255,255,.5)}
#fishUI .row{display:flex;gap:10px;margin-top:8px}#fishUI button{flex:1;min-height:52px;border-radius:12px;border:2px solid rgba(255,255,255,.3);background:rgba(40,44,52,.9);color:#f1ede2;font:700 19px "Barlow Condensed",sans-serif;touch-action:none}
#fishUI button.go{background:rgba(30,120,80,.9)}#fishUI button.hot{background:rgba(190,60,30,.92)}`;document.head.appendChild(css);
const act=document.createElement('div');act.id='alpAct';document.body.appendChild(act);
let drag=null;
scUI.addEventListener('pointerdown',e=>{if(e.target.tagName==='BUTTON')return;drag={x:e.clientX,y:e.clientY,id:e.pointerId};try{scUI.setPointerCapture(e.pointerId)}catch(_){}});
scUI.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const k=scope.fov/38*0.0042;scope.yaw+=(e.clientX-drag.x)*k;scope.pitch=clamp(scope.pitch-(e.clientY-drag.y)*k,-0.6,0.5);drag.x=e.clientX;drag.y=e.clientY});
const up=e=>{if(drag&&e.pointerId===drag.id)drag=null};scUI.addEventListener('pointerup',up);scUI.addEventListener('pointercancel',up);
const zooms=[9.5,6,3.2];let zi=0;const setZoom=()=>{scope.fov=zooms[zi];$('scZoom').textContent=[4,6,12][zi]+'×'};
$('scIn').addEventListener('click',()=>{zi=Math.min(2,zi+1);setZoom()});$('scOut').addEventListener('click',()=>{zi=Math.max(0,zi-1);setZoom()});
const hb=$('scHold');hb.addEventListener('pointerdown',e=>{e.preventDefault();scope.hold=1;hb.classList.add('on')});for(const ev of['pointerup','pointercancel','pointerleave'])hb.addEventListener(ev,()=>{scope.hold=0;hb.classList.remove('on')});
$('scFire').addEventListener('pointerdown',e=>{e.preventDefault();shoot()});$('scClose').addEventListener('click',()=>scopeOff());
window.addEventListener('keydown',e=>{if(!scope.on)return;if(e.code==='Space'){e.preventDefault();shoot()}else if(e.code==='Escape'||e.code==='KeyQ')scopeOff();else if(e.code==='KeyE'){zi=(zi+1)%3;setZoom()}});
function scopeOn(){if(!ST.rifle||P.weapon!==9||P.inCar||G.state!=='play')return;scope.on=true;scope.yaw=P.a;scope.pitch=-0.02;zi=0;setZoom();scope.breath=1;scUI.hidden=false;IH.r3.scope=scope;sfx('pick',0.5);$('scAmmo').textContent=(P.ammo[9]||0)+' Patronen'}
function scopeOff(){scope.on=false;scUI.hidden=true;if(IH.r3)IH.r3.scope=null;scope.hold=0}
A.scopeOff=scopeOff;
function eye(){const z=W.terrainAt(P.x,P.y)+1.55;return{x:P.x+Math.cos(scope.yaw)*0.3,y:P.y+Math.sin(scope.yaw)*0.3,z}}
function aimDir(){const sw=scope.sway;return{yaw:scope.yaw+sw.x,pitch:scope.pitch+sw.y}}
scope.sway={x:0,y:0};
function scopeStep(dt){if(!scope.on)return;if(P.inCar||G.state!=='play'||P.weapon!==9){scopeOff();return}
  P.vx=P.vy=0;P.a=scope.yaw;scope.cool-=dt;
  // breathing sway; holding the breath steadies the crosshair for a few seconds
  if(scope.hold){scope.breath=Math.max(0,scope.breath-dt/4)}else scope.breath=Math.min(1,scope.breath+dt/3);
  const amp=(scope.hold&&scope.breath>0?0.0006:0.0028)*(zooms[0]/scope.fov*0.5+0.5)*(P.stam<0.5?1.8:1),t=performance.now()/1000;
  scope.sway={x:Math.sin(t*0.9)*amp+Math.sin(t*2.3)*amp*0.35,y:Math.sin(t*1.3+1)*amp*0.8};
  const e=eye(),dir=aimDir();const h=rayHit(e,dir,420);$('scDist').textContent=h?Math.round(h.d)+' m':'';
  scope.x=e.x;scope.y=e.y;scope.z=e.z;scope.ayaw=dir.yaw;scope.apitch=dir.pitch;scope.focus={x:e.x+Math.cos(dir.yaw)*Math.min(160,h?h.d:160),y:e.y+Math.sin(dir.yaw)*Math.min(160,h?h.d:160)}}
// walk along the line of fire: terrain, houses, animals, people, cars
function rayHit(e,dir,maxD){const cp=Math.cos(dir.pitch),dx=Math.cos(dir.yaw)*cp,dy=Math.sin(dir.yaw)*cp,dz=Math.sin(dir.pitch);
  const cand=animals.filter(a=>{const vx=a.x-e.x,vy=a.y-e.y,al=vx*dx+vy*dy;return al>0&&al<maxD&&Math.abs(-vx*dy+vy*dx)<a.d.len+2});
  const peds=S.peds.filter(p=>{const vx=p.x-e.x,vy=p.y-e.y,al=vx*dx+vy*dy;return p.alive!==false&&al>0&&al<maxD&&Math.abs(-vx*dy+vy*dx)<1.5});
  for(let d=0.6;d<maxD;d+=0.35){const x=e.x+dx*d,y=e.y+dy*d,z=e.z+dz*d;const gz=W.terrainAt(x,y);if(z<=gz)return{d,x,y,z:gz,ground:true};
    const g=W.at(x,y);if((g===TY.BUILD||g===TY.SOLID)&&W.heightAt(x,y)>z)return{d,x,y,z,wall:true};
    for(const a of cand){if(a.dead&&a.deadT>0.5)continue;const ca=Math.cos(a.a),sa=Math.sin(a.a),u=(x-a.x)*ca+(y-a.y)*sa,v=-(x-a.x)*sa+(y-a.y)*ca,h=z-a.z;const L=a.d.len,H=a.d.h;
      const body=(u/(L*0.5))**2+(v/(L*0.2+0.05))**2+((h-H*0.72)/(H*0.32))**2<1,head=((u-L*0.62)**2+v*v+(h-H*1.05)**2)<(L*0.13+0.06)**2;
      if(body||head)return{d,x,y,z,animal:a,head,vital:head||Math.abs(u)<L*0.28}}
    for(const p of peds){if(Math.abs(p.x-x)<0.4&&Math.abs(p.y-y)<0.4&&z-gz<1.85)return{d,x,y,z,ped:p}}
    for(const c of S.activeCars){if(Math.abs(c.x-x)<c.t.len&&Math.abs(c.y-y)<c.t.len&&S.pointInCar(c,x,y,0)&&z-gz<(c.z||0)+c.t.ht)return{d,x,y,z,car:c}}}
  return null}
function shoot(){if(!scope.on||scope.cool>0)return;if(!(P.ammo[9]>0)){toast('Keine Patronen mehr – im Jagdgeschäft nachkaufen');sfx('beep',0.4);return}
  P.ammo[9]--;scope.cool=1.4;$('scAmmo').textContent=P.ammo[9]+' Patronen';sfx('gewehr',1,P.x,P.y);emit('shake',0.25);
  const e=eye(),dir=aimDir(),h=rayHit(e,dir,420);scope.kick=1;scare(P.x,P.y,180);
  for(const p of S.peds)if(p.kind==='civ'&&hypot(p.x-P.x,p.y-P.y)<40&&(p.state==='walk'||p.state==='idle')){p.state='flee';p.fleeT=rand(4,7);p.fx=P.x;p.fy=P.y}
  if(!h)return;
  if(h.animal){const a=h.animal;
    if(a.kind==='kuh'){a.dead=true;a.deadT=0;toast('Eine Kuh! Der Bauer ruft die Polizei.');if(S.offense)S.offense('weapon',3,a.x,a.y);return}
    if(h.vital){a.dead=true;a.deadT=0;a.fall=a.a;banner(h.head?'Kopfschuss':'Blattschuss',a.d.name+' auf '+Math.round(h.d)+' m – hingehen und bergen','#9fd36a');sfx('win',0.4)}
    else{a.hurt=(a.hurt||0)+1;flee(a,P.x,P.y);if(a.hurt>=2){a.dead=true;a.deadT=0;banner('Erlegt',a.d.name+' – nach zwei Treffern','#9fd36a')}else toast('Angeschossen – das Tier flieht')}
    if(!ST.license&&S.offense)S.offense('weapon',2.2,a.x,a.y)}
  else if(h.ped||h.car){const ex=h.x-Math.cos(dir.yaw)*1.2,ey=h.y-Math.sin(dir.yaw)*1.2;S.fireBullet(ex,ey,dir.yaw,'player',95,P,0.05,h.z-W.terrainAt(h.x,h.y),0)}
  else{S.addPart({k:'dust',x:h.x,y:h.y,z:h.z,vx:0,vy:0,vz:1.5,life:0.6,max:0.6,size:0.6,grow:1.5})}}

/* ================= fishing ================= */
const FS={on:false,st:'idle',t:0,bob:null,tension:0,prog:0,pull:0,pullT:0,slack:0,fish:null,hold:false};A.fish=FS;
const fUI=document.createElement('div');fUI.id='fishUI';fUI.hidden=true;fUI.innerHTML='<h4 id="fsTitle">Angeln</h4><div id="fsMsg"></div><div class="bar t" id="fsTB" hidden><i id="fsT"></i><span class="z"></span></div><div class="bar" id="fsPB" hidden><i id="fsP"></i></div><div class="row"><button type="button" class="go" id="fsMain">Auswerfen</button><button type="button" id="fsStop">Aufhören</button></div>';
document.body.appendChild(fUI);
const fsMain=$('fsMain');
fsMain.addEventListener('pointerdown',e=>{e.preventDefault();if(FS.st==='idle'||FS.st==='done')cast();else if(FS.st==='bite')strike();else if(FS.st==='fight'){FS.hold=true}});
for(const ev of['pointerup','pointercancel','pointerleave'])fsMain.addEventListener(ev,()=>{FS.hold=false});
$('fsStop').addEventListener('click',()=>fishStop());
window.addEventListener('keydown',e=>{if(!FS.on)return;if(e.code==='Space'){e.preventDefault();if(FS.st==='fight')FS.hold=true;else if(FS.st==='bite')strike();else if(FS.st==='idle'||FS.st==='done')cast()}else if(e.code==='Escape')fishStop()});
window.addEventListener('keyup',e=>{if(e.code==='Space')FS.hold=false});
function fsMsg(t){$('fsMsg').textContent=t}
function waterNear(x,y,r){for(let k=0;k<16;k++){const a=k/16*6.28;for(let d=1;d<=r;d+=1){if(W.at(x+Math.cos(a)*d,y+Math.sin(a)*d)===TY.WATER)return{a,d}}}return null}
function canFish(){if(!ST.rod||G.state!=='play'||(P.swim&&!P.inCar))return false;const c=P.inCar;if(c)return c.t.boat&&Math.abs(c.spd||0)<0.8;return!!waterNear(P.x,P.y,3.5)}
function fishStart(){if(!canFish())return;FS.on=true;FS.st='idle';fUI.hidden=false;fsMain.textContent='Auswerfen';fsMain.className='go';fsMsg(ST.bait+' Köder · Kühlbox '+ST.catch.length+'/20');$('fsTB').hidden=$('fsPB').hidden=true;$('fsTitle').textContent='Angeln'}
function fishStop(){FS.on=false;FS.st='idle';FS.bob=null;fUI.hidden=true;FS.hold=false}
A.fishStop=fishStop;
function shoreDist(x,y){let best=99;for(let k=0;k<12;k++){const a=k/12*6.28;for(let d=2;d<90;d+=3){if(!W.waterMask[Math.floor(y+Math.sin(a)*d)*W.MAP+Math.floor(x+Math.cos(a)*d)]){best=Math.min(best,d);break}}}return best}
function cast(){if(ST.bait<=0){fsMsg('Keine Köder mehr – Köder gibt es im Jagd- und Fischereigeschäft');return}if(ST.catch.length>=20){fsMsg('Die Kühlbox ist voll – bring den Fang zur Fischerei');return}
  const src=P.inCar||P;let a=P.inCar?P.inCar.a+Math.PI/2:P.a;const wn=P.inCar?null:waterNear(P.x,P.y,3.5);if(wn&&Math.abs(wrapA(a-wn.a))>1.2)a=wn.a;
  let bx=null,by=null;for(let d=rand(9,16);d>2;d-=1){const x=src.x+Math.cos(a)*d,y=src.y+Math.sin(a)*d;if(W.at(x,y)===TY.WATER){bx=x;by=y;break}}
  if(bx===null){fsMsg('Hier ist kein Wasser vor dir – dreh dich zum Wasser');return}
  ST.bait--;FS.bob={x:bx,y:by,dip:0};FS.st='wait';const dep=shoreDist(bx,by)*0.45;FS.depth=dep;const night=IH.env?IH.env.night:0;
  FS.t=rand(4,14)*(P.inCar?0.75:1)*(night>0.5?1.2:1);fsMain.textContent='…';fsMain.className='';fsMsg('Die Pose treibt. Warten … (Tiefe etwa '+Math.max(1,Math.round(dep))+' m)');sfx('splash',0.25,bx,by)}
function chooseFish(){const x=FS.bob.x,y=FS.bob.y;const lake=y>W.RY0&&W.at(x,y)===TY.WATER&&x>790&&x<1220&&y>2550&&y<3500;const hab=lake?'L':'R';const night=IH.env?IH.env.night>0.5:false;
  const pool=FISH.filter(f=>f.hab.includes(hab)&&FS.depth>=f.deep[0]-2&&FS.depth<=f.deep[1]);const ws=pool.map(f=>f.w*(night&&f.night?f.night:1));let tot=ws.reduce((s,v)=>s+v,0),r=Math.random()*tot;
  let f=pool[0];for(let i=0;i<pool.length;i++){r-=ws[i];if(r<=0){f=pool[i];break}}if(!f)f=FISH[4];
  const kg=f.kg[0]+(f.kg[1]-f.kg[0])*Math.pow(Math.random(),2.2);const cm=Math.round(Math.cbrt(kg/0.0105)*10)/1;return{id:f.id,name:f.name,lat:f.lat,kg,cm:Math.round(cm)}}
function strike(){FS.fish=chooseFish();FS.st='fight';FS.tension=0.35;FS.prog=0.12;FS.pull=0.4;FS.pullT=0;FS.slack=0;fsMain.textContent='Einholen (halten)';fsMain.className='hot';$('fsTB').hidden=$('fsPB').hidden=false;fsMsg('Angebissen! Halte die Schnur gespannt, aber nicht zu straff.');emit('shake',0.12);sfx('pick',0.6)}
function fishStep(dt){
  if(FS.on&&!canFish()&&FS.st!=='fight'){fishStop();return}
  if(!FS.on)return;
  if(FS.st==='wait'){FS.t-=dt;if(FS.bob)FS.bob.dip=Math.sin(performance.now()/400)*0.04;if(FS.t<=0){FS.st='bite';FS.t=1.25;fsMain.textContent='Anschlagen!';fsMain.className='hot';fsMsg('Biss!');sfx('beep',0.7);if(navigator.vibrate)try{navigator.vibrate(120)}catch(_){}}}
  else if(FS.st==='bite'){FS.t-=dt;if(FS.bob)FS.bob.dip=0.25+Math.sin(performance.now()/60)*0.08;if(FS.t<=0){FS.st='idle';FS.bob=null;fsMain.textContent='Auswerfen';fsMain.className='go';fsMsg('Zu spät – der Fisch hat den Köder geklaut. ('+ST.bait+' Köder)')}}
  else if(FS.st==='fight'){const f=FS.fish,str=clamp(0.35+Math.log2(1+f.kg)*0.22,0.35,1.3);FS.pullT-=dt;if(FS.pullT<=0){FS.pullT=rand(0.6,2.2);FS.pull=Math.random()<0.35?rand(0.7,1)*str:rand(0.1,0.45)*str}
    if(FS.hold){FS.tension+=(0.42+FS.pull*0.75)*dt;FS.prog+=(0.16/Math.max(0.6,str))*(1-FS.pull*0.6)*dt}else{FS.tension-=0.65*dt;FS.prog-=FS.pull*0.045*dt}
    FS.tension=clamp(FS.tension,0,1.05);FS.prog=clamp(FS.prog,0,1);if(FS.tension<0.1)FS.slack+=dt;else FS.slack=0;
    $('fsT').style.width=Math.round(FS.tension*100)+'%';$('fsP').style.width=Math.round(FS.prog*100)+'%';if(FS.bob){FS.bob.dip=0.3;const src=P.inCar||P;FS.bob.x+=(src.x-FS.bob.x)*dt*0.06*FS.prog;FS.bob.y+=(src.y-FS.bob.y)*dt*0.06*FS.prog}
    if(FS.tension>=1){FS.st='done';FS.bob=null;fsMain.textContent='Auswerfen';fsMain.className='go';$('fsTB').hidden=$('fsPB').hidden=true;fsMsg('Schnur gerissen! Das war ein kräftiger Fisch.');sfx('fail',0.5)}
    else if(FS.slack>3){FS.st='done';FS.bob=null;fsMain.textContent='Auswerfen';fsMain.className='go';$('fsTB').hidden=$('fsPB').hidden=true;fsMsg('Zu viel lose Schnur – der Fisch ist weg.')}
    else if(FS.prog>=1){FS.st='done';FS.bob=null;fsMain.textContent='Auswerfen';fsMain.className='go';$('fsTB').hidden=$('fsPB').hidden=true;
      ST.catch.push({id:f.id,name:f.name,kg:+f.kg.toFixed(2),cm:f.cm});ST.book[f.id]=(ST.book[f.id]||0)+1;const rec=!ST.best[f.id]||f.kg>ST.best[f.id];if(rec)ST.best[f.id]=+f.kg.toFixed(2);
      $('fsTitle').textContent=f.name+' · '+f.cm+' cm · '+f.kg.toFixed(2).replace('.',',')+' kg';fsMsg((rec?'Neuer Rekord! ':'')+f.lat+' · Wert etwa '+fmt(fishValue(f))+' · Kühlbox '+ST.catch.length+'/20');banner('Gefangen: '+f.name,f.cm+' cm, '+f.kg.toFixed(2).replace('.',',')+' kg','#7fd0ff');sfx('win',0.6);save()}}}

/* ================= context buttons: fish, scope, recover game ================= */
let actKey='';
function actions(){const out=[];if(TR.ride&&TR.ride.on&&TR.phase==='run'&&!TR.skipped)return[['Vorspulen ⏩',rideSkip]];if(G.state!=='play'||G.paused||scope.on||TR.ride)return out;
  if(!FS.on&&canFish())out.push(['Angeln',fishStart]);
  if(ST.rifle&&P.weapon===9&&!P.inCar&&!P.ride&&!P.swim)out.push(['Zielfernrohr',scopeOn]);
  if(!P.inCar){const a=animals.find(a=>a.dead&&a.kind!=='kuh'&&hypot(a.x-P.x,a.y-P.y)<3.2);if(a)out.push(['Wild bergen: '+a.d.name,()=>recover(a)])}
  return out}
function recover(a){const i=animals.indexOf(a);if(i<0)return;const kg=a.kg;if(ST.game.reduce((s,g)=>s+g.kg,0)+kg>260){toast('Zu schwer – bring erst das Wild zum Wildbret-Händler');return}
  animals.splice(i,1);ST.game.push({id:a.kind,name:a.d.name,kg:+kg.toFixed(1),trophy:!!(a.d.trophy)});toast(a.d.name+' geborgen ('+Math.round(kg)+' kg) – beim Wildbret-Händler in Kreuth verkaufen');sfx('pick');save()}
function renderActs(){act.style.display=scope.on?'none':'flex';const list=actions();const key=list.map(a=>a[0]).join('|');if(key===actKey)return;actKey=key;act.innerHTML='';for(const[t,fn]of list){const b=document.createElement('button');b.type='button';b.textContent=t;b.addEventListener('click',e=>{e.preventDefault();fn();actKey='\u0000'});act.appendChild(b)}}

/* ================= per frame ================= */
A.update=dt=>{if(G.state==='menu')return;
  if(!boatsSpawned&&G.state==='play'){boatsSpawned=true;for(const t of ST.boats)spawnBoat(t,false)}
  trainStep(dt);
  if(TR.ride&&TR.ride.on&&TR.dir<0&&TR.ride.to==='hbf'&&TR.s<TR.len+60&&!TR.ride.dark){TR.ride.dark=true;fadeTo(true,'München Hauptbahnhof')}
  if(TR.ride&&TR.ride.on){const q=railPt(clamp(TR.s-TR.dir*TR.len*0.3,2,R.len-2));if(q){P.x=q.x;P.y=q.y;P.lx=P.x;P.ly=P.y;P.a=Math.atan2(q.ty,q.tx)+(TR.dir<0?Math.PI:0)}}
  // the first time down in the valley
  {const me=P.inCar||P;if(!A.welcomed&&me.y>W.RY0+380&&G.state==='play'){A.welcomed=true;banner('Tegernseer Tal','Landkreis Miesbach · Oberbayern','#9fd36a')}}
  lakeAmbient(dt);animalsStep(dt);scopeStep(dt);fishStep(dt);
  // shots without the scope hit animals too (the rifle drops them, a pistol needs a few)
  for(const b of S.bullets){if(b.owner!=='player')continue;const x0=b.x-b.vx*dt,y0=b.y-b.vy*dt,dx=b.x-x0,dy=b.y-y0,L2=dx*dx+dy*dy||1;
    for(const a of animals){if(a.dead||Math.abs(a.x-b.x)>30||Math.abs(a.y-b.y)>30)continue;const t=clamp(((a.x-x0)*dx+(a.y-y0)*dy)/L2,0,1),d=hypot(x0+dx*t-a.x,y0+dy*t-a.y);if(d>a.d.len*0.32+0.2||b.z>Math.max(1.6,a.d.h*1.3))continue;
      b.life=0;a.hurt=(a.hurt||0)+b.dmg;if(a.kind==='kuh'){a.dead=true;a.deadT=0;toast('Eine Kuh! Der Bauer ruft die Polizei.');if(S.offense)S.offense('weapon',3,a.x,a.y)}
      else if(a.hurt>=60){a.dead=true;a.deadT=0;a.fall=a.a;banner('Erlegt',a.d.name+' – hingehen und bergen','#9fd36a');if(!ST.license&&S.offense)S.offense('weapon',2.2,a.x,a.y)}else flee(a,P.x,P.y);break}}
  // a shot in the valley scares the animals
  if(S.input&&S.input.fire&&!P.inCar&&P.weapon>0&&inValley(P.x,P.y))scare(P.x,P.y,140);
  renderActs()};
A.markers=()=>[];
})(window));
