/* Isar Heat 2 — world generation (units: metres; x = east, y = south) */
(window.IH_MODS=window.IH_MODS||[]).push(()=>(function(root){
'use strict';
const IH=root.IH=root.IH||{};

function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
let rng=mulberry32(0x15A2026);const rngOut=mulberry32(0x6A2C);   // rngOut: everything added outside the city later, so the city itself never changes
const R=(a,b)=>a+(b-a)*rng(),RI=(a,b)=>Math.floor(a+(b-a+1)*rng()),pickR=a=>a[Math.floor(rng()*a.length)];
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
const hypot=Math.hypot;

const MAP=2000;   // city 0–1200; to the east the airport and Hallbergmoos, around it open country
const MAPH=4000,RY0=2000;   // the map is 2000 m wide and 4000 m long: south of y = 2000 the Voralpenland and the Tegernsee valley
const TY={GRASS:0,ROAD:1,WALK:2,BUILD:3,WATER:4,BRIDGE:5,PARK:6,PLAZA:7,LOT:8,BANK:9,RAIL:10,SOLID:11,FIELD:12,TRACK:13};
const RES=99;
const grid=new Uint8Array(MAP*MAPH);
const cross=new Uint8Array(MAP*MAPH);     // zebra crossing cells
const waterMask=new Uint8Array(MAP*MAPH);
const airside=new Uint8Array(MAP*MAPH);   // inside the airport fence
function at(x,y){x=Math.floor(x);y=Math.floor(y);return(x<0||y<0||x>=MAP||y>=MAPH)?TY.SOLID:grid[y*MAP+x]}

/* ---------- rasterisers ---------- */
function fillPoly(pts,f){
  let y0=1e9,y1=-1e9;for(const p of pts){if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1]}
  y0=Math.max(0,Math.floor(y0));y1=Math.min(MAPH-1,Math.ceil(y1));
  const xs=[];
  for(let y=y0;y<=y1;y++){
    const cy=y+0.5;xs.length=0;
    for(let i=0,n=pts.length;i<n;i++){const a=pts[i],b=pts[(i+1)%n];if((a[1]<=cy&&b[1]>cy)||(b[1]<=cy&&a[1]>cy))xs.push(a[0]+(cy-a[1])/(b[1]-a[1])*(b[0]-a[0]))}
    xs.sort((a,b)=>a-b);
    for(let k=0;k+1<xs.length;k+=2){const xa=Math.max(0,Math.ceil(xs[k]-0.5)),xb=Math.min(MAP-1,Math.floor(xs[k+1]-0.5));for(let x=xa;x<=xb;x++)f(y*MAP+x,x,y)}
  }
}
function fillCircle(cx,cy,r,f){const x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(MAP-1,Math.ceil(cx+r)),y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(MAPH-1,Math.ceil(cy+r));for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const dx=x+0.5-cx,dy=y+0.5-cy;if(dx*dx+dy*dy<=r*r)f(y*MAP+x,x,y)}}
function fillThick(pts,hw,f,caps){
  for(let i=0;i<pts.length-1;i++){const a=pts[i],b=pts[i+1];const dx=b[0]-a[0],dy=b[1]-a[1],l=hypot(dx,dy)||1;const nx=-dy/l*hw,ny=dx/l*hw;fillPoly([[a[0]+nx,a[1]+ny],[b[0]+nx,b[1]+ny],[b[0]-nx,b[1]-ny],[a[0]-nx,a[1]-ny]],f)}
  for(let i=caps?0:1;i<(caps?pts.length:pts.length-1);i++)fillCircle(pts[i][0],pts[i][1],hw,f);
}
const set=(v,allow)=>i=>{if(!allow||allow(grid[i]))grid[i]=v};
function ellipse(cx,cy,rx,ry,n,rot){const out=[];rot=rot||0;const c=Math.cos(rot),s=Math.sin(rot);for(let i=0;i<n;i++){const t=i/n*Math.PI*2,x=Math.cos(t)*rx,y=Math.sin(t)*ry;out.push([cx+x*c-y*s,cy+x*s+y*c])}return out}
function rect(x0,y0,x1,y1){return[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]}
function pip(p,poly){let ins=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))ins=!ins}return ins}

/* ---------- polylines ---------- */
function densify(pts,step){const out=[pts[0]];for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];const l=hypot(b[0]-a[0],b[1]-a[1]);const n=Math.max(1,Math.ceil(l/step));for(let k=1;k<=n;k++)out.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}return out}
function catmull(ctrl,closed,step){
  const P=closed?ctrl.concat([ctrl[0]]):ctrl;const out=[];const n=ctrl.length;
  const g=i=>closed?ctrl[(i+n)%n]:ctrl[clamp(i,0,n-1)];
  const segs=closed?n:n-1;
  for(let i=0;i<segs;i++){const p0=g(i-1),p1=g(i),p2=g(i+1),p3=g(i+2);const l=hypot(p2[0]-p1[0],p2[1]-p1[1]);const m=Math.max(2,Math.ceil(l/step));
    for(let k=0;k<m;k++){const t=k/m,t2=t*t,t3=t2*t;const f=(a,b,c,d)=>0.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t2+(-a+3*b-3*c+d)*t3);out.push([f(p0[0],p1[0],p2[0],p3[0]),f(p0[1],p1[1],p2[1],p3[1])])}}
  out.push(closed?[out[0][0],out[0][1]]:[ctrl[n-1][0],ctrl[n-1][1]]);void P;
  return out;
}
function cumLen(pts){const c=[0];for(let i=1;i<pts.length;i++)c.push(c[i-1]+hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));return c}
function pointAt(pts,cum,s){
  const L=cum[cum.length-1];s=clamp(s,0,L);
  let lo=0,hi=cum.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(cum[m]<=s)lo=m;else hi=m}
  const a=pts[lo],b=pts[hi]||a,seg=(cum[hi]-cum[lo])||1,t=(s-cum[lo])/seg;
  const tx=(b[0]-a[0])/seg,ty=(b[1]-a[1])/seg;
  return{x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t,tx,ty};
}

/* ---------- the Tegernsee valley (south of y = 2000): terrain ---------- */
// Everything down here has its own random numbers, so nothing in the city or around the airport changes.
const rngReg=mulberry32(0x7E6E5EE);const RR=(a,b)=>a+(b-a)*rngReg();
// the flat valley floor: the Voralpenland in the north, the lake and its shores, the Rottach and Weissach valleys. Outside it the mountains rise.
const FLOOR=[[0,2000],[2000,2000],[2000,2440],[1890,2470],[1760,2520],[1600,2560],[1470,2620],[1425,2720],[1430,2850],[1435,2980],[1420,3120],[1405,3260],[1410,3380],
  [1470,3460],[1540,3560],[1610,3680],[1650,3790],[1610,3850],[1530,3830],[1450,3740],[1370,3660],[1290,3640],[1210,3650],[1160,3655],[1095,3640],[1020,3610],[940,3600],
  [870,3570],[800,3500],[745,3410],[690,3300],[650,3180],[628,3050],[622,2920],[630,2800],[600,2700],[500,2630],[330,2580],[150,2560],[0,2560]];
const TC=4,TW=MAP/TC+1,TH=(MAPH-RY0)/TC+1;
const terr=new Float32Array(TW*TH),vdist=new Float32Array(TW*TH);
{for(let j=0;j<TH;j++)for(let i=0;i<TW;i++)vdist[j*TW+i]=pip([i*TC,RY0+j*TC],FLOOR)?0:1e7;
 const d1=TC,d2=TC*Math.SQRT2;
 for(let j=0;j<TH;j++)for(let i=0;i<TW;i++){const k=j*TW+i;let v=vdist[k];if(!v)continue;if(i>0)v=Math.min(v,vdist[k-1]+d1);if(j>0){v=Math.min(v,vdist[k-TW]+d1);if(i>0)v=Math.min(v,vdist[k-TW-1]+d2);if(i<TW-1)v=Math.min(v,vdist[k-TW+1]+d2)}vdist[k]=v}
 for(let j=TH-1;j>=0;j--)for(let i=TW-1;i>=0;i--){const k=j*TW+i;let v=vdist[k];if(!v)continue;if(i<TW-1)v=Math.min(v,vdist[k+1]+d1);if(j<TH-1){v=Math.min(v,vdist[k+TW]+d1);if(i<TW-1)v=Math.min(v,vdist[k+TW+1]+d2);if(i>0)v=Math.min(v,vdist[k+TW-1]+d2)}vdist[k]=v}}
// smooth value noise (a fixed lattice, so the hills outside the map continue the ones inside)
const NZ=97,nzv=new Float32Array(NZ*NZ);for(let i=0;i<nzv.length;i++)nzv[i]=rngReg();
function vnoise(x,y){const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);const V=(a,b)=>nzv[(((b%NZ)+NZ)%NZ)*NZ+(((a%NZ)+NZ)%NZ)];
  return(V(ix,iy)*(1-sx)+V(ix+1,iy)*sx)*(1-sy)+(V(ix,iy+1)*(1-sx)+V(ix+1,iy+1)*sx)*sy}
function ridged(x,y){let v=0,a=0.55,f=1/210;for(let o=0;o<4;o++){const n=1-Math.abs(2*vnoise(x*f+o*7.3,y*f-o*3.1)-1);v+=a*n*n;a*=0.5;f*=2.07}return v}
// the summits: Hirschberg and Fockenstein in the west, Setzberg and Wallberg in the south, Neureuth, Baumgartenschneid and Riederstein in the east
const PEAKS=[[260,2760,70,230],[360,3260,150,240],[150,3700,140,320],[600,3650,80,170],[880,3820,150,200],[1090,3860,175,170],[1310,3930,130,220],
  [1660,2720,55,190],[1720,3060,120,220],[1610,3340,105,170],[1900,3450,150,260],[1820,3920,170,300],[2150,2800,110,300],[-150,3000,120,300]];
const HILLS=[[1930,2395,44,88],[260,2200,14,120],[560,2440,10,80],[1600,2060,9,110]];
function mountH(x,y){let h=26;for(const[px,py,a,s]of PEAKS){const dx=x-px,dy=y-py;h+=a*0.74*Math.exp(-(dx*dx+dy*dy)/(2*s*s))}return h+ridged(x,y)*64-16}
function hillH(x,y){let h=0;for(const[px,py,a,s]of HILLS){const dx=x-px,dy=y-py;h+=a*Math.exp(-(dx*dx+dy*dy)/(2*s*s))}return h}
// the railway leaves the Taubenberg through a tunnel: a cutting in front of the portal
const PORTAL={x:1832,y:2410,a:Math.PI};   // facing west
function terrainRaw(x,y,d){const m=mountH(x,y);let h=m*(0.14*smooth(d/70)+0.86*smooth((d-25)/390))+hillH(x,y);
  {const dx=x-PORTAL.x,dy=y-PORTAL.y;if(dx<=1&&dx>-82&&Math.abs(dy)<24)h*=1-(1-smooth((Math.abs(dy)-5)/16))*smooth((dx+80)/15)}
  return Math.max(0,Math.min(250,h))}
for(let j=0;j<TH;j++)for(let i=0;i<TW;i++){const k=j*TW+i;terr[k]=terrainRaw(i*TC,RY0+j*TC,vdist[k])}
const RAIL_CTRL=[[1832,2410],[1700,2420],[1560,2428],[1420,2436],[1300,2446],[1230,2462],[1180,2482],[1150,2510],[1136,2545],[1142,2590],[1172,2640],[1210,2700],[1245,2765],[1280,2820],[1305,2848],[1318,2860]];
{const RP=smoothPts(RAIL_CTRL,2),dm=new Float32Array(TW*TH).fill(1e9),R2=34;
 for(const[px,py]of RP){const i0=Math.max(0,Math.floor((px-R2)/TC)),i1=Math.min(TW-1,Math.ceil((px+R2)/TC)),j0=Math.max(0,Math.floor((py-R2-RY0)/TC)),j1=Math.min(TH-1,Math.ceil((py+R2-RY0)/TC));
   for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const d=hypot(i*TC-px,RY0+j*TC-py),k=j*TW+i;if(d<dm[k])dm[k]=d}}
 for(let k=0;k<TW*TH;k++){if(dm[k]>=R2)continue;const x=(k%TW)*TC;if(x>PORTAL.x+1)continue;terr[k]*=smooth((dm[k]-5)/26)}}
// the hills fade out towards the city edge, so there is no step where Munich's flat ground ends
for(let j=0;j*TC<90&&j<TH;j++){const f=smooth(j*TC/90);for(let i=0;i<TW;i++)terr[j*TW+i]*=f}
// ground height (0 on the valley floor and everywhere in the north)
function terrainAt(x,y){if(y<RY0)return 0;const fx=clamp(x/TC,0,TW-1.001),fy=clamp((y-RY0)/TC,0,TH-1.001),i=Math.floor(fx),j=Math.floor(fy),tx=fx-i,ty=fy-j,k=j*TW+i;
  // the same two triangles per cell as the ground mesh that is drawn (diagonal from (i,j+1) to (i+1,j)), so wheels and feet sit exactly on what you see
  const h00=terr[k],h10=terr[k+1],h01=terr[k+TW],h11=terr[k+TW+1];
  return tx+ty<=1?h00+(h10-h00)*tx+(h01-h00)*ty:h11+(h01-h11)*(1-tx)+(h10-h11)*(1-ty)}
// outside the map (the mountains seen beyond the edge): the same summits, rising further
function terrainOut(x,y){if(y<RY0-50)return 0;const cx=clamp(x,0,MAP),cy=clamp(y,RY0,MAPH);const e=terrainAt(cx,cy),o=hypot(x-cx,y-cy);
  const far=(y<2560?hillH(x,y)+18*smooth((o-150)/600)*(0.6+vnoise(x/300,y/300)):mountH(x,y)*1.15+60*smooth((o-200)/900));return e+(Math.max(e,far)-e)*smooth(o/260)}
// a strip along a polyline (rivers): polygon from the two offset lines
function ribbon(pts,hw){const L=[],Rr=[];for(let i=0;i<pts.length;i++){const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];const dx=b[0]-a[0],dy=b[1]-a[1],l=hypot(dx,dy)||1;const h=typeof hw==='function'?hw(i):hw;L.push([pts[i][0]-dy/l*h,pts[i][1]+dx/l*h]);Rr.push([pts[i][0]+dy/l*h,pts[i][1]-dx/l*h])}return L.concat(Rr.reverse())}
/* ---------- the river ---------- */
const riverX=y=>830+22*Math.sin(y/150)+9*Math.sin(y/57);
const islandF=y=>smooth((y-785)/40)*smooth((960-y)/40);
const riverHalf=y=>23+37*islandF(y);
const islandHalf=y=>33*smooth((y-815)/25)*smooth((935-y)/25);
const westX=y=>riverX(y)-riverHalf(y)-32,eastX=y=>riverX(y)+riverHalf(y)+32;
function riverPoly(extra){const L=[],Rr=[];for(let y=-20;y<=MAP+20;y+=6){L.push([riverX(y)-riverHalf(y)-extra,y]);Rr.push([riverX(y)+riverHalf(y)+extra,y])}return L.concat(Rr.reverse())}
function islandPoly(){const L=[],Rr=[];for(let y=815;y<=935;y+=4){const h=Math.max(0.01,islandHalf(y));L.push([riverX(y)-h,y]);Rr.push([riverX(y)+h,y])}return L.concat(Rr.reverse())}

/* ---------- zones ---------- */
grid.fill(TY.GRASS);
const draw={zones:[],water:[],paths:[]};   // vector data for the ground textures
const egEast=[];for(let y=125;y<=500;y+=10)egEast.push([riverX(y)-riverHalf(y)-16,y]);
const ENGLISCHER=[[595,125]].concat(egEast).concat([[600,500]]);
const OLYMPIA=[[90,92],[362,92],[362,250],[270,284],[150,316],[90,350]];
const parks=[ENGLISCHER,OLYMPIA];
for(const p of parks){fillPoly(p,set(TY.PARK));draw.zones.push({t:'park',pts:p})}
const WIESN=ellipse(290,865,108,66,48);
fillPoly(WIESN,set(TY.FIELD));draw.zones.push({t:'field',pts:WIESN});
const plazas=[
  rect(478,615,565,668),             // Marienplatz
  rect(408,586,493,640),             // Frauenplatz
  rect(568,670,628,718),             // Viktualienmarkt
  rect(330,604,352,672),             // Bahnhofplatz
  rect(498,486,545,512),             // Odeonsplatz
  ellipse(1080,112,110,92,40),       // Arena
  ellipse(190,190,82,66,36),         // Olympiastadion
  ellipse(420,166,46,40,28),         // BMW
];
for(const p of plazas){fillPoly(p,set(TY.PLAZA));draw.zones.push({t:'plaza',pts:p})}
const KAUFINGER=[[364,650],[420,647],[480,643]];
fillThick(KAUFINGER,8,set(TY.PLAZA),true);draw.zones.push({t:'plazaLine',pts:KAUFINGER,w:16});
// reserved landmark footprints (no streets, no generic buildings)
const reserved=[rect(205,606,330,674),rect(872,566,942,636),circleR(300,245,16),rect(126,826,158,896),rect(450,332,510,400),rect(530,332,590,400)];
function circleR(x,y,r){return ellipse(x,y,r,r,20)}
for(const p of reserved)fillPoly(p,set(RES));
// river, banks, island, lakes
fillPoly(riverPoly(14),set(TY.BANK,t=>t===TY.GRASS||t===TY.PARK));
fillPoly(riverPoly(0),set(TY.WATER));
const ISL=islandPoly();fillPoly(ISL,set(TY.PLAZA));
const lakes=[ellipse(680,150,40,20,28),ellipse(255,262,55,16,28)];
for(const l of lakes)fillPoly(l,set(TY.WATER));
draw.water.push({outer:riverPoly(0),holes:[ISL],river:true});for(const l of lakes)draw.water.push({outer:l,holes:[]});
draw.zones.push({t:'bank',pts:riverPoly(14)});
// the Tegernsee, the Mangfall flowing out of it at Gmund, and the Isar coming down from the south-west
const LAKE=catmull([[985,2560],[1040,2575],[1085,2620],[1120,2690],[1150,2770],[1180,2840],[1205,2900],[1195,2955],[1185,3040],[1180,3120],[1175,3200],[1168,3280],[1162,3350],[1172,3405],
  [1160,3455],[1135,3482],[1098,3486],[1072,3462],[1052,3432],[1030,3442],[1004,3476],[965,3492],[922,3482],[890,3452],[870,3400],[860,3330],[850,3250],[835,3170],[815,3090],[803,3010],
  [808,2930],[822,2850],[842,2770],[870,2690],[905,2630],[942,2588]],true,8);
const MANGFALL=catmull([[985,2572],[980,2520],[971,2480],[975,2440],[990,2400],[985,2350],[960,2300],[925,2250],[880,2200],[840,2150],[806,2104]],false,6);
const ISAR_S=catmull([[riverX(1990),1990],[riverX(2030),2030],[812,2090],[760,2160],[690,2220],[600,2268],[480,2308],[340,2338],[180,2366],[-40,2400]],false,6);
fillPoly(LAKE,set(TY.WATER));fillThick(ISAR_S,23,set(TY.WATER),true);fillThick(MANGFALL,8,set(TY.WATER),true);
fillThick(ISAR_S,37,set(TY.BANK,g=>g===TY.GRASS),true);fillThick(MANGFALL,12,set(TY.BANK,g=>g===TY.GRASS),true);
draw.water.push({outer:LAKE,holes:[],lake:true},{outer:ribbon(ISAR_S,23),holes:[],reg:true},{outer:ribbon(MANGFALL,8),holes:[],reg:true});
draw.zones.push({t:'bank',pts:ribbon(ISAR_S,37)},{t:'bank',pts:ribbon(MANGFALL,12)});
// a strip of gravel beach and reeds all round the lake
{const SH=[];for(let i=0;i<LAKE.length;i++)SH.push(LAKE[i]);draw.zones.push({t:'shore',pts:SH,w:5})}
fillThick(LAKE.concat([LAKE[0]]),3.5,set(TY.BANK,g=>g===TY.GRASS),true);
for(let i=0;i<MAP*MAPH;i++)waterMask[i]=grid[i]===TY.WATER?1:0;

/* ---------- road skeleton ---------- */
const roads=[];
function road(name,pts,o){o=o||{};const r={name,pts:densify(pts,o.step||10),w:o.w||7.5,lanes:o.lanes||1,walk:o.walk===undefined?3.5:o.walk,oneway:!!o.oneway,closed:!!o.closed,major:o.major!==false,infill:!!o.infill,alley:!!o.alley,noai:!!o.noai,country:!!o.country,suburb:!!o.suburb,own:!!o.own,motorway:!!o.motorway,once:!!o.once,ramp:!!o.ramp,over:o.over||null};roads.push(r);return r}
const RING_A=(()=>{const x0=360,x1=690,y0=480,y1=780,r=55,pts=[];const arc=(cx,cy,a0)=>{for(let k=0;k<=6;k++){const a=a0+k/6*Math.PI/2;pts.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r])}};
  arc(x1-r,y0+r,-Math.PI/2);arc(x1-r,y1-r,0);arc(x0+r,y1-r,Math.PI/2);arc(x0+r,y0+r,Math.PI);pts.push([pts[0][0],pts[0][1]]);return pts})();
road('Altstadtring',RING_A,{w:14,lanes:2,closed:true,alley:true});
const SG={x:520,y:300,r:24};
road('Ludwigstraße',[[520,486],[520,SG.y+SG.r]],{w:10,walk:5,alley:true});
{const p=[];for(let k=0;k<=28;k++){const a=-k/28*Math.PI*2;p.push([SG.x+Math.cos(a)*SG.r,SG.y+Math.sin(a)*SG.r])}road('Siegestor-Kreisel',p,{w:8,oneway:true,closed:true,step:6,walk:3})}
road('Leopoldstraße',[[520,SG.y-SG.r],[521,180],[523,40]],{w:10,walk:5,alley:true});
const RB={x:eastX(520),y:520,r:22};
const rbPts=[];for(let k=0;k<=24;k++){const a=-k/24*Math.PI*2;rbPts.push([RB.x+Math.cos(a)*RB.r,RB.y+Math.sin(a)*RB.r])}
road('Friedensengel-Kreisel',rbPts,{w:8,oneway:true,closed:true,step:6,walk:3});
road('Prinzregentenstraße',[[682,521],[760,520],[RB.x-RB.r,520]],{w:14,lanes:2,alley:true});
road('Prinzregentenstraße Ost',[[RB.x+RB.r,520],[1000,518],[1190,512]],{w:14,lanes:2,alley:true});
{const n=[];for(let y=104;y<RB.y-RB.r-14;y+=12)n.push([eastX(y),y]);n.push([RB.x,RB.y-RB.r]);road('Isarufer Ost Nord',n,{w:8,alley:true});
 const s=[[RB.x,RB.y+RB.r]];for(let y=RB.y+RB.r+14;y<=1192;y+=12)s.push([eastX(y),y]);road('Isarufer Ost',s,{w:8,alley:true});
 const w=[];for(let y=513;y<=1192;y+=12)w.push([westX(y),y]);road('Isarufer West',w,{w:8,alley:true})}
road('Maximilianstraße',[[686,600],[760,600],[eastX(600)+4,600]],{w:9,walk:4});
{const yb=838;road('Zweibrückenstraße',[[684,712],[722,775],[westX(yb)+2,yb-6],[westX(yb)-6,yb],[eastX(yb)+6,yb],[980,880],[1190,952]],{w:14,lanes:2})}
{const yb=995;road('Reichenbachstraße',[[575,776],[630,860],[690,950],[westX(yb)+2,yb],[eastX(yb)+4,yb],[952,1060],[992,1192]],{w:9})}
const MR_CTRL=[[100,640],[150,420],[290,300],[450,232],[640,196],[860,214],[1040,330],[1085,600],[1030,900],[860,1078],[640,1112],[420,1092],[220,1012],[96,860]];
const MRING=catmull(MR_CTRL,true,14);
road('Mittlerer Ring',MRING,{w:15,lanes:2,closed:true,step:14});
road('Frankfurter Ring',[[60,110],[400,110],[700,110],[1004,112]],{w:9});
road('Dachauer Straße',[[372,500],[300,420],[200,345],[110,262],[62,120]],{w:9});
road('Arnulfstraße',[[364,596],[250,590],[120,575],[14,570]],{w:14,lanes:2});
road('Bayerstraße',[[364,684],[240,690],[120,700],[14,720]],{w:14,lanes:2});
road('Lindwurmstraße',[[430,776],[445,860],[430,960],[400,1060],[370,1192]],{w:9});
const BAVARIA=ellipse(290,865,128,88,40);BAVARIA.push([BAVARIA[0][0],BAVARIA[0][1]]);
road('Bavariaring',BAVARIA,{w:8,closed:true,alley:true});
road('Lerchenauer Straße',[[332,104],[334,230],[336,300]],{w:8});
road('Theatinerstraße',[[505,476],[505,575]],{w:7});
road('Dienerstraße',[[565,476],[565,612]],{w:7});
road('Maxburgstraße',[[355,560],[512,560]],{w:7});
road('Tal',[[566,652],[630,657],[694,662]],{w:8});
road('Sendlinger Straße',[[500,668],[450,725],[432,782]],{w:7});
road('Hofgartenstraße',[[545,505],[700,505]],{w:7});
road('Theresienhöhe',[[290,781],[289,684]],{w:8});
road('Wiesn-Zufahrt',[[414,866],[452,861]],{w:7});
road('Hansastraße',[[290,949],[293,1060]],{w:8});
road('Herzog-Wilhelm-Straße',[[364,720],[420,722],[452,724]],{w:7});
// out of town: Erdinger Landstraße to Hallbergmoos, the Flughafen-Zubringer and the airport loop
road('Erdinger Landstraße',[[1190,512],[1260,522],[1340,516],[1420,500],[1500,494],[1560,498],[1600,500]],{w:9,country:true,walk:2,once:true});
for(const y of[460,500,540,580])road('Hallbergmoos',[[1600,y],[1640,y],[1680,y],[1720,y],[1760,y]],{w:7,suburb:true,walk:2.5});
for(const x of[1600,1640,1680,1720,1760])road('Hallbergmoos',[[x,460],[x,500],[x,540],[x,580]],{w:7,suburb:true,walk:2.5});
road('Flughafen-Zubringer',[[1600,460],[1602,430],[1604,400],[1604,360],[1606,340]],{w:12,lanes:2,country:true,walk:1});
road('Terminalstraße',[[1606,340],[1650,338],[1668,320],[1668,180],[1650,162],[1612,162],[1596,180],[1596,320],[1606,340]],{w:10,country:true,closed:true,walk:3});
road('Zentralallee',[[1596,250],[1668,250]],{w:8,country:true,walk:3});
road('Fliegerhorststraße',[[1720,580],[1724,700],[1734,820],[1744,950],[1750,1080],[1750,1170]],{w:9,country:true,walk:1,once:true});
const MAJOR_COUNT=roads.length;

/* ---------- infill districts ---------- */
const districts=[
  {name:'Maxvorstadt',poly:[[140,370],[505,352],[505,470],[365,474],[140,545]],ang:0.04,sp:72,style:'mid'},
  {name:'Neuhausen',poly:[[18,360],[142,368],[142,560],[18,566]],ang:0.32,sp:70,style:'mid'},
  {name:'Westend',poly:[[18,705],[352,700],[356,768],[18,768]],ang:-0.12,sp:62,style:'mid'},
  {name:'Glockenbach',poly:[[452,795],[738,798],[738,1012],[452,1045]],ang:0.62,sp:70,style:'mid'},
  {name:'Haidhausen',poly:[[952,546],[1190,540],[1190,958],[905,995],[905,668],[952,650]],ang:-0.22,sp:78,style:'mid'},
  {name:'Bogenhausen',poly:[[905,226],[1190,226],[1190,494],[905,494]],ang:0.18,sp:84,style:'out'},
  {name:'Sendling',poly:[[18,972],[396,972],[396,1192],[18,1192]],ang:0.0,sp:80,style:'out'},
  {name:'Giesing',poly:[[900,1004],[1190,980],[1190,1192],[900,1192]],ang:0.38,sp:74,style:'out'},
  {name:'Milbertshofen',poly:[[346,120],[510,120],[510,214],[346,268]],ang:0.0,sp:62,style:'out'},
  {name:'Lehel',poly:[[700,560],[735,560],[735,770],[700,770]],ang:0,sp:999,style:'mid'},
];
// buffer around majors so infill streets never run alongside them
const majorBuf=new Uint8Array(MAP*MAPH);
for(let i=0;i<MAJOR_COUNT;i++){const r=roads[i];fillThick(r.pts,r.w/2+r.walk+16,(k)=>{majorBuf[k]=1},true)}
function clipConvex(p0,d,poly){ // returns [tmin,tmax] of line p0+t*d inside convex poly (CCW or CW)
  let t0=-1e9,t1=1e9;const n=poly.length;
  let area=0;for(let i=0;i<n;i++){const a=poly[i],b=poly[(i+1)%n];area+=a[0]*b[1]-b[0]*a[1]}const sg=area>0?1:-1;
  for(let i=0;i<n;i++){const a=poly[i],b=poly[(i+1)%n];const ex=b[0]-a[0],ey=b[1]-a[1];
    const nx=-ey*sg,ny=ex*sg; // inward normal
    const num=(p0[0]-a[0])*nx+(p0[1]-a[1])*ny,den=d[0]*nx+d[1]*ny;
    if(Math.abs(den)<1e-9){if(num<0)return null;continue}
    const t=-num/den;if(den>0)t0=Math.max(t0,t);else t1=Math.min(t1,t)}
  return t0<t1?[t0,t1]:null;
}
const badForStreet=t=>t===TY.PARK||t===TY.FIELD||t===TY.PLAZA||t===TY.BANK||t===TY.WATER||t===RES;
for(const D of districts){
  const cx=D.poly.reduce((s,p)=>s+p[0],0)/D.poly.length,cy=D.poly.reduce((s,p)=>s+p[1],0)/D.poly.length;
  for(const fam of[0,1]){
    const a=D.ang+fam*Math.PI/2,d=[Math.cos(a),Math.sin(a)],pr=[-d[1],d[0]];
    let lo=1e9,hi=-1e9;for(const p of D.poly){const k=(p[0]-cx)*pr[0]+(p[1]-cy)*pr[1];lo=Math.min(lo,k);hi=Math.max(hi,k)}
    for(let k=lo+D.sp*R(0.35,0.75);k<hi-D.sp*0.3;k+=D.sp*R(0.82,1.2)){
      const p0=[cx+pr[0]*k,cy+pr[1]*k];const c=clipConvex(p0,d,D.poly);if(!c)continue;
      const tA=c[0]-6,tB=c[1]+6;
      // walk, cutting at excluded cells and long runs inside major buffers
      let run=[],bufRun=0;
      const flush=()=>{if(run.length>=2){const L=hypot(run[run.length-1][0]-run[0][0],run[run.length-1][1]-run[0][1]);if(L>=28)road(D.name,[run[0],run[run.length-1]],{w:7,infill:true,major:false,step:10})}run=[]};
      for(let t=tA;t<=tB;t+=2){
        const x=p0[0]+d[0]*t,y=p0[1]+d[1]*t;
        if(x<6||y<6||x>MAP-6||y>MAP-6){flush();continue}
        const g=grid[Math.floor(y)*MAP+Math.floor(x)];
        if(badForStreet(g)){flush();continue}
        if(majorBuf[Math.floor(y)*MAP+Math.floor(x)]){bufRun+=2;if(bufRun>34){flush();continue}}else bufRun=0;
        run.push([x,y]);
      }
      flush();
    }
  }
}

/* ---------- graph construction ---------- */
function buildGraph(){
  const segs=[];
  roads.forEach((r,ri)=>{r.splits=[];for(let i=0;i<r.pts.length-1;i++)segs.push({ri,i,a:r.pts[i],b:r.pts[i+1]})});
  const CS=40,hash=new Map();
  segs.forEach((s,si)=>{const x0=Math.floor(Math.min(s.a[0],s.b[0])/CS),x1=Math.floor(Math.max(s.a[0],s.b[0])/CS),y0=Math.floor(Math.min(s.a[1],s.b[1])/CS),y1=Math.floor(Math.max(s.a[1],s.b[1])/CS);for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const k=y*1000+x;let l=hash.get(k);if(!l)hash.set(k,l=[]);l.push(si)}});
  const seen=new Set();
  for(const list of hash.values()){
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const A=segs[list[i]],B=segs[list[j]];
      if(overs(roads[A.ri]).includes(roads[B.ri].name)||overs(roads[B.ri]).includes(roads[A.ri].name))continue;   // a bridge: no junction
      if(A.ri===B.ri){const r=roads[A.ri];const n=r.pts.length-1;const d=Math.abs(A.i-B.i);if(d<=1||(r.closed&&d===n-1))continue}
      const key=list[i]<list[j]?list[i]*100000+list[j]:list[j]*100000+list[i];if(seen.has(key))continue;seen.add(key);
      const px=A.a[0],py=A.a[1],rx=A.b[0]-px,ry=A.b[1]-py,qx=B.a[0],qy=B.a[1],sx=B.b[0]-qx,sy=B.b[1]-qy;
      const den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)continue;
      const t=((qx-px)*sy-(qy-py)*sx)/den,u=((qx-px)*ry-(qy-py)*rx)/den;
      if(t<-1e-6||t>1+1e-6||u<-1e-6||u>1+1e-6)continue;
      const x=px+rx*t,y=py+ry*t;
      roads[A.ri].splits.push({s:A.i+clamp(t,0,1),x,y});roads[B.ri].splits.push({s:B.i+clamp(u,0,1),x,y});
    }
  }
  // snap free endpoints onto nearby roads (T-junctions that stop short)
  roads.forEach((r,ri)=>{if(r.closed)return;for(const end of[0,r.pts.length-1]){const p=r.pts[end];let best=null;
    const k0x=Math.floor(p[0]/CS),k0y=Math.floor(p[1]/CS);
    for(let y=k0y-1;y<=k0y+1;y++)for(let x=k0x-1;x<=k0x+1;x++){const l=hash.get(y*1000+x);if(!l)continue;for(const si of l){const s=segs[si];if(s.ri===ri||(roads[s.ri].own&&!r.own))continue;const dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1],L2=dx*dx+dy*dy||1;const t=clamp(((p[0]-s.a[0])*dx+(p[1]-s.a[1])*dy)/L2,0,1);const qx=s.a[0]+dx*t,qy=s.a[1]+dy*t;const d=hypot(qx-p[0],qy-p[1]);if(d<7&&(!best||d<best.d))best={d,s,t,qx,qy}}}
    if(best&&best.d>0.5){roads[best.s.ri].splits.push({s:best.s.i+best.t,x:best.qx,y:best.qy});r.pts[end]=[best.qx,best.qy];r.splits.push({s:end,x:best.qx,y:best.qy})}
    // an end lying right on the other road (closer than half a metre) but missed by the crossing test: join it there too (the A99 slip road at the Erdinger Landstraße)
    else if(best&&r.ramp&&!roads[best.s.ri].splits.some(q=>Math.hypot(q.x-best.qx,q.y-best.qy)<2)){roads[best.s.ri].splits.push({s:best.s.i+best.t,x:best.qx,y:best.qy});r.pts[end]=[best.qx,best.qy];r.splits.push({s:end,x:best.qx,y:best.qy})}}});
  roads.forEach(r=>{const n=r.pts.length-1;r.splits.push({s:0,x:r.pts[0][0],y:r.pts[0][1]},{s:n,x:r.pts[n][0],y:r.pts[n][1]})});
  // nodes
  const nodes=[],NH=new Map(),NC=6;
  function nodeFor(x,y){const kx=Math.floor(x/NC),ky=Math.floor(y/NC);for(let yy=ky-1;yy<=ky+1;yy++)for(let xx=kx-1;xx<=kx+1;xx++){const l=NH.get(yy*1000+xx);if(l)for(const id of l){const n=nodes[id];if(hypot(n.x-x,n.y-y)<4)return id}}
    const id=nodes.length;nodes.push({id,x,y,edges:[]});const k=ky*1000+kx;let l=NH.get(k);if(!l)NH.set(k,l=[]);l.push(id);return id}
  const edges=[];
  roads.forEach((r,ri)=>{
    r.splits.sort((a,b)=>a.s-b.s);
    const sp=[];for(const s of r.splits){if(sp.length&&s.s-sp[sp.length-1].s<1e-4)continue;sp.push(s)}
    for(const s of sp)s.node=nodeFor(s.x,s.y);
    for(let k=0;k<sp.length-1;k++){
      const A=sp[k],B=sp[k+1];if(A.node===B.node&&!(r.closed&&sp.length===2))continue;
      const pts=[[nodes[A.node].x,nodes[A.node].y]];
      for(let i=Math.floor(A.s)+1;i<B.s-1e-6;i++)if(i>A.s+1e-6)pts.push(r.pts[i]);
      pts.push([nodes[B.node].x,nodes[B.node].y]);
      const cum=cumLen(pts);const len=cum[cum.length-1];if(len<1.5)continue;
      edges.push({id:edges.length,road:ri,a:A.node,b:B.node,pts,cum,len,w:r.w,lanes:r.lanes,walk:r.walk,oneway:r.oneway,infill:r.infill,name:r.name,alley:r.alley,alive:true,mw:r.motorway,ramp:r.ramp});
    }
  });
  return{nodes,edges};
}
/* ---------- out of town (added last): Autobahn ring, Garching with the research campus ---------- */
// A99: east of the city from north to south, then along the south edge to the west; the A92 branches off east to Garching / the air base
// A99 starts at an interchange with the Erdinger Landstraße (east of Bogenhausen) and runs south, then west along the southern edge of the city
road('A99',[[1272,600],[1272,1150]].concat(Array.from({length:13},(_,k)=>{const a=k/12*Math.PI/2;return[1155+117*Math.cos(a),1155+117*Math.sin(a)]}).slice(1,12),[[1155,1272],[600,1272],[18,1272]]),{w:17,lanes:2,walk:0,country:true,own:true,motorway:true,step:12});
road('A99 Nord',[[1272,40],[1272,600]],{w:17,lanes:2,walk:0,country:true,own:true,motorway:true,step:12,over:'Erdinger Landstraße'});   // the Erdinger Landstraße crosses on a bridge
const RAMP={w:7,country:true,own:true,walk:0,ramp:true};
road('A99 Anschluss West',smoothPts([[1272,600],[1266,575],[1250,548],[1228,517.43]],3),RAMP);road('A99 Anschluss Ost',smoothPts([[1272,600],[1278,575],[1294,548],[1316,517.8]],3),RAMP);
// A92 joins the A99 with two curved branches (an "Autobahndreieck") and ends at the Fliegerhorststraße
road('A92',[[1330,1062],[1400,1064],[1560,1064],[1753,1064]],{w:15,lanes:2,walk:0,country:true,own:true,motorway:true,step:12});
road('A92 Dreieck Nord',smoothPts([[1330,1062],[1305,1052],[1285,1035],[1272,1005]],3),{w:9,country:true,own:true,walk:0,ramp:true});road('A92 Dreieck Süd',smoothPts([[1330,1062],[1305,1072],[1285,1089],[1272,1120]],3),{w:9,country:true,own:true,walk:0,ramp:true});
// roads that cross this one on a bridge (a name or a list of names)
function overs(r){return!r.over?[]:Array.isArray(r.over)?r.over:[r.over]}
// exits like the real thing (a "diamond"): the town road crosses the Autobahn on a bridge; on each side two slip roads run alongside the
// Autobahn and meet it at a right-angled junction, so every direction leaves and joins on its own side and nobody crosses the other carriageway
const EXITS=[['Bogenhausen',[1184,220],[1232,220],'v'],['Haidhausen',[1194,773],[1232,773],'v'],['Giesing',[985,1194],[985,1232],'h'],['Sendling',[345,1198],[345,1232],'h'],['Westend',[136,1198],[136,1232],'h']];
// a smooth curve through the points (Catmull-Rom), sampled about every `step` metres
function smoothPts(P,step){const out=[];for(let i=0;i+1<P.length;i++){const p0=P[Math.max(0,i-1)],p1=P[i],p2=P[i+1],p3=P[Math.min(P.length-1,i+2)];const n=Math.max(1,Math.ceil(hypot(p2[0]-p1[0],p2[1]-p1[1])/step));
  for(let k=0;k<n;k++){const t=k/n,t2=t*t,t3=t2*t;const f=(a,b,c,d)=>0.5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t2+(-a+3*b-3*c+d)*t3);out.push([f(p0[0],p1[0],p2[0],p3[0]),f(p0[1],p1[1],p2[1],p3[1])])}}out.push(P[P.length-1]);return out}
// slip roads curve out of the town road and run alongside the Autobahn before they merge in at a shallow angle (one-way: off-ramp before, on-ramp after)
for(const[n,c,p0,o]of EXITS){const p1=o==='v'?[2*1272-p0[0],p0[1]]:[p0[0],2*1272-p0[1]];
  road('Ausfahrt '+n,[c,p0,p1],{w:9,country:true,own:true,walk:0});
  // [offset from the Autobahn centre, distance along]: parallel to the Autobahn at the junction (a right angle to the bridge road), then a long shallow merge
  const prof=[[-40,0],[-40,5],[-39.4,12],[-37.5,22],[-33.5,34],[-27.5,48],[-20.5,62],[-14,76],[-8.6,89],[-4.6,100],[-1.8,108],[0,114]];
  for(const far of[false,true])for(const sd of[-1,1]){const k=(n==='Sendling'&&sd<0)||(n==='Westend'&&sd>0)?0.78:1;   // Sendling and Westend are close: shorter slip roads there, so the on-ramp joins before the next off-ramp leaves
    const P0=far?p1:p0,f=far?-1:1;let pts=smoothPts(prof.map(([q,t])=>o==='v'?[1272+q*f,p0[1]+sd*t*k]:[p0[0]+sd*t*k,1272+q*f]),3);pts[0]=P0;
    // right-hand traffic: on each side you leave before the junction and join after it (the far side carries the other direction)
    const off=(o==='v'?sd<0:sd>0)!==far;if(off)pts=pts.slice().reverse();
    road('Ausfahrt '+n+' ('+(far?(sd<0?3:4):(sd<0?1:2))+')',pts,{w:6.5,country:true,own:true,walk:0,ramp:true,oneway:true})}}
// the town roads of the exits cross the Autobahn on bridges
for(const r of roads)if(r.name==='A99'||r.name==='A99 Nord')r.over=overs(r).concat(EXITS.map(e=>'Ausfahrt '+e[0]));
// Garching: a small town east of the Fliegerhorststraße
for(const y of[700,740,780,820])road('Garching',[[1712,y],[1780,y],[1830,y],[1880,y]],{w:7,suburb:true,walk:2.5,own:true});
for(const x of[1780,1830,1880])road('Garching',[[x,700],[x,740],[x,780],[x,820]],{w:7,suburb:true,walk:2.5,own:true});
// Forschungszentrum Garching: campus road west of the Fliegerhorststraße
road('Lichtenbergstraße',[[1548,900],[1600,900],[1680,900],[1760,900]],{w:8,country:true,own:true,walk:2});
road('Boltzmannstraße',[[1600,812],[1600,900],[1600,1000]],{w:8,country:true,own:true,walk:2});
// ---------- roads in the south: the A8 out of the city, the B318 to Gmund, the roads round the Tegernsee and through its towns ----------
const REGR=[];const rroad=(name,pts,o)=>{const r=road(name,pts,Object.assign({own:true},o));r.reg=true;REGR.push(r);return r};
const RC={country:true,walk:1.5,w:8.5},RT={suburb:true,walk:2.6,w:8},RS={suburb:true,walk:2,w:6.5};
// the A8 leaves the A99 where the ring turns west and runs straight south; at Holzkirchen it ends and becomes the B318
rroad('A8',[[1272,1150],[1272,1450],[1271,1750],[1268,1990],[1266,2070]],{w:17,lanes:2,walk:0,country:true,motorway:true,step:12});
// the last stretch narrows to one lane each way before the Autobahn ends, so nobody has to squeeze from two lanes into one at the very end
rroad('A8',[[1266,2070],[1265,2130],[1262,2200]],{w:14,lanes:1,walk:0,country:true,motorway:true,step:12});
// Tank- und Rastanlage Holzkirchen: off the Autobahn on both sides, a service road past the fuel station, the parking and the Rasthaus, back on again
const a8x=y=>y<1450?1272:y<1750?1272-(y-1450)/300:1271-(y-1750)/240*3;
const REST={ya:1500,yb:1724,off:40};
{const prof=[[-40,0],[-34.5,3],[-28,10],[-21,23],[-15.5,40],[-11.5,58],[-8.8,76],[-6.6,92],[-3.5,104],[0,114]],RA={w:7,country:true,walk:2,ramp:true,oneway:true};
 for(const sd of[-1,1]){const name='Rastanlage Holzkirchen '+(sd<0?'West':'Ost');const sx=y=>a8x(y)+sd*REST.off;
   // west side for the traffic going south, east side for the traffic going north (right-hand traffic)
   let off=smoothPts(prof.map(([q,t])=>[a8x(REST.ya+114-t)-sd*q,REST.ya+114-t]),3).reverse(),on=smoothPts(prof.map(([q,t])=>[a8x(REST.yb+t)-sd*q,REST.yb+t]),3);
   off[0]=[a8x(REST.ya),REST.ya];on[on.length-1]=[a8x(REST.yb+114),REST.yb+114];
   const lane=[[sx(REST.ya+114),REST.ya+114],[sx(REST.yb),REST.yb]];
   if(sd>0){on=on.reverse();off=off.reverse();lane.reverse();[on,off]=[off,on]}
   rroad(name,off,RA).rest=true;rroad(name,lane,{w:7,country:true,walk:2,oneway:true}).rest=true;rroad(name,on,RA).rest=true}}
rroad('B318',smoothPts([[1262,2200],[1259.5,2240],[1247,2270],[1205,2318],[1140,2372],[1075,2414],[1030,2448],[1008,2478]],4),RC);
rroad('Flugplatzweg',[[1253,2258],[1296,2278],[1336,2287]],RS);
// east shore: Gmund – Tegernsee – Rottach-Egern
rroad('Tegernseer Straße',smoothPts([[1008,2478],[1022,2520],[1052,2556],[1092,2600],[1130,2655],[1163,2720],[1186,2778]],4),RC);
rroad('Hauptstraße',smoothPts([[1186,2778],[1206,2826],[1240,2852],[1272,2880],[1286,2920],[1284,2965],[1274,3030],[1262,3090]],4),RT);
rroad('Seestraße Süd',smoothPts([[1262,3090],[1254,3160],[1246,3230],[1240,3300],[1240,3360]],4),RC);
rroad('Nördliche Hauptstraße',smoothPts([[1240,3360],[1250,3410],[1262,3462],[1272,3520]],4),RT);
// west shore: Gmund – Bad Wiessee – round the south end to Rottach
rroad('Wiesseer Straße',smoothPts([[1008,2478],[980,2482],[952,2490],[925,2510],[900,2545],[878,2590],[856,2640],[828,2700],[800,2760],[784,2820]],4),RC);
rroad('Seestraße',smoothPts([[784,2820],[772,2880],[766,2940],[765,3000],[768,3060],[776,3120],[790,3180],[800,3230]],4),RT);
rroad('Ringseestraße',smoothPts([[800,3230],[812,3290],[818,3350],[828,3420],[848,3478],[880,3525],[925,3552],[985,3566],[1050,3572],[1110,3570],[1170,3560],[1222,3542],[1272,3520]],4),RC);
// Rottach-Egern and the Weissach valley up to Kreuth; the road to the Wallbergbahn
rroad('Kreuther Straße',smoothPts([[1272,3520],[1330,3556],[1400,3606],[1460,3662],[1512,3722],[1546,3772],[1566,3800]],4),RC);
rroad('Wallbergstraße',smoothPts([[1110,3570],[1106,3600],[1104,3628]],3),RS);
// Gmund: the station road, the old road up to the farms at Moosrain
rroad('Bahnhofweg',[[1052,2556],[1090,2552],[1118,2550]],RS);
rroad('Moosrainer Weg',smoothPts([[952,2490],[922,2450],[884,2402],[826,2362],[752,2334],[690,2322]],4),RS);
// Tegernsee: a back street at the foot of the Neureuth, cross streets down to the Hauptstraße, the station square
rroad('Schwaighofstraße',smoothPts([[1286,2920],[1340,2915],[1362,2960],[1358,3030],[1330,3090],[1262,3090]],4),RS);
rroad('Bahnhofstraße',[[1272,2880],[1296,2884],[1314,2886]],RS);
rroad('Rosenstraße',[[1284,2965],[1362,2960]],RS);
// Bad Wiessee: Adrian-Stoop-Straße above the Seestraße, cross streets down to the lake road
rroad('Adrian-Stoop-Straße',smoothPts([[772,2880],[730,2900],[700,2950],[694,3010],[700,3080],[724,3140],[776,3120]],4),RS);
rroad('Lindenplatz',[[765,3000],[694,3010]],RS);
// Rottach: the lane past the church in Egern down to the lake, a street east of the centre
rroad('Kirchenweg',smoothPts([[1240,3360],[1225,3400],[1222,3440],[1200,3476],[1178,3490]],4),RS);
rroad('Fürstenstraße',smoothPts([[1262,3462],[1320,3470],[1366,3500],[1330,3556]],4),RS);
let G=buildGraph();
function relink(){for(const n of G.nodes)n.edges=[];for(const e of G.edges)if(e.alive){G.nodes[e.a].edges.push(e.id);if(e.b!==e.a)G.nodes[e.b].edges.push(e.id)}}
relink();
// prune short dead-end spurs (overshoots)
for(let it=0;it<6;it++){let ch=false;for(const e of G.edges){if(!e.alive)continue;const da=G.nodes[e.a].edges.length,db=G.nodes[e.b].edges.length;if((da===1||db===1)&&e.len<(e.infill?55:26)){e.alive=false;ch=true}}relink();if(!ch)break}
// thin out some infill streets for longer blocks and T-junctions
for(const e of G.edges){if(!e.alive||!e.infill)continue;if(rng()<0.16){const da=G.nodes[e.a].edges.length,db=G.nodes[e.b].edges.length;if(da>=3&&db>=3){e.alive=false;relink()}}}
// keep only the largest connected component
{const comp=new Int32Array(G.nodes.length).fill(-1);let best=-1,bestN=0,cid=0;
 for(const n of G.nodes){if(comp[n.id]>=0||!n.edges.length)continue;let cnt=0;const st=[n.id];comp[n.id]=cid;while(st.length){const v=st.pop();cnt++;for(const ei of G.nodes[v].edges){const e=G.edges[ei];const o=e.a===v?e.b:e.a;if(comp[o]<0){comp[o]=cid;st.push(o)}}}if(cnt>bestN){bestN=cnt;best=cid}cid++}
 for(const e of G.edges)if(e.alive&&comp[e.a]!==best)e.alive=false;relink()}
// compact
{const map=new Map();const nodes=[];for(const n of G.nodes)if(n.edges.length){map.set(n.id,nodes.length);nodes.push({id:nodes.length,x:n.x,y:n.y,edges:[]})}
 const edges=[];for(const e of G.edges)if(e.alive){e.id=edges.length;e.a=map.get(e.a);e.b=map.get(e.b);edges.push(e)}
 G={nodes,edges};relink()}
const nodes=G.nodes,edges=G.edges;
// node geometry
for(const n of nodes){
  let mw=0;for(const ei of n.edges)mw=Math.max(mw,edges[ei].w/2);
  n.deg=n.edges.length;
  n.r=n.deg>=3?mw+2.5:0;
  n.round=n.edges.some(ei=>edges[ei].oneway);
  n.light=null;
  if(n.deg>=3&&!n.round){const big=n.edges.some(ei=>edges[ei].lanes>=2),out=n.edges.some(ei=>roads[edges[ei].road].own);if(out){if(n.edges.some(ei=>roads[edges[ei].road].motorway)){if(n.deg===3&&n.edges.filter(ei=>!edges[ei].mw&&!edges[ei].ramp).length===2)n.light={axis:0,off:7}}else if(n.deg>=4)n.light={axis:0,off:(n.y>=RY0?rngReg():rngOut())*30}}else if(big||n.deg>=4){n.light={axis:0,off:R(0,30)}}}   // out of town: own random numbers; no traffic lights on the Autobahn
}
for(const n of nodes){if(n.light){const e=edges[n.edges[0]];const p=e.a===n.id?e.pts[1]:e.pts[e.pts.length-2];n.light.axis=Math.atan2(p[1]-n.y,p[0]-n.x)}}
for(const e of edges){
  e.clearA=nodes[e.a].r;e.clearB=nodes[e.b].r;
  if(e.clearA+e.clearB>e.len-2){const k=(e.len-2)/(e.clearA+e.clearB+1e-6);e.clearA*=k;e.clearB*=k}
  e.F={pts:e.pts,cum:e.cum};const rp=e.pts.slice().reverse();e.B={pts:rp,cum:cumLen(rp)};
  // direction leaving each node (for light grouping & markings)
  e.dirA=Math.atan2(e.pts[1][1]-e.pts[0][1],e.pts[1][0]-e.pts[0][0]);
  const m=e.pts.length;e.dirB=Math.atan2(e.pts[m-2][1]-e.pts[m-1][1],e.pts[m-2][0]-e.pts[m-1][0]);
  e.bridge=false;for(let s=0;s<e.len;s+=3){const p=pointAt(e.pts,e.cum,s);if(waterMask[Math.floor(p.y)*MAP+Math.floor(p.x)]){e.bridge=true;break}}
}
for(const n of nodes){let near=false;for(let dy=-7;dy<=7&&!near;dy++)for(let dx=-7;dx<=7;dx++){if(dx*dx+dy*dy>49)continue;const g=at(n.x+dx,n.y+dy);if(g===TY.PLAZA||g===TY.BUILD||g===TY.SOLID||g===RES){near=true;break}}n.circle=n.edges.filter(ei=>!roads[edges[ei].road].own).length===1&&!near}   // (roads added outside the city don't count: the turning circles stay as they were)
const deadEnds=nodes.filter(n=>n.circle);

/* ---------- paint roads ---------- */
const walkable=t=>t===TY.GRASS||t===TY.PARK||t===TY.BANK||t===TY.WALK||t===TY.FIELD;
const isOwn=e=>roads[e.road].own;
function paintWalk(e){fillThick(e.pts,e.w/2+e.walk,(i)=>{const g=grid[i];if(waterMask[i]){if(g!==TY.BRIDGE)grid[i]=TY.WALK}else if(walkable(g))grid[i]=TY.WALK},true)}
function paintRoad(e){fillThick(e.pts,e.w/2,(i)=>{if(grid[i]===RES)return;grid[i]=waterMask[i]?TY.BRIDGE:TY.ROAD},true)}
for(const e of edges)if(!isOwn(e))paintWalk(e);   // roads outside the city are painted later, after the city's buildings
for(const n of deadEnds)fillCircle(n.x,n.y,12.5,(i)=>{if(walkable(grid[i]))grid[i]=TY.WALK});
for(const e of edges)if(!isOwn(e))paintRoad(e);
for(const n of deadEnds)fillCircle(n.x,n.y,9,(i)=>{if(!waterMask[i]&&grid[i]!==RES)grid[i]=TY.ROAD});
// roundabout island
fillCircle(RB.x,RB.y,RB.r-4.5,set(TY.PLAZA));fillCircle(SG.x,SG.y,SG.r-4.5,set(TY.PLAZA));
// bridge railings
for(let y=1;y<MAPH-1;y++)for(let x=1;x<MAP-1;x++){const i=y*MAP+x;if(grid[i]!==TY.WATER)continue;
  for(const j of[i-1,i+1,i-MAP,i+MAP]){const g=grid[j];if(waterMask[j]&&(g===TY.BRIDGE||g===TY.WALK)){grid[i]=TY.RAIL;break}}}
// zebra crossings: a strip across each street just outside its junction
const zebras=[];
for(const e of edges){if(roads[e.road].own&&roads[e.road].country)continue;for(const end of['a','b']){const n=nodes[e[end]];if(n.deg<3||n.round)continue;if(n.edges.some(ei=>roads[edges[ei].road].own&&roads[edges[ei].road].country))continue;
  const d=end==='a'?e.F:e.B;const s=n.r+1.8;if(s+2>e.len/2)continue;const p=pointAt(d.pts,d.cum,s);
  zebras.push({x:p.x,y:p.y,tx:p.tx,ty:p.ty,w:e.w});
  const nx=-p.ty,ny=p.tx;for(let k=-e.w/2;k<=e.w/2;k+=0.5)for(let a=-1.4;a<=1.4;a+=0.5){const x=Math.floor(p.x+nx*k+p.tx*a),y=Math.floor(p.y+ny*k+p.ty*a);if(x>=0&&y>=0&&x<MAP&&y<MAPH)cross[y*MAP+x]=1}}}

/* ---------- landmarks (3D descriptions + footprints) ---------- */
const landmarks=[];
function stamp(poly,v){fillPoly(poly,(i)=>{grid[i]=v})}
function L(o){landmarks.push(o);return o}
// Frauenkirche: nave + two towers at the west end
L({k:'frauenkirche',name:'Frauenkirche',x:452,y:612,nave:[425,600,488,624],towers:[[418,600,432,610],[418,614,432,624]]});
stamp(rect(425,600,488,624),TY.BUILD);stamp(rect(418,600,432,610),TY.BUILD);stamp(rect(418,614,432,624),TY.BUILD);
L({k:'rathaus',name:'Neues Rathaus',x:521,y:600,box:[488,586,555,613],tower:[516,592,528,604]});stamp(rect(488,586,555,613),TY.BUILD);
L({k:'siegestor',name:'Siegestor',x:520,y:300});
stamp(rect(504,296,509,304),TY.SOLID);stamp(rect(512.5,296,515,304),TY.SOLID);stamp(rect(525,296,527.5,304),TY.SOLID);stamp(rect(531,296,536,304),TY.SOLID);
L({k:'uni',name:'Ludwig-Maximilians-Universität',x:470,y:366,blds:[[452,334,488,398,'w'],[552,334,588,398,'e']],founts:[[498,352],[498,380],[541,366]]});
stamp(rect(452,334,488,398),TY.BUILD);stamp(rect(552,334,588,398),TY.BUILD);for(const[fx,fy]of[[498,352],[498,380],[541,366]])fillCircle(fx,fy,3.2,i=>{grid[i]=TY.SOLID});
L({k:'engel',name:'Friedensengel',x:RB.x,y:RB.y});fillCircle(RB.x,RB.y,3.4,i=>{grid[i]=TY.SOLID});
L({k:'maximilianeum',name:'Maximilianeum',x:906,y:600,box:[876,572,938,630]});stamp(rect(876,572,938,630),TY.BUILD);
{const ix=riverX(878);L({k:'museum',name:'Deutsches Museum',x:ix,y:878,box:[ix-24,852,ix+22,906],tower:[ix+10,856,ix+20,866]});stamp(rect(ix-24,852,ix+22,906),TY.BUILD)}
L({k:'olympiaturm',name:'Olympiaturm',x:300,y:245});fillCircle(300,245,5,i=>{grid[i]=TY.SOLID});
{const S=L({k:'stadion',name:'Olympiastadion',x:190,y:190,rx:58,ry:44});
 for(let y=140;y<=240;y++)for(let x=125;x<=255;x++){const u=(x+0.5-190)/58,v=(y+0.5-190)/44,o=u*u+v*v,ui=(x+0.5-190)/40,vi=(y+0.5-190)/28,ii=ui*ui+vi*vi;if(o<=1&&ii>1&&Math.abs(y+0.5-190)>5)grid[y*MAP+x]=TY.BUILD;else if(ii<=1)grid[y*MAP+x]=TY.FIELD}void S}
L({k:'bmw',name:'BMW-Vierzylinder',x:418,y:160,bowl:[448,182]});
for(const[dx,dy]of[[-7,-7],[7,-7],[-7,7],[7,7]])fillCircle(418+dx,160+dy,6.5,i=>{grid[i]=TY.BUILD});fillCircle(448,182,10,i=>{grid[i]=TY.BUILD});
L({k:'arena',name:'Allianz Arena',x:1080,y:112,rx:60,ry:52});fillPoly(ellipse(1080,112,60,52,40),i=>{grid[i]=TY.BUILD});
L({k:'chinaturm',name:'Chinesischer Turm',x:655,y:300});stamp(rect(650,295,660,305),TY.BUILD);
L({k:'monopteros',name:'Monopteros',x:615,y:420});fillCircle(615,420,5,i=>{grid[i]=TY.SOLID});
L({k:'bavaria',name:'Bavaria',x:145,y:862,hall:[[128,834,135,890],[128,834,150,841],[128,883,150,890]]});stamp(rect(141,858,149,866),TY.SOLID);stamp(rect(128,834,135,890),TY.BUILD);stamp(rect(128,834,150,841),TY.BUILD);stamp(rect(128,883,150,890),TY.BUILD);
L({k:'riesenrad',name:'Riesenrad',x:330,y:830});stamp(rect(326,826,334,834),TY.SOLID);
const tents=[[245,880,40,22],[300,905,36,20],[350,875,38,22]];for(const t of tents){stamp(rect(t[0]-t[2]/2,t[1]-t[3]/2,t[0]+t[2]/2,t[1]+t[3]/2),TY.BUILD)}
L({k:'tents',tents});
L({k:'hbf',name:'Hauptbahnhof',x:268,y:640,box:[208,608,328,672]});stamp(rect(208,608,328,672),TY.BUILD);
L({k:'maibaum',x:598,y:694});fillCircle(598,694,0.8,i=>{grid[i]=TY.SOLID});
const stalls=[];for(let i=0;i<7;i++){const x=575+(i%4)*13+R(-1,1),y=678+Math.floor(i/4)*24+R(-1,1);if(Math.abs(x-598)<6&&Math.abs(y-694)<6)continue;stalls.push([x,y,R(6,8),R(4,5)]);stamp(rect(x,y,x+stalls[stalls.length-1][2],y+stalls[stalls.length-1][3]),TY.BUILD)}
L({k:'stalls',stalls});
// leftover reserved cells become plaza
for(let i=0;i<MAP*MAPH;i++)if(grid[i]===RES)grid[i]=TY.PLAZA;

/* ---------- Flughafen München ---------- */
const airport=(()=>{
  const A={runways:[{x0:1618,x1:1938,y:80,w:14,name:['08L','26R']},{x0:1618,x1:1938,y:380,w:14,name:['08R','26L']}],
    taxis:[[[1640,100],[1930,100]],[[1640,360],[1930,360]],[[1646,80],[1646,124]],[[1782,80],[1782,124]],[[1924,80],[1924,124]],[[1646,357],[1646,380]],[[1782,336],[1782,380]],[[1924,336],[1924,380]],[[1760,124],[1760,336]],[[1646,100],[1646,124]]],
    apron:[1702,122,1936,338],terminals:[{box:[1680,140,1702,236],name:'Terminal 2'},{box:[1680,244,1702,340],name:'Terminal 1'}],satellite:[1818,170,1836,290],
    tower:{x:1640,y:226,r:3.4},mac:[1612,262,1656,300],garages:[[1612,176,1650,201]],hotel:[1612,306,1650,326],hangars:[[1770,18,1820,56],[1832,18,1882,56]],hangarApron:[1764,56,1890,70],stands:[]};
  const set2=v=>(i)=>{const g=grid[i];if(g===TY.GRASS||g===TY.FIELD||g===TY.PARK)grid[i]=v};
  fillPoly(rect(1582,4,1998,420),set2(TY.FIELD));                         // mown airfield grass, no trees
  for(const r of A.runways){fillPoly(rect(r.x0,r.y-r.w/2,r.x1,r.y+r.w/2),set2(TY.PLAZA));draw.zones.push({t:'runway',pts:rect(r.x0,r.y-r.w/2,r.x1,r.y+r.w/2),rw:r})}
  for(const t of A.taxis){fillThick(t,4.5,set2(TY.PLAZA),true);draw.zones.push({t:'taxi',pts:t,w:9})}
  const ap=A.apron;fillPoly(rect(ap[0],ap[1],ap[2],ap[3]),set2(TY.PLAZA));draw.zones.push({t:'apron',pts:rect(ap[0],ap[1],ap[2],ap[3])});
  const ha=A.hangarApron;fillPoly(rect(ha[0],ha[1],ha[2],ha[3]),set2(TY.PLAZA));draw.zones.push({t:'apron',pts:rect(ha[0],ha[1],ha[2],ha[3])});
  {const m=A.mac;fillPoly(rect(m[0],m[1],m[2],m[3]),set2(TY.PLAZA));draw.zones.push({t:'plaza',pts:rect(m[0],m[1],m[2],m[3])})}
  for(const t of A.terminals)stamp(rect(...t.box),TY.BUILD);stamp(rect(...A.satellite),TY.BUILD);
  for(const b of A.garages.concat([A.hotel],[A.hangars[0]]))stamp(rect(...b),TY.BUILD);
  // your hangar (the east one) is open at the front: walls left, right and at the back, you can drive and taxi in
  {const[x0,y0,x1,y1]=A.hangars[1];fillPoly(rect(x0,y0,x1,y1),(i)=>{grid[i]=TY.PLAZA});for(const r of[[x0,y0,x0+2,y1],[x1-2,y0,x1,y1],[x0,y0,x1,y0+2]])stamp(rect(...r),TY.BUILD);A.openHangar={x0:x0+2,y0:y0+2,x1:x1-2,y1,h:19};draw.zones.push({t:'apron',pts:rect(x0+2,y0+2,x1-2,y1)})}
  fillCircle(A.tower.x,A.tower.y,A.tower.r,i=>{grid[i]=TY.SOLID});
  // parked aircraft: nose to the building, fuselage and engines block the way, cars fit under the wings
  const LIV=['isar','alpen','bavaria','edelweiss','nordlicht','cargo'];let li=0;
  const stand=(x,y,a,type)=>{const T={narrow:{len:38,span:35},wide:{len:64,span:62},regio:{len:27,span:27}}[type];const st={x,y,a,type,len:T.len,span:T.span,liv:LIV[li++%LIV.length]};A.stands.push(st)};
  for(const y of[160,200,280,320])stand(1702+4+19,y,Math.PI,'narrow');
  for(const y of[192,232,270])stand(1818-4-19,y,0,'narrow');
  for(const y of[196,266])stand(1836+4+32,y,Math.PI,'wide');
  stand(1745,40,Math.PI/2,'regio');
  // aircraft you can fly: small plane at the hangars, turboprop and airliner on the apron
  A.flyable=[{id:'f1',type:'cessna',liv:'bavaria',x:1802,y:63,a:0},{id:'f2',type:'regio',liv:'isar',x:1915,y:320,a:Math.PI},{id:'f3',type:'jet',liv:'nordlicht',x:1905,y:150,a:Math.PI/2}];
  // every airliner at a gate can be boarded and flown too
  A.stands.forEach((st,i)=>A.flyable.push({id:'s'+i,type:st.type==='wide'?'widebody':st.type==='regio'?'regio':'jet',liv:st.liv,x:st.x,y:st.y,a:st.a}));
  A.fence=[[1585,8],[1995,8],[1995,412],[1614,412],[1614,352],[1677,352],[1677,150],[1585,150],[1585,8]];A.gate={x:1677,y0:237,y1:243,cells:[]};
  for(let k=0;k+1<A.fence.length;k++){const a=A.fence[k],b=A.fence[k+1];const L2=Math.hypot(b[0]-a[0],b[1]-a[1]);for(let d=0;d<=L2;d+=0.5){const x=Math.floor(a[0]+(b[0]-a[0])*d/L2),y=Math.floor(a[1]+(b[1]-a[1])*d/L2);
    const inGate=Math.abs(x-A.gate.x)<=1&&y>=A.gate.y0&&y<=A.gate.y1;const i=y*MAP+x;if(inGate){if(!A.gate.cells.includes(i))A.gate.cells.push(i);continue}if(grid[i]!==TY.ROAD)grid[i]=TY.RAIL}}
  for(const i of A.gate.cells)grid[i]=TY.RAIL;   // closed until a player drives up
  fillPoly(A.fence,(i)=>{airside[i]=1});
  L({k:'airport',name:'Flughafen München',x:1650,y:250,A});
  return A})();
/* ---------- Fliegerhorst Isartal: military air base south-east of the city ---------- */
// fenced (compound 2), one gate in the north (opens for the military and the police), a gap in the fence in the south-west corner
const roofs=[];if(airport.openHangar)roofs.push(airport.openHangar);
const base=(()=>{
  const B={x0:1520,y0:1180,x1:1960,y1:1470,name:'Fliegerhorst Isartal',gate:{x:1750,y:1180,x0:1745,x1:1755,cells:[]},hole:{x:1520,y0:1440,y1:1442},
    runway:{x0:1560,x1:1935,y:1432,w:18,name:['09','27']},apron:[1590,1338,1762,1358],road:[1744,1180,1756,1338],tankPark:[1768,1196,1868,1244],
    shelters:[[1598,1300,1628,1338],[1648,1300,1678,1338],[1698,1300,1728,1338]],barracks:[[1538,1198,1600,1216],[1538,1228,1600,1246],[1612,1198,1680,1216]],hq:[1792,1262,1872,1288],guard:[1759,1186,1767,1194],
    taxis:[[[1663,1358],[1663,1432]],[[1600,1432],[1600,1400],[1640,1380],[1663,1380]]]};
  const fld=(i)=>{const g=grid[i];if(g===TY.GRASS||g===TY.FIELD||g===TY.PARK)grid[i]=TY.FIELD};
  fillPoly(rect(B.x0,B.y0,B.x1,B.y1),fld);
  const R=B.runway;fillPoly(rect(R.x0,R.y-R.w/2,R.x1,R.y+R.w/2),(i)=>{grid[i]=TY.PLAZA});draw.zones.push({t:'runway',pts:rect(R.x0,R.y-R.w/2,R.x1,R.y+R.w/2),rw:R});
  for(const t of B.taxis){fillThick(t,5,(i)=>{grid[i]=TY.PLAZA},true);draw.zones.push({t:'taxi',pts:t,w:10})}
  for(const r of[B.apron,B.road,B.tankPark]){fillPoly(rect(...r),(i)=>{grid[i]=TY.PLAZA});draw.zones.push({t:'apron',pts:rect(...r)})}
  for(const b of B.barracks.concat([B.hq,B.guard]))stamp(rect(...b),TY.BUILD);
  // aircraft shelters: concrete arches open to the south, a fighter jet inside each
  B.jets=[];B.tanks=[];for(const[x0,y0,x1,y1]of B.shelters){fillPoly(rect(x0,y0,x1,y1),(i)=>{grid[i]=TY.PLAZA});for(const r of[[x0,y0,x0+2,y1],[x1-2,y0,x1,y1],[x0,y0,x1,y0+2]])stamp(rect(...r),TY.BUILD);roofs.push({x0:x0+2,y0:y0+2,x1:x1-2,y1,h:9});draw.zones.push({t:'apron',pts:rect(x0+2,y0+2,x1-2,y1)});B.jets.push({x:(x0+x1)/2,y:y0+19,a:Math.PI/2})}
  for(let k=0;k<3;k++)B.tanks.push({x:B.tankPark[0]+16+k*22,y:B.tankPark[1]+24,a:Math.PI/2});
  B.trucks=[{x:B.tankPark[2]-10,y:B.tankPark[1]+12,a:Math.PI/2}];
  // posts of the guards (on foot)
  B.posts=[[1746,1172],[1756,1172],[1760,1214],[1640,1360],[1700,1360],[1830,1296],[1570,1230],[1880,1420]];
  B.fence=[[B.x0,B.y0],[B.x1,B.y0],[B.x1,B.y1],[B.x0,B.y1],[B.x0,B.y0]];
  for(let k=0;k+1<B.fence.length;k++){const a=B.fence[k],b=B.fence[k+1];const L2=Math.hypot(b[0]-a[0],b[1]-a[1]);for(let d=0;d<=L2;d+=0.5){const x=Math.floor(a[0]+(b[0]-a[0])*d/L2),y=Math.floor(a[1]+(b[1]-a[1])*d/L2);const i=y*MAP+x;
    if(y===B.gate.y&&x>=B.gate.x0&&x<=B.gate.x1){if(!B.gate.cells.includes(i))B.gate.cells.push(i);continue}
    if(x===B.hole.x&&y>=B.hole.y0&&y<=B.hole.y1)continue;
    if(grid[i]!==TY.ROAD)grid[i]=TY.RAIL}}
  for(const i of B.gate.cells)grid[i]=TY.RAIL;
  fillPoly(B.fence,(i)=>{airside[i]=2});
  L({k:'base',name:B.name,x:1750,y:1320,B});
  return B})();
// compounds behind a fence with one gate: 1 airport, 2 air base. out/inn = a point in front of and behind the gate
const compounds=[null,{gate:{x:airport.gate.x,y:(airport.gate.y0+airport.gate.y1)/2},out:{x:airport.gate.x-15,y:(airport.gate.y0+airport.gate.y1)/2},inn:{x:airport.gate.x+15,y:(airport.gate.y0+airport.gate.y1)/2}},
  {gate:{x:base.gate.x,y:base.gate.y},out:{x:base.gate.x,y:base.gate.y-14},inn:{x:base.gate.x,y:base.gate.y+16},near:40}];   // near: the access road ends just before the gate
function roofAt(x,y){for(const r of roofs)if(x>=r.x0&&x<=r.x1&&y>=r.y0&&y<=r.y1)return r;return null}
// farmland around the city edge
for(const r of[[1250,600,1450,780],[1480,640,1700,800],[1790,460,1980,640],[1250,820,1500,1000],[1600,900,1950,1150],[1220,1220,1400,1380],[60,1230,280,1380],[450,1240,640,1400],[920,1230,1120,1360],[1250,1500,1500,1700],[100,1500,330,1700],[700,1500,950,1750],[1700,1600,1950,1900],[300,1800,600,1950],[1250,40,1420,200]]){
  fillPoly(rect(...r),(i)=>{if(grid[i]===TY.GRASS)grid[i]=TY.FIELD});draw.zones.push({t:'acker',pts:rect(...r),ang:((r[0]*7+r[1])%4)*0.4})}
// Hallbergmoos: a church on the square
L({k:'kirche',name:'Hallbergmoos',x:1700,y:520});stamp(rect(1692,512,1708,528),TY.BUILD);
/* ---------- buildings along streets ---------- */
const RING_POLY=RING_A,MR_POLY=MRING;
const WALLS=['#d9cfbd','#cdb99a','#bfc3c6','#e6dcc6','#ab9c88','#d3c9ba','#a7aeb3','#dbc6a3','#e5d1a8','#c7ab8b','#e0c9b9','#b9c2b0'];
const ROOF_FLAT=['#7d8188','#8e9196','#6c7179','#9b9384','#5f636a','#a3a7a9'];
const ROOF_TILE=['#9c4b3a','#a95b44','#8b4033','#97513e','#7e3f35'];
const buildings=[],lots=[];
function styleAt(x,y){
  if(x>1200||y>1200)return{w:[9,12],d:[8,11],h:[6,8.5],pitch:0.95,gap:[4,9],lotP:0,tall:0,fill:0,zone:'out'};   // Hallbergmoos: detached houses
  if(pip([x,y],RING_POLY))return{w:[9,16],d:[12,18],h:[15,24],pitch:0.62,gap:[0,0],lotP:0.025,tall:0,fill:0.55,zone:'alt'};
  if(pip([x,y],MR_POLY))return{w:[12,22],d:[12,20],h:[14,22],pitch:0.32,gap:[0,1.5],lotP:0.07,tall:0.02,fill:0.35,zone:'mid'};
  return{w:[14,26],d:[12,20],h:[8,17],pitch:0.12,gap:[2,7],lotP:0.09,tall:0.05,fill:0.18,zone:'out'};
}
function addBuilding(quad,h,pitched,front,cx,cy,zone,street){
  // facade style: 0 Altbau, 1 Nachkrieg/Putz, 2 Büro/Glas, 3 Backstein
  const r=rng();let style=zone==='alt'?(r<0.8?0:1):zone==='mid'?(r<0.35?0:r<0.75?1:r<0.9?3:2):(r<0.15?0:r<0.6?1:r<0.8?3:2);
  if(h>30)style=2;
  const b={pts:quad,h,wall:pickR(WALLS),roof:pitched?pickR(ROOF_TILE):pickR(ROOF_FLAT),pitched,cx,cy,front,seed:rng(),style,street:!!street};
  if(style===3)b.wall=pickR(['#a0523d','#9a4a36','#b0654b','#8e4632','#a85c44']);
  if(style===2)b.wall=pickR(['#c9ced3','#b8c0c8','#d6d9dc','#9fa9b3']);
  buildings.push(b);return b}
function quadCells(q){let ok=0,bad=0,bld=0;fillPoly(q,(i)=>{const g=grid[i];if(g===TY.GRASS)ok++;else if(g===TY.BUILD)bld++;else bad++});return{ok,bad,bld}}
function placeAlong(e,second){
  if(e.bridge||e.oneway||roads[e.road].country)return;if(second&&roads[e.road].suburb)return;
  if(roads[e.road].own){const keep=rng;rng=rngOut;try{placeAlong2(e,second)}finally{rng=keep}return}placeAlong2(e,second)}
function placeAlong2(e,second){
  for(const side of[1,-1]){
    const off=e.w/2+e.walk+0.4+(second?R(20,26):0);
    let s=e.clearA+(e.clearA?5:2);const sEnd=e.len-e.clearB-(e.clearB?5:2);
    while(s<sEnd-6){
      const p=pointAt(e.pts,e.cum,s);const st=styleAt(p.x,p.y);
      const wantLot=!second&&rng()<st.lotP;
      let bw=wantLot?R(24,34):R(st.w[0],st.w[1]);if(s+bw>sEnd)bw=sEnd-s;if(bw<6)break;
      const q=pointAt(e.pts,e.cum,s+bw);let tx=q.x-p.x,ty=q.y-p.y;const tl=hypot(tx,ty)||1;tx/=tl;ty/=tl;
      const nx=-ty*side,ny=tx*side;
      const asLot=wantLot&&bw>=20;
      let bd=asLot?R(18,22):R(st.d[0],st.d[1]);
      let placed=false;
      for(let tries=0;tries<2&&!placed;tries++){
        const P0=[p.x+nx*off,p.y+ny*off],P1=[P0[0]+tx*bw,P0[1]+ty*bw],P2=[P1[0]+nx*bd,P1[1]+ny*bd],P3=[P0[0]+nx*bd,P0[1]+ny*bd];
        const quad=[P0,P1,P2,P3];const c=quadCells(quad);
        if(c.bad===0&&c.bld<=(c.ok+c.bld)*0.08&&c.ok>20){
          if(asLot){fillPoly(quad,(i)=>{if(grid[i]===TY.GRASS)grid[i]=TY.LOT});
            const lot={pts:quad,slots:[],front:{x:(P0[0]+P1[0])/2,y:(P0[1]+P1[1])/2},nx,ny,tx,ty,cx:(P0[0]+P2[0])/2,cy:(P0[1]+P2[1])/2,w:bw,d:bd};
            for(let k=1.6;k<bw-1.6;k+=2.9)lot.slots.push({x:P0[0]+tx*k+nx*(bd-3.2),y:P0[1]+ty*k+ny*(bd-3.2),a:Math.atan2(-ny,-nx)});
            lots.push(lot);
          }else{
            fillPoly(quad,(i)=>{if(grid[i]===TY.GRASS)grid[i]=TY.BUILD});
            let h=R(st.h[0],st.h[1])*(second?0.8:1);if(!second&&rng()<st.tall)h=R(34,62);
            const pitched=h<30&&rng()<st.pitch;
            addBuilding(quad,h,pitched,{x:(P0[0]+P1[0])/2,y:(P0[1]+P1[1])/2,nx:-nx,ny:-ny},(P0[0]+P2[0])/2,(P0[1]+P2[1])/2,st.zone,true);
          }
          placed=true;s+=bw+R(st.gap[0],st.gap[1]);
        }else if(tries===0)bd*=0.6;
      }
      if(!placed)s+=2.5;
    }
  }
}
for(const e of edges)if(!isOwn(e))placeAlong(e,false);
{const onceSeen=new Set();for(const e of edges){const r=roads[e.road];if(r.own)continue;if(r.once){if(onceSeen.has(e.road))continue;onceSeen.add(e.road)}if(rng()<0.7)placeAlong(e,true)}}
/* ---------- spatial index for edges ---------- */
const ECS=24,ehash=new Map();
for(const e of edges)for(let i=0;i<e.pts.length-1;i++){const a=e.pts[i],b=e.pts[i+1];const x0=Math.floor((Math.min(a[0],b[0])-10)/ECS),x1=Math.floor((Math.max(a[0],b[0])+10)/ECS),y0=Math.floor((Math.min(a[1],b[1])-10)/ECS),y1=Math.floor((Math.max(a[1],b[1])+10)/ECS);for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const k=y*1000+x;let l=ehash.get(k);if(!l)ehash.set(k,l=[]);l.push(e.id*1000+i)}}
function nearestEdge(x,y,maxD,filter){
  const kx=Math.floor(x/ECS),ky=Math.floor(y/ECS);let best=null;const r=Math.ceil((maxD||30)/ECS);
  for(let yy=ky-r;yy<=ky+r;yy++)for(let xx=kx-r;xx<=kx+r;xx++){const l=ehash.get(yy*1000+xx);if(!l)continue;
    for(const code of l){const e=edges[Math.floor(code/1000)],i=code%1000;if(filter&&!filter(e))continue;const a=e.pts[i],b=e.pts[i+1];const dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1;const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/L2,0,1);const px=a[0]+dx*t,py=a[1]+dy*t;const d=hypot(px-x,py-y);
      if(d<=(maxD||30)&&(!best||d<best.d))best={d,e,s:e.cum[i]+t*Math.sqrt(L2),x:px,y:py,tx:dx/Math.sqrt(L2),ty:dy/Math.sqrt(L2)}}}
  return best;
}
// courtyard and back buildings fill the remaining grass inside blocks
for(let y=8;y<MAP-8;y+=7)for(let x=8;x<MAP-8;x+=7){
  if(grid[y*MAP+x]!==TY.GRASS)continue;const st=styleAt(x,y);if(rng()>st.fill)continue;   // (outside the city fill is 0: nothing gets built there)
  const ne=nearestEdge(x,y,90,e=>!isOwn(e));if(!ne)continue;
  const tx=ne.tx,ty=ne.ty,nx=-ty,ny=tx,bw=R(9,17),bd=R(9,15),m=2;
  const c=[x-tx*bw/2-nx*bd/2,y-ty*bw/2-ny*bd/2];const Q=(a,b)=>[c[0]+tx*a+nx*b,c[1]+ty*a+ny*b];
  const cc=quadCells([Q(-m,-m),Q(bw+m,-m),Q(bw+m,bd+m),Q(-m,bd+m)]);if(cc.bad>0||cc.bld>0)continue;
  const quad=[Q(0,0),Q(bw,0),Q(bw,bd),Q(0,bd)];fillPoly(quad,(i)=>{if(grid[i]===TY.GRASS)grid[i]=TY.BUILD});
  addBuilding(quad,R(st.h[0],st.h[1])*0.85,rng()<st.pitch,{x,y,nx:0,ny:1},x,y,st.zone,false);
}

// now the roads outside the city (Autobahn, Garching, campus) and the houses along them
const mwMask=new Uint8Array(MAP*MAPH),mwBarriers=[],bridges=[];
const campus={buildings:[],eso:{x:1565,y:960,r:13},ei:{x:1650,y:985,r:8}};
{const keep=rng;rng=rngOut;try{
  for(const e of edges)if(isOwn(e))paintWalk(e);for(const e of edges)if(isOwn(e))paintRoad(e);
  for(const e of edges)if(e.mw)fillThick(e.pts,e.w/2,(i)=>{mwMask[i]=1},true);
  // bridges: the Autobahn passes under these roads
  for(const r of roads)for(const oName of overs(r)){const o=roads.find(q=>q.name===oName);if(!o)continue;
    for(let i=0;i+1<r.pts.length;i++)for(let j=0;j+1<o.pts.length;j++){const a=r.pts[i],b=r.pts[i+1],c=o.pts[j],d=o.pts[j+1];const rx=b[0]-a[0],ry=b[1]-a[1],sx=d[0]-c[0],sy=d[1]-c[1],den=rx*sy-ry*sx;if(Math.abs(den)<1e-9)continue;
      const t=((c[0]-a[0])*sy-(c[1]-a[1])*sx)/den,u=((c[0]-a[0])*ry-(c[1]-a[1])*rx)/den;if(t<0||t>1||u<0||u>1)continue;const lu=hypot(rx,ry),lo=hypot(sx,sy);
      if(bridges.some(B=>B.name===o.name&&Math.abs(B.x-(a[0]+rx*t))<2&&Math.abs(B.y-(a[1]+ry*t))<2))continue;   // the crossing sits on a vertex: found twice
      {const cum=cumLen(o.pts);bridges.push({x:a[0]+rx*t,y:a[1]+ry*t,ux:rx/lu,uy:ry/lu,uw:r.w/2,ox:sx/lo,oy:sy/lo,ow:o.w/2,owalk:o.walk,deck:6,ramp:22,name:o.name,line:o.pts,cum,sc:cum[j]+u*lo})}}}
  const inBridge=(x,y,m)=>bridges.some(B=>{const dx=x-B.x,dy=y-B.y,au=dx*B.ux+dy*B.uy,ao=dx*B.ox+dy*B.oy;return Math.abs(ao)<B.uw+3+(m||0)&&Math.abs(au)<B.ow+B.owalk+4+(m||0)});
  // guard rails and the concrete barrier in the middle: solid; gaps only where a slip road or another road meets the Autobahn
  {const near=(x,y,r)=>{const ne=nearestEdge(x,y,r,e=>!e.mw);return!!ne&&ne.d<r};const nodeNear=(x,y,r)=>nodes.some(n=>n.edges.length>=3&&Math.abs(n.x-x)<r&&Math.abs(n.y-y)<r&&hypot(n.x-x,n.y-y)<r);
   for(const e of edges){if(!e.mw)continue;for(const side of[1,-1,0]){let cur=null;const flush=()=>{if(cur&&cur.pts.length>1)mwBarriers.push(cur);cur=null};
     for(let d=0;d<=e.len;d+=2){const p=pointAt(e.pts,e.cum,Math.min(d,e.len));const nx=-p.ty,ny=p.tx,off=side?side*(e.w/2+0.7):0,x=p.x+nx*off,y=p.y+ny*off;
       const splitHere=y>1140&&y<1260&&x>1240&&x<1300&&(()=>{const o=nearestEdge(x,y,e.w,q=>q.mw&&q.road!==e.road);return!!o&&o.d<e.w*0.75})();   // where the A8 leaves the A99 the carriageways share the pavement: no barrier until they part
       const gap=inBridge(x,y,2)?false:splitHere||(side?near(x,y,e.w/2+3)||nodeNear(x,y,10):nodeNear(p.x,p.y,13)||e.bridge&&false);
       if(gap){flush();continue}if(!cur)cur={kind:side?'rail':'wall',pts:[]};cur.pts.push([x,y])}flush()}}
   // no barrier may cross the pavement of a slip road or a road that joins (they used to poke into a few merges)
   {const cut=[];for(const b of mwBarriers){let cur=[];for(const p of b.pts){const ne=inBridge(p[0],p[1])?null:nearestEdge(p[0],p[1],14,q=>!q.mw);if(ne&&ne.d<ne.e.w/2+0.9){if(cur.length>1)cut.push({kind:b.kind,pts:cur});cur=[]}else cur.push(p)}if(cur.length>1)cut.push({kind:b.kind,pts:cur})}mwBarriers.length=0;for(const b of cut)mwBarriers.push(b)}
   for(const b of mwBarriers)fillThick(b.pts,b.kind==='rail'?0.6:0.65,(i,x,y)=>{if(inBridge(x,y))return;   // under a bridge the barriers are only drawn: the cars up on the bridge cross there (the game keeps the two levels apart)
if(!waterMask[i]||grid[i]===TY.BRIDGE)grid[i]=TY.SOLID},false)}
  // the field south of Garching makes room for the research campus
  {const z=draw.zones.find(z=>z.t==='acker'&&z.pts[0][0]===1600&&z.pts[0][1]===900);if(z){fillPoly(rect(1540,900,1950,925),(i)=>{if(grid[i]===TY.FIELD)grid[i]=TY.GRASS});fillPoly(rect(1540,900,1780,1150),(i)=>{if(grid[i]===TY.FIELD)grid[i]=TY.GRASS});z.pts=rect(1780,925,1950,1150);z.bb=null}}
  // Garching: church on the square
  L({k:'kirche',name:'Garching',x:1855,y:760});stamp(rect(1847,752,1863,768),TY.BUILD);
  // Forschungszentrum Garching: TUM institutes, MPQ, ESO, the "Atom-Ei" (old research reactor) and FRM II
  const C=[{r:[1612,812,1700,846],h:17,name:'TUM Physik-Department',wall:'#d9d4c8',style:1},{r:[1612,856,1662,888],h:14,name:'TUM Chemie',wall:'#cfc8b8',style:1},
    {r:[1612,912,1700,958],h:21,name:'TUM Maschinenwesen',style:2},{r:[1545,806,1590,842],h:15,name:'MPQ · Max-Planck-Institut für Quantenoptik',style:2,wall:'#bfc6cc'},
    {r:[1545,852,1590,884],h:12,name:'Walther-Meißner-Institut',style:3},{r:[1682,966,1708,994],h:22,name:'FRM II',wall:'#d8dbdd',style:1}];
  for(const q of C){const quad=rect(...q.r);fillPoly(quad,(i)=>{grid[i]=TY.BUILD});const cx=(q.r[0]+q.r[2])/2,cy=(q.r[1]+q.r[3])/2;const b=addBuilding(quad,q.h,false,{x:cx,y:q.r[1],nx:0,ny:-1},cx,cy,'out',false);b.style=q.style;if(q.wall)b.wall=q.wall;b.campus=q.name;campus.buildings.push({name:q.name,x:cx,y:cy,h:q.h})}
  fillCircle(campus.eso.x,campus.eso.y,campus.eso.r,(i)=>{grid[i]=TY.BUILD});fillCircle(campus.ei.x,campus.ei.y,campus.ei.r,(i)=>{grid[i]=TY.BUILD});
  fillPoly(rect(1612,890,1700,896),(i)=>{if(grid[i]===TY.GRASS)grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:rect(1606,848,1700,856)});
  L({k:'campus',name:'Forschungszentrum Garching',x:1620,y:900,C:campus});
  for(const e of edges)if(isOwn(e)&&!roads[e.road].reg)placeAlong(e,false);for(const e of edges)if(isOwn(e)&&!roads[e.road].reg&&rngOut()<0.7)placeAlong(e,true);
}finally{rng=keep}}
/* ---------- trees & street furniture ---------- */
const props=[];
function addProp(p){props.push(p)}
const okTree=(x,y)=>{const g=at(x,y);return g===TY.PARK||g===TY.GRASS||g===TY.BANK||g===TY.WALK||g===TY.PLAZA||g===TY.FIELD};
const treeAt=new Set();const FOREST=[[1300,440,60],[1480,300,70],[1500,880,90],[1900,880,80],[1330,1090,80],[1760,1350,100],[380,1460,100],[760,1300,70],[1060,1480,90],[1200,1300,55],[1100,1800,120],[1850,1750,90],[500,1850,90],[1890,480,40],[1560,1050,60]];
function tree(x,y,s){const k=Math.floor(x/3)*1000+Math.floor(y/3);if(treeAt.has(k))return;treeAt.add(k);addProp({k:'tree',x,y,r:0.45,s:s||R(0.8,1.25),hue:rng()})}
for(let y=2;y<MAP-2;y+=3)for(let x=2;x<MAP-2;x+=3){
  const g=grid[y*MAP+x];const h=rng();
  if(g===TY.PARK&&h<0.11)tree(x+R(-1,1),y+R(-1,1));
  else if(g===TY.GRASS&&(x>1200||y>1200)){const inF=FOREST.some(f=>(x-f[0])**2+(y-f[1])**2<f[2]*f[2]);if(h<0.008||(inF&&h<0.16)){tree(x+R(-1,1),y+R(-1,1),R(0.9,1.4));if(inF&&props.length&&props[props.length-1].k==='tree')props[props.length-1].forest=true}}
  else if(g===TY.GRASS&&h<0.035){let near=false;for(const[dx,dy]of[[3,0],[-3,0],[0,3],[0,-3]])if(at(x+dx,y+dy)===TY.BUILD||at(x+dx,y+dy)===TY.ROAD)near=true;if(!near)tree(x+R(-1,1),y+R(-1,1))}
  else if(g===TY.BANK&&h<0.025)tree(x,y,R(0.7,1));
}
for(const e of edges){
  if(e.oneway||roads[e.road].reg)continue;
  const lampStep=e.lanes>=2?26:32;
  for(const side of[1,-1]){
    const offC=e.w/2+0.7;
    for(let s=e.clearA+4;s<e.len-e.clearB-4;s+=lampStep){const p=pointAt(e.pts,e.cum,s);const nx=-p.ty*side,ny=p.tx*side;const x=p.x+nx*offC,y=p.y+ny*offC;if(at(x,y)!==TY.WALK&&!e.bridge)continue;addProp({k:'lamp',x,y,nx:-nx,ny:-ny,r:0.25})}
    if(e.alley&&!e.bridge){for(let s=e.clearA+10;s<e.len-e.clearB-6;s+=12){const p=pointAt(e.pts,e.cum,s);const nx=-p.ty*side,ny=p.tx*side;const off=e.w/2+e.walk-1.0;const x=p.x+nx*off,y=p.y+ny*off;if(at(x,y)===TY.WALK)tree(x,y,R(0.85,1.1))}}
    for(let s=e.clearA+8;s<e.len-e.clearB-8;s+=R(40,90)){const p=pointAt(e.pts,e.cum,s);const nx=-p.ty*side,ny=p.tx*side;const off=e.w/2+(rng()<0.5?0.9:e.walk-0.8);const x=p.x+nx*off,y=p.y+ny*off;if(at(x,y)!==TY.WALK)continue;addProp({k:rng()<0.5?'hydrant':'bin',x,y,r:0.35})}
  }
}
// Wiesn & plaza decor: benches as bins? keep tidy

/* ---------- special places ---------- */
function nearestCell(x,y,pred,maxR){maxR=maxR||120;const cx=Math.floor(x),cy=Math.floor(y);for(let r=0;r<maxR;r++){let best=null,bd=1e9;for(let yy=cy-r;yy<=cy+r;yy++)for(let xx=cx-r;xx<=cx+r;xx++){if(Math.max(Math.abs(xx-cx),Math.abs(yy-cy))!==r)continue;if(pred(at(xx,yy),xx,yy)){const d=(xx-cx)**2+(yy-cy)**2;if(d<bd){bd=d;best={x:xx+0.5,y:yy+0.5}}}}if(best)return best}return{x,y}}
const isWalk=t=>t===TY.WALK||t===TY.PLAZA;
function nearestLot(x,y,used){let best=null,bd=1e9;for(const l of lots){if(used.includes(l))continue;const d=hypot(l.cx-x,l.cy-y);if(d<bd){bd=d;best=l}}return best}
const usedLots=[];
const zones=[];
function zone(kind,name,x,y){const l=nearestLot(x,y,usedLots);if(!l)return null;usedLots.push(l);const z={kind,name,lot:l,x:l.cx,y:l.cy,r:Math.min(l.w,l.d)/2+1};l.slots=kind==='home'||kind==='hehler'||kind==='safe'?l.slots.slice(0,Math.min(3,l.slots.length)):kind==='klinik'?l.slots.slice(0,Math.min(2,l.slots.length)):[];if(kind==='klinik')for(const sl of l.slots)sl.depot='krankenwagen';zones.push(z);return z}
zone('home','Deine Garage',705,600);
zone('werkstatt','Werkstatt Westend',220,740);
zone('werkstatt','Werkstatt Haidhausen',1010,690);
zone('hehler','Hehler',150,520);
zone('safe','Versteck Giesing',990,1100);
zone('lack','Lackiererei Glockenbach',600,880);
zone('lack','Lackiererei Maxvorstadt',400,430);
// depots for the job vehicles
zone('klinik','Klinikum Innenstadt',470,870);
zone('feuerwache','Hauptfeuerwache',590,760);
zone('depot','MVG-Betriebshof',120,620);
zone('brauerei','Brauerei am Nockherberg',960,1060);
const shopDefs=[['waffen','Büchsenmacher',190,735],['waffen','Waffen Huber',1060,780],['imbiss','Viktualienmarkt-Stand',590,705],['imbiss','Wiesn-Brotzeit',330,812],['imbiss','Olympia-Kiosk',265,215]];
const shops=[];
for(const[k,name,x,y]of shopDefs){
  let b=null,bd=1e9;for(const bb of buildings){const d=hypot(bb.front.x-x,bb.front.y-y);if(d<bd){bd=d;b=bb}}
  let door;
  if(b&&bd<60){door={x:b.front.x+b.front.nx*1.8,y:b.front.y+b.front.ny*1.8};b.shop=k;b.shopName=name}
  else door=nearestCell(x,y,isWalk);
  const c=nearestCell(door.x,door.y,isWalk,10);
  shops.push({k,name,x:c.x,y:c.y,b});
}
/* ---------- properties: a free starter flat and five homes for sale, each with its own parking lot ---------- */
const PROP_DEFS=[
  ['lehel','Startwohnung Lehel',0,null,3,0],
  ['giesing','Wohnung Giesing',2500,[930,1120],2,0],
  ['westend','Wohnung Westend',5000,[110,735],2,0],
  ['haidhausen','Altbau Haidhausen',9000,[1080,760],3,0],
  ['olympia','Penthouse Olympiadorf',15000,[260,330],3,250],
  ['bogenhausen','Villa Bogenhausen',30000,[1040,330],4,600],
];
const properties=[];
for(const[id,name,price,anchor,nslots,income]of PROP_DEFS){
  let lot;if(!anchor){lot=zones.find(z=>z.kind==='home').lot}else{lot=nearestLot(anchor[0],anchor[1],usedLots);if(!lot)continue;usedLots.push(lot)}
  lot.slots=lot.slots.slice(0,Math.min(nslots,lot.slots.length));for(const sl of lot.slots)sl.prop=id;
  let b=null,bd=1e9;for(const bb of buildings){if(!bb.street||bb.shop||bb.property)continue;const d=hypot(bb.front.x-lot.front.x,bb.front.y-lot.front.y);if(d<bd){bd=d;b=bb}}
  let door;if(b&&bd<70){b.property=id;door=nearestCell(b.front.x+b.front.nx*1.6,b.front.y+b.front.ny*1.6,t=>t===TY.WALK||t===TY.PLAZA,12)}else door=nearestCell(lot.front.x,lot.front.y,t=>t===TY.WALK,20);
  properties.push({id,name,price,income,slots:lot.slots.length,lot,b,x:door.x,y:door.y,gx:lot.cx,gy:lot.cy,gr:Math.min(lot.w,lot.d)/2+1.5});
}
// the hangar at the airport: buy it and your private jet waits inside, an armed helicopter on the apron in front
properties.push({id:'hangar',name:'Hangar am Flughafen',price:40000,income:0,slots:2,hangar:true,lot:null,b:null,x:1857,y:58.5,gx:1857,gy:64,gr:0,
  fleet:[{type:'kampfheli',x:1840,y:64.5,a:Math.PI/2},{type:'privatjet',x:1857,y:35,a:Math.PI/2}]});
const phoneDefs=[[520,671],[345,630],[532,330],[1000,700],[335,205],[600,905],[200,742],[880,1060],[1000,400]];
const phones=phoneDefs.map(([x,y])=>{const c=nearestCell(x,y,t=>t===TY.WALK);return{x:c.x,y:c.y}});
const placesDef=[['Flughafen München',1650,250],['Hallbergmoos',1680,520],['Universität',505,366],['Marienplatz',520,668],['Hauptbahnhof',345,640],['Siegestor',530,320],['Friedensengel',RB.x,RB.y+30],['Maximilianeum',864,640],['Deutsches Museum',riverX(860),846],['Olympiapark',336,200],['BMW-Welt',440,212],['Allianz Arena',1010,112],['Theresienwiese',290,790],['Viktualienmarkt',600,668],['Chinesischer Turm',610,300],['Sendlinger Tor',432,780],['Isartor',690,662],['Odeonsplatz',520,490],['Giesinger Berg',960,1080],['Haidhausen',1040,700],['Bogenhausen',1000,380],['Westend',150,740],['Schwabing',515,180],['Glockenbachviertel',600,920],['Garching',1830,760],['Forschungszentrum Garching',1620,900],['Fliegerhorst Isartal',1750,1170]];
const places=placesDef.map(([name,x,y])=>{const c=nearestCell(x,y,t=>t===TY.WALK||t===TY.PLAZA||t===TY.ROAD);return{name,x:c.x,y:c.y}});
const pickupKinds=['health','health','health','health','health','armor','armor','armor','pistol','pistol','pistol','pistol','smg','smg','shotgun','grenade','health','pistol'];
const pickups=pickupKinds.map(k=>{for(let i=0;i<50;i++){const x=R(60,MAP-60),y=R(60,MAP-60);const g=at(x,y);if(g===TY.WALK||g===TY.PLAZA||g===TY.PARK){return{k,x:Math.floor(x)+0.5,y:Math.floor(y)+0.5}}}return null}).filter(Boolean);

function roadPts(name){const r=roads.find(r=>r.name===name);return r?r.pts:null}

/* ---------- online activities: bank, casino, race starts ---------- */
function pickBuilding(x,y,minH){let best=null,bd=1e9;for(const b of buildings){if(!b.street||b.h<minH||b.property!==undefined||b.bank||b.casino)continue;const d=hypot(b.cx-x,b.cy-y);if(d<bd){bd=d;best=b}}return best}
function doorOf(b){return nearestCell(b.front.x+b.front.nx*1.6,b.front.y+b.front.ny*1.6,t=>t===TY.WALK||t===TY.PLAZA,12)}
const bank=(()=>{const b=pickBuilding(468,566,14);if(!b)return null;b.bank=true;b.wall='#d9d2c0';b.style=0;const d=doorOf(b);
  // two more service doors on the other corners of the block (alarm panel, camera room)
  const terms=[{x:d.x,y:d.y,name:'Tresorschloss'}];const cs=b.pts.map(p=>{const dx=p[0]-b.cx,dy=p[1]-b.cy,l=hypot(dx,dy)||1;return nearestCell(p[0]+dx/l*2.2,p[1]+dy/l*2.2,t=>t===TY.WALK||t===TY.PLAZA||t===TY.GRASS||t===TY.LOT,10)}).filter(Boolean);
  cs.sort((a,c)=>hypot(c.x-d.x,c.y-d.y)-hypot(a.x-d.x,a.y-d.y));if(cs[0])terms.push({x:cs[0].x,y:cs[0].y,name:'Alarmanlage'});if(cs[1])terms.push({x:cs[1].x,y:cs[1].y,name:'Kameraraum'});
  return{b,x:d.x,y:d.y,terms,name:'Isarbank'}})();
const casino=(()=>{const b=pickBuilding(532,236,12);if(!b)return null;b.casino=true;b.style=2;b.wall='#3a2a4a';const d=doorOf(b);return{b,x:d.x,y:d.y,name:'Spielbank Isar'}})();
const raceDefs=[
  {id:'ring',name:'Altstadtring-Rallye',x:600,y:481,road:'Altstadtring',laps:1},
  {id:'leo',name:'Leopold-Sprint',x:521,y:262,via:[[521,180],[523,60],[700,110],[1000,112]]},
  {id:'muc',name:'Flughafen-Run',x:1640,y:560,pts:[[1640,540],[1620,500],[1600,470],[1602,420],[1604,370],[1606,340],[1650,338],[1668,300],[1668,252],[1692,240],[1730,240],[1750,270],[1760,320],[1782,360],[1800,380],[1870,380],[1934,380]]}];
/* ---------- life on the squares ---------- */
const drng=mulberry32(0xD3C0);
const DR=(a,b)=>a+(b-a)*drng();
const xmas=(()=>{const d=new Date(),m=d.getMonth(),day=d.getDate();return(m===10&&day>=20)||(m===11&&day<=24)})();
const openCell=g=>g===TY.PLAZA||g===TY.WALK;
function freeAt(x,y,r){for(let yy=Math.floor(y-r);yy<=y+r;yy++)for(let xx=Math.floor(x-r);xx<=x+r;xx++){if(!openCell(at(xx,yy)))return false}for(const p of props)if(Math.abs(p.x-x)<r+0.8&&Math.abs(p.y-y)<r+0.8)return false;return true}
function deco(k,x,y,a,r){if(!freeAt(x,y,r))return false;props.push({k,x,y,a:a||0,r,deco:true});return true}
// Marienplatz: column with the Virgin Mary, the fish fountain in front of the town hall
L({k:'mariensaeule',name:'Mariensäule',x:521,y:640});fillCircle(521,640,1.9,i=>{grid[i]=TY.SOLID});
L({k:'brunnen',name:'Fischbrunnen',x:543,y:624});fillCircle(543,624,2.7,i=>{grid[i]=TY.SOLID});
const market=[];
if(xmas){
  // Christkindlmarkt: rows of wooden huts and a big tree
  for(const[y0,xs]of[[659,[484,491,498,505,535,542,549,556]],[630,[486,493,500,507]]]){for(const x of xs){market.push([x,y0,3.6,2.4]);stamp(rect(x-1.8,y0-1.2,x+1.8,y0+1.2),TY.SOLID)}}
  L({k:'xmas',stalls:market,tree:{x:516,y:624}});fillCircle(516,624,2.2,i=>{grid[i]=TY.SOLID});
}
// benches, flower tubs, bollards, bike racks and café terraces
const PLAZA_RECTS=[[478,615,565,668],[408,586,493,640],[568,670,628,718],[330,604,352,672],[498,486,545,512]];
for(const[x0,y0,x1,y1]of PLAZA_RECTS){
  const area=(x1-x0)*(y1-y0);
  for(let i=0;i<area/110;i++){const x=DR(x0+3,x1-3),y=DR(y0+3,y1-3);const k=drng();
    if(k<0.35)deco('bench',x,y,drng()<0.5?0:Math.PI/2,0.9);else if(k<0.6)deco('planter',x,y,0,0.7);else if(k<0.78)deco('bikes',x,y,drng()<0.5?0:Math.PI/2,1.0);else deco('bollard',x,y,0,0.3)}
  // bollards where the square meets a street
  for(let x=x0;x<=x1;x+=3)for(const y of[y0-1,y1+1]){if(at(x,y+(y<y0?2:-2))===TY.PLAZA&&(at(x,y)===TY.ROAD||at(x,y-(y<y0?1:-1))===TY.ROAD))deco('bollard',x,y+(y<y0?2:-2),0,0.3)}
}
// café terraces (Viktualienmarkt and Odeonsplatz always, Marienplatz outside the Christmas season)
const cafes=[[600,712,5],[512,505,4],[530,506,3]];if(!xmas)cafes.push([500,662,6],[545,662,5]);
for(const[cx,cy,n]of cafes)for(let i=0;i<n;i++)deco('parasol',cx+(i%3)*3.6-3.6+DR(-0.4,0.4),cy-Math.floor(i/3)*3.6+DR(-0.4,0.4),drng()*6,1.0);
// Kaufingerstraße: the pedestrian street gets benches, tubs and bikes
for(let x=372;x<476;x+=9){const y=650-(x-364)*0.06+(drng()<0.5?-4.5:4.5);const k=drng();deco(k<0.4?'bench':k<0.7?'planter':'bikes',x,y,0,0.8)}
// benches in the parks
for(let i=0,n=0;i<400&&n<70;i++){const x=DR(40,1160),y=DR(40,1160);if(at(x,y)!==TY.PARK)continue;let nearPath=false;for(const[dx,dy]of[[3,0],[-3,0],[0,3],[0,-3]])if(at(x+dx,y+dy)!==TY.PARK)nearPath=true;if(nearPath)continue;props.push({k:'bench',x,y,a:drng()*6,r:0.9,deco:true});n++}
// groups of people that hang around at the sights
const crowds=[{x:521,y:631,r:9,n:14,face:-Math.PI/2},{x:452,y:632,r:6,n:7,face:-Math.PI/2},{x:598,y:702,r:9,n:12,face:0},{x:521,y:498,r:7,n:8,face:-Math.PI/2},{x:342,y:640,r:5,n:7,face:Math.PI},{x:430,y:648,r:12,n:10,face:0}];
if(xmas)crowds.push({x:520,y:652,r:12,n:18,face:Math.PI/2});
// pigeons
const pigeons=[[515,650],[532,640],[600,694],[515,498],[452,628]];

/* ---------- stunt ramps ---------- */
const ramps=[];
{const fast=g=>g===TY.ROAD||g===TY.WALK||g===TY.PLAZA||g===TY.FIELD||g===TY.LOT||g===TY.BRIDGE;const solid=g=>g===TY.BUILD||g===TY.SOLID||g===TY.RAIL;
 for(let i=0;i<20000&&ramps.length<8;i++){const x=DR(40,1160),y=DR(40,1160);const g0=at(x,y);if(g0!==TY.PLAZA&&g0!==TY.FIELD&&g0!==TY.LOT&&g0!==TY.WALK)continue;if(hypot(x-521,y-640)<50||hypot(x-SG.x,y-SG.y)<34||x>1200)continue;const a=drng()*Math.PI*2,c=Math.cos(a),s2=Math.sin(a);
   if(ramps.some(r=>hypot(r.x-x,r.y-y)<140))continue;let ok=true,nf=0,n=0;
   for(let d=-45;d<=48&&ok;d+=2)for(const o of[-2.2,0,2.2]){const px=x+c*d-s2*o,py=y+s2*d+c*o;const g=at(px,py);if(solid(g)){ok=false;break}if(d<0){n++;if(fast(g))nf++}if(d>=-3&&d<=4&&g===TY.ROAD){ok=false;break}}
   if(ok&&nf/n>0.75)ramps.push({i:ramps.length,x,y,a,len:6,wid:4,h:1.5})}}
// nothing may stand in the run-up or the landing zone of a ramp (trees, lamps, bins, hydrants)
for(const r of ramps){const c=Math.cos(r.a),s2=Math.sin(r.a);for(let i=props.length-1;i>=0;i--){const q=props[i],dx=q.x-r.x,dy=q.y-r.y;if(Math.abs(dx)>70||Math.abs(dy)>70)continue;const al=dx*c+dy*s2,ac=-dx*s2+dy*c;if(al>-52&&al<62&&Math.abs(ac)<(q.k==='tree'?6:4.5))props.splice(i,1)}}

/* ---------- hidden packages: 30 Weißwurst bags ---------- */
const packages=[];
for(let i=0;i<20000&&packages.length<30;i++){const x=Math.floor(DR(30,1170))+0.5,y=Math.floor(DR(30,1170))+0.5;const g=at(x,y);if(!(g===TY.WALK||g===TY.PARK||g===TY.GRASS||g===TY.PLAZA||g===TY.BANK))continue;
  let road=false,bld=false;for(let dy=-6;dy<=6&&!road;dy+=2)for(let dx=-6;dx<=6;dx+=2){const q=at(x+dx,y+dy);if(q===TY.ROAD)road=true;if(q===TY.BUILD)bld=true}
  if(road||!bld)continue;if(packages.some(p=>hypot(p.x-x,p.y-y)<70))continue;packages.push({i:packages.length,x,y})}

/* ---------- railway into the Hauptbahnhof (from a tunnel in the west; laid out after everything else, so nothing else moves) ---------- */
const rail=(()=>{const Rr={x0:120,portal:122,buffer:309,cut:{x0:121,x1:170,y0:623,y1:671,depth:5.5},y0:620,y1:672,hall:[208,624,312,672],tracks:[630,642,654,666],platforms:[[214,634,310,638],[214,658,310,662]]};
  const hit=(pts)=>pts.some(q=>q[0]>=Rr.x0-1&&q[0]<=Rr.hall[0]+1&&q[1]>=Rr.y0&&q[1]<=Rr.y1);
  // clear the block between the tunnel and the station (buildings, trees, bins)
  for(let i=buildings.length-1;i>=0;i--){const b=buildings[i];if(!hit(b.pts))continue;fillPoly(b.pts,(k)=>{if(grid[k]===TY.BUILD)grid[k]=TY.GRASS});buildings.splice(i,1)}
  for(let i=props.length-1;i>=0;i--){const q=props[i];if(q.x>=Rr.x0-1&&q.x<=Rr.hall[0]+1&&q.y>=Rr.y0-1&&q.y<=Rr.y1+1)props.splice(i,1)}
  // nothing may stand inside the bridge embankments (street lamps of the Landstraße were half buried there)
  for(const B of bridges)for(let i=props.length-1;i>=0;i--){const q=props[i];if(Math.abs(q.x-B.x)>90||Math.abs(q.y-B.y)>90)continue;let best=1e9,bs=0;for(let k=0;k+1<B.line.length;k++){const p=B.line[k],r=B.line[k+1],sx=r[0]-p[0],sy=r[1]-p[1],l2=sx*sx+sy*sy||1;const t=clamp(((q.x-p[0])*sx+(q.y-p[1])*sy)/l2,0,1);const d=hypot(q.x-p[0]-sx*t,q.y-p[1]-sy*t);if(d<best){best=d;bs=B.cum[k]+t*Math.sqrt(l2)}}
    const h=bridgeProfile(B,bs),onSpan=Math.abs(bs-B.sc)<B.uw+3+B.ramp+2;if(onSpan&&best<B.ow+B.owalk+h*1.6+2)props.splice(i,1)}
  for(let i=props.length-1;i>=0;i--){const q=props[i];const ne=nearestEdge(q.x,q.y,16,e=>isOwn(e)&&roads[e.road].country);if(ne&&ne.d<ne.e.w/2+(q.k==='tree'?3.5:1.6))props.splice(i,1)}
  // the hall is open to the west now: the old west wing and hall floor become track bed; the front building (north) and the concourse (east) stay
  fillPoly(rect(Rr.x0,Rr.y0+2,Rr.hall[2],Rr.y1-2),(k)=>{grid[k]=TY.GRASS});
  for(const y of Rr.tracks)fillPoly(rect(Rr.x0,y-2.2,Rr.buffer,y+2.2),(k)=>{grid[k]=TY.ROAD});
  for(const pf of Rr.platforms)fillPoly(rect(...pf),(k)=>{grid[k]=TY.PLAZA});
  // the concourse: open to the Bahnhofplatz, a cross platform behind the buffer stops, passages to Arnulf- and Bayerstraße
  Rr.concourse=[Rr.buffer+0.8,Rr.hall[1]-2,328,Rr.hall[3]-2];fillPoly(rect(...Rr.concourse),(k)=>{grid[k]=TY.PLAZA});fillPoly(rect(314,604,326,626),(k)=>{grid[k]=TY.PLAZA});fillPoly(rect(314,668,326,678),(k)=>{grid[k]=TY.PLAZA});
  draw.zones.push({t:'plaza',pts:rect(Rr.buffer+0.8,604,328,678)});
  fillPoly(rect(Rr.x0-2,Rr.y0,Rr.x0+2,Rr.y1),(k)=>{if(!Rr.tracks.some(y=>Math.abs(Math.floor(k/MAP)+0.5-y)<2.4))grid[k]=TY.SOLID});   // tunnel portal (openings for the tracks)
  roofs.push({x0:Rr.hall[0],y0:Rr.hall[1],x1:Rr.hall[2],y1:Rr.hall[3],h:16});
  // west of the station the tracks dip into a cutting and disappear into the tunnel: the cutting is walled off
  {const C=Rr.cut;fillPoly(rect(C.x0-1,C.y0,C.x1,C.y1),(k)=>{grid[k]=TY.SOLID})}
  draw.zones.push({t:'apron',pts:rect(Rr.x0,Rr.y0,Rr.hall[2],Rr.y1)});
  return Rr})();
/* ---------- Monopteros on its hill in the Englischer Garten (moved a little into the park so the hill fits) ---------- */
const hill=(()=>{const L0=landmarks.find(l=>l.k==='monopteros');if(!L0)return null;const H={x:642,y:420,r:24,h:7};
  fillCircle(L0.x,L0.y,5,(i)=>{if(grid[i]===TY.SOLID)grid[i]=TY.PARK});L0.x=H.x;L0.y=H.y;fillCircle(H.x,H.y,5.2,(i)=>{grid[i]=TY.SOLID});
  for(let i=props.length-1;i>=0;i--){const q=props[i];if(hypot(q.x-H.x,q.y-H.y)<H.r+1)props.splice(i,1)}   // a clean lawn on the hill
  return H})();
// height of a road that crosses the Autobahn on a bridge (ramps up on embankments to the deck); 0 elsewhere
function bridgeProfile(B,s){const a=Math.abs(s-B.sc)-(B.uw+3);if(a>B.ramp)return 0;const k=a<=0?1:1-a/B.ramp;return B.deck*k*k*(3-2*k)}
function bridgeH(x,y){for(const B of bridges){const dx=x-B.x,dy=y-B.y;if(Math.abs(dx)>80||Math.abs(dy)>80)continue;
  // nearest point on the road's own centre line (so the ramps follow its curve)
  let best=1e9,bs=0;const L=B.uw+3+B.ramp+4;for(let i=0;i+1<B.line.length;i++){if(B.cum[i+1]<B.sc-L||B.cum[i]>B.sc+L)continue;const p=B.line[i],q=B.line[i+1],sx=q[0]-p[0],sy=q[1]-p[1],l2=sx*sx+sy*sy||1;const t=clamp(((x-p[0])*sx+(y-p[1])*sy)/l2,0,1);const d=hypot(x-p[0]-sx*t,y-p[1]-sy*t);if(d<best){best=d;bs=B.cum[i]+t*Math.sqrt(l2)}}
  if(best>B.ow+B.owalk+1.5)continue;return bridgeProfile(B,bs)}return 0}
function hillAt(x,y){if(y>=RY0)return terrainAt(x,y);const H=hill;if(!H)return 0;const dx=x-H.x,dy=y-H.y;if(Math.abs(dx)>H.r||Math.abs(dy)>H.r)return 0;const d=Math.hypot(dx,dy)/H.r;if(d>=1)return 0;const k=1-d*d;return H.h*k*k}
/* ---------- prop spatial grid ---------- */
// obstacle heights for flying (2 m cells): buildings, landmarks, towers
/* ---------- landmark footprints refined after the city is laid out: they only grow into open ground (never streets, lots or houses) ---------- */
{const U=landmarks.find(l=>l.k==='uni');if(U){
  // the real layout: on each side of Ludwigstrasse a main building set back behind a square, two wings framing it, a projecting entrance block
  // and one fountain in each square (Geschwister-Scholl-Platz in front of the main building, Professor-Huber-Platz opposite)
  for(const[fx,fy]of U.founts)fillCircle(fx,fy,3.4,i=>{if(grid[i]===TY.SOLID)grid[i]=TY.PLAZA});
  U.founts=[[497,366],[541,366]];
  U.sides=[{s:1,front:476,ris:[472,352,479.5,380],parts:[[452,325,490,344,21],[452,388,490,407,21],[452,344,476,388,22]],old:[452,334,488,398]},
           {s:-1,front:562,ris:[558.5,352,566,380],parts:[[550,325,596,344,20],[553,388,596,407,20],[562,344,596,388,21]],old:[552,334,588,398]}];
  const near=buildings.filter(b=>b.pts.some(p=>p[0]>440&&p[0]<610&&p[1]>315&&p[1]<415));
  const house=(x,y)=>near.some(b=>pip([x,y],b.pts));
  const inR=(x,y,r)=>x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];
  for(const S of U.sides){const all=S.parts.concat([S.ris]);
    for(let y=315;y<415;y++)for(let x=440;x<610;x++){const i=y*MAP+x,cx=x+0.5,cy=y+0.5;const inNew=all.some(r=>inR(cx,cy,r));
      if(inNew){const g=grid[i];if((g===TY.GRASS||g===TY.PARK||g===TY.PLAZA||g===TY.FIELD||g===TY.BUILD)&&!house(cx,cy))grid[i]=TY.BUILD}
      else if(inR(cx,cy,S.old)&&grid[i]===TY.BUILD&&!house(cx,cy))grid[i]=TY.PLAZA}   // the forum in front of the main building
    for(let k=props.length-1;k>=0;k--){const p=props[k];if(all.some(r=>p.x>r[0]-(p.r||0.5)&&p.x<r[2]+(p.r||0.5)&&p.y>r[1]-(p.r||0.5)&&p.y<r[3]+(p.r||0.5)))props.splice(k,1)}}
  for(const[fx,fy]of U.founts){fillCircle(fx,fy,4.7,i=>{grid[i]=TY.SOLID});for(let k=props.length-1;k>=0;k--){const p=props[k];if(Math.hypot(p.x-fx,p.y-fy)<5.6+(p.r||0.5))props.splice(k,1)}}}
  // the two squares are paved (Geschwister-Scholl-Platz and Professor-Huber-Platz), and so is the strip in front of the wings
  for(const r of[[476,325,513,407],[527,325,562,407]]){fillPoly(rect(...r),i=>{if(grid[i]===TY.GRASS||grid[i]===TY.PARK)grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:rect(...r)})}
  // map places that now sit inside the bigger buildings move to the nearest walkable spot next to their landmark
  for(const p of places){const g=grid[Math.floor(p.y)*MAP+Math.floor(p.x)];if(g!==TY.BUILD&&g!==TY.SOLID)continue;const lm=landmarks.find(l=>l.name===p.name)||p;const c=nearestCell(lm.x,lm.y,t=>t===TY.WALK||t===TY.PLAZA||t===TY.ROAD);if(c){p.x=c.x;p.y=c.y}}}
/* ---------- the Tegernsee valley: slopes, railway, airstrip, towns, landmarks, woods ---------- */
const reg=(()=>{const RG={towns:[],piers:[],boathouses:[],hides:[],stations:[],signs:[],maibaum:[],flyable:[],cable:null};
  const isOpen=g=>g===TY.GRASS||g===TY.BANK||g===TY.FIELD||g===TY.PARK;
  // slopes too steep to walk or drive on are rock (from the 4 m terrain samples)
  {const sl=new Float32Array(TW*TH);for(let j=1;j<TH-1;j++)for(let i=1;i<TW-1;i++){const k=j*TW+i;sl[k]=hypot(terr[k+1]-terr[k-1],terr[k+TW]-terr[k-TW])/(2*TC)}
   for(let y=RY0;y<MAPH;y++){const j=Math.min(TH-1,Math.round((y+0.5-RY0)/TC));for(let x=0;x<MAP;x++){const i=y*MAP+x;if(!isOpen(grid[i]))continue;const k=j*TW+Math.min(TW-1,Math.round((x+0.5)/TC));if(terr[k]>0.6&&sl[k]>1.9)grid[i]=TY.SOLID}}
   RG.slope=(x,y)=>{const i=clamp(Math.round(x/TC),0,TW-1),j=clamp(Math.round((y-RY0)/TC),0,TH-1);return sl[j*TW+i]}}
  // ---- the BOB railway: out of the Taubenberg tunnel, through Gmund station, along the east shore to the terminus at Tegernsee ----
  const RAIL=smoothPts(RAIL_CTRL,3);
  const railCum=cumLen(RAIL);
  fillThick(RAIL,2.3,(i)=>{const g=grid[i];if(g!==TY.ROAD&&g!==TY.BRIDGE&&!waterMask[i])grid[i]=TY.TRACK},true);
  fillThick(RAIL,3.6,(i)=>{if(isOpen(grid[i]))grid[i]=TY.FIELD},true);
  draw.zones.push({t:'track',pts:RAIL,w:4.4});
  // inside the hill east of the portal: solid
  fillPoly(rect(PORTAL.x,PORTAL.y-30,PORTAL.x+60,PORTAL.y+30),(i)=>{grid[i]=TY.SOLID});
  const sAt=(x,y)=>{let best=1e9,bs=0;for(let i=0;i+1<RAIL.length;i++){const a=RAIL[i],b=RAIL[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1,t=clamp(((x-a[0])*dx+(y-a[1])*dy)/L2,0,1),d=hypot(a[0]+dx*t-x,a[1]+dy*t-y);if(d<best){best=d;bs=railCum[i]+t*Math.sqrt(L2)}}return bs};
  // platforms (on the town side of the track) and the station buildings
  const platform=(s0,s1,side,name,bld)=>{const pts=[];for(let s=s0;s<=s1;s+=3){const p=pointAt(RAIL,railCum,s);pts.push([p.x-p.ty*side*3.6,p.y+p.tx*side*3.6])}
    fillThick(pts,1.6,(i)=>{if(grid[i]!==TY.TRACK&&grid[i]!==TY.ROAD)grid[i]=TY.PLAZA},true);draw.zones.push({t:'plazaLine',pts,w:3.2});
    if(bld){fillPoly(bld,(i)=>{grid[i]=TY.BUILD})}const st={name,s0,s1,side,pts,b:bld};RG.stations.push(st);return st};
  const sG=sAt(1137,2552);platform(sG-26,sG+26,1,'Gmund',null);
  const sT=railCum[railCum.length-1];platform(sT-58,sT-4,1,'Tegernsee',null);
  RG.rail={pts:RAIL,cum:railCum,len:sT,portal:PORTAL,sG,sT};
  // ---- grass airstrip (Sonderlandeplatz) north of the railway ----
  const STRIP={x0:1345,x1:1765,y:2300,w:22,hangar:[1350,2262,1374,2280],club:[1384,2264,1398,2277]};
  fillPoly(rect(STRIP.x0,STRIP.y-STRIP.w/2,STRIP.x1,STRIP.y+STRIP.w/2),(i)=>{if(isOpen(grid[i]))grid[i]=TY.FIELD});
  fillPoly(rect(STRIP.x0-8,STRIP.y-36,STRIP.x0+60,STRIP.y-STRIP.w/2),(i)=>{if(isOpen(grid[i]))grid[i]=TY.PLAZA});
  draw.zones.push({t:'strip',pts:rect(STRIP.x0,STRIP.y-STRIP.w/2,STRIP.x1,STRIP.y+STRIP.w/2),S:STRIP},{t:'gravel',pts:rect(STRIP.x0-8,STRIP.y-36,STRIP.x0+60,STRIP.y-STRIP.w/2)});
  {const[x0,y0,x1,y1]=STRIP.hangar;fillPoly(rect(x0,y0,x1,y1),(i)=>{grid[i]=TY.PLAZA});for(const r of[[x0,y0,x0+1.2,y1],[x1-1.2,y0,x1,y1],[x0,y0,x1,y0+1.2]])fillPoly(rect(...r),(i)=>{grid[i]=TY.BUILD});roofs.push({x0:x0+1.2,y0:y0+1.2,x1:x1-1.2,y1,h:6.5})}
  RG.strip=STRIP;RG.flyable.push({id:'g1',type:'cessna',liv:'bavaria',x:1362,y:2291,a:0});
  L({k:'airstrip',name:'Flugplatz Gmund',x:1400,y:2300,S:STRIP});
  // ---- landmarks (footprints first, so that the houses keep clear of them) ----
  const LM=(o,cells,v)=>{for(const c of cells)fillPoly(c,(i)=>{grid[i]=v===undefined?TY.BUILD:v});return L(o)};
  // Schloss Tegernsee: the former Benedictine abbey on the shore, the church of St. Quirin with its two towers facing the lake, the Bräustüberl in the north wing
  LM({k:'schloss',name:'Schloss Tegernsee',x:1236,y:2902,nave:[1224,2895,1258,2909],towers:[[1213,2891,1222,2899],[1213,2905,1222,2913]],wings:[[1214,2872,1250,2886],[1214,2918,1260,2934],[1246,2886,1260,2895],[1246,2909,1260,2918]],garden:[1214,2938,1262,2960]},
    [[[1213,2871],[1251,2871],[1261,2885],[1261,2934],[1213,2934]]]);
  {const[x0,y0,x1,y1]=[1214,2938,1262,2960];fillPoly(rect(x0,y0,x1,y1),(i)=>{if(isOpen(grid[i]))grid[i]=TY.PLAZA});draw.zones.push({t:'gravel',pts:rect(x0,y0,x1,y1)});
   for(let x=x0+5;x<x1-3;x+=7)for(let y=y0+4;y<y1-2;y+=5.5)props.push({k:'biertisch',x,y,a:0,r:1.1,deco:true,reg:true});for(let x=x0+2;x<x1;x+=12)for(const y of[y0+1.5,y1-1.5])props.push({k:'tree',x,y,z:0,r:0.45,s:1.35,hue:0.3,reg:true,chestnut:true})}
  // St. Laurentius in Egern: by the water, its tower with a pointed spire
  LM({k:'laurentius',name:'St. Laurentius',x:1168,y:3510,nave:[1160,3504,1184,3516],tower:[1151,3505,1160,3515]},[rect(1151,3503,1184,3517)]);
  // St. Ägidius in Gmund, west of the Mangfall
  LM({k:'aegidius',name:'St. Ägidius',x:942,y:2527,nave:[932,2521,952,2533],tower:[952,2522,959,2532]},[rect(932,2520,959,2534)]);
  // Leonhardikirche in Kreuth
  LM({k:'leonhard',name:'St. Leonhard',x:1590,y:3820,nave:[1582,3815,1598,3825],tower:[1598,3816,1604,3824]},[rect(1582,3814,1604,3826)]);
  // Spielbank Bad Wiessee: glass and timber on the lake shore
  LM({k:'spielbank',name:'Spielbank Bad Wiessee',x:790,y:3062,box:[780,3046,800,3080]},[rect(780,3046,800,3080)]);
  // Seehotel Überfahrt in Rottach-Egern
  LM({k:'grandhotel',name:'Seehotel Überfahrt',x:1190,y:3427,box:[1178,3404,1203,3450]},[rect(1178,3404,1203,3450)]);
  // the stations
  LM({k:'bahnhof',name:'Bahnhof Tegernsee',x:1334,y:2860,box:[1324,2848,1346,2870],terminus:true},[rect(1324,2848,1346,2870)]);
  fillPoly(rect(1296,2860,1346,2894),(i)=>{if(isOpen(grid[i])||grid[i]===TY.WALK)grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:rect(1296,2860,1346,2894)});
  LM({k:'bahnhof',name:'Bahnhof Gmund',x:1117,y:2566,box:[1110,2558,1124,2575]},[rect(1110,2558,1124,2575)]);
  fillPoly(rect(1108,2540,1128,2557),(i)=>{if(isOpen(grid[i]))grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:rect(1108,2540,1128,2557)});
  // Wallbergbahn: valley station at the end of the Wallbergstraße, a gondola line up to the summit station
  {const top={x:1086,y:3842},bot={x:1104,y:3646};
   LM({k:'wallbergbahn',name:'Wallbergbahn',x:bot.x,y:bot.y,box:[1094,3636,1116,3656],top,bot,topBox:[top.x-9,top.y-7,top.x+9,top.y+7]},[rect(1094,3636,1116,3656)]);
   fillPoly(rect(1084,3606,1124,3634),(i)=>{if(isOpen(grid[i]))grid[i]=TY.LOT});draw.zones.push({t:'lotz',pts:rect(1084,3606,1124,3634)});
   fillPoly(rect(top.x-9,top.y-7,top.x+9,top.y+7),(i)=>{grid[i]=TY.BUILD});RG.cable={bot,top}}
  // the tunnel portal
  L({k:'portal',name:'Taubenbergtunnel',x:PORTAL.x,y:PORTAL.y});
  fillPoly(rect(PORTAL.x-1,PORTAL.y-14,PORTAL.x+3,PORTAL.y-3.2),(i)=>{grid[i]=TY.SOLID});fillPoly(rect(PORTAL.x-1,PORTAL.y+3.2,PORTAL.x+3,PORTAL.y+14),(i)=>{grid[i]=TY.SOLID});
  // Maibäume on the village squares
  for(const[x,y,n]of[[1036,2512,'Gmund'],[1300,2948,'Tegernsee'],[746,3018,'Bad Wiessee'],[1255,3550,'Rottach-Egern'],[1580,3780,'Kreuth']]){fillCircle(x,y,0.8,(i)=>{grid[i]=TY.SOLID});RG.maibaum.push({x,y,name:n});L({k:'maibaum',name:'Maibaum '+n,x,y});fillCircle(x,y,9,(i)=>{if(isOpen(grid[i]))grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:ellipse(x,y,9,9,20)})}
  // ---- piers into the lake ----
  const pier=(x,y,a,len,name)=>{const c=Math.cos(a),s2=Math.sin(a);const q=[[x-s2*1.6,y+c*1.6],[x+c*len-s2*1.6,y+s2*len+c*1.6],[x+c*len+s2*1.6,y+s2*len-c*1.6],[x+s2*1.6,y-c*1.6]];
    fillPoly(q,(i)=>{grid[i]=TY.WALK});const ex=x+c*(len-0.5),ey=y+s2*(len-0.5);   // the wider landing at the end (the deck drawn there): walkable too
    const q2=[[ex-c*2.25-s2*3,ey-s2*2.25+c*3],[ex+c*2.25-s2*3,ey+s2*2.25+c*3],[ex+c*2.25+s2*3,ey+s2*2.25-c*3],[ex-c*2.25+s2*3,ey-s2*2.25-c*3]];fillPoly(q2,(i)=>{grid[i]=TY.WALK});
    const P={x,y,a,len,name,end:{x:x+c*(len-2),y:y+s2*(len-2)},pts:q,plat:q2};RG.piers.push(P);return P};
  pier(1020,2566,Math.PI/2+0.3,26,'Gmund');pier(1196,2972,Math.PI,30,'Tegernsee');pier(800,3005,0,30,'Bad Wiessee');pier(1130,3487,-Math.PI/2,26,'Rottach-Egern');pier(852,3290,0.05,24,'Abwinkl');
  // ---- houses: their own layout per town, along the streets with front gardens, never on top of anything ----
  const TOWNS=[{name:'Gmund',x:1030,y:2530,rc:60,r:175},{name:'Tegernsee',x:1280,y:2940,rc:75,r:215},{name:'Bad Wiessee',x:745,y:3020,rc:65,r:250},{name:'Rottach-Egern',x:1255,y:3480,rc:70,r:215},{name:'Kreuth',x:1570,y:3800,rc:40,r:95}];
  RG.towns=TOWNS;const townAt=(x,y)=>{for(const T of TOWNS){const d=hypot(x-T.x,y-T.y);if(d<T.r)return{T,core:d<T.rc}}return null};
  const PLASTER=['#f3efe6','#efe8da','#f6f2ea','#ece2cf','#f1e6d0','#e9e4da','#f4ecd9','#efe3d3'],PASTEL=['#f0dcb4','#e9d3c4','#dfe3cf','#f2e1bd','#e5d6bf','#ead7d0'];
  const ROOFS=['#5b4a3e','#6b5444','#4f4b48','#7d4a3a','#5f5650','#8a5440','#473f3a'];
  const blocked=g=>g===TY.BUILD||g===TY.ROAD||g===TY.BRIDGE||g===TY.TRACK||g===TY.WATER||g===TY.SOLID||g===TY.RAIL||g===TY.PLAZA||g===TY.LOT;
  function fits(q,m){let ok=true;const c=[0,0];for(const p of q){c[0]+=p[0]/4;c[1]+=p[1]/4}
    const ex=q.map(p=>{const dx=p[0]-c[0],dy=p[1]-c[1],l=hypot(dx,dy)||1;return[p[0]+dx/l*m*1.42,p[1]+dy/l*m*1.42]});
    fillPoly(ex,(i)=>{if(!ok)return;const g=grid[i];if(blocked(g))ok=false});if(!ok)return false;
    fillPoly(q,(i)=>{if(!ok)return;if(!isOpen(grid[i]))ok=false});if(!ok)return false;
    for(const p of q.concat([c]))if(terrainAt(p[0],p[1])>0.3||waterMask[Math.floor(p[1])*MAP+Math.floor(p[0])])return false;return true}
  const RB_=[];   // region buildings
  const rquad=(cx,cy,a,L,D)=>{const c=Math.cos(a),s2=Math.sin(a),P=(u,v)=>[cx+c*u-s2*v,cy+s2*u+c*v];return[P(-L/2,-D/2),P(L/2,-D/2),P(L/2,D/2),P(-L/2,D/2)]};
  function house(cx,cy,ang,L,D,kind,o){o=o||{};const c=Math.cos(ang),s2=Math.sin(ang);const P=(u,v)=>[cx+c*u-s2*v,cy+s2*u+c*v];
    const q=[P(-L/2,-D/2),P(L/2,-D/2),P(L/2,D/2),P(-L/2,D/2)];if(!fits(q,o.m===undefined?1.6:o.m))return null;
    fillPoly(q,(i)=>{grid[i]=TY.BUILD});
    const floors=o.floors||(kind==='hotel'?RI2(3,4):kind==='dorf'?3:2),h=floors*2.85+0.4;
    const wood=o.wood!==undefined?o.wood:kind==='chalet'?rngReg()<0.6:kind==='farm'||kind==='stadl'||kind==='boathouse'?true:kind==='hotel'?rngReg()<0.35:rngReg()<0.2;
    const wall=kind==='stadl'||kind==='boathouse'?'#7a5236':(kind==='dorf'&&rngReg()<0.45?PASTEL:PLASTER)[Math.floor(rngReg()*(kind==='dorf'?6:8))];
    const fr=o.front||{x:cx,y:cy,nx:0,ny:-1};
    const b={pts:q,h:kind==='stadl'||kind==='boathouse'?(kind==='stadl'?5.5:3.4):h,wall,roof:ROOFS[Math.floor(rngReg()*ROOFS.length)],pitched:true,cx,cy,front:fr,seed:rngReg(),style:4,street:false,reg:true,
      alp:{kind,floors,wood,bal:kind!=='stadl'&&kind!=='boathouse'&&(kind==='hotel'||rngReg()<0.85),over:kind==='hotel'?1.3:1.1,pitch:kind==='stadl'?0.32:0.27,paint:kind==='dorf'&&rngReg()<0.3,shutters:rngReg()<0.7,barn:kind==='farm'?0.45:0,ridgeLong:o.ridgeLong!==undefined?o.ridgeLong:true}};
    buildings.push(b);RB_.push(b);return b}
  function RI2(a,b){return Math.floor(a+(b-a+1)*rngReg())}
  // along every street in the valley, on both sides
  const lakeSide=(x,y,nx,ny)=>{for(let d=8;d<=70;d+=6)if(waterMask[Math.floor(y+ny*d)*MAP+Math.floor(x+nx*d)])return d;return 0};
  for(const e of edges){const r=roads[e.road];if(!r.reg||e.mw||r.rest)continue;
    for(const side of[1,-1]){let s=e.clearA+5;const sEnd=e.len-e.clearB-5;
      while(s<sEnd){const p=pointAt(e.pts,e.cum,s);const nx=-p.ty*side,ny=p.tx*side;const tw=townAt(p.x,p.y);const edge=e.w/2+e.walk;
        if(!tw){   // out of town: now and then a farm with its barn
          if(rngReg()<0.16&&e.len>60){const L=RR(26,34),D=RR(12,14.5),off=edge+RR(10,22)+D/2;const a=Math.atan2(p.ty,p.tx)+RR(-0.08,0.08);
            const b=house(p.x+nx*off,p.y+ny*off,a,L,D,'farm',{floors:2,front:{x:p.x+nx*edge,y:p.y+ny*edge,nx:-nx,ny:-ny}});
            if(b){const sx=p.x+nx*(off+D/2+12)+p.tx*RR(-8,8),sy=p.y+ny*(off+D/2+12)+p.ty*RR(-8,8);house(sx,sy,a+RR(-0.2,0.2),RR(9,13),RR(6,8),'stadl');s+=L+30;continue}}
          s+=45;continue}
        const lake=lakeSide(p.x,p.y,nx,ny);
        let kind,L,D,set,gap,gableToStreet;
        if(lake&&lake<90){kind=rngReg()<(tw.core?0.45:0.3)?'hotel':'chalet';}else kind=tw.core?'dorf':'chalet';
        if(kind==='hotel'){L=RR(24,38);D=RR(13,16);set=RR(4,8);gap=RR(6,12);gableToStreet=false}
        else if(kind==='dorf'){L=RR(14,19);D=RR(11,13.5);set=RR(2.2,4);gap=RR(3,7);gableToStreet=rngReg()<0.6}
        else{L=RR(11,15);D=RR(9,11.5);set=RR(5,9);gap=RR(9,20);gableToStreet=rngReg()<0.55}
        const along=gableToStreet?D:L,deep=gableToStreet?L:D;if(s+along>sEnd)break;
        const q=pointAt(e.pts,e.cum,s+along/2);const a=Math.atan2(q.ty,q.tx)+(gableToStreet?Math.PI/2:0)+RR(-0.04,0.04);
        const off=edge+set+deep/2;const b=house(q.x+nx*off,q.y+ny*off,a,L,D,kind,{front:{x:q.x+nx*edge,y:q.y+ny*edge,nx:-nx,ny:-ny}});
        if(b){b.town=tw.T.name;b.core=tw.core;
          // a second row behind, where the plot is deep enough (not towards the lake)
          if(!lake&&kind!=='hotel'&&rngReg()<0.55){const L2=RR(10,14),D2=RR(9,11),off2=off+deep/2+RR(7,13)+D2/2;const b2=house(q.x+nx*off2,q.y+ny*off2,a+RR(-0.12,0.12)+(rngReg()<0.5?Math.PI/2:0),L2,D2,'chalet');if(b2){b2.town=tw.T.name}}
          s+=along+gap}else s+=3}}}
  // villas and hotels on the lake between the shore road and the water, facing the lake; boathouses at the water's edge
  {const LC=cumLen(LAKE),LL=LC[LC.length-1];for(let s=0;s<LL;s+=RR(9,16)){const p=pointAt(LAKE,LC,s);const nx=p.ty,ny=-p.tx;   // outward (the lake polygon runs clockwise)
      const tw=townAt(p.x,p.y);
      if(rngReg()<(tw?0.32:0.14)){const a=Math.atan2(ny,nx);const L=RR(9,11),D=RR(5.5,6.5);const cx=p.x-nx*2.8,cy=p.y-ny*2.8;const q=rquad(cx,cy,a,L,D);
        let ok=true;fillPoly(q,(i)=>{const g=grid[i];if(g===TY.BUILD||g===TY.ROAD||g===TY.WALK&&!waterMask[i]||g===TY.TRACK||g===TY.SOLID||g===TY.PLAZA)ok=false});
        for(const P of RG.piers)if(hypot(P.x-cx,P.y-cy)<18)ok=false;for(const B of RG.boathouses)if(hypot(B.x-cx,B.y-cy)<14)ok=false;
        if(ok){fillPoly(q,(i)=>{grid[i]=TY.BUILD});const b={pts:q,h:3.6,wall:'#7a5236',roof:ROOFS[Math.floor(rngReg()*3)],pitched:true,cx,cy,front:{x:cx,y:cy,nx:-nx,ny:-ny},seed:rngReg(),style:4,street:false,reg:true,
            alp:{kind:'boathouse',floors:1,wood:true,bal:false,over:0.5,pitch:0.36,ridgeLong:true}};buildings.push(b);RB_.push(b);RG.boathouses.push({x:cx,y:cy,a})}}
      if(tw&&rngReg()<0.5){const a=Math.atan2(ny,nx);for(const dd of[24,32]){const cx=p.x+nx*dd,cy=p.y+ny*dd;const b=house(cx,cy,a+Math.PI/2+RR(-0.06,0.06),RR(13,18),RR(10,13),rngReg()<0.25?'hotel':'chalet',{front:{x:p.x,y:p.y,nx:-nx,ny:-ny},m:2});if(b){b.town=tw.T.name;b.lake=true;break}}}}}
  RG.buildings=RB_;
  // ---- woods: mixed forest on the lower slopes (spruce and beech), copses on the valley floor, fruit trees round the farms, trees in the gardens ----
  const forestN=(x,y)=>vnoise(x/140+31,y/140+17)*0.65+vnoise(x/45,y/45)*0.35;RG.forestAt=forestN;
  const treeOK=(x,y)=>{const g=at(x,y);return g===TY.GRASS||g===TY.BANK||g===TY.PARK};
  const near=(x,y,r,pred)=>{for(let dy=-r;dy<=r;dy+=2)for(let dx=-r;dx<=r;dx+=2)if(pred(at(x+dx,y+dy)))return true;return false};
  const regTree=(x,y,s,forest,conif)=>{props.push({k:'tree',x,y,z:terrainAt(x,y),r:0.45,s,hue:rngReg(),forest,conif,reg:true})};
  for(let y=RY0+3;y<MAPH-3;y+=4)for(let x=3;x<MAP-3;x+=4){const jx=x+RR(-1.6,1.6),jy=y+RR(-1.6,1.6);if(!treeOK(jx,jy))continue;
    const t=terrainAt(jx,jy),fn=forestN(jx,jy),tw=townAt(jx,jy);
    if(t>0.5){   // slopes: forest up to about 150 m (the alpine meadows and rock above), thinner where the noise says clearing
      const top=smooth((t-110)/50);const dens=(fn>0.44?0.3:0.03)*(1-top)*(t>40?0.65:1);if(rngReg()<dens&&!near(jx,jy,2,g=>g===TY.ROAD)&&!near(jx,jy,6,g=>g===TY.TRACK))regTree(jx,jy,RR(1.0,1.55),true,rngReg()<0.78);continue}
    if(tw){if(rngReg()<0.03&&!near(jx,jy,3,g=>g===TY.ROAD||g===TY.BUILD||g===TY.TRACK||g===TY.PLAZA))regTree(jx,jy,RR(0.8,1.2),false,rngReg()<0.25);continue}
    if(fn>0.6&&rngReg()<0.3&&!near(jx,jy,4,g=>g===TY.ROAD||g===TY.BUILD||g===TY.WATER||g===TY.PLAZA)&&!near(jx,jy,6,g=>g===TY.TRACK))regTree(jx,jy,RR(1.0,1.45),true,rngReg()<0.6);
    else if(rngReg()<0.004&&!near(jx,jy,4,g=>g===TY.ROAD||g===TY.TRACK||g===TY.PLAZA))regTree(jx,jy,RR(0.9,1.3),false,false)}
  // ---- hunting hides at the edges of the woods ----
  for(let i=0;i<4000&&RG.hides.length<14;i++){const x=RR(80,1920),y=RR(2080,3880);if(!treeOK(x,y)||terrainAt(x,y)>2||townAt(x,y))continue;
    let wood=0;for(let k=0;k<12;k++){const a=k/12*6.28;if(forestN(x+Math.cos(a)*14,y+Math.sin(a)*14)>0.6||terrainAt(x+Math.cos(a)*14,y+Math.sin(a)*14)>1)wood++}
    if(wood<3||wood>8)continue;if(RG.hides.some(h=>hypot(h.x-x,h.y-y)<160))continue;if(near(x,y,6,g=>g===TY.ROAD||g===TY.TRACK||g===TY.BUILD))continue;
    fillCircle(x,y,1.3,(i)=>{grid[i]=TY.SOLID});RG.hides.push({x,y,a:RR(0,6.28)})}
  // ---- benches along the shore in the towns, street lamps in the villages ----
  {const LC=cumLen(LAKE),LL=LC[LC.length-1];for(let s=0;s<LL;s+=RR(18,30)){const p=pointAt(LAKE,LC,s);const nx=p.ty,ny=-p.tx;if(!townAt(p.x,p.y))continue;const x=p.x+nx*5,y=p.y+ny*5;
      if(at(x,y)===TY.BANK||at(x,y)===TY.GRASS){let ok=true;for(const q of props)if(q.reg&&Math.abs(q.x-x)<3&&Math.abs(q.y-y)<3){ok=false;break}if(ok)props.push({k:'bench',x,y,a:Math.atan2(ny,nx)+Math.PI/2,r:0.9,deco:true,reg:true})}}}
  const RL=[];for(const e of edges){const r=roads[e.road];if(!r.reg||e.mw||r.rest)continue;for(const side of[1,-1])for(let s=e.clearA+4;s<e.len-e.clearB-4;s+=34){const p=pointAt(e.pts,e.cum,s);if(!townAt(p.x,p.y))continue;const nx=-p.ty*side,ny=p.tx*side,o=e.w/2+0.7,x=p.x+nx*o,y=p.y+ny*o;if(at(x,y)!==TY.WALK||RL.some(q=>Math.abs(q[0]-x)<6&&Math.abs(q[1]-y)<6))continue;RL.push([x,y]);props.push({k:'lamp',x,y,nx:-nx,ny:-ny,r:0.25,reg:true})}}
  // ---- town signs at the entrances, the sign at the end of the Autobahn ----
  {const sgn=(x,y,a,text,kind)=>RG.signs.push({x,y,a,text,kind});sgn(1272,2196,Math.PI/2,'Ende der Autobahn','mw');sgn(1240,2262,0.9,'Tegernsee 8 km','dir');sgn(1286,1118,Math.PI/2,'A8 Tegernsee · Salzburg','dir');
   for(const[T,x,y,a]of[['Gmund a. Tegernsee',1062,2420,-2.3],['Tegernsee',1172,2752,1.1],['Bad Wiessee',800,2800,1.9],['Rottach-Egern',1238,3340,1.6],['Kreuth',1520,3735,0.9]])sgn(x,y,a,T,'town')}
  // ---- tie it into the map: places, shops (boats, hunting & fishing, fish and game buyers), the free starter spot in the south ----
  for(const[name,x,y]of[['Gmund',1030,2520],['Tegernsee',1290,2950],['Bad Wiessee',735,3020],['Rottach-Egern',1262,3500],['Kreuth',1560,3790],['Schloss Tegernsee',1236,2945],['Wallberg',1090,3800],['Flugplatz Gmund',1400,2286],['Holzkirchen (A8)',1262,2150],['Spielbank Bad Wiessee',772,3062]])
    places.push(Object.assign({name},nearestCell(x,y,t=>t===TY.WALK||t===TY.PLAZA||t===TY.ROAD||t===TY.FIELD,40)));
  const regShop=(k,name,x,y)=>{let b=null,bd=1e9;for(const bb of RB_){if(bb.alp.kind==='stadl'||bb.alp.kind==='boathouse'||bb.alp.kind==='farm'||bb.shop||bb.lake)continue;if(nearestCell(bb.front.x+bb.front.nx*1.2,bb.front.y+bb.front.ny*1.2,t=>t===TY.WALK||t===TY.PLAZA,7).x===bb.front.x+bb.front.nx*1.2)continue;const d=hypot(bb.front.x-x,bb.front.y-y);if(d<bd){bd=d;b=bb}}
    let door;if(b&&bd<45){door={x:b.front.x+b.front.nx*1.2,y:b.front.y+b.front.ny*1.2};b.shop=k;b.shopName=name}else door={x,y};const c=nearestCell(door.x,door.y,t=>t===TY.WALK||t===TY.PLAZA,14);shops.push({k,name,x:c.x,y:c.y,b,reg:true})};
  regShop('boot','Bootsverleih Tegernsee',1250,2985);regShop('boot','Bootsverleih Rottach',1225,3455);regShop('jagd','Jagd & Fischerei Huber',1290,3005);regShop('fisch','Fischerei Gmund',1000,2545);regShop('wild','Wildbret Kreuth',1545,3770);
  regShop('imbiss','Herzogliches Bräustüberl',1262,2885);
  RG.respawn=nearestCell(1312,2878,t=>t===TY.PLAZA||t===TY.WALK,30);
  return RG})();
// the two rest areas on the A8: fuel station under a canopy with its shop, marked parking, the Rasthaus with a terrace, picnic tables, lamps
const rests=[];
{for(const sd of[-1,1]){const X=a8x(1670)+sd*REST.off,E=X+sd*5.5,Q=(x0,y0,x1,y1)=>rect(Math.min(x0,x1),y0,Math.max(x0,x1),y1);
   const R0={side:sd<0?'West':'Ost',sd,X,canopy:Q(E+sd*2,1620,E+sd*22,1640),shop:Q(E+sd*25,1620,E+sd*38,1642),haus:Q(E+sd*6,1700,E+sd*28,1718),lot:Q(E+sd*0.5,1648,E+sd*24,1694),pumps:[]};
   const bb=q=>[q[0][0],q[0][1],q[2][0],q[2][1]];
   for(const q of[R0.canopy,R0.shop,R0.haus,R0.lot]){const[x0,y0,x1,y1]=bb(q);for(let i=props.length-1;i>=0;i--){const p=props[i];if(p.x>x0-4&&p.x<x1+4&&p.y>y0-4&&p.y<y1+4)props.splice(i,1)}}
   // forecourt and terrace (concrete), the buildings, the lot
   const fc=Q(E,1614,E+sd*24,1646);fillPoly(fc,(i)=>{const g=grid[i];if(g!==TY.ROAD&&g!==TY.WALK)grid[i]=TY.PLAZA});draw.zones.push({t:'apron',pts:fc});
   const tr=Q(E,1696,E+sd*32,1724);fillPoly(tr,(i)=>{const g=grid[i];if(g!==TY.ROAD&&g!==TY.WALK)grid[i]=TY.PLAZA});draw.zones.push({t:'plaza',pts:tr});
   for(const q of[R0.shop,R0.haus])fillPoly(q,(i)=>{grid[i]=TY.BUILD});
   {const cx=(bb(R0.canopy)[0]+bb(R0.canopy)[2])/2;for(const y of[1625,1635])for(const dx of[-5,5]){R0.pumps.push([cx+dx,y]);fillCircle(cx+dx,y,0.7,(i)=>{grid[i]=TY.SOLID})}}
   // parking: a lot facing the service road, slots along the far side
   {const[x0,y0,x1,y1]=bb(R0.lot);fillPoly(R0.lot,(i)=>{const g=grid[i];if(g!==TY.ROAD&&g!==TY.WALK)grid[i]=TY.LOT});
    const fx=sd<0?x1:x0,P0=[fx,y0],P1=[fx,y1],d=x1-x0,nx=-sd*0,ny=0;void nx;void ny;const lot={pts:sd<0?[P0,P1,[x0,y1],[x0,y0]]:[P0,P1,[x1,y1],[x1,y0]],slots:[],front:{x:fx,y:(y0+y1)/2},nx:sd,ny:0,tx:0,ty:1,cx:(x0+x1)/2,cy:(y0+y1)/2,w:y1-y0,d,rest:true};
    for(let k=1.6;k<lot.w-1.6;k+=2.9)lot.slots.push({x:fx+sd*(d-3.2),y:y0+k,a:Math.atan2(0,-sd)});lots.push(lot)}
   for(let y=1650;y<1700;y+=9)props.push({k:'tree',x:E+sd*26.5,y,z:0,r:0.45,s:1.15,hue:0.4+(y%7)/20,reg:true});
   for(const[dx,dy]of[[10,1702],[16,1702],[22,1702],[10,1708],[16,1708]])props.push({k:'biertisch',x:E+sd*dx,y:dy+12,a:0,r:1.1,deco:true,reg:true});
   for(let y=1618;y<1720;y+=24)props.push({k:'lamp',x:X+sd*4.3,y,nx:-sd,ny:0,r:0.25,reg:true});
   const door=nearestCell(E+sd*17,1721,t=>t===TY.PLAZA,8);shops.push({k:'imbiss',name:'Rasthaus Holzkirchen '+R0.side,x:door.x,y:door.y,reg:true});
   rests.push(R0);L({k:'rast',name:'Rastanlage Holzkirchen '+R0.side,x:X+sd*20,y:1670,R:R0})}
 places.push(Object.assign({name:'Rastanlage Holzkirchen'},nearestCell(1271,1670,t=>t===TY.ROAD||t===TY.PLAZA,30)))}
// the ground follows the mountains down here (the Monopteros hill in the city as before)
const LMH='k:hj.1.2,hn.2.2,hs.1.2;l:hj.1.2,hn.2.2,hs.1.2;m:hj.1.2,hn.2.2,hs.1.2;n:hj.1.2,hn.2.2,hs.1.2;o:hj.1.2,hn.2.2,hs.1.2;p:hj.1.2,hn.2.2,hs.1.2;q:hj.1.2,hn.2.2,hs.1.2;r:hj.1.2,hn.2.2,hs.1.2;s:hj.1.2,hn.2.2,hs.1.2;t:hj.1.2,hn.2.2,hs.1.2;u:ex.6.x,f3.1.w,hj.1.2,hn.2.2,hs.1.2;v:er.1.x,es.1.z,et.1.10,eu.3.11,ex.6.12,f3.3.11,f6.1.10,f7.1.z,f8.1.x,hj.1.2,hn.2.2,hs.1.2;w:eo.1.x,ep.1.10,eq.1.11,er.1.12,es.2.13,eu.1.14,ev.a.15,f5.1.14,f6.2.13,f8.1.12,f9.1.11,fa.1.10,fb.1.x,hj.1.2,hn.2.2,hs.1.2;x:em.1.z,en.1.11,eo.1.12,ep.1.13,eq.1.14,er.1.15,es.3.16,ev.a.17,f5.3.16,f8.1.15,f9.1.14,fa.1.13,fb.1.12,fc.1.11,fd.1.z,fe.1.w,hj.1.2,hn.2.2,hs.1.2;y:ek.1.z,el.1.11,em.1.12,en.1.14,eo.1.15,ep.2.16,er.1.17,es.3.18,ev.a.19,f5.3.18,f8.1.17,f9.2.16,fb.1.15,fc.1.14,fd.1.12,fe.1.11,ff.1.z,fg.1.w,hj.1.2,hn.2.2,hs.1.2;z:ei.1.y,ej.1.11,ek.1.12,el.1.14,em.1.15,en.1.16,eo.1.17,ep.2.18,er.4.19,ev.a.1a,f5.4.19,f9.2.18,fb.1.17,fc.1.16,fd.1.15,fe.1.14,ff.1.12,fg.1.11,fh.1.y,hj.1.2,hn.2.2,hs.1.2;10:eh.1.z,ei.1.12,ej.1.13,ek.1.15,el.1.16,em.1.17,en.1.18,eo.3.19,er.4.1a,ev.a.1b,f5.4.1a,f9.3.19,fc.1.18,fd.1.17,fe.1.16,ff.1.15,fg.1.13,fh.1.12,fi.1.z,fj.1.w,hj.1.2,hn.2.2,hs.1.2;11:eg.1.10,eh.1.12,ei.1.14,ej.1.16,ek.1.17,el.1.18,em.2.19,eo.3.1a,er.i.1b,f9.3.1a,fc.2.19,fe.1.18,ff.1.17,fg.1.16,fh.1.14,fi.1.12,fj.1.10,fk.1.x,hj.1.2,hn.2.2,hs.1.2;12:ee.1.x,ef.1.11,eg.1.13,eh.1.15,ei.1.16,ej.1.17,ek.1.18,el.1.19,em.3.1a,ep.m.1b,fb.3.1a,fe.1.19,ff.1.18,fg.1.17,fh.1.16,fi.1.15,fj.1.13,fk.1.11,fl.1.x,hj.1.2,hn.2.2,hs.1.2;13:ed.1.y,ee.1.11,ef.1.13,eg.1.15,eh.1.17,ei.1.18,ej.2.19,el.2.1a,en.q.1b,fd.2.1a,ff.2.19,fh.1.18,fi.1.17,fj.1.15,fk.1.13,fl.1.11,fm.1.y,hj.1.2,hn.2.2,hs.1.2;14:ec.1.x,ed.1.11,ee.1.13,ef.1.15,eg.1.17,eh.1.18,ei.2.19,ek.1.1a,el.u.1b,ff.1.1a,fg.2.19,fi.1.18,fj.1.17,fk.1.15,fl.1.13,fm.1.11,fn.1.x,hj.1.2,hn.2.2,hs.1.2;15:ec.1.11,ed.1.13,ee.1.15,ef.1.17,eg.1.18,eh.1.19,ei.2.1a,ek.w.1b,fg.2.1a,fi.1.19,fj.1.18,fk.1.17,fl.1.15,fm.1.13,fn.1.11,fo.1.w,hj.1.2,hn.2.2,hs.1.2;16:eb.1.10,ec.1.13,ed.1.15,ee.1.16,ef.1.18,eg.1.19,eh.2.1a,ej.c.1b,ev.1.b,ew.1.a,ex.6.9,f3.1.a,f4.1.b,f5.c.1b,fh.2.1a,fj.1.19,fk.1.18,fl.1.16,fm.1.15,fn.1.13,fo.1.10,fp.1.v,hj.1.2,hn.2.2,hs.1.2;17:ea.1.y,eb.1.12,ec.1.14,ed.1.16,ee.1.18,ef.1.19,eg.2.1a,ei.a.1b,es.1.b,et.1.a,eu.1.9,ev.1.8,ew.2.7,ey.4.6,f2.2.7,f4.1.8,f5.1.9,f6.1.a,f7.1.b,f8.a.1b,fi.2.1a,fk.1.19,fl.1.18,fm.1.16,fn.1.14,fo.1.12,fp.1.y,hj.1.2,hn.2.2,hs.1.2;18:e9.1.w,ea.1.11,eb.1.13,ec.1.16,ed.1.17,ee.2.19,eg.1.1a,eh.a.1b,er.1.a,es.1.8,et.1.7,eu.1.6,ev.1.5,ew.2.4,ey.4.3,f2.2.4,f4.1.5,f5.1.6,f6.1.7,f7.1.8,f8.1.a,f9.a.1b,fj.1.1a,fk.2.19,fm.1.17,fn.1.16,fo.1.13,fp.1.11,fq.1.w,hj.1.2,hn.2.2,hs.1.2;19:e9.1.z,ea.1.12,eb.1.15,ec.1.17,ed.1.18,ee.1.19,ef.1.1a,eg.9.1b,ep.1.a,eq.1.9,er.1.7,es.1.6,et.1.5,eu.1.3,ev.a.2,f5.1.3,f6.1.5,f7.1.6,f8.1.7,f9.1.9,fa.1.a,fb.9.1b,fk.1.1a,fl.1.19,fm.1.18,fn.1.17,fo.1.15,fp.1.12,fq.1.z,hj.1.2,hn.2.2,hs.1.2;1a:e9.1.11,ea.1.14,eb.1.16,ec.1.18,ed.1.19,ee.2.1a,eg.8.1b,eo.1.a,ep.1.8,eq.1.6,er.1.5,es.1.3,et.e.2,f7.1.3,f8.1.5,f9.1.6,fa.1.8,fb.1.a,fc.8.1b,fk.2.1a,fm.1.19,fn.1.18,fo.1.16,fp.1.14,fq.1.11,fr.1.w,hj.1.2,hs.1.2;1b:e8.1.z,e9.1.12,ea.1.15,eb.1.17,ec.1.18,ed.1.19,ee.1.1a,ef.8.1b,en.1.a,eo.1.8,ep.1.6,eq.1.4,er.1.3,es.g.2,f8.1.3,f9.1.4,fa.1.6,fb.1.8,fc.1.a,fd.8.1b,fl.1.1a,fm.1.19,fn.1.18,fo.1.17,fp.1.15,fq.1.12,fr.1.z,hj.1.2,hs.1.2;1c:e8.1.10,e9.1.13,ea.1.16,eb.1.17,ec.1.19,ed.2.1a,ef.7.1b,em.1.a,en.1.8,eo.1.6,ep.1.4,eq.k.2,fa.1.4,fb.1.6,fc.1.8,fd.1.a,fe.7.1b,fl.2.1a,fn.1.19,fo.1.17,fp.1.16,fq.1.13,fr.1.10,fs.1.v,hj.1.2,hs.1.2;1d:e7.1.x,e8.1.11,e9.1.14,ea.1.16,eb.1.18,ec.1.19,ed.1.1a,ee.8.1b,em.1.9,en.1.7,eo.1.4,ep.m.2,fb.1.4,fc.1.7,fd.1.9,fe.8.1b,fm.1.1a,fn.1.19,fo.1.18,fp.1.16,fq.1.14,fr.1.11,fs.1.x;1e:e7.1.z,e8.1.12,e9.1.15,ea.1.17,eb.2.19,ed.1.1a,ee.7.1b,el.1.a,em.1.7,en.1.5,eo.1.3,ep.m.2,fb.1.3,fc.1.5,fd.1.7,fe.1.a,ff.7.1b,fm.1.1a,fn.2.19,fp.1.17,fq.1.15,fr.1.12,fs.1.z;1f:e7.1.10,e8.1.13,e9.1.16,ea.1.17,eb.1.19,ec.2.1a,ee.7.1b,el.1.8,em.1.6,en.1.4,eo.o.2,fc.1.4,fd.1.6,fe.1.8,ff.7.1b,fm.2.1a,fo.1.19,fp.1.17,fq.1.16,fr.1.13,fs.1.10,ft.1.u;1g:e7.1.10,e8.1.13,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.a,el.1.8,em.1.5,en.1.3,eo.o.2,fc.1.3,fd.1.5,fe.1.8,ff.1.a,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.13,fs.1.10,ft.1.v;1h:e6.1.w,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.7,em.1.4,en.q.2,fd.1.4,fe.1.7,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.w;1i:e6.1.w,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.6,em.1.4,en.q.2,fd.1.4,fe.1.6,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.w;1j:e6.1.x,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.6,em.1.4,en.q.2,fd.1.4,fe.1.6,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.x;1k:e6.1.x,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.6,em.1.4,en.q.2,fd.1.4,fe.1.6,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.x;1l:e6.1.w,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.6,em.1.4,en.q.2,fd.1.4,fe.1.6,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.w;1m:e6.1.w,e7.1.11,e8.1.14,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.9,el.1.7,em.1.4,en.q.2,fd.1.4,fe.1.7,ff.1.9,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.14,fs.1.11,ft.1.w,hs.1.2;1n:e7.1.10,e8.1.13,e9.1.16,ea.1.18,eb.1.19,ec.1.1a,ed.7.1b,ek.1.a,el.1.8,em.1.5,en.1.3,eo.o.2,fc.1.3,fd.1.5,fe.1.8,ff.1.a,fg.7.1b,fn.1.1a,fo.1.19,fp.1.18,fq.1.16,fr.1.13,fs.1.10,ft.1.v,hs.1.2;1o:e7.1.10,e8.1.13,e9.1.16,ea.1.17,eb.1.19,ec.2.1a,ee.7.1b,el.1.8,em.1.6,en.1.4,eo.o.2,fc.1.4,fd.1.6,fe.1.8,ff.7.1b,fm.2.1a,fo.1.19,fp.1.17,fq.1.16,fr.1.13,fs.1.10,ft.1.u,hn.2.2,hs.1.2;1p:e7.1.z,e8.1.12,e9.1.15,ea.1.17,eb.2.19,ed.1.1a,ee.7.1b,el.1.a,em.1.7,en.1.5,eo.1.3,ep.m.2,fb.1.3,fc.1.5,fd.1.7,fe.1.a,ff.7.1b,fm.1.1a,fn.2.19,fp.1.17,fq.1.15,fr.1.12,fs.1.z,ft.1.q,hn.2.2,hs.1.2;1q:e7.1.x,e8.1.11,e9.1.14,ea.1.16,eb.1.18,ec.1.19,ed.1.1a,ee.8.1b,em.1.9,en.1.7,eo.1.4,ep.m.2,fb.1.4,fc.1.7,fd.1.9,fe.8.1b,fm.1.1a,fn.1.19,fo.1.18,fp.1.16,fq.1.14,fr.1.11,fs.1.x,hn.2.2,hs.1.2;1r:e8.1.10,e9.1.13,ea.1.16,eb.1.17,ec.1.19,ed.2.1a,ef.7.1b,em.1.a,en.1.8,eo.1.6,ep.1.4,eq.k.2,fa.1.4,fb.1.6,fc.1.8,fd.1.a,fe.7.1b,fl.2.1a,fn.1.19,fo.1.17,fp.1.16,fq.1.13,fr.1.10,fs.1.v,hn.2.2,hs.1.2;1s:e8.1.z,e9.1.12,ea.1.15,eb.1.17,ec.1.18,ed.1.19,ee.1.1a,ef.8.1b,en.1.a,eo.1.8,ep.1.6,eq.1.4,er.1.3,es.g.2,f8.1.3,f9.1.4,fa.1.6,fb.1.8,fc.1.a,fd.8.1b,fl.1.1a,fm.1.19,fn.1.18,fo.1.17,fp.1.15,fq.1.12,fr.1.z,fs.1.r,hn.2.2,hs.1.2;1t:e8.1.w,e9.1.11,ea.1.14,eb.1.16,ec.1.18,ed.1.19,ee.2.1a,eg.8.1b,eo.1.a,ep.1.8,eq.1.6,er.1.5,es.1.3,et.e.2,f7.1.3,f8.1.5,f9.1.6,fa.1.8,fb.1.a,fc.8.1b,fk.2.1a,fm.1.19,fn.1.18,fo.1.16,fp.1.14,fq.1.11,fr.1.w,hn.2.2,hs.1.2;1u:e9.1.z,ea.1.12,eb.1.15,ec.1.17,ed.1.18,ee.1.19,ef.1.1a,eg.9.1b,ep.1.a,eq.1.9,er.1.7,es.1.6,et.1.5,eu.1.3,ev.a.2,f5.1.3,f6.1.5,f7.1.6,f8.1.7,f9.1.9,fa.1.a,fb.9.1b,fk.1.1a,fl.1.19,fm.1.18,fn.1.17,fo.1.15,fp.1.12,fq.1.z,fr.1.t,hn.2.2,hs.1.2;1v:e9.1.w,ea.1.11,eb.1.13,ec.1.16,ed.1.17,ee.2.19,eg.1.1a,eh.a.1b,er.1.a,es.1.8,et.1.7,eu.1.6,ev.1.5,ew.2.4,ey.4.3,f2.2.4,f4.1.5,f5.1.6,f6.1.7,f7.1.8,f8.1.a,f9.a.1b,fj.1.1a,fk.2.19,fm.1.17,fn.1.16,fo.1.13,fp.1.11,fq.1.w,hn.2.2,hs.1.2;1w:ea.1.y,eb.1.12,ec.1.14,ed.1.16,ee.1.18,ef.1.19,eg.2.1a,ei.a.1b,es.1.b,et.1.a,eu.1.9,ev.1.8,ew.2.7,ey.4.6,f2.2.7,f4.1.8,f5.1.9,f6.1.a,f7.1.b,f8.a.1b,fi.2.1a,fk.1.19,fl.1.18,fm.1.16,fn.1.14,fo.1.12,fp.1.y,fq.1.r,hn.2.2,hs.1.2;1x:eb.1.10,ec.1.13,ed.1.15,ee.1.16,ef.1.18,eg.1.19,eh.2.1a,ej.c.1b,ev.1.b,ew.1.a,ex.6.9,f3.1.a,f4.1.b,f5.c.1b,fh.2.1a,fj.1.19,fk.1.18,fl.1.16,fm.1.15,fn.1.13,fo.1.10,fp.1.v,hn.2.2,hs.1.2;1y:eb.1.w,ec.1.11,ed.1.13,ee.1.15,ef.1.17,eg.1.18,eh.1.19,ei.2.1a,ek.w.1b,fg.2.1a,fi.1.19,fj.1.18,fk.1.17,fl.1.15,fm.1.13,fn.1.11,fo.1.w,hn.2.2,hs.1.2;1z:ec.1.x,ed.1.11,ee.1.13,ef.1.15,eg.1.17,eh.1.18,ei.2.19,ek.1.1a,el.u.1b,ff.1.1a,fg.2.19,fi.1.18,fj.1.17,fk.1.15,fl.1.13,fm.1.11,fn.1.x,fo.1.o,hn.2.2,hs.1.2;20:ed.1.y,ee.1.11,ef.1.13,eg.1.15,eh.1.17,ei.1.18,ej.2.19,el.2.1a,en.q.1b,fd.2.1a,ff.2.19,fh.1.18,fi.1.17,fj.1.15,fk.1.13,fl.1.11,fm.1.y,fn.1.q,hn.2.2,hs.1.2;21:2j.9.c,ee.1.x,ef.1.11,eg.1.13,eh.1.15,ei.1.16,ej.1.17,ek.1.18,el.1.19,em.3.1a,ep.m.1b,fb.3.1a,fe.1.19,ff.1.18,fg.1.17,fh.1.16,fi.1.15,fj.1.13,fk.1.11,fl.1.x,fm.1.q,hn.2.2,hs.1.2;22:2e.j.c,5n.5.1z,5u.5.1z,ef.1.x,eg.1.10,eh.1.12,ei.1.14,ej.1.16,ek.1.17,el.1.18,em.2.19,eo.3.1a,er.i.1b,f9.3.1a,fc.2.19,fe.1.18,ff.1.17,fg.1.16,fh.1.14,fi.1.12,fj.1.10,fk.1.x,fl.1.p,hn.2.2,hs.1.2;23:2a.q.c,5n.6.1z,5u.5.1z,5z.1.1v,eg.1.w,eh.1.z,ei.1.12,ej.1.13,ek.1.15,el.1.16,em.1.17,en.1.18,eo.3.19,er.4.1a,ev.a.1b,f5.4.1a,f9.3.19,fc.1.18,fd.1.17,fe.1.16,ff.1.15,fg.1.13,fh.1.12,fi.1.z,fj.1.w,hn.2.2,hs.1.2;24:28.u.c,5n.6.1z,5u.6.1z,ei.1.y,ej.1.11,ek.1.12,el.1.14,em.1.15,en.1.16,eo.1.17,ep.2.18,er.4.19,ev.a.1a,f5.4.19,f9.2.18,fb.1.17,fc.1.16,fd.1.15,fe.1.14,ff.1.12,fg.1.11,fh.1.y,fi.1.u,hn.2.2,hs.1.2;25:26.y.c,5n.6.1z,5u.6.1z,ej.1.w,ek.1.z,el.1.11,em.1.12,en.1.14,eo.1.15,ep.2.16,er.1.17,es.3.18,ev.a.19,f5.3.18,f8.1.17,f9.2.16,fb.1.15,fc.1.14,fd.1.12,fe.1.11,ff.1.z,fg.1.w,hn.2.2,hs.1.2;26:24.12.c,5n.5.1z,5u.5.1z,el.1.w,em.1.z,en.1.11,eo.1.12,ep.1.13,eq.1.14,er.1.15,es.3.16,ev.a.17,f5.3.16,f8.1.15,f9.1.14,fa.1.13,fb.1.12,fc.1.11,fd.1.z,fe.1.w,ff.1.q,hn.2.2,hs.1.2;27:23.14.c,5o.3.1z,5v.3.1z,en.1.v,eo.1.x,ep.1.10,eq.1.11,er.1.12,es.2.13,eu.1.14,ev.a.15,f5.1.14,f6.2.13,f8.1.12,f9.1.11,fa.1.10,fb.1.x,fc.1.v,fd.1.o,hn.2.2,hs.1.2;28:22.17.c,eq.1.v,er.1.x,es.1.z,et.1.10,eu.3.11,ex.6.12,f3.3.11,f6.1.10,f7.1.z,f8.1.x,f9.1.v,fa.1.s,hn.2.2,hs.1.2;29:21.i.c,2r.j.c,5n.5.1z,5u.5.1z,et.1.r,eu.2.v,ew.1.w,ex.6.x,f3.1.w,f4.2.v,f6.1.r,hn.2.2,hs.1.2;2a:20.f.c,2w.f.c,5n.6.1z,5u.6.1z,hn.2.2,hs.1.2;2b:1z.d.c,2y.e.c,5n.6.1z,5u.6.1z,hn.2.2,hs.1.2;2c:1y.c.c,30.d.c,5n.6.1z,5u.5.1z,5z.1.1v,hn.2.2,hs.1.2;2d:1x.c.c,32.b.c,5n.5.1z,5u.5.1z,hn.2.2,hs.1.2;2e:1x.b.c,33.b.c,5o.1.1v,5p.2.1z,5v.2.1z,5x.1.1v,67.3.b,hn.2.2,hs.1.2;2f:1w.b.c,34.a.c,65.7.b,hn.2.2,hs.1.2;2g:1w.a.c,35.a.c,64.8.b,hn.2.2,hs.1.2;2h:1v.a.c,35.a.c,64.9.b,hn.2.2,hs.1.2;2i:1v.9.c,36.a.c,63.a.b,hn.2.2,hs.1.2;2j:1v.9.c,37.9.c,63.a.b,hn.2.2,hs.1.2;2k:1u.a.c,37.9.c,63.a.b,hn.2.2,hs.1.2;2l:64.9.b,hn.2.2,hs.1.2;2m:64.8.b,hn.2.2,hs.1.2;2n:66.5.b,hn.2.2,hs.1.2;2o:hn.2.2,hs.1.2;2p:hn.2.2,hs.1.2;2q:1v.9.c,37.9.c,hn.2.2,hs.1.2;2r:1v.9.c,36.a.c,hn.2.2,hs.1.2;2s:1v.a.c,36.9.c,hj.1.2,hn.2.2,hs.1.2;2t:1v.a.c,35.a.c,hj.1.2,hn.2.2,hs.1.2;2u:1w.a.c,34.b.c,hj.1.2,hn.2.2,hs.1.2;2v:1w.b.c,33.b.c,hj.1.2,hn.2.2,hs.1.2;2w:1x.b.c,32.c.c,hj.1.2,hn.2.2,hs.1.2;2x:1y.c.c,31.c.c,hj.1.2,hn.2.2,hs.1.2;2y:1y.5.c,23.1.z,24.1.t,25.1.h,26.5.c,2z.d.c,hj.1.2,hn.2.2,hs.1.2;2z:1z.4.c,23.1.z,24.1.t,25.1.h,26.8.c,2x.e.c,hj.1.2,hn.2.2,hs.1.2;30:20.h.c,2u.g.c,hj.1.2,hn.2.2,hs.1.2;31:21.18.c,hj.1.2,hn.2.2,hs.1.2;32:22.16.c,hj.1.2,hn.2.2,hs.1.2;33:24.13.c,hj.1.2,hn.2.2,hs.1.2;34:25.a.c,2f.1.z,2g.1.t,2h.1.h,2i.n.c,hj.1.2,hn.2.2,hs.1.2;35:27.8.c,2f.1.z,2g.1.t,2h.1.h,2i.l.c,hj.1.2,hn.2.2,hs.1.2;36:29.s.c,hj.1.2,hn.2.2,hs.1.2;37:2c.n.c,hj.1.2,hn.2.2,hs.1.2;38:2g.f.c,hj.1.2,hn.2.2,hs.1.2;39:hj.1.2,hn.2.2,hs.1.2;3a:hj.1.2,hn.2.2,hs.1.2;3b:44.4.3d,hj.1.2,hn.2.2,hs.1.2;3c:43.6.3d,hn.2.2,hs.1.2;3d:42.8.3d,hn.2.2,hs.1.2;3e:42.3.3d,45.2.3x,47.3.3d,hn.2.2,hs.1.2;3f:42.8.3d,hn.2.2,hs.1.2;3g:43.6.3d,hn.2.2,hs.1.2;3h:44.4.3d,hn.2.2,hs.1.2;3i:hn.2.2,hs.1.2;3j:hn.2.2,hs.1.2;3k:hn.2.2,hs.1.2;3l:hn.2.2,hs.1.2;3m:hn.2.2,hs.1.2;3n:hn.2.2,hs.1.2;3o:hn.2.2,hs.1.2;3p:hn.2.2,hs.1.2;3q:hn.2.2,hs.1.2;3r:hn.2.2,hs.1.2;3s:hn.2.2,hs.1.2;3t:hn.2.2,hs.1.2;3u:hn.2.2,hs.1.2;3v:hn.2.2,hs.1.2;3w:hn.2.2,hs.1.2;3x:hn.2.2,hs.1.2;3y:hn.2.2,hs.1.2;3z:hn.2.2,hs.1.2;40:hn.2.2,hs.1.2;41:hn.2.2,hs.1.2;42:hn.2.2,hs.1.2;43:hn.2.2,hs.1.2;44:70.3.m,74.2.m,7b.1.m,7e.2.m,91.1.f,92.3.k,95.1.f,hn.2.2,hs.1.2;45:70.3.m,74.2.m,7b.1.m,7e.2.m,91.1.f,92.1.p,93.1.q,94.1.p,95.1.f,hn.2.2,hs.1.2;46:70.3.m,74.2.m,7b.1.m,7e.2.m,91.1.f,92.1.p,93.1.q,94.1.p,95.1.f,hn.2.2,hs.1.2;47:70.3.m,74.2.m,7b.1.m,7e.2.m,91.1.f,92.3.k,95.1.f,hn.2.2,hs.1.2;48:91.5.a,hn.2.2,hs.1.2;49:hn.2.2,hs.1.2;4a:hn.2.2,hs.1.2;4b:hn.2.2,hs.1.2;4c:hn.2.2,hs.1.2;4d:hn.2.2,hs.1.2;4e:hn.2.2,hs.1.2;4f:hn.2.2,hs.1.2;4g:hs.1.2;4h:hs.1.2;4j:6a.j.n,7n.n.m;4k:6a.2.n,6c.f.o,6r.2.n,7n.2.m,7p.j.n,88.2.m;4l:6a.2.n,6c.f.o,6r.2.n,7n.2.m,7p.j.n,88.2.m;4m:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7n.2.m,7p.1.n,7q.h.o,87.1.n,88.2.m;4n:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7n.2.m,7p.1.n,7q.h.o,87.1.n,88.2.m;4o:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7n.2.m,7p.1.n,7q.h.o,87.1.n,88.2.m;4p:6a.2.n,6c.f.o,6r.2.n,7n.2.m,7p.j.n,88.2.m;4q:6a.j.n,7n.n.m;4r:6a.j.n,7n.n.m,hj.1.2,hs.1.2;4s:6a.c.o,6m.1.n,6n.5.m,7o.4.l,7s.1.m,7t.h.n,hj.1.2,hs.1.2;4t:6a.c.o,6m.1.n,6n.5.0,7o.4.0,7s.1.m,7t.h.n,hj.1.2,hs.1.2;4u:6a.2.o,6c.8.p,6k.2.o,6m.1.n,6n.5.0,7o.4.0,7s.1.m,7t.h.n,hj.1.2,hn.2.2,hs.1.2;4v:6a.2.o,6c.1.p,6d.6.q,6j.5.r,6o.4.0,7o.3.0,7r.5.r,7w.b.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;4w:6a.2.o,6c.1.p,6d.6.q,6j.1.r,6k.4.s,6o.4.0,7o.3.0,7r.4.s,7v.1.r,7w.b.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;4x:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.7.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;4y:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.7.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;4z:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;50:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;51:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,6v.3.2,7h.3.2,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;52:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,6v.1.2,6w.1.3,6x.2.2,7h.1.2,7i.1.3,7j.2.2,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;53:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,6u.2.2,6w.1.3,6x.2.2,7g.2.2,7i.1.3,7j.2.2,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;54:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,6v.4.2,7h.4.2,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;55:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,6w.1.2,7i.1.2,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;56:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.2.p,80.3.q,83.2.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;57:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.7.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;58:6a.2.o,6c.1.p,6d.2.q,6f.2.r,6h.2.q,6j.1.r,6k.1.s,6l.2.t,6n.1.s,6o.2.2,6q.2.0,7o.1.0,7p.2.2,7r.1.s,7s.2.t,7u.1.s,7v.1.r,7w.2.o,7y.7.p,85.2.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;59:6a.2.o,6c.1.p,6d.6.q,6j.1.r,6k.4.s,6o.4.0,7o.3.0,7r.4.s,7v.1.r,7w.b.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;5a:6a.2.o,6c.1.p,6d.6.q,6j.5.r,6o.4.0,7o.3.0,7r.5.r,7w.b.o,87.3.n,hj.1.2,hn.2.2,hs.1.2;5b:6a.2.o,6c.8.p,6k.2.o,6m.1.n,6n.5.0,7o.4.0,7s.1.m,7t.h.n,hj.1.2,hn.2.2,hs.1.2;5c:6a.c.o,6m.1.n,6n.5.0,7o.4.0,7s.1.m,7t.h.n,hj.1.2,hn.2.2,hs.1.2;5d:6a.c.o,6m.1.n,6n.5.m,7o.4.l,7s.1.m,7t.h.n,hj.1.2,hn.2.2,hs.1.2;5e:6a.j.n,7o.1.l,7p.l.m,hj.1.2,hn.2.2,hs.1.2;5f:6a.j.n,7o.1.l,7p.l.m,hj.1.2,hn.2.2,hs.1.2;5g:6a.2.n,6c.f.o,6r.2.n,7o.1.l,7p.1.m,7q.i.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5h:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7o.1.l,7p.1.m,7q.2.n,7s.f.o,87.1.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5i:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7o.1.l,7p.1.m,7q.2.n,7s.f.o,87.1.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5j:6a.2.n,6c.1.o,6d.d.p,6q.1.o,6r.2.n,7p.1.m,7q.2.n,7s.f.o,87.1.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5k:6a.2.n,6c.f.o,6r.2.n,7p.1.m,7q.i.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5l:6a.2.n,6c.f.o,6r.2.n,7p.1.m,7q.i.n,88.2.m,hj.1.2,hn.2.2,hs.1.2;5m:6a.j.n,7p.7.m,83.7.m,hj.1.2,hn.2.2,hs.1.2;5n:6a.j.m,7p.7.l,83.7.l,hj.1.2,hn.2.2,hs.1.2;5o:hj.1.2,hn.2.2,hs.1.2;5p:hj.1.2,hn.2.2,hs.1.2;5q:hj.1.2,hn.2.2,hs.1.2;5r:8v.1.j,8w.2.k,8y.1.j,hj.1.2,hn.2.2,hs.1.2;5s:8u.1.j,8v.1.l,8w.2.m,8y.1.l,8z.1.j,hj.1.2,hn.2.2,hs.1.2;5t:8u.1.k,8v.1.m,8w.2.n,8y.1.m,8z.1.k,hj.1.2,hn.2.2,hs.1.2;5u:8u.1.k,8v.1.m,8w.2.n,8y.1.m,8z.1.k,hj.1.2,hn.2.2,hs.1.2;5v:8u.1.j,8v.1.l,8w.2.m,8y.1.l,8z.1.j,hj.1.2,hn.2.2,hs.1.2;5w:8v.1.j,8w.2.k,8y.1.j,hj.1.2,hn.2.2,hs.1.2;5x:hj.1.2,hn.2.2,hs.1.2;5y:hj.1.2,hn.2.2,hs.1.2;5z:hj.1.2,hn.2.2,hs.1.2;60:hj.1.2,hn.2.2,hs.1.2;61:hj.1.2,hn.2.2,hs.1.2;62:hj.1.2,hn.2.2,hs.1.2;63:hj.1.2,hn.2.2,hs.1.2;64:hj.1.2,hn.2.2,hs.1.2;65:hj.1.2,hn.2.2,hs.1.2;66:hj.1.2,hn.2.2,hs.1.2;67:hj.1.2,hn.2.2,hs.1.2;68:hj.1.2,hn.2.2,hs.1.2;69:hj.1.2,hn.2.2,hs.1.2;6a:hj.1.2,hn.2.2,hs.1.2;6b:hj.1.2,hn.2.2,hs.1.2;6c:hj.1.2,hn.2.2,hs.1.2;6d:hj.1.2,hn.2.2,hs.1.2;6e:hj.1.2,hn.2.2,hs.1.2;6f:hj.1.2,hn.2.2,hs.1.2;6g:hj.1.2,hn.2.2,hs.1.2;6h:hj.1.2,hn.2.2,hs.1.2;6i:hj.1.2,hn.2.2,hs.1.2;6j:hj.1.2,hn.2.2,hs.1.2;6k:hj.1.2,hn.2.2,hs.1.2;6l:hj.1.2,hn.2.2,hs.1.2;6m:hj.1.2,hn.2.2,hs.1.2;6n:hj.1.2,hn.2.2,hs.1.2;6o:hj.1.2,hn.2.2,hs.1.2;6p:hj.1.2,hn.2.2,hs.1.2;6q:hj.1.2,hn.2.2,hs.1.2;6r:hj.1.2,hn.2.2,hs.1.2;6s:hj.1.2,hn.2.2,hs.1.2;6t:hj.1.2,hn.2.2,hs.1.2;6u:hj.1.2,hn.2.2,hs.1.2;6v:hj.1.2,hn.2.2,hs.1.2;6w:hj.1.2,hn.2.2,hs.1.2;6x:hj.1.2,hn.2.2,hs.1.2;6y:hj.1.2,hn.2.2,hs.1.2;6z:hj.1.2,hn.2.2,hs.1.2;70:hj.1.2,hn.2.2,hs.1.2;71:hj.1.2,hn.2.2,hs.1.2;72:hj.1.2,hn.2.2,hs.1.2;73:hj.1.2,hn.2.2,hs.1.2;74:no.1.2;75:c7.3.0,nj.6.a;76:c6.5.5,nj.6.c;77:c6.1.5,c7.1.z,c8.1.11,c9.1.z,ca.1.5,nj.6.d;78:c6.1.5,c7.1.z,c8.1.11,c9.1.z,ca.1.5,nj.6.d;79:c6.5.5,nj.6.c;7a:c7.3.0,ni.8.a;7b:np.1.2;7e:hj.1.2,hn.2.2,hs.1.2;7f:hj.1.2,hn.2.2,hs.1.2;7g:hj.1.2,hn.2.2,hs.1.2;7h:hj.1.2,hn.2.2,hs.1.2;7i:hj.1.2,hn.2.2,hs.1.2;7j:hj.1.2,hn.2.2,hs.1.2;7k:hj.1.2,hn.2.2,hs.1.2;7l:hn.2.2;7m:hn.2.2;7n:hn.2.2;7o:hn.2.2;7p:hn.2.2;7q:hn.2.2;7r:hn.2.2;7s:hn.2.2;7t:hn.2.2;7u:hn.2.2;7v:hn.2.2;7w:hn.2.2;7x:hn.2.2;7y:c6.v.l,hn.2.2;7z:c6.v.l,hn.2.2;80:c6.v.l,hn.2.2;81:c6.v.l,hn.2.2;82:c6.v.l,hn.2.2;83:c6.v.l,hn.2.2;84:c6.v.l,hn.2.2;85:6s.y.l,c6.v.l;86:6s.y.p,c6.v.l;87:6s.y.r,c6.v.l;88:6s.e.t,76.6.1b,7c.e.t,c6.v.l;89:6s.e.v,76.1.1b,77.4.1g,7b.1.1b,7c.e.v,c6.d.l,cj.1.p,ck.1.w,cl.1.x,cm.1.w,cn.1.p,co.d.l;8a:6s.e.w,76.1.1b,77.1.1g,78.2.1p,7a.1.1g,7b.1.1b,7c.e.w,c6.c.l,ci.1.p,cj.1.y,ck.3.10,cn.1.y,co.1.p,cp.c.l;8b:6s.e.u,76.1.1b,77.1.1g,78.2.1p,7a.1.1g,7b.1.1b,7c.e.u,c6.c.l,ci.1.w,cj.1.10,ck.3.11,cn.1.10,co.1.w,cp.c.l;8c:5t.2.1d,5v.1.1l,5w.1.1m,5x.1.1l,5y.2.1d,60.s.p,6s.e.s,76.1.1b,77.4.1g,7b.1.1b,7c.e.s,c6.c.l,ci.1.x,cj.1.10,ck.3.11,cn.1.10,co.1.x,cp.c.l;8d:5t.1.1d,5u.1.1l,5v.1.1n,5w.1.1o,5x.1.1n,5y.1.1l,5z.1.1d,60.s.r,6s.e.q,76.6.1b,7c.e.q,c6.c.l,ci.1.w,cj.1.10,ck.3.11,cn.1.10,co.1.w,cp.c.l;8e:5t.1.1d,5u.1.1m,5v.3.1o,5y.1.1m,5z.1.1d,60.s.t,6s.y.o,c6.c.l,ci.1.p,cj.1.y,ck.3.10,cn.1.y,co.1.p,cp.c.l;8f:5t.1.1d,5u.1.1l,5v.1.1n,5w.1.1o,5x.1.1n,5y.1.1l,5z.1.1d,60.s.v,6s.y.m,c6.d.l,cj.1.p,ck.1.w,cl.1.x,cm.1.w,cn.1.p,co.d.l;8g:2w.1o.j,5t.2.1d,5v.1.1l,5w.1.1m,5x.1.1l,5y.2.1d,60.s.x,6s.y.l,c6.v.l,hj.1.2,hs.1.2;8h:2w.1o.j,5x.v.z,6s.y.l,c6.v.l,hj.1.2,hs.1.2;8i:2w.1o.j,5x.v.z,6s.y.l,c6.v.l,hj.1.2,hs.1.2;8j:2w.1o.j,5t.2.1d,5v.1.1l,5w.1.1m,5x.1.1l,5y.2.1d,60.s.x,c6.n.l,ct.1.m,cu.7.l,hj.1.2,hn.2.2,hs.1.2;8k:2w.1o.j,5t.1.1d,5u.1.1l,5v.1.1n,5w.1.1o,5x.1.1n,5y.1.1l,5z.1.1d,60.s.v,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8l:2w.19.j,45.1.k,46.e.j,5t.1.1d,5u.1.1m,5v.3.1o,5y.1.1m,5z.1.1d,60.s.t,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8m:1n.2.2,2w.1o.j,5t.1.1d,5u.1.1l,5v.1.1n,5w.1.1o,5x.1.1n,5y.1.1l,5z.1.1d,60.s.r,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8n:1n.1.2,1o.1.3,1p.o.2,4c.8.j,5t.2.1d,5v.1.1l,5w.1.1m,5x.1.1l,5y.2.1d,60.s.p,75.2.g,7j.1.4,7k.1.2,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8o:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,75.2.g,7i.1.2,7j.1.4,7k.1.2,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8p:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,7j.1.2,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8q:1o.1.3,1p.o.2,4b.1.2,4c.8.j,c6.v.l,hj.1.2,hn.2.2,hs.1.2;8r:1o.1.3,1p.o.2,4b.1.2,4c.8.j,6q.2.4,6u.2.4,6x.2.4,71.2.4,hj.1.2,hn.2.2,hs.1.2;8s:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hn.2.2,hs.1.2;8t:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hn.2.2,hs.1.2;8u:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,77.1.4,78.1.3,79.1.4,hj.1.2,hn.2.2,hs.1.2;8v:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,76.1.0,77.1.5,78.1.j,79.1.5,7a.1.0,hj.1.2,hn.2.2,hs.1.2;8w:1o.1.3,1p.o.2,4b.1.2,4c.8.j,76.1.0,77.1.5,78.1.j,79.1.5,7a.1.0,hj.1.2,hn.2.2,hs.1.2;8x:1o.1.3,1p.o.2,4b.1.2,4c.8.j,77.1.4,78.1.2,79.1.4,hj.1.2,hn.2.2,hs.1.2;8y:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hn.2.2,hs.1.2;8z:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hs.1.2;90:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hs.1.2;91:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hj.1.2,hs.1.2;92:1o.1.3,1p.o.2,4b.1.2,4c.8.j;93:1o.1.3,1p.o.2,4b.1.2,4c.8.j;94:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j;95:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.5.j,4h.2.k,4j.1.j,6p.2.5,6t.2.5,6w.2.5,70.2.5,7f.2.5,7i.2.5,7m.2.5,7p.2.5;96:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j;97:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j;98:1o.1.3,1p.o.2,4b.1.2,4c.8.j;99:1o.1.3,1p.o.2,4b.1.2,4c.8.j;9a:1n.1.2,1o.1.3,1p.o.2,4b.1.2,4c.8.j,hs.1.2;9b:1p.4.2,20.d.2,2w.1g.2,4c.8.j,hs.1.2;9c:hn.2.2,hs.1.2;9d:hn.2.2,hs.1.2;9e:hn.2.2,hs.1.2;9f:7z.4.6,8d.3.6,hn.2.2,hs.1.2;9g:7z.4.5,86.4.6,8d.3.5,8j.3.6,hn.2.2,hs.1.2;9h:86.4.4,8j.3.4,hn.2.2,hs.1.2;9i:hn.2.2,hs.1.2;9j:hn.2.2,hs.1.2;9k:hn.2.2,hs.1.2;9l:hn.2.2,hs.1.2;9m:hn.2.2,hs.1.2;9n:8b.1.t,hn.2.2,hs.1.2;9o:hn.2.2,hs.1.2;9p:hn.2.2,hs.1.2;9q:hn.2.2,hs.1.2;9r:80.4.5,8d.4.5,hn.2.2,hs.1.2;9s:80.4.4,86.4.6,8d.4.4,hn.2.2,hs.1.2;9t:86.4.4,hn.2.2,hs.1.2;9u:hn.2.2,hs.1.2;9v:hn.2.2,hs.1.2;9w:hn.2.2,hs.1.2;9x:hn.2.2,hs.1.2;9y:hn.2.2,hs.1.2;9z:hn.2.2,hs.1.2;a0:hn.2.2,hs.1.2;a1:hn.2.2,hs.1.2;a2:hn.2.2,hs.1.2;a3:hn.2.2,hs.1.2;a4:hn.2.2,hs.1.2;a5:hn.2.2,hs.1.2;a6:hn.2.2,hs.1.2;a7:hn.2.2,hs.1.2;a8:hn.2.2,hs.1.2;a9:hn.2.2,hs.1.2;aa:hn.2.2,hs.1.2;ab:hn.2.2,hs.1.2;ac:hn.2.2,hs.1.2;ad:hn.2.2,hs.1.2;ae:hn.2.2,hs.1.2;af:hn.2.2,hs.1.2;ag:hj.1.2,hn.2.2,hs.1.2,pr.2.2;ah:hj.1.2,hn.2.2,hs.1.2,pp.6.a;ai:hj.1.2,hn.2.2,hs.1.2,pp.6.c;aj:hj.1.2,hn.2.2,hs.1.2,pp.6.d;ak:hj.1.2,hn.2.2,hs.1.2,pp.6.d;al:hj.1.2,hn.2.2,hs.1.2,pn.1.c,pp.7.c;am:hj.1.2,hn.2.2,hs.1.2,pn.5.a;an:hj.1.2,hn.2.2,hs.1.2,pn.1.2;ao:hj.1.2,hn.2.2,hs.1.2;ap:hj.1.2,hn.2.2,hs.1.2;aq:hj.1.2,hn.2.2,hs.1.2;ar:hj.1.2,hn.2.2,hs.1.2;as:hj.1.2,hn.2.2,hs.1.2;at:hj.1.2,hn.2.2,hs.1.2;au:hj.1.2,hn.2.2,hs.1.2;av:hj.1.2,hn.2.2,hs.1.2;aw:hj.1.2,hn.2.2,hs.1.2;ax:hj.1.2,hn.2.2,hs.1.2;ay:hj.1.2,hn.2.2,hs.1.2;az:hj.1.2,hn.2.2,hs.1.2;b0:hj.1.2,hn.2.2,hs.1.2;b1:hn.2.2,hs.1.2;b2:hn.2.2,hs.1.2;b3:hn.2.2,hs.1.2;b4:hn.2.2,hs.1.2;b5:hn.2.2,hs.1.2;b6:hn.2.2,hs.1.2;b7:hn.2.2,hs.1.2;b8:hn.2.2,hs.1.2;b9:hn.2.2,hs.1.2;ba:4h.8.0,hn.2.2,hs.1.2;bb:4f.c.0,hn.2.2,hs.1.2;bc:4e.e.0,hn.2.2,hs.1.2;bd:4d.g.0,hn.2.2,hs.1.2;be:4d.g.0,hn.2.2,hs.1.2;bf:4c.i.0,hn.2.2,hs.1.2;bg:4c.i.0,hn.2.2,hs.1.2;bh:4c.5.0,4h.1.4,4i.1.9,4j.1.f,4k.2.h,4m.1.f,4n.1.9,4o.1.4,4p.5.0,hn.2.2,hs.1.2;bi:4c.1.q,4d.1.u,4e.1.x,4f.1.z,4g.1.10,4h.1.11,4i.6.12,4o.1.11,4p.1.10,4q.1.z,4r.1.x,4s.1.u,4t.1.q,hn.2.2,hs.1.2;bj:4c.1.q,4d.1.u,4e.1.x,4f.1.z,4g.1.10,4h.1.11,4i.6.12,4o.1.11,4p.1.10,4q.1.z,4r.1.x,4s.1.u,4t.1.q,hn.2.2,hs.1.2;bk:4c.5.0,4h.1.4,4i.1.9,4j.1.f,4k.2.h,4m.1.f,4n.1.9,4o.1.4,4p.5.0,hn.2.2,hs.1.2;bl:1s.b.c,4c.6.0,4i.6.5,4o.6.0,hn.2.2,hs.1.2;bm:1s.b.c,4c.6.0,4i.6.5,4o.6.0,hn.2.2,hs.1.2;bn:1s.b.c,4d.5.0,4i.6.5,4o.5.0,hn.2.2,hs.1.2;bo:1s.b.c,4d.5.0,4i.6.5,4o.5.0,hn.2.2,hs.1.2;bp:1s.4.c,4e.e.0,hn.2.2,hs.1.2;bq:1s.4.c,4f.c.0,hn.2.2,hs.1.2;br:1s.4.c,4h.8.0,hn.2.2,hs.1.2;bs:1s.4.c,hn.2.2,hs.1.2;bt:1s.4.c,hn.2.2,hs.1.2;bu:1s.4.c,b4.m.j,bq.1.k,hn.2.2,hs.1.2;bv:1s.4.c,b4.m.j,bq.1.k,hn.2.2,hs.1.2;bw:1s.4.c,b4.g.j,bk.1.1e,bl.4.1g,bp.1.1f,bq.1.k,hn.2.2,hs.1.2;bx:1s.4.c,1y.5.9,b4.g.j,bk.1.1e,bl.1.1h,bm.2.1k,bo.1.1j,bp.1.1f,bq.1.k,hn.2.2,hs.1.2;by:1s.4.c,1y.1.9,1z.1.j,20.1.o,21.1.j,22.1.9,b4.g.j,bk.1.1e,bl.1.1h,bm.1.1k,bn.1.1l,bo.1.1j,bp.1.1f,bq.1.k,hn.2.2,hs.1.2;bz:1s.4.c,1y.1.9,1z.1.j,20.1.o,21.1.j,22.1.9,b4.g.j,bk.1.1e,bl.1.1h,bm.2.1k,bo.1.1j,bp.1.1f,bq.1.k,hn.2.2,hs.1.2;c0:1s.4.c,1y.2.9,20.3.b,4m.j.9,b4.g.j,bk.1.1e,bl.4.1g,bp.1.1f,bq.1.k,hn.2.2,hs.1.2;c1:1s.4.c,4m.i.a,54.1.f,b4.m.j,bq.1.k,hn.2.2,hs.1.2;c2:1s.4.c,4m.i.b,54.1.f,b4.m.j,bq.1.k,hn.2.2,hs.1.2;c3:1s.4.c,35.j.9,3o.1.f,4m.j.c,b4.m.j,bq.1.k,hn.2.2,hs.1.2;c4:1s.4.c,35.j.a,3o.1.f,4m.j.d,b4.m.j,bq.1.k,hn.2.2,hs.1.2;c5:1s.4.c,35.k.b,4m.j.e,b4.m.j,bq.1.k,hs.1.2;c6:1s.4.c,35.k.d,4m.j.d,b4.m.j,bq.1.k,hs.1.2;c7:1s.4.c,35.k.e,4m.j.c,b4.m.j,bq.1.k;c8:1s.4.c,35.k.e,4m.i.b,54.1.f,b4.m.j,bq.1.k;c9:1s.4.c,35.k.d,4m.i.a,54.1.f,b4.m.j,bq.1.k;ca:1s.b.c,35.k.b,4m.j.9,b4.m.j,bq.1.k;cb:1s.b.c,35.j.a,3o.1.f,b4.m.j,bq.1.k;cc:1s.b.c,35.j.9,3o.1.f,b4.m.j,bq.1.k;cd:35.k.8,b4.g.j,bk.2.k,bm.4.j,bq.1.k;ce:b4.m.j,bq.1.k;cf:b4.m.j,bq.1.k,hj.1.2,hs.1.2;cg:3x.i.9,b4.m.j,bq.1.k,hj.1.2,hs.1.2;ch:3x.i.a,b4.m.j,bq.1.k,hj.1.2,hs.1.2;ci:3x.i.b,b4.m.j,bq.1.k,hj.1.2,hn.2.2,hs.1.2;cj:3x.i.d,b4.m.j,bq.1.k,hj.1.2,hn.2.2,hs.1.2;ck:3x.i.d,b4.m.j,bq.1.k,hj.1.2,hn.2.2,hs.1.2;cl:3x.i.d,hj.1.2,hn.2.2,hs.1.2;cm:3x.i.b,hj.1.2,hn.2.2,hs.1.2;cn:3x.i.a,hj.1.2,hn.2.2,hs.1.2;co:3x.i.9,hj.1.2,hn.2.2,hs.1.2;cp:3x.i.8,hj.1.2,hn.2.2,hs.1.2;cq:hj.1.2,hn.2.2,hs.1.2;cr:hj.1.2,hn.2.2,hs.1.2;cs:hj.1.2,hn.2.2,hs.1.2;ct:hj.1.2,hn.2.2,hs.1.2;cu:hj.1.2,hn.2.2,hs.1.2;cv:hj.1.2,hn.2.2,hs.1.2;cw:hj.1.2,hn.2.2,hs.1.2;cx:hj.1.2,hn.2.2,hs.1.2;cy:hj.1.2,hn.2.2,hs.1.2;cz:hj.1.2,hn.2.2,hs.1.2;d0:hj.1.2,hn.2.2,hs.1.2;d1:hj.1.2,hn.2.2,hs.1.2;d2:hj.1.2,hn.2.2,hs.1.2;d3:hj.1.2,hn.2.2,hs.1.2;d4:hj.1.2,hn.2.2,hs.1.2;d5:hj.1.2,hn.2.2,hs.1.2,lo.5.c;d6:hj.1.2,hn.2.2,hs.1.2,lm.9.c;d7:hj.1.2,hn.2.2,hs.1.2,ll.b.c;d8:hj.1.2,hn.2.2,hs.1.2,ll.b.c;d9:hj.1.2,hn.2.2,hs.1.2,lk.d.c;da:hj.1.2,hn.2.2,hs.1.2,lk.d.c;db:hj.1.2,hn.2.2,hs.1.2,lk.d.c;dc:hj.1.2,hn.2.2,hs.1.2,lk.d.c;dd:hj.1.2,hn.2.2,hs.1.2,lk.d.c;de:hj.1.2,hn.2.2,hs.1.2,lk.d.c;df:hj.1.2,hn.2.2,hs.1.2,ll.b.c;dg:hj.1.2,hn.2.2,hs.1.2,ll.b.c;dh:hj.1.2,hn.2.2,hs.1.2,lm.9.c;di:hj.1.2,hn.2.2,hs.1.2,lo.5.c;dj:hj.1.2,hn.2.2,hs.1.2;dk:hj.1.2,hn.2.2,hs.1.2,mv.1.8,mw.2.a,my.1.8;dl:hj.1.2,hn.2.2,hs.1.2,mu.1.c,mv.1.e,mw.2.f,my.1.e,mz.1.c;dm:hj.1.2,hn.2.2,hs.1.2,mt.1.b,mu.1.e,mv.4.g,mz.1.e,n0.1.b;dn:hj.1.2,hn.2.2,hs.1.2,mt.1.d,mu.1.f,mv.4.h,mz.1.f,n0.1.d;do:hj.1.2,hn.2.2,hs.1.2,mt.1.d,mu.1.g,mv.4.h,mz.1.g,n0.1.d;dp:hj.1.2,hn.2.2,hs.1.2,mt.1.d,mu.1.f,mv.4.h,mz.1.f,n0.1.d;dq:hj.1.2,hn.2.2,hs.1.2,mt.1.b,mu.1.e,mv.4.g,mz.1.e,n0.1.b;dr:hj.1.2,hn.2.2,hs.1.2,mu.1.c,mv.1.e,mw.2.f,my.1.e,mz.1.c;ds:hj.1.2,hs.1.2,mv.1.8,mw.2.a,my.1.8;dt:hj.1.2,hs.1.2;du:hj.1.2,hs.1.2;e3:hj.1.2;e4:hj.1.2;e5:hj.1.2,hn.2.2;e6:hj.1.2,hn.2.2;e7:hj.1.2,hn.2.2;e8:hj.1.2,hn.2.2;e9:hj.1.2,hn.2.2;ea:hj.1.2,hn.2.2;eb:hj.1.2,hn.2.2;ec:hj.1.2,hn.2.2;ed:hj.1.2,hn.2.2;ee:hj.1.2,hn.2.2;ef:hj.1.2,hn.2.2;eg:hj.1.2,hn.2.2;eh:hj.1.2,hn.2.2;ei:hj.1.2,hn.2.2;ej:hj.1.2,hn.2.2;ek:hj.1.2,hn.2.2,hs.1.2;el:hj.1.2,hn.2.2,hs.1.2;em:hj.1.2,hn.2.2,hs.1.2,il.2.2;en:hj.1.2,hn.2.2,hs.1.2,il.5k.2;eo:hj.1.2,hn.2.2,hs.1.2;ep:hj.1.2,hn.2.2,hs.1.2;eq:hj.1.2,hn.2.2,hs.1.2;er:hj.1.2,hn.2.2,hs.1.2,io.5g.2;es:hj.1.2,hn.2.2,hs.1.2,je.4q.2;et:hj.1.2,hn.2.2,hs.1.2;eu:hj.1.2,hn.2.2,hs.1.2;ev:hj.1.2,hn.2.2,hs.1.2,il.t.2;ew:hj.1.2,hn.2.2,hs.1.2,ja.4v.2;ex:hj.1.2,hn.2.2,hs.1.2;ey:hj.1.2,hn.2.2;ez:hj.1.2,hn.2.2;f0:hj.1.2,hn.2.2;f1:hj.1.2,hn.2.2;f2:hj.1.2,hn.2.2;f3:hj.1.2,hn.2.2;f4:hj.1.2,hn.2.2;f5:hj.1.2,hn.2.2;f6:hj.1.2,hn.2.2;f7:hj.1.2,hn.2.2;f8:hj.1.2,hn.2.2;f9:hj.1.2,hn.2.2;fa:hj.1.2,hn.2.2;fb:hj.1.2,hn.2.2;fc:hj.1.2,hn.2.2;fd:hj.1.2,hn.2.2;fe:hj.1.2;ff:hj.1.2;fo:hj.1.2,hs.1.2;fp:hj.1.2,hs.1.2;fq:hj.1.2,hs.1.2;fr:hj.1.2,hn.2.2,hs.1.2;fs:hj.1.2,hn.2.2,hs.1.2;ft:hj.1.2,hn.2.2,hs.1.2;fu:hj.1.2,hn.2.2,hs.1.2;fv:hj.1.2,hn.2.2,hs.1.2;fw:hj.1.2,hn.2.2,hs.1.2;fx:hj.1.2,hn.2.2,hs.1.2;fy:hj.1.2,hn.2.2,hs.1.2;fz:hj.1.2,hn.2.2,hs.1.2;g0:hj.1.2,hn.2.2,hs.1.2;g1:hj.1.2,hn.1.2,hs.1.2;g2:hj.1.2,hn.1.2,hs.1.2;g3:hj.1.2,hn.1.2,hs.1.2;g4:hj.1.2,hn.1.2,hs.1.2;g5:hj.1.2,hn.1.2,hs.1.2;g6:hi.2.2,hn.1.2,hs.1.2;g7:hi.2.2,hn.1.2,hs.1.2;g8:hi.1.2,hn.1.2,hs.1.2;g9:hi.1.2,hn.1.2,hr.2.2;ga:hi.1.2,hn.1.2,hr.1.2;gb:hi.1.2,hm.2.2,hr.1.2;gc:hi.1.2,hm.1.2,hr.1.2;gd:hh.2.2,hm.1.2,hr.1.2;ge:hh.1.2,hm.1.2,hr.1.2;gf:hh.1.2,hm.1.2,hq.2.2;gg:hh.1.2,hl.2.2,hq.1.2;gh:hg.2.2,hl.1.2,hq.1.2;gi:hg.1.2,hl.1.2,hq.1.2;gj:hg.1.2,hk.2.2,hp.2.2;gk:hf.1.2,hk.1.2,hp.1.2;gl:hf.1.2,hk.1.2,hp.1.2;gm:he.2.2,hj.2.2,ho.2.2;gn:he.1.2,hj.1.2,ho.1.2;go:hd.2.2,hj.1.2,ho.1.2;gp:hd.1.2,hi.1.2,hn.1.2;gq:hc.2.2,hi.1.2,hn.1.2;gr:hc.1.2,hh.2.2,hm.2.2;gs:hb.2.2,hh.1.2,hm.1.2;gt:hb.1.2,hg.2.2,hl.2.2;gu:ha.2.2,hg.1.2,hl.1.2;gv:h9.2.2,hf.1.2,hk.2.2;gw:h9.1.2,he.2.2,hk.1.2;gx:h8.2.2,he.1.2,hj.2.2;gy:h7.2.2,hd.1.2,hi.2.2;gz:h6.2.2,hc.2.2,hi.1.2;h0:h5.2.2,hc.1.2,hh.2.2;h1:h5.1.2,hb.1.2,hg.2.2;h2:h4.1.2,ha.2.2,hg.1.2;h3:h3.2.2,h9.2.2,hf.2.2;h4:h2.2.2,h8.2.2,he.2.2;h5:h0.2.2,h7.2.2,hd.2.2;h6:gz.2.2,h6.2.2,hc.2.2;h7:gy.2.2,h5.2.2,hc.1.2;h8:gx.2.2,h4.2.2,hb.1.2;h9:gv.3.2,h3.2.2,ha.2.2;ha:gu.2.2,h2.2.2,h9.2.2;hb:gs.3.2,h1.2.2,h8.2.2;hc:gq.3.2,gz.2.2,h6.2.2;hd:go.3.2,gy.2.2,h5.2.2;he:gm.3.2,gw.2.2,h4.2.2;hf:gk.3.2,gv.2.2,h3.2.2;hg:gh.3.2,gt.2.2,h1.3.2;hh:gd.5.2,gr.3.2,h0.2.2;hi:g6.8.2,gp.3.2,gy.3.2;hj:1l.j.2,38.8.2,4l.i.2,6h.4z.2,de.l.2,fe.u.2,gm.3.2,gx.2.2;hk:gj.4.2,gv.3.2;hl:gg.4.2,gt.3.2;hm:gb.6.2,gr.3.2;hn:b.2n.2,3b.2.2,3r.2g.2,6k.5d.2,ca.2t.2,fh.v.2,gp.3.2;ho:b.2n.2,3b.2.2,3r.2g.2,6k.5d.2,ca.2t.2,fh.m.2,gm.3.2;hp:gj.4.2;hq:gf.5.2;hr:g9.7.2;hs:f.2m.2,38.8.2,3o.2l.2,6h.4x.2,c8.2x.2,fe.w.2';
const HC=2,HW=MAP/HC,HH=MAPH/HC,hgrid=new Uint8Array(HW*HH),hOwn=new Uint8Array(HW*HH),hLM=new Uint8Array(HW*HH);
{const hset=(x,y,h)=>{const i=Math.floor(y/HC)*HW+Math.floor(x/HC);if(i>=0&&i<hgrid.length&&hgrid[i]<h)hgrid[i]=Math.min(255,h)};
 for(let y=0;y<MAPH;y+=HC)for(let x=0;x<MAP;x+=HC){if(y>=RY0)continue;const g=grid[y*MAP+x];if(g===TY.BUILD)hset(x,y,28);else if(g===TY.SOLID&&!airside[y*MAP+x])hset(x,y,14)}   // (the valley sets its own heights below)
 // houses: the height that is actually drawn: flat roof + parapet, or the pitched roof following its slope (ridge along the long side, as rendered)
 const own=hOwn;
 for(const b of buildings){const P=b.pts;let roof=null;
   if(b.pitched&&P.length===4){const A=hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]),B=hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]),Q=B>A?[P[1],P[2],P[3],P[0]]:P,LA=Math.max(A,B),SB=Math.min(A,B),rh=SB*0.42;
     const mx=(Q[0][0]+Q[3][0])/2,my=(Q[0][1]+Q[3][1])/2,dx=(Q[1][0]-Q[0][0])/LA,dy=(Q[1][1]-Q[0][1])/LA,ins=Math.max(0.5,Math.min(SB/2,LA/2-0.2));
     roof=(x,y)=>{const u=(x-mx)*dx+(y-my)*dy;return rh*Math.min(clamp(1-Math.abs(-(x-mx)*dy+(y-my)*dx)/(SB/2),0,1),clamp(Math.min(u,LA-u)/ins,0,1))}}   // hipped ends slope down too
   if(b.alp&&P.length===4){const A2=hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]),B2=hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]),Q=B2>A2?[P[1],P[2],P[3],P[0]]:P,LA=Math.max(A2,B2),SB=Math.min(A2,B2),rise=SB*(b.alp.pitch||0.27);
     const mx=(Q[0][0]+Q[3][0])/2,my=(Q[0][1]+Q[3][1])/2,dx=(Q[1][0]-Q[0][0])/LA,dy=(Q[1][1]-Q[0][1])/LA;roof=(x,y)=>rise*clamp(1-Math.abs(-(x-mx)*dy+(y-my)*dx)/(SB/2),0,1)}   // alpine gable roof
   else if(b.pitched)roof=()=>4;
   fillPoly(P,(i,x,y)=>{const k=Math.floor(y/HC)*HW+Math.floor(x/HC),h=Math.min(255,Math.ceil(b.h+(roof?roof(x+0.5,y+0.5)+0.3:0.9)));if(!own[k]){own[k]=1;hgrid[k]=h}else if(hgrid[k]<h)hgrid[k]=h})}
 // the edge cells of a house (building pixels just outside its outline) take the house's height instead of the generic 28 m
 {const ring=[];for(let cy=1;cy<HH-1;cy++)for(let cx=1;cx<HW-1;cx++){const k=cy*HW+cx;if(own[k]||!hgrid[k])continue;let m=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const q=k+dy*HW+dx;if(own[q]===1&&hgrid[q]>m)m=hgrid[q]}if(m)ring.push(k,m)}
  for(let i=0;i<ring.length;i+=2){hgrid[ring[i]]=ring[i+1];own[ring[i]]=2}}
 const tall={olympiaturm:[7,190],arena:[0,52],engel:[5,40],mariensaeule:[4,24],siegestor:[0,26],bavaria:[0,22],kirche:[0,28],uni:[0,24],maximilianeum:[0,30],museum:[0,40],chinaturm:[0,26],monopteros:[0,18],bmw:[0,100],riesenrad:[18,40]};
 for(const L of landmarks){const t=tall[L.k];if(!t)continue;if(t[0])fillCircle(L.x,L.y,t[0],(i,x,y)=>hset(x,y,t[1]));else if(t[1])for(let y=L.y-70;y<L.y+70;y+=HC)for(let x=L.x-70;x<L.x+70;x+=HC){const g=at(x,y);if(g===TY.BUILD||g===TY.SOLID){const k=Math.floor(y/HC)*HW+Math.floor(x/HC);if(k>=0&&k<hgrid.length&&!own[k])hgrid[k]=Math.max(hgrid[k]>28?hgrid[k]:0,t[1])}}}
 const fk=landmarks.find(l=>l.k==='frauenkirche');if(fk)for(const r of fk.towers)fillPoly(rect(...r),(i,x,y)=>hset(x,y,99));
 // landmarks and other special structures (everything that is not an ordinary house): the heights that are actually drawn,
 // measured once from the rendered city by casting rays down onto every 2 m cell. Rows "cy:cx.len.h,…" in base 36.
 LMH.split(';').forEach(r=>{const[a,b]=r.split(':'),cy=parseInt(a,36);for(const q of b.split(',')){const[c,l,h]=q.split('.').map(v=>parseInt(v,36));for(let i=0;i<l;i++){hgrid[cy*HW+c+i]=h;hLM[cy*HW+c+i]=1}}});
 // the valley: the ground itself (aircraft hit the mountains), the landmarks, hunting hides
 for(let y=RY0;y<MAPH;y+=HC)for(let x=0;x<MAP;x+=HC){const t=terrainAt(x+1,y+1);if(t>0.4){const k=Math.floor(y/HC)*HW+Math.floor(x/HC);hgrid[k]=Math.max(hgrid[k],Math.min(255,Math.ceil(t+0.5)))}}
 {const box=(r,h)=>fillPoly(rect(...r),(i,x,y)=>hset(x,y,h));
  for(const L of landmarks){if(L.y<RY0)continue;switch(L.k){
    case'schloss':for(const w of L.wings)box(w,18);box(L.nave,25);for(const t of L.towers)box(t,42);break;
    case'laurentius':box(L.nave,16);box(L.tower,44);break;case'aegidius':box(L.nave,15);box(L.tower,30);break;case'leonhard':box(L.nave,12);box(L.tower,24);break;
    case'spielbank':box(L.box,9);break;case'grandhotel':box(L.box,21);break;case'bahnhof':box(L.box,11);break;
    case'wallbergbahn':box(L.box,9);{const T=L.top;box(L.topBox,Math.ceil(terrainAt(T.x,T.y)+8))}break;
    case'maibaum':fillCircle(L.x,L.y,1,(i,x,y)=>hset(x,y,28));break;case'airstrip':box(L.S.hangar,7);box(L.S.club,7);break}}
  for(const R0 of rests)for(const[q,h]of[[R0.canopy,7],[R0.shop,6],[R0.haus,12]])fillPoly(q,(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=h});   // the rest areas: their real heights (not the generic 28 m)
  for(const h of reg.hides)fillCircle(h.x,h.y,1.4,(i,x,y)=>hset(x,y,Math.ceil(terrainAt(h.x,h.y)+6)))}
 // airport: exact heights of what is actually drawn (the generic 28 m for building cells was far too tall, the parked jets were round blobs)
 const A=airport;if(A){const hard=(r,h)=>fillPoly(rect(...r),(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=h});
  for(const t of A.terminals)hard(t.box,16);hard(A.satellite,13);for(const b of A.garages)hard(b,17);hard(A.hotel,26);hard(A.hangars[0],19);
  {const[x0,y0,x1,y1]=A.hangars[1];hard([x0,y0,x1,y1],0);for(const r of[[x0,y0,x0+2,y1],[x1-2,y0,x1,y1],[x0,y0,x1,y0+2]])hard(r,19)}
  fillCircle(A.tower.x,A.tower.y,3.2,(i,x,y)=>hset(x,y,60));
  for(const st of A.stands){if(st.fly)continue;const c=Math.cos(st.a),s2=Math.sin(st.a),wide=st.type==='wide',r=wide?3.2:st.type==='regio'?1.6:2.2,fh=wide?10:st.type==='regio'?5:7.5;
    fillThick([[st.x-c*st.len*0.47,st.y-s2*st.len*0.47],[st.x+c*st.len*0.48,st.y+s2*st.len*0.48]],r,(i,x,y)=>hset(x,y,fh),false);                        // fuselage
    fillThick([[st.x-s2*st.span*0.48,st.y+c*st.span*0.48],[st.x+s2*st.span*0.48,st.y-c*st.span*0.48]],1.6,(i,x,y)=>hset(x,y,Math.round(r+2.4)),false);     // wings
    fillThick([[st.x-c*st.len*0.44,st.y-s2*st.len*0.44],[st.x-c*st.len*0.36,st.y-s2*st.len*0.36]],0.6,(i,x,y)=>hset(x,y,fh+(wide?9:6)),false)}}}
{const B=base,hard=(r,h)=>fillPoly(rect(...r),(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=h});fillPoly(rect(B.x0,B.y0,B.x1,B.y1),(i,x,y)=>{if(grid[i]!==TY.BUILD)hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=0});
  for(const b of B.barracks)hard(b,10);hard(B.hq,13);hard(B.guard,4);for(const[x0,y0,x1,y1]of B.shelters){hard([x0,y0,x1,y1],0);for(const r of[[x0,y0,x0+2,y1],[x1-2,y0,x1,y1],[x0,y0,x1,y0+2]])hard(r,9)}}
if(hill)fillCircle(hill.x,hill.y,hill.r,(i,x,y)=>{const k=Math.floor(y/HC)*HW+Math.floor(x/HC);hgrid[k]=Math.max(hgrid[k],Math.ceil(hillAt(x,y)))});
for(const B of bridges)fillCircle(B.x,B.y,B.ow+B.owalk+2,(i,x,y)=>{const k=Math.floor(y/HC)*HW+Math.floor(x/HC);hgrid[k]=Math.max(hgrid[k],Math.ceil(B.deck+1))});
for(const b of mwBarriers)fillThick(b.pts,0.6,(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=1},false);   // barriers are low: no 14 m wall for aircraft
{const C=rail.cut;fillPoly(rect(C.x0-1,C.y0,C.x1,C.y1),(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=1})}
{const C=campus;const set=(cx,cy,r,h)=>fillCircle(cx,cy,r,(i,x,y)=>{hgrid[Math.floor(y/HC)*HW+Math.floor(x/HC)]=h});set(C.eso.x,C.eso.y,C.eso.r,12);set(C.ei.x,C.ei.y,C.ei.r,16)}
function heightAt(x,y){const i=Math.floor(y/HC)*HW+Math.floor(x/HC);return(x<0||y<0||x>=MAP||y>=MAPH)?0:hgrid[i]}
// a last check: no tree or street furniture inside a house
for(let i=props.length-1;i>=0;i--){const q=props[i];if(grid[Math.floor(q.y)*MAP+Math.floor(q.x)]!==TY.BUILD)continue;if(buildings.some(b=>Math.abs(b.cx-q.x)<40&&Math.abs(b.cy-q.y)<40&&pip([q.x,q.y],b.pts)))props.splice(i,1)}
// raised platforms: people stand on them (Hauptbahnhof and the two stations in the valley)
for(const e of edges)if(roads[e.road].reg&&(nodes[e.a].edges.length===1||nodes[e.b].edges.length===1))e.cul=true;
// dead ends: a street that runs off the edge of the map simply carries on out of town (traffic drives out, no turning circle there);
// the few real cul-de-sacs keep their turning circle, and through traffic does not go into them at all
for(const n of nodes){n.mapExit=n.edges.length===1&&(n.x<45||n.x>MAP-45||n.y<45||n.y>MAPH-45);n.turnCircle=!!n.circle&&n.edges.length===1&&!n.mapExit}
for(const e of edges){const na=nodes[e.a],nb=nodes[e.b];if((na.edges.length===1&&!na.mapExit)||(nb.edges.length===1&&!nb.mapExit))e.cul=true}
// the road round the lake has the right of way at every junction in the valley
for(const e of edges)if(['B318','Tegernseer Straße','Hauptstraße','Seestraße Süd','Nördliche Hauptstraße','Wiesseer Straße','Seestraße','Ringseestraße'].includes(roads[e.road].name)&&roads[e.road].reg)e.prio=true;   // valley side streets that end: traffic keeps out
function platAt(x,y){if(y<RY0){if(rail&&x>=210&&x<=312&&y>=630&&y<=666)for(const r of rail.platforms)if(x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3])return 0.4;return 0}
  for(const P of reg.piers){if(Math.abs(x-P.x)>P.len+8||Math.abs(y-P.y)>P.len+8)continue;const c=Math.cos(P.a),s=Math.sin(P.a),u=(x-P.x)*c+(y-P.y)*s,v=-(x-P.x)*s+(y-P.y)*c;if((u>=-0.3&&u<=P.len+0.2&&Math.abs(v)<=1.65)||(u>=P.len-2.9&&u<=P.len+1.9&&Math.abs(v)<=3.05))return 0.53}   // on the planks of a pier
  for(const st of reg.stations){const P=st.pts;if(Math.abs(x-P[0][0])>120||Math.abs(y-P[0][1])>120)continue;for(let i=0;i+1<P.length;i++){const a=P[i],b=P[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1,t=clamp(((x-a[0])*dx+(y-a[1])*dy)/L2,0,1);if(hypot(a[0]+dx*t-x,a[1]+dy*t-y)<1.65)return 0.4}}return 0}
// the Isar runs between stone embankments, its surface well below the streets (so the bridges have room for their arches); ponds and the lake sit at ground level
const ISAR_Y=-3.0;
function waterY(x,y){if(y<RY0+20&&Math.abs(x-riverX(y))<riverHalf(y)+1.5)return ISAR_Y;return y>=RY0?-0.05:-0.04}
// stone parapets along the river bridges (only out over the water): you cannot drive or walk off the side any more
for(const e of edges){if(!e.bridge||e.pts[0][1]>=RY0||e.mw)continue;const off=e.w/2+e.walk+0.35;
  for(let s=0;s<=e.len;s+=0.4){const p=pointAt(e.pts,e.cum,Math.min(s,e.len));for(const sd of[1,-1]){const x=p.x-p.ty*off*sd,y=p.y+p.tx*off*sd,i=Math.floor(y)*MAP+Math.floor(x);if(waterMask[i]&&grid[i]===TY.WATER)grid[i]=TY.SOLID}}}
const PCS=8,PGW=Math.ceil(MAP/PCS),PGH=Math.ceil(MAPH/PCS),pgrid=new Array(PGW*PGH);
props.forEach((p,i)=>{p.i=i;const k=Math.floor(p.y/PCS)*PGW+Math.floor(p.x/PCS);(pgrid[k]||(pgrid[k]=[])).push(p)});
function propsNear(x,y,r){const out=[];const x0=Math.max(0,Math.floor((x-r)/PCS)),x1=Math.min(PGW-1,Math.floor((x+r)/PCS)),y0=Math.max(0,Math.floor((y-r)/PCS)),y1=Math.min(PGH-1,Math.floor((y+r)/PCS));for(let yy=y0;yy<=y1;yy++)for(let xx=x0;xx<=x1;xx++){const a=pgrid[yy*PGW+xx];if(a)for(const p of a)out.push(p)}return out}

IH.world={MAP,MAPH,RY0,waterY,ISAR_Y,platAt,terrainAt,terrainOut,reg,TY,grid,cross,waterMask,airside,at,nodes,edges,roads,buildings,lots,props,propsNear,landmarks,zones,shops,phones,places,pickups,zebras,draw,properties,ramps,packages,crowds,pigeons,xmas,
  riverX,riverHalf,islandHalf,westX,eastX,RB,SG,airport,base,compounds,roofs,roofAt,mwMask,mwBarriers,bridges,bridgeH,bridgeProfile,campus,rail,hill,hillAt,bank,casino,raceDefs,heightAt,hgrid,hOwn,hLM,HC,pointAt,cumLen,nearestEdge,roadPts,ellipse,tents,RING_POLY,MR_POLY,districts,pip};
IH.util={mulberry32,clamp,hypot,pointAt,cumLen};
})(window));
