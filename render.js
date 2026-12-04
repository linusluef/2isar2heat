/* 2Isar2Heat — 2.5D renderer (three.js r159, colour-managed: sRGB textures, linear lighting, ACES tone mapping). Sim (x, y) maps to three (x, z); height is three y. */
(window.IH_MODS=window.IH_MODS||[]).push(()=>(function(root){
'use strict';
const IH=root.IH,W=IH.world,S=IH.sim,THREE=root.THREE;
const R3=IH.r3={};
const hypot=Math.hypot,clamp=(v,a,b)=>v<a?a:v>b?b:v,lerp=(a,b,t)=>a+(b-a)*t,smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
let renderer,scene,camera,sun,hemi,maxAniso=1;
const cam=IH.cam;

/* ---------- quality presets ---------- */
const QUAL={
  hoch:{overview:4096,shadow:2048,chunkPx:1024,prMax:2,prStart:2,cache:22,budget:1,trees:1,facade:512,normals:1},
  mittel:{overview:4096,shadow:2048,chunkPx:768,prMax:1.6,prStart:1.5,cache:26,budget:1,trees:1,facade:256,normals:1},
  niedrig:{overview:2048,shadow:0,chunkPx:512,prMax:1.25,prStart:1.0,cache:26,budget:2,trees:0.6,facade:128},
};
let Q=QUAL.hoch;

/* ---------- shared uniforms ---------- */
const U={cloudK:{value:0},cloudOff:{value:new THREE.Vector2()},wet:{value:0},wetSky:{value:new THREE.Color()},time:{value:0},lit:{value:0},nightK:{value:0},shopK:{value:0},skyRefl:{value:new THREE.Color(0,0,0)},detail:{value:null},sway:{value:1}};

/* ---------- small helpers ---------- */
const matCache=new Map();
const landmarkMats=new Set();
function lam(color,o){const k=color+JSON.stringify(o||{});let m=matCache.get(k);if(!m){m=new THREE.MeshLambertMaterial(Object.assign({color},o||{}));matCache.set(k,m)}return m}
function mergeGeos(parts){
  // parts: [{g, color, m (Matrix4), grp}] -> one non-indexed geometry with vertex colours; parts with grp get geometry groups (sorted)
  const hasGrp=parts.some(p=>p.grp);if(hasGrp)parts=parts.slice().sort((a,b)=>(a.grp||0)-(b.grp||0));
  let n=0;const prepared=parts.map(p=>{let g=p.g.index?p.g.toNonIndexed():p.g.clone();if(p.m)g.applyMatrix4(p.m);n+=g.attributes.position.count;return{g,c:new THREE.Color(p.color||'#ffffff'),grp:p.grp||0,vc:p.vc}});
  const pos=new Float32Array(n*3),nor=new Float32Array(n*3),col=new Float32Array(n*3);let o=0;const groups=[];
  for(const p of prepared){const a=p.g.attributes;if(!a.normal)p.g.computeVertexNormals();pos.set(a.position.array,o*3);nor.set(p.g.attributes.normal.array,o*3);
    if(p.vc&&a.color)col.set(a.color.array,o*3);else for(let i=0;i<a.position.count;i++){col[(o+i)*3]=p.c.r;col[(o+i)*3+1]=p.c.g;col[(o+i)*3+2]=p.c.b}
    const last=groups[groups.length-1];if(last&&last.grp===p.grp)last.count+=a.position.count;else groups.push({grp:p.grp,start:o,count:a.position.count});
    o+=a.position.count;p.g.dispose()}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('color',new THREE.BufferAttribute(col,3));
  if(hasGrp)for(const gr of groups)g.addGroup(gr.start,gr.count,gr.grp);
  g.computeBoundingSphere();return g;
}
const M4=()=>new THREE.Matrix4();
function tm(x,y,z,ry,sx,sy,sz,rz){const m=M4();m.compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,ry||0,rz||0)),new THREE.Vector3(sx||1,sy||1,sz||1));return m}
function boxPart(cx,cy,cz,lx,ly,lz,color,grp){return{g:new THREE.BoxGeometry(lx,ly,lz),color,m:tm(cx,cy,cz),grp}}
// box whose top face is pulled in (front = +x): makes windscreens, bonnets and cabins
function taperBox(L,H,Wd,inF,inB,inS){
  const x0=-L/2,x1=L/2,z0=-Wd/2,z1=Wd/2;const b=[[x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1]],t=[[x0+inB,H,z0+inS],[x1-inF,H,z0+inS],[x1-inF,H,z1-inS],[x0+inB,H,z1-inS]];
  const q=[];const quad=(a,b2,c,d)=>q.push(a,b2,c,a,c,d);
  quad(t[0],t[3],t[2],t[1]);quad(b[0],b[1],b[2],b[3]);quad(b[0],t[0],t[1],b[1]);quad(b[1],t[1],t[2],b[2]);quad(b[2],t[2],t[3],b[3]);quad(b[3],t[3],t[0],b[0]);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(q.flat(),3));g.computeVertexNormals();return g;
}
function canvasTex(w,h,fn,rep){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');fn(g,w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=maxAniso;if(rep){t.wrapS=t.wrapT=THREE.RepeatWrapping}return t}
function labelSprite(text,bg,fg,scale){
  const c=document.createElement('canvas');const g=c.getContext('2d');g.font='700 64px "Barlow Condensed","Arial Narrow",sans-serif';const w=Math.ceil(g.measureText(text).width)+48;c.width=w;c.height=96;
  g.fillStyle=bg;const r=18;g.beginPath();g.moveTo(r,0);g.lineTo(w-r,0);g.quadraticCurveTo(w,0,w,r);g.lineTo(w,96-r);g.quadraticCurveTo(w,96,w-r,96);g.lineTo(r,96);g.quadraticCurveTo(0,96,0,96-r);g.lineTo(0,r);g.quadraticCurveTo(0,0,r,0);g.fill();
  g.font='700 64px "Barlow Condensed","Arial Narrow",sans-serif';g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';g.fillText(text,w/2,52);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:true,fog:true}));s.scale.set(w/96*(scale||2),scale||2,1);return s;
}
function rnd(seed){return IH.util.mulberry32(seed)}
function iconLabel(kind,text,fg,scale){
  const c=document.createElement('canvas');const g=c.getContext('2d');const font='700 60px "Barlow Condensed","Arial Narrow",sans-serif';g.font=font;const tw=Math.ceil(g.measureText(text).width);const H=96,w=H+tw+36;c.width=w;c.height=H;
  g.fillStyle='rgba(18,20,24,.82)';const r=18;g.beginPath();g.moveTo(r,0);g.lineTo(w-r,0);g.quadraticCurveTo(w,0,w,r);g.lineTo(w,H-r);g.quadraticCurveTo(w,H,w-r,H);g.lineTo(r,H);g.quadraticCurveTo(0,H,0,H-r);g.lineTo(0,r);g.quadraticCurveTo(0,0,r,0);g.fill();
  if(IH.drawIcon)IH.drawIcon(g,kind,H/2,H/2,34);g.font=font;g.fillStyle=fg||'#f1ede2';g.textBaseline='middle';g.fillText(text,H+6,H/2+3);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=maxAniso;const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:true,fog:true}));const sc=scale||2.2;sp.scale.set(w/H*sc,sc,1);return sp;
}
function lotPad(l,col,opacity){
  const tex=canvasTex(256,256,(g)=>{g.clearRect(0,0,256,256);g.fillStyle=col;g.globalAlpha=0.16;g.fillRect(0,0,256,256);g.globalAlpha=1;g.strokeStyle=col;g.lineWidth=12;g.strokeRect(6,6,244,244);
    g.lineWidth=7;g.globalAlpha=0.8;for(let i=-256;i<512;i+=48){g.beginPath();g.moveTo(i,256);g.lineTo(i+40,216);g.stroke()}g.globalAlpha=1});
  const sh=new THREE.Shape(l.pts.map(p=>new THREE.Vector2(p[0],p[1])));const g=new THREE.ShapeGeometry(sh);g.rotateX(Math.PI/2);const uv=g.attributes.uv,pos=g.attributes.position;const P0=l.pts[0];
  for(let i=0;i<uv.count;i++){const dx=pos.getX(i)-P0[0],dy=pos.getZ(i)-P0[1];uv.setXY(i,(dx*l.tx+dy*l.ty)/l.w,1-(dx*l.nx+dy*l.ny)/l.d)}
  const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:opacity||0.85,depthWrite:false,side:THREE.DoubleSide}));m.position.y=0.09;m.renderOrder=3;scene.add(m);return m;
}

/* ---------- environment: time of day & weather ---------- */
const ENV=IH.env={tod:10,day:1,night:0,dusk:0,lampK:0,rain:0,rainTarget:0,sunDir:new THREE.Vector3(0.4,0.8,0.4)};
const C3=h=>new THREE.Color(h);
const PAL={skyTopDay:C3('#4a86d4'),skyTopDusk:C3('#33466e'),skyTopNight:C3('#04070f'),horDay:C3('#bcd6ea'),horDusk:C3('#f2a46b'),horNight:C3('#121a2c'),
  sunDay:C3('#ffe7c4'),sunDusk:C3('#ff9a52'),moon:C3('#8ea8e6'),hemiDay:C3('#b9d3f4'),hemiDusk:C3('#f0b48e'),hemiNight:C3('#30437a'),gDay:C3('#8a7a5a'),gNight:C3('#1a1c24'),cloudDay:C3('#ffffff'),cloudDusk:C3('#ffc09a'),rainSky:C3('#6f7782'),rainHor:C3('#959ca5')};
const skyTop=new THREE.Color(),skyHor=new THREE.Color(),tmpCol=new THREE.Color(),tmpCol2=new THREE.Color();
function todFromClock(){
  // one in-game day lasts 24 real minutes; derived from the wall clock so every online player sees the same sky
  const f=((Date.now()/1000)%1440)/1440;
  if(f<0.6)return 7+f/0.6*11.5;          // 07:00–18:30
  if(f<0.7)return 18.5+(f-0.6)/0.1*2.5;  // dusk
  if(f<0.9)return(21+(f-0.7)/0.2*8)%24;  // night 21:00–05:00
  return 5+(f-0.9)/0.1*2;                // dawn
}
function hash1(n){let t=(n*0x6D2B79F5)|0;t=Math.imul(t^t>>>15,1|t);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296}
function rainFromClock(){const slot=Math.floor(Date.now()/480000);return hash1(slot+77)<0.24?1:0}
function envUpdate(dt){
  const set=IH.settings||{};const mode=set.tod||'zyklus';
  ENV.tod=mode==='tag'?11.5:mode==='abend'?17.7:mode==='nacht'?23.2:todFromClock();
  const wm=set.weather||'wechselnd';ENV.rainTarget=wm==='klar'?0:wm==='regen'?1:rainFromClock();
  ENV.rain+=(ENV.rainTarget-ENV.rain)*(1-Math.exp(-dt*0.25));if(dt===0)ENV.rain=ENV.rainTarget;
  const th=(ENV.tod-6)/24*Math.PI*2,se=Math.sin(th);
  ENV.day=smooth(-0.12,0.12,se);ENV.night=1-ENV.day;ENV.dusk=clamp(1-Math.abs(se-0.04)/0.24,0,1);
  ENV.lampK=smooth(0.25,0.7,ENV.night+ENV.rain*0.25);
  const el=Math.asin(clamp(se,-1,1))*0.78;
  if(ENV.day>0.02){const c=Math.cos(Math.max(0.12,el));ENV.sunDir.set(Math.cos(th)*c,Math.sin(Math.max(0.12,el)),Math.sin(th)*c*0.85+0.25).normalize()}
  else ENV.sunDir.set(-0.35,0.75,0.4).normalize();
  const rk=ENV.rain*0.85;
  skyTop.copy(PAL.skyTopDay).lerp(PAL.skyTopDusk,ENV.dusk*0.85).lerp(PAL.rainSky,rk*ENV.day);skyTop.lerp(PAL.skyTopNight,ENV.night);
  skyHor.copy(PAL.horDay).lerp(PAL.horDusk,ENV.dusk*0.8).lerp(PAL.rainHor,rk*ENV.day);skyHor.lerp(PAL.horNight,ENV.night);
  if(!sun)return;
  tmpCol.copy(PAL.sunDay).lerp(PAL.sunDusk,ENV.dusk*0.9);sun.color.copy(PAL.moon).lerp(tmpCol,ENV.day);
  sun.intensity=lerp(0.55,3.1,ENV.day)*(1-0.55*ENV.rain)*(1-0.25*ENV.dusk);
  tmpCol.copy(PAL.hemiDay).lerp(PAL.hemiDusk,ENV.dusk*0.6);hemi.color.copy(PAL.hemiNight).lerp(tmpCol,ENV.day);hemi.groundColor.copy(PAL.gNight).lerp(PAL.gDay,ENV.day);
  hemi.intensity=lerp(1.05,1.75,ENV.day)*(1+0.25*ENV.rain*ENV.day);
  renderer.toneMappingExposure=lerp(1.3,1.04,ENV.day)*(1+0.1*ENV.rain);
  tmpCol2.copy(skyHor).multiplyScalar(0.92);scene.fog.color.copy(tmpCol2);scene.background.copy(tmpCol2);
  fogBase[0]=scene.fog.near=lerp(lerp(150,230,ENV.day),95,ENV.rain);fogBase[1]=scene.fog.far=lerp(lerp(430,600,ENV.day),330,ENV.rain);
  U.lit.value=ENV.lampK*0.36;U.nightK.value=ENV.lampK;U.shopK.value=ENV.lampK;
  U.skyRefl.value.copy(skyHor).multiplyScalar(0.16*ENV.day);U.wet.value=smooth(0.15,0.8,ENV.rain);U.cloudK.value=ENV.day*(1-ENV.rain)*(1-0.6*ENV.dusk);U.wetSky.value.copy(skyHor).multiplyScalar(0.55*ENV.day+0.12);
  if(skyMat){skyMat.uniforms.top.value.copy(skyTop);skyMat.uniforms.hor.value.copy(skyHor);skyMat.uniforms.sunDir.value.copy(ENV.sunDir);skyMat.uniforms.night.value=ENV.night;skyMat.uniforms.rain.value=ENV.rain;skyMat.uniforms.cloudCol.value.copy(PAL.cloudDay).lerp(PAL.cloudDusk,ENV.dusk*0.8).lerp(PAL.rainSky,ENV.rain*0.7).lerp(PAL.horNight,ENV.night*0.85);skyMat.uniforms.sunCol.value.copy(sun.color).multiplyScalar(ENV.day*(1-ENV.rain*0.8))}
  if(waterMat){const u=waterMat.uniforms;u.sky.value.copy(skyHor).lerp(skyTop,0.3);u.sunDir.value.copy(ENV.sunDir);u.sunCol.value.copy(sun.color).multiplyScalar(ENV.day*(1-ENV.rain*0.7)+0.15*ENV.night);u.night.value=ENV.night;
    u.deep.value.set('#22636b').lerp(PAL.skyTopNight,ENV.night*0.75);u.shallow.value.set('#4f9f9b').lerp(PAL.horNight,ENV.night*0.7)}
  for(const m of landmarkMats){m.emissive.copy(m.color).multiplyScalar(0.11*ENV.lampK)}
  if(R3.gondolas){const G2=R3.gondolas,tt=performance.now()/1000*0.011;for(const g of G2.list){let t=(g.t0+tt)%1;if(g.s<0)t=1-t;const p=G2.pt(t,g.s);g.m.position.copy(p)}}
  if(arenaMat){arenaMat.emissive.setRGB(0.95,0.06,0.08).multiplyScalar(ENV.lampK);arenaMat.color.setScalar(1-0.55*ENV.lampK)}   // the arena glows red at night
  if(lampHeadMat){lampHeadMat.color.set('#8d8b80').lerp(tmpCol.set('#fff1c2'),ENV.lampK)}
  if(poolMat)poolMat.opacity=0.62*ENV.lampK;
  if(beamMat){beamMat.opacity=0.55*smooth(0.15,0.6,ENV.night+ENV.rain*0.4);glareMat.opacity=beamMat.opacity*1.4;tailGlowMat.opacity=0.85*smooth(0.15,0.6,ENV.night+ENV.rain*0.4)}
  envCubeUpdate();
}

/* ---------- sky dome ---------- */
let skyMat=null,skyMesh=null;
function buildSky(){
  skyMat=new THREE.ShaderMaterial({depthWrite:false,fog:false,side:THREE.BackSide,
    uniforms:{top:{value:new THREE.Color()},hor:{value:new THREE.Color()},sunDir:{value:new THREE.Vector3()},sunCol:{value:new THREE.Color()},night:{value:0},rain:{value:0},cloudCol:{value:new THREE.Color()},time:U.time},
    vertexShader:'varying vec3 vD;void main(){vD=normalize(position);vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position=p.xyww;}',
    fragmentShader:`uniform vec3 top;uniform vec3 hor;uniform vec3 sunDir;uniform vec3 sunCol;uniform float night;uniform float rain;uniform vec3 cloudCol;uniform float time;varying vec3 vD;
      float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
      float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float v=0.0,a=0.5;for(int i=0;i<5;i++){v+=a*vn(p);p=p*2.03+vec2(17.3,9.1);a*=0.5;}return v;}
      void main(){vec3 d=normalize(vD);float h=d.y;vec3 c=mix(hor,top,pow(clamp(h,0.0,1.0),0.55));if(h<0.0)c=mix(hor,hor*0.55,clamp(-h*4.0,0.0,1.0));
        float s=max(dot(d,sunDir),0.0);c+=sunCol*(pow(s,900.0)*4.0+pow(s,12.0)*0.22);
        // clouds: a drifting layer, lit from the sun side, thicker and greyer in the rain
        if(h>0.0){vec2 cp=d.xz/(h+0.09)*1.6+vec2(time*0.012,time*0.004);float n=fbm(cp);float cov=mix(0.56,0.36,rain);float cl=smoothstep(cov,cov+0.24,n)*smoothstep(0.0,0.16,h);
          float lit=0.75+0.35*pow(max(dot(d,sunDir),0.0),3.0);vec3 cc=cloudCol*lit*mix(1.0,0.72,smoothstep(cov+0.1,cov+0.5,n));c=mix(c,cc,cl*mix(0.9,0.55,night));}
        if(night>0.05&&h>0.0){vec3 q=floor(d*180.0);float st=step(0.9965,h3(q));float tw=0.6+0.4*sin(time*2.0+h3(q+1.0)*40.0);c+=vec3(st*tw*night*smoothstep(0.0,0.25,h));}
        gl_FragColor=vec4(c,1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`});
  skyMesh=new THREE.Mesh(new THREE.SphereGeometry(900,32,16),skyMat);skyMesh.renderOrder=-10;skyMesh.frustumCulled=false;scene.add(skyMesh);
}

/* ---------- environment cube for reflections (cars, glass) ---------- */
let envCube=null,envSides=null,envLast=-1;
function buildEnvCube(){
  envSides=[];for(let i=0;i<6;i++){const c=document.createElement('canvas');c.width=c.height=64;envSides.push(c)}
  envCube=new THREE.CubeTexture(envSides);envCube.colorSpace=THREE.SRGBColorSpace;envCubeUpdate(true);
}
function envCubeUpdate(force){
  if(!envSides)return;const key=Math.round(ENV.day*20)+Math.round(ENV.rain*10)*100+Math.round(ENV.dusk*10)*10000;if(!force&&key===envLast)return;envLast=key;
  const top='#'+skyTop.getHexString(),hor='#'+skyHor.getHexString(),gnd='#'+tmpCol.copy(skyHor).multiplyScalar(0.25).getHexString();
  const r=rnd(5);
  envSides.forEach((c,i)=>{const g=c.getContext('2d');
    if(i===2){g.fillStyle=top;g.fillRect(0,0,64,64);return}
    if(i===3){g.fillStyle=gnd;g.fillRect(0,0,64,64);return}
    const gr=g.createLinearGradient(0,0,0,64);gr.addColorStop(0,top);gr.addColorStop(0.5,hor);gr.addColorStop(0.5,gnd);gr.addColorStop(1,gnd);g.fillStyle=gr;g.fillRect(0,0,64,64);
    // a city skyline on the horizon
    g.fillStyle='rgba(30,34,40,'+(0.55+0.3*ENV.night)+')';let x=0;while(x<64){const w=3+r()*7,h=4+r()*12;g.fillRect(x,32-h,w,h+1);if(ENV.night>0.3){g.fillStyle='rgba(255,210,140,.8)';for(let k=0;k<3;k++)g.fillRect(x+r()*w,32-r()*h,1,1);g.fillStyle='rgba(30,34,40,'+(0.55+0.3*ENV.night)+')'}x+=w}});
  envCube.needsUpdate=true;
}

/* ---------- ground textures ---------- */
const C={grass:'#7c9a55',grass2:'#708f4b',grass3:'#87a45f',park:'#759550',field:'#d2c49f',plaza:'#c2b9a7',plazaJ:'#bdb3a1',walk:'#bfb8ab',walkJ:'#aca598',curb:'#e2dccf',road:'#4c4f56',road2:'#45484e',bridge:'#5a5d64',mark:'#f2efe6',lot:'#585c63',water:'#2f6f74',bank:'#d6ccb2',base:'#46484c',path:'#d9cfb3'};
function bboxOf(pts,pad){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const p of pts){if(p[0]<x0)x0=p[0];if(p[1]<y0)y0=p[1];if(p[0]>x1)x1=p[0];if(p[1]>y1)y1=p[1]}return[x0-pad,y0-pad,x1+pad,y1+pad]}
for(const e of W.edges)e.bb=bboxOf(e.pts,e.w/2+e.walk+1);
for(const z of W.draw.zones)z.bb=bboxOf(z.pts,(z.w||0)+1);
for(const b of W.buildings)b.bb=bboxOf(b.pts,3);
for(const l of W.lots)l.bb=bboxOf(l.pts,1);
const parkPaths=[];
{const r=rnd(77);for(const[cx,cy,rx,ry,n]of[[690,300,85,170,9],[230,200,120,110,6]]){for(let i=0;i<n;i++){const a0=r()*6.28,a1=a0+2+r()*2.2;const p0=[cx+Math.cos(a0)*rx,cy+Math.sin(a0)*ry],p2=[cx+Math.cos(a1)*rx,cy+Math.sin(a1)*ry],p1=[cx+(r()-0.5)*rx,cy+(r()-0.5)*ry];const pts=[];for(let k=0;k<=24;k++){const t=k/24,u=1-t;pts.push([u*u*p0[0]+2*u*t*p1[0]+t*t*p2[0],u*u*p0[1]+2*u*t*p1[1]+t*t*p2[1]])}parkPaths.push({pts,bb:bboxOf(pts,3)})}}}
const hit=(bb,x0,y0,x1,y1)=>bb[2]>=x0&&bb[0]<=x1&&bb[3]>=y0&&bb[1]<=y1;
function polyPath(g,pts){g.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length;i++)g.lineTo(pts[i][0],pts[i][1])}
function offsetLine(pts,off){const out=[];for(let i=0;i<pts.length;i++){const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];const dx=b[0]-a[0],dy=b[1]-a[1],l=hypot(dx,dy)||1;out.push([pts[i][0]-dy/l*off,pts[i][1]+dx/l*off])}return out}
function subLine(e,s0,s1){const out=[];const st=2;for(let s=s0;s<s1;s+=st){const p=W.pointAt(e.pts,e.cum,s);out.push([p.x,p.y])}const p=W.pointAt(e.pts,e.cum,s1);out.push([p.x,p.y]);return out}

// surface patterns (drawn once, used as fill/stroke styles in world units)
const PAT={};let patOK=false;
function mkPat(name,px,world,draw){const c=document.createElement('canvas');c.width=c.height=px;draw(c.getContext('2d'),px,rnd(name.length*97+px));PAT[name]={c,world}}
function speck(g,n,px,r,cols,sz){for(let i=0;i<n;i++){g.fillStyle=cols[Math.floor(r()*cols.length)];const s=sz*(0.5+r());g.fillRect(r()*px,r()*px,s,s)}}
function buildPatterns(){
  try{const t=document.createElement('canvas').getContext('2d').createPattern(document.createElement('canvas'),'repeat');patOK=!!(t&&t.setTransform&&window.DOMMatrix)}catch(e){patOK=false}
  mkPat('grass',96,4,(g,p,r)=>{g.fillStyle=C.grass;g.fillRect(0,0,p,p);for(let i=0;i<500;i++){g.strokeStyle=r()<0.5?C.grass2:C.grass3;g.lineWidth=1;const x=r()*p,y=r()*p;g.beginPath();g.moveTo(x,y);g.lineTo(x+(r()-0.5)*3,y-2-r()*3);g.stroke()}speck(g,40,p,r,['#6d8f43','#93b866','#a3a85a'],2)});
  mkPat('park',96,4,(g,p,r)=>{g.fillStyle=C.park;g.fillRect(0,0,p,p);for(let i=0;i<520;i++){g.strokeStyle=r()<0.5?'#6a8b47':'#81a05c';g.lineWidth=1;const x=r()*p,y=r()*p;g.beginPath();g.moveTo(x,y);g.lineTo(x+(r()-0.5)*3,y-2-r()*3);g.stroke()}speck(g,24,p,r,['#e8e3c8','#d9c96b'],1.2)});
  mkPat('field',96,5,(g,p,r)=>{g.fillStyle=C.field;g.fillRect(0,0,p,p);for(let i=0;i<420;i++){g.strokeStyle=['#c2b285','#ddd0aa','#b9a978','#a9b06a'][Math.floor(r()*4)];g.lineWidth=1;const x=r()*p,y=r()*p;g.beginPath();g.moveTo(x,y);g.lineTo(x+(r()-0.5)*4,y-1-r()*3);g.stroke()}});
  mkPat('bank',96,4,(g,p,r)=>{g.fillStyle=C.bank;g.fillRect(0,0,p,p);speck(g,700,p,r,['#c8bc9e','#e3d9c0','#b8ad92','#cfc4a6'],1.6)});
  mkPat('walk',128,3,(g,p,r)=>{const n=6,s=p/n;for(let y=0;y<n;y++)for(let x=0;x<n;x++){const v=180+Math.floor(r()*14);g.fillStyle='rgb('+v+','+(v-6)+','+(v-17)+')';g.fillRect(x*s,y*s,s,s)}
    speck(g,500,p,r,['rgba(0,0,0,.06)','rgba(255,255,255,.08)'],1.2);g.strokeStyle='rgba(120,114,104,.85)';g.lineWidth=1.3;g.beginPath();for(let i=0;i<=n;i++){g.moveTo(i*s,0);g.lineTo(i*s,p);g.moveTo(0,i*s);g.lineTo(p,i*s)}g.stroke()});
  mkPat('plaza',128,4,(g,p,r)=>{const n=8,s=p/n;g.fillStyle='#ada493';g.fillRect(0,0,p,p);for(let y=0;y<n;y++){const off=(y%2)*s/2;for(let x=-1;x<=n;x++){const v=184+Math.floor(r()*14);g.fillStyle='rgb('+v+','+(v-7)+','+(v-18)+')';g.fillRect(x*s+off+0.8,y*s+0.8,s-1.6,s-1.6)}}speck(g,500,p,r,['rgba(0,0,0,.05)','rgba(255,255,255,.05)'],1.5)});
  mkPat('asphalt',128,4,(g,p,r)=>{g.fillStyle=C.road;g.fillRect(0,0,p,p);speck(g,1200,p,r,['#51545b','#474a50','#55585e','#44474d'],1.3);speck(g,40,p,r,['#62656a'],1)});
  mkPat('bridge',128,4,(g,p,r)=>{g.fillStyle=C.bridge;g.fillRect(0,0,p,p);speck(g,1000,p,r,['#62656c','#53565c','#6b6e74'],1.4)});
  mkPat('concrete',128,8,(g,p,r)=>{g.fillStyle='#a4a49e';g.fillRect(0,0,p,p);speck(g,900,p,r,['#9b9b95','#acaca6','#96968f','#b1b0aa'],1.2);g.strokeStyle='rgba(60,60,58,.35)';g.lineWidth=1;g.strokeRect(0.5,0.5,p-1,p-1);for(let i=0;i<14;i++){g.fillStyle='rgba(40,38,34,.05)';g.fillRect(r()*p,r()*p,2+r()*30,1+r()*3)}});
  mkPat('acker',128,10,(g,p,r)=>{g.fillStyle='#8a7a55';g.fillRect(0,0,p,p);for(let y=0;y<p;y+=4){g.fillStyle=y%8?'#7d6d4a':'#94845e';g.fillRect(0,y,p,2)}speck(g,500,p,r,['#6f6242','#9a8b63','#7f9a4a'],1.2)});
  mkPat('acker2',128,10,(g,p,r)=>{g.fillStyle='#93a84e';g.fillRect(0,0,p,p);for(let y=0;y<p;y+=4){g.fillStyle=y%8?'#86a046':'#a2b65a';g.fillRect(0,y,p,2)}speck(g,400,p,r,['#7d9640','#b0c066','#c9c07a'],1.2)});
  mkPat('lot',128,4,(g,p,r)=>{g.fillStyle=C.lot;g.fillRect(0,0,p,p);speck(g,900,p,r,['#5d6168','#54585e','#60646a'],1.3);for(let i=0;i<3;i++){g.fillStyle='rgba(20,20,22,.12)';g.beginPath();g.ellipse(r()*p,r()*p,6+r()*10,3+r()*6,r()*3,0,7);g.fill()}});
  buildGroundNoise();
  mkPat('gravelT',96,3,(g,p,r)=>{g.fillStyle='#8d857a';g.fillRect(0,0,p,p);speck(g,900,p,r,['#7a736a','#a39b90','#6b655d','#b2aa9e'],2)});
  mkPat('path',64,3,(g,p,r)=>{g.fillStyle=C.path;g.fillRect(0,0,p,p);speck(g,300,p,r,['#c9bfa3','#e6ddc4','#bdb398'],1.4)});
}
// low-frequency value noise over the whole map (1 px = 8 m), multiplied over lawns, parks and fields
let groundNoise=null;const treeSpots=W.props.filter(p=>p.k==='tree');
function buildGroundNoise(){const N=256,c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d'),img=g.createImageData(N,N),d=img.data;const r=rnd(1234);
  const oct=[[8,0.5],[24,0.3],[64,0.2]].map(([n,a])=>{const v=new Float32Array((n+1)*(n+1));for(let i=0;i<v.length;i++)v[i]=r();return{n,a,v}});
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){let s=0;for(const o of oct){const fx=x/N*o.n,fy=y/N*o.n,ix=Math.floor(fx),iy=Math.floor(fy),tx=fx-ix,ty=fy-iy,sx=tx*tx*(3-2*tx),sy=ty*ty*(3-2*ty),V=(a,b)=>o.v[b*(o.n+1)+a];
      s+=o.a*((V(ix,iy)*(1-sx)+V(ix+1,iy)*sx)*(1-sy)+(V(ix,iy+1)*(1-sx)+V(ix+1,iy+1)*sx)*sy)}
    const k=0.74+0.26*smooth(0.25,0.75,s);const i=(y*N+x)*4;d[i]=Math.round(255*k*0.97);d[i+1]=Math.round(255*k);d[i+2]=Math.round(255*k*0.9);d[i+3]=255}
  g.putImageData(img,0,0);groundNoise=c;
  mkPat('mottle',128,30,(g,p,r)=>{g.fillStyle='#fff';g.fillRect(0,0,p,p);for(let i=0;i<90;i++){const x=r()*p,y=r()*p,rad=4+r()*14;const gr=g.createRadialGradient(x,y,0,x,y,rad);const dark=r()<0.6;gr.addColorStop(0,dark?'rgba(150,150,120,.5)':'rgba(255,255,230,0)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;for(const ox of[-p,0,p])for(const oy of[-p,0,p])g.fillRect(x-rad+ox,y-rad+oy,rad*2,rad*2)}});
}
const patCache=new WeakMap();
function pat(g,name,fallback){
  if(!patOK)return fallback;let m=patCache.get(g);if(!m){m={};patCache.set(g,m)}
  if(m[name])return m[name];const P=PAT[name];const p=g.createPattern(P.c,'repeat');const s=P.world/P.c.width;p.setTransform(new DOMMatrix([s,0,0,s,0,0]));m[name]=p;return p;
}
function drawAirfield(g,x0,y0,x1,y1,detail){
  const A=W.airport;if(!A||x1<A.apron[0]-360||x0>1600||y0>430||y1<0)return;
  g.save();g.lineCap='butt';
  // taxiway centre lines (yellow) and edge lines
  g.strokeStyle='#e8b923';g.lineWidth=detail?0.3:0.8;for(const t of A.taxis){g.beginPath();polyPath(g,t);g.stroke()}
  g.strokeStyle='#e8b923';g.lineWidth=0.25;for(const st of A.stands){const c=Math.cos(st.a),s2=Math.sin(st.a);g.beginPath();g.moveTo(st.x-c*st.len*0.7,st.y-s2*st.len*0.7);g.lineTo(st.x+c*st.len*0.55,st.y+s2*st.len*0.55);g.stroke();
    g.beginPath();g.moveTo(st.x+c*st.len*0.42-s2*2.5,st.y+s2*st.len*0.42+c*2.5);g.lineTo(st.x+c*st.len*0.42+s2*2.5,st.y+s2*st.len*0.42-c*2.5);g.stroke()}
  for(const r of A.runways){const y=r.y,hw=r.w/2;
    g.fillStyle='#f2efe6';
    g.fillRect(r.x0+1,y-hw+0.5,r.x1-r.x0-2,0.35);g.fillRect(r.x0+1,y+hw-0.85,r.x1-r.x0-2,0.35);          // edge lines
    for(let x=r.x0+40;x<r.x1-40;x+=14)g.fillRect(x,y-0.18,7,0.36);                                       // centre dashes
    for(const[ex,dir]of[[r.x0,1],[r.x1,-1]]){for(let k=-5;k<=5;k++){if(!k)continue;g.fillRect(dir>0?ex+3:ex-15,y+k*1.1-0.35,12,0.55)}   // piano keys
      for(const o of[-3.2,3.2])g.fillRect(dir>0?ex+50:ex-62,y+o-0.6,12,1.2);                              // aiming points
      for(const o of[-4,-2.5,2.5,4])g.fillRect(dir>0?ex+80:ex-86,y+o-0.3,6,0.6)}
    if(detail){g.font='bold 5px sans-serif';g.textAlign='center';g.textBaseline='middle';for(const[ex,ang,txt]of[[r.x0+27,Math.PI/2,r.name[0]],[r.x1-27,-Math.PI/2,r.name[1]]]){g.save();g.translate(ex,y);g.rotate(ang);g.fillText(txt,0,0);g.restore()}}
    // rubber at the touchdown zones
    if(detail){for(const ex of[r.x0+70,r.x1-70]){g.fillStyle='rgba(20,20,22,.25)';g.fillRect(ex-30,y-3,60,6)}}}
  // apron: stand numbers and service road
  if(detail){g.fillStyle='#f2efe6';g.font='bold 2.4px sans-serif';g.textAlign='center';A.stands.forEach((st,i)=>{g.fillText(String(101+i),st.x+Math.cos(st.a)*st.len*0.62,st.y+Math.sin(st.a)*st.len*0.62)});
    g.strokeStyle='rgba(242,239,230,.9)';g.lineWidth=0.18;g.setLineDash([2,2]);const ap=A.apron;g.beginPath();g.moveTo(ap[0]+2,ap[1]+2);g.lineTo(ap[0]+2,ap[3]-2);g.stroke();g.setLineDash([])}
  g.restore();
}
function drawBaseField(g,x0,y0,x1,y1,detail){
  const B=W.base;if(!B||x1<B.x0||x0>B.x1||y1<B.y0||y0>B.y1)return;const r=B.runway,y=r.y,hw=r.w/2;g.save();
  g.fillStyle='#f2efe6';g.fillRect(r.x0+1,y-hw+0.5,r.x1-r.x0-2,0.35);g.fillRect(r.x0+1,y+hw-0.85,r.x1-r.x0-2,0.35);for(let x=r.x0+40;x<r.x1-40;x+=14)g.fillRect(x,y-0.18,7,0.36);
  for(const[ex,dir]of[[r.x0,1],[r.x1,-1]])for(let k=-6;k<=6;k++){if(!k)continue;g.fillRect(dir>0?ex+3:ex-15,y+k*1.1-0.35,12,0.55)}
  g.strokeStyle='#e8b923';g.lineWidth=detail?0.3:0.8;for(const t of B.taxis){g.beginPath();polyPath(g,t);g.stroke()}
  if(detail){g.fillStyle='rgba(242,239,230,.85)';for(const[x0b,,x1b]of B.shelters){g.fillRect((x0b+x1b)/2-0.15,1338,0.3,18)}
    // helipad-style marking and a big H on the tank park
    g.strokeStyle='rgba(242,239,230,.8)';g.lineWidth=0.3;for(const t of B.tanks)g.strokeRect(t.x-3.5,t.y-6,7,12)}
  g.restore()}
function drawGround(g,x0,y0,size,k,detail){
  const x1=x0+size,y1=y0+size;
  g.setTransform(k,0,0,k,-x0*k,-y0*k);
  const P=(n,f)=>detail?pat(g,n,f):f;
  g.fillStyle=P('grass',C.grass);g.fillRect(x0,y0,size,size);
  if(y1>RY0&&W.terrainAt){g.imageSmoothingEnabled=true;g.drawImage(terrainCanvas(),0,RY0,W.MAP,MAPH-RY0)}
  for(const z of W.draw.zones){if(!hit(z.bb,x0,y0,x1,y1))continue;
    if(z.t==='track'){g.lineCap='butt';g.lineJoin='round';g.strokeStyle=P('gravelT','#8d857a');g.lineWidth=z.w;g.beginPath();polyPath(g,z.pts);g.stroke();
      if(detail){g.strokeStyle='#4a3a2c';g.lineWidth=2.6;g.setLineDash([0.24,0.42]);g.beginPath();polyPath(g,z.pts);g.stroke();g.setLineDash([]);for(const o of[-0.72,0.72]){const L=offsetLine(z.pts,o);g.strokeStyle='#5f5a55';g.lineWidth=0.13;g.beginPath();polyPath(g,L);g.stroke();g.strokeStyle='rgba(225,222,215,.7)';g.lineWidth=0.04;g.beginPath();polyPath(g,L);g.stroke()}}
      else{g.strokeStyle='#4f4a44';g.lineWidth=1.6;g.beginPath();polyPath(g,z.pts);g.stroke()}continue}
    if(z.t==='shore'){g.strokeStyle=P('bank',C.bank);g.lineWidth=z.w*2;g.lineJoin='round';g.beginPath();polyPath(g,z.pts);g.closePath();g.stroke();continue}
    if(z.t==='strip'){const S=z.S,y=S.y,hw=S.w/2;g.fillStyle='#8fb365';g.fillRect(S.x0,y-hw,S.x1-S.x0,S.w);for(let x=S.x0;x<S.x1;x+=12){g.fillStyle='rgba(255,255,230,.08)';g.fillRect(x,y-hw,6,S.w)}
      g.fillStyle='#f4f2ea';for(let x=S.x0+4;x<S.x1;x+=40)for(const o of[-hw+0.3,hw-0.9])g.fillRect(x,y+o,3,0.6);for(const ex of[S.x0+3,S.x1-6])for(let k=-3;k<=3;k++)g.fillRect(ex,y+k*2.6-0.4,3,0.8);continue}
    if(z.t==='gravel'){g.fillStyle=P('path',C.path);g.beginPath();polyPath(g,z.pts);g.closePath();g.fill();continue}
    if(z.t==='lotz'){g.fillStyle=P('lot',C.lot);g.beginPath();polyPath(g,z.pts);g.closePath();g.fill();continue}
    if(z.t==='plazaLine'){g.strokeStyle=P('plaza',C.plaza);g.lineWidth=z.w;g.lineCap='round';g.lineJoin='round';g.beginPath();polyPath(g,z.pts);g.stroke();continue}
    if(z.t==='taxi'){g.strokeStyle=P('asphalt',C.road);g.lineWidth=z.w;g.lineCap='round';g.beginPath();polyPath(g,z.pts);g.stroke();continue}
    if(z.t==='acker'){const ac=(z.pts[0][0]*3+z.pts[0][1])%3<1.5?'acker':'acker2';g.save();g.beginPath();polyPath(g,z.pts);g.closePath();g.clip();const cx=(z.pts[0][0]+z.pts[2][0])/2,cy=(z.pts[0][1]+z.pts[2][1])/2;g.translate(cx,cy);g.rotate(z.ang||0);g.fillStyle=P(ac,ac==='acker'?'#8a7a55':'#93a84e');g.fillRect(-400,-400,800,800);g.restore();continue}
    g.fillStyle=z.t==='park'?P('park',C.park):z.t==='field'?P('field',C.field):z.t==='bank'?P('bank',C.bank):z.t==='runway'?P('asphalt',C.road):z.t==='apron'?P('concrete','#a4a49e'):P('plaza',C.plaza);g.beginPath();polyPath(g,z.pts);g.closePath();g.fill()}
  if(groundNoise){g.save();g.globalCompositeOperation='multiply';g.globalAlpha=0.85;g.drawImage(groundNoise,0,0,W.MAP,W.MAP);if(y1>RY0)g.drawImage(groundNoise,0,RY0,W.MAP,MAPH-RY0);
    if(detail){g.globalAlpha=0.35;g.fillStyle=pat(g,'mottle','#fff');g.fillRect(x0,y0,size,size);
      // shade and worn grass under the crowns
      g.globalAlpha=1;for(const t of treeSpots){if(t.x<x0-6||t.x>x1+6||t.y<y0-6||t.y>y1+6)continue;const rad=2.6*t.s;const gr=g.createRadialGradient(t.x,t.y,0,t.x,t.y,rad);gr.addColorStop(0,'rgba(120,110,80,.55)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(t.x-rad,t.y-rad,rad*2,rad*2)}}
    g.restore()}
  if(detail){g.strokeStyle=P('path',C.path);g.lineWidth=2.4;g.lineCap='round';for(const p of parkPaths){if(!hit(p.bb,x0,y0,x1,y1))continue;g.beginPath();polyPath(g,p.pts);g.stroke()}}
  for(const l of W.lots){if(!hit(l.bb,x0,y0,x1,y1))continue;g.fillStyle=P('lot',C.lot);g.beginPath();polyPath(g,l.pts);g.closePath();g.fill()}
  g.save();g.globalCompositeOperation='destination-out';g.fillStyle='#000';for(const w of W.draw.water){g.beginPath();polyPath(g,w.outer);g.closePath();for(const h of w.holes){polyPath(g,h);g.closePath()}g.fill('evenodd')}
  if(W.rail&&W.rail.cut){const C=W.rail.cut;g.fillRect(C.x0,C.y0,C.x1-C.x0,C.y1-C.y0)}   // the railway cutting is open: you look down into it
  g.restore();
  // soft contact shadow ("ambient occlusion") around building footprints, then the footprints
  g.lineJoin='round';
  if(detail){for(const[w,a]of[[5,0.07],[3,0.1],[1.6,0.14]]){g.strokeStyle='rgba(10,12,16,'+a+')';g.lineWidth=w;g.beginPath();for(const b of W.buildings){if(!hit(b.bb,x0,y0,x1,y1))continue;polyPath(g,b.pts);g.closePath()}g.stroke()}}
  g.fillStyle=C.base;g.beginPath();for(const b of W.buildings){if(!hit(b.bb,x0,y0,x1,y1))continue;polyPath(g,b.pts);g.closePath()}g.fill();
  g.lineCap='round';g.lineJoin='round';
  const vis=W.edges.filter(e=>hit(e.bb,x0,y0,x1,y1));
  // a road that crosses the Autobahn on a bridge is up in the air from where its ramp starts: leave the ground under it unpainted
  const BR=(W.bridges||[]).filter(B=>B.x>x0-80&&B.x<x1+80&&B.y>y0-80&&B.y<y1+80);
  const bridgeClip=()=>{g.beginPath();g.rect(x0-5,y0-5,size+10,size+10);for(const B of BR){const L=B.uw+3+B.ramp-2,H=B.ow+B.owalk+1.2;const c=[[-H,-L],[H,-L],[H,L],[-H,L]].map(([a,b])=>[B.x+B.ux*a+B.ox*b,B.y+B.uy*a+B.oy*b]);g.moveTo(c[0][0],c[0][1]);for(let k=1;k<4;k++)g.lineTo(c[k][0],c[k][1]);g.closePath()}g.clip('evenodd')};
  const overE=e=>BR.length&&BR.some(B=>B.name===e.name);
  const strokeE=(e,fn)=>{if(overE(e)){g.save();bridgeClip();fn();g.restore()}else fn()};
  for(const e of vis)strokeE(e,()=>{g.strokeStyle=e.bridge?'#b3aea4':P('walk',C.walk);g.lineWidth=e.w+2*e.walk;g.beginPath();polyPath(g,e.pts);g.stroke()});
  g.fillStyle=P('walk',C.walk);for(const n of W.nodes)if((n.turnCircle!==undefined?n.turnCircle:n.circle)&&n.x>x0-14&&n.x<x1+14&&n.y>y0-14&&n.y<y1+14){g.beginPath();g.arc(n.x,n.y,12.5,0,7);g.fill()}
  for(const e of vis)strokeE(e,()=>{g.strokeStyle=C.curb;g.lineWidth=e.w+0.6;g.beginPath();polyPath(g,e.pts);g.stroke()});
  for(const e of vis)strokeE(e,()=>{g.strokeStyle=e.bridge?P('bridge',C.bridge):P('asphalt',C.road);g.lineWidth=e.w;g.beginPath();polyPath(g,e.pts);g.stroke()});
  g.fillStyle=P('asphalt',C.road);for(const n of W.nodes)if((n.turnCircle!==undefined?n.turnCircle:n.circle)&&n.x>x0-14&&n.x<x1+14&&n.y>y0-14&&n.y<y1+14){g.beginPath();g.arc(n.x,n.y,9,0,7);g.fill()}
  for(const rb of[W.RB,W.SG])if(rb){if(rb.x>x0-30&&rb.x<x1+30&&rb.y>y0-30&&rb.y<y1+30){g.fillStyle=C.curb;g.beginPath();g.arc(rb.x,rb.y,rb.r-3.7,0,7);g.fill();g.fillStyle=P('park',C.park);g.beginPath();g.arc(rb.x,rb.y,rb.r-4.4,0,7);g.fill();g.fillStyle=P('plaza',C.plaza);g.beginPath();g.arc(rb.x,rb.y,rb===W.SG?16:6,0,7);g.fill()}}
  // (the roads that cross the Autobahn on a bridge are not painted on the ground under it: see bridgeClip)
  drawAirfield(g,x0,y0,x1,y1,detail);drawBaseField(g,x0,y0,x1,y1,detail);
  if(!detail)return;
  const r=rnd((x0*3+y0*5)|0);
  // gutters along the kerbs
  g.lineCap='butt';g.strokeStyle='rgba(15,16,18,.22)';g.lineWidth=0.45;
  for(const e of vis){if(e.bridge)continue;strokeE(e,()=>{for(const o of[-(e.w/2-0.25),e.w/2-0.25]){g.beginPath();polyPath(g,offsetLine(e.pts,o));g.stroke()}})}
  // asphalt patches, tyre wear and cracks
  for(const e of vis){if(e.len<20||overE(e))continue;for(let i=0;i<e.len/22;i++){const p=W.pointAt(e.pts,e.cum,r()*e.len);if(p.x<x0-5||p.x>x1+5||p.y<y0-5||p.y>y1+5)continue;
      const t=r();if(t<0.5){g.fillStyle=r()<0.5?'rgba(30,32,36,.35)':'rgba(95,98,104,.3)';g.save();g.translate(p.x+(r()-0.5)*e.w*0.6,p.y+(r()-0.5)*e.w*0.6);g.rotate(Math.atan2(p.ty,p.tx));g.fillRect(-1-r()*2,-0.5-r(),2+r()*4,1+r()*2);g.restore()}
      else if(t<0.85){g.strokeStyle='rgba(20,21,24,.45)';g.lineWidth=0.06;g.beginPath();let x=p.x+(r()-0.5)*e.w*0.7,y=p.y+(r()-0.5)*e.w*0.7;g.moveTo(x,y);for(let k=0;k<4;k++){x+=(r()-0.5)*1.6;y+=(r()-0.5)*1.6;g.lineTo(x,y)}g.stroke()}
      else{const o=(r()<0.5?-1:1)*e.w/4;const x=p.x-p.ty*o,y=p.y+p.tx*o;g.fillStyle='#34363a';g.beginPath();g.arc(x,y,0.34,0,7);g.fill();g.strokeStyle='#5c5f64';g.lineWidth=0.05;g.beginPath();g.arc(x,y,0.26,0,7);g.stroke()}}
    // tyre tracks in the lanes
    if(e.lanes>=1&&!e.oneway){g.strokeStyle='rgba(25,26,29,.12)';g.lineWidth=0.7;for(const o of[-e.w/4-0.75,-e.w/4+0.75,e.w/4-0.75,e.w/4+0.75]){g.beginPath();polyPath(g,offsetLine(e.pts,o));g.stroke()}}}
  // markings
  g.strokeStyle=C.mark;g.globalAlpha=0.92;
  for(const e of vis){
    if(e.oneway)continue;const s0=e.clearA+0.6,s1=e.len-e.clearB-0.6;if(s1-s0<3)continue;const line=subLine(e,s0,s1);
    strokeE(e,()=>{if(e.lanes===1){g.lineWidth=0.14;g.setLineDash([3,5]);g.beginPath();polyPath(g,line);g.stroke();g.setLineDash([])}
    else{g.lineWidth=0.13;for(const o of[-0.16,0.16]){g.beginPath();polyPath(g,offsetLine(line,o));g.stroke()}g.setLineDash([3,6]);for(const o of[-e.w/4,e.w/4]){g.beginPath();polyPath(g,offsetLine(line,o));g.stroke()}g.setLineDash([])}})
  }
  g.fillStyle=C.mark;
  for(const z of W.zebras){if(z.x<x0-10||z.x>x1+10||z.y<y0-10||z.y>y1+10)continue;g.save();g.translate(z.x,z.y);g.rotate(Math.atan2(z.ty,z.tx));for(let q=-z.w/2+0.55;q<=z.w/2-0.4;q+=1.0)g.fillRect(-1.3,q-0.25,2.6,0.5);g.restore()}
  for(const n of W.nodes){if(!n.light||n.x<x0-20||n.x>x1+20||n.y<y0-20||n.y>y1+20)continue;
    for(const ei of n.edges){const e=W.edges[ei];const d=e.a===n.id?e.F:e.B;const s=n.r+3.6;if(s>e.len/2)continue;const p=W.pointAt(d.pts,d.cum,s);const nx=-p.ty,ny=p.tx;
      g.strokeStyle=C.mark;g.lineWidth=0.4;g.beginPath();g.moveTo(p.x-nx*0.2,p.y-ny*0.2);g.lineTo(p.x-nx*(e.w/2-0.2),p.y-ny*(e.w/2-0.2));g.stroke()}}
  g.globalAlpha=1;
  g.strokeStyle='rgba(240,237,228,.85)';g.lineWidth=0.12;
  for(const l of W.lots){if(!hit(l.bb,x0,y0,x1,y1))continue;const P0=l.pts[0];for(let q=0.15;q<=l.w;q+=2.9){const ax=P0[0]+l.tx*q+l.nx*(l.d-5.6),ay=P0[1]+l.ty*q+l.ny*(l.d-5.6);g.beginPath();g.moveTo(ax,ay);g.lineTo(ax+l.nx*5,ay+l.ny*5);g.stroke()}}
}
let overview=null;
function buildOverview(){const N=Q.overview||4096;const c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d');drawGround(g,0,0,W.MAP,N/W.MAP,false);
  const sm=document.createElement('canvas');sm.width=sm.height=1536;sm.getContext('2d').drawImage(c,0,0,1536,1536);overview=sm;R3.overview=sm;return c}

/* ---------- ground chunks ---------- */
const CHUNK=100;
const chunkTex=new Map(),chunkMeshes=[];
let chunkCv=null;const chunkFree=[];
function chunkTexture(i,j){const key=i*100+j;let t=chunkTex.get(key);if(t){chunkTex.delete(key);chunkTex.set(key,t);return t}
  const px=Q.chunkPx;if(!chunkCv){chunkCv=document.createElement('canvas');chunkCv.width=chunkCv.height=px}
  const g=chunkCv.getContext('2d');g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,px,px);drawGround(g,i*CHUNK,j*CHUNK,CHUNK,px/CHUNK,true);
  if(chunkTex.size>=Q.cache){const k=chunkTex.keys().next().value;t=chunkTex.get(k);chunkTex.delete(k)}
  else{t=new THREE.CanvasTexture(chunkCv);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=maxAniso;t.minFilter=THREE.LinearMipmapLinearFilter}
  t.image=chunkCv;t.needsUpdate=true;if(renderer.initTexture)renderer.initTexture(t);chunkTex.set(key,t);return t}
function updateChunks(force){
  const f=camFocus();const need=[];if(!force&&camAlt>45)return;   // from high up the detailed overview is enough
  const ax=f.x+Math.sin(cam.yaw)*55,ay=f.y-Math.cos(cam.yaw)*55;
  const i0=Math.floor((ax-190)/CHUNK),i1=Math.floor((ax+190)/CHUNK),j0=Math.floor((ay-190)/CHUNK),j1=Math.floor((ay+190)/CHUNK);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){if(i<0||j<0||i*CHUNK>=W.MAP||j*CHUNK>=MAPH)continue;const cx=(i+0.5)*CHUNK,cy=(j+0.5)*CHUNK;const d=hypot(cx-ax,cy-ay);if(d<205)need.push({i,j,d})}
  need.sort((a,b)=>a.d-b.d);
  let k=0,budget=force?99:Q.budget;kerbBudget=1;
  for(const n of need){if(k>=chunkMeshes.length)break;const key=n.i*100+n.j;const m=chunkMeshes[k];
    if(m.userData.key!==key){if(!chunkTex.has(key)){if(budget<=0)continue;budget--;kerbBudget=0}m.material.map=chunkTexture(n.i,n.j);m.material.needsUpdate=true;m.position.set((n.i+0.5)*CHUNK,0.03,(n.j+0.5)*CHUNK);m.userData.key=key;dispChunk(m,n.i,n.j);if(n.d<150)kerbFor(m,n.i,n.j);else if(m.userData.kerb)m.userData.kerb.visible=false}
    else if(n.d<150&&m.userData.kerb&&!m.userData.kerb.visible)kerbFor(m,n.i,n.j);
    else if(n.d<150&&!m.userData.kerb)kerbFor(m,n.i,n.j);
    m.visible=true;k++}
  for(;k<chunkMeshes.length;k++){chunkMeshes[k].visible=false;chunkMeshes[k].userData.key=-1;if(chunkMeshes[k].userData.kerb)chunkMeshes[k].userData.kerb.visible=false}
}
// kerbstones: a low granite edge along every street with pavements, built for the ground chunks near the camera so the road edge stays sharp up close
const kerbGeoCache=new Map();let kerbMat=null;
function kerbGeo(i,j){const key=i*100+j;let g=kerbGeoCache.get(key);if(g){kerbGeoCache.delete(key);kerbGeoCache.set(key,g);return g}
  const x0=i*CHUNK,y0=j*CHUNK,x1=x0+CHUNK,y1=y0+CHUNK,pos=[],col=[],cT=new THREE.Color('#c4c0b7'),cS=new THREE.Color('#a19d95'),cD=new THREE.Color('#9a968e');
  const quad=(a,b,c,d,k)=>{pos.push(...a,...b,...c,...a,...c,...d);for(let n=0;n<6;n++)col.push(k.r,k.g,k.b)};const H=0.09,KW=0.26;
  for(const e of W.edges){if(!(e.walk>0)||e.mw||!hit(e.bb,x0-2,y0-2,x1+2,y1+2))continue;const s0=(e.clearA||0)+0.6,s1=e.len-(e.clearB||0)-0.6;if(s1-s0<1)continue;
    for(const sd of[-1,1]){let prev=null;for(let st=s0;;st=Math.min(s1,st+1.5)){const p=W.pointAt(e.pts,e.cum,st),nx=-p.ty*sd,ny=p.tx*sd,o=e.w/2;
        const a=[p.x+nx*o,p.y+ny*o],b=[p.x+nx*(o+KW),p.y+ny*(o+KW)],c=[p.x+nx*(o+KW+0.1),p.y+ny*(o+KW+0.1)],mid=[(a[0]+c[0])/2,(a[1]+c[1])/2];const h=W.hillAt(mid[0],mid[1])+W.bridgeH(mid[0],mid[1]),inC=mid[0]>=x0&&mid[0]<x1&&mid[1]>=y0&&mid[1]<y1;
        const cur={a,b,c,h,inC};
        if(prev&&(prev.inC||cur.inC)){const P3=(q,y)=>[q[0],y,q[1]];const L=sd>0;   // keep the faces pointing out whichever side we are on
          const f=(A,B,C,D,k)=>L?quad(A,B,C,D,k):quad(A,D,C,B,k);
          f(P3(prev.a,prev.h),P3(cur.a,cur.h),P3(cur.a,cur.h+H),P3(prev.a,prev.h+H),cS);                 // face towards the road
          f(P3(prev.a,prev.h+H),P3(cur.a,cur.h+H),P3(cur.b,cur.h+H),P3(prev.b,prev.h+H),cT);            // top
          f(P3(prev.b,prev.h+H),P3(cur.b,cur.h+H),P3(cur.c,cur.h+0.01),P3(prev.c,prev.h+0.01),cD)}       // bevel down to the pavement
        prev=cur;if(st>=s1)break}}}
  g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();
  if(kerbGeoCache.size>40){const k=kerbGeoCache.keys().next().value;kerbGeoCache.get(k).dispose();kerbGeoCache.delete(k)}kerbGeoCache.set(key,g);return g}
let kerbBudget=1;   // at most one new set of kerbs is built per frame (and none in a frame that already painted a ground texture)
function kerbFor(m,i,j){if(!kerbMat)kerbMat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});let k=m.userData.kerb;if(!k){k=new THREE.Mesh(new THREE.BufferGeometry(),kerbMat);k.receiveShadow=true;k.renderOrder=2;k.visible=false;scene.add(k);m.userData.kerb=k}
  const key=i*100+j;if(!kerbGeoCache.has(key)){if(kerbBudget<=0){k.visible=false;return}kerbBudget--}k.geometry=kerbGeo(i,j);k.visible=true}
// ground cover close to the camera: tufts of grass blades, clover, the odd meadow flower, on lawns, parks and meadows (deterministic per 8 m cell)
const GC={cell:8,R:42,tufts:null,flow:null,lastX:1e9,lastY:1e9};
function gcInit(){const N=Math.round(4200*(Q.trees<1?0.5:1)),NF=Math.round(700*(Q.trees<1?0.5:1));
  const blades=[],col=[];const r=rnd(5);
  for(let b=0;b<7;b++){const a=r()*6.28,lean=0.12+r()*0.25,h=0.16+r()*0.2,w=0.022+r()*0.016,ox=Math.cos(a)*0.06*r(),oz=Math.sin(a)*0.06*r(),tx=ox+Math.cos(a)*lean*h,tz=oz+Math.sin(a)*lean*h,px=-Math.sin(a)*w,pz=Math.cos(a)*w;
    for(const[s1,s2]of[[1,-1],[-1,1]]){blades.push(ox+s1*px,0,oz+s1*pz,ox+s2*px,0,oz+s2*pz,tx,h,tz);col.push(0.11,0.18,0.045,0.11,0.18,0.045,0.3,0.44,0.11)}}   // both windings: lit the same from either side
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(blades,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();
  // blades are lit like the ground below them (normals up), so they do not flash dark when seen edge-on
  {const nn=g.attributes.normal;for(let i=0;i<nn.count;i++)nn.setXYZ(i,0,1,0)}
  const m=new THREE.MeshLambertMaterial({vertexColors:true});GC.tufts=new THREE.InstancedMesh(g,m,N);GC.tufts.setColorAt(0,new THREE.Color(1,1,1));GC.tufts.count=0;GC.tufts.frustumCulled=false;GC.tufts.receiveShadow=true;scene.add(GC.tufts);
  // a flower: a thin stem and a small head
  const fg=mergeGeos([{g:new THREE.CylinderGeometry(0.006,0.008,0.26,4),color:'#4f7a33',m:tm(0,0.13,0)},{g:new THREE.SphereGeometry(0.03,5,3),color:'#ffffff',m:tm(0,0.27,0,0,1,0.45,1)},{g:new THREE.SphereGeometry(0.012,4,2),color:'#e9c23a',m:tm(0,0.285,0)}]);
  GC.flow=new THREE.InstancedMesh(fg,new THREE.MeshLambertMaterial({vertexColors:true}),NF);GC.flow.setColorAt(0,new THREE.Color(1,1,1));GC.flow.count=0;GC.flow.frustumCulled=false;scene.add(GC.flow)}
// each 8 m cell is worked out once (cached), then the visible cells are just copied into the instance buffers: cheap while you move
const gcCache=new Map();
function gcCell(i,j){const key=i*4096+j;let c=gcCache.get(key);if(c)return c;
  const C0=GC.cell,T=W.TY,r=rnd((i*7919+j*104729)|0),M=new THREE.Matrix4(),q=new THREE.Quaternion(),v=new THREE.Vector3(),sc=new THREE.Vector3(),col=new THREE.Color(),up=new THREE.Vector3(0,1,0);
  const tm2=[],tc=[],fm=[],fc=[];
  for(let k=0;k<(Q.trees<1?9:16);k++){const x=(i+r())*C0,y=(j+r())*C0,t=W.at(x,y);if(t!==T.GRASS&&t!==T.PARK)continue;if(W.reg&&W.reg.forestAt&&y>RY0&&W.reg.forestAt(x,y)>0.75&&r()<0.5)continue;
    const s=0.7+r()*0.8;q.setFromAxisAngle(up,r()*6.28);v.set(x,W.hillAt(x,y)+0.02,y);sc.set(s,s,s);M.compose(v,q,sc);tm2.push(...M.elements);
    const dry=r()<0.12?0.35:0,lv=0.85+r()*0.3;tc.push(lv*(1+dry*1.1),lv*(1+dry*0.25),lv*(1-dry*0.3))}
  const fl=(W.at((i+0.5)*C0,(j+0.5)*C0)===T.PARK||(j+0.5)*C0>RY0)?4:1.2;
  for(let k=0;k<fl;k++){const x=(i+r())*C0,y=(j+r())*C0,t=W.at(x,y);if(t!==T.GRASS&&t!==T.PARK)continue;const cl=r();col.set(cl<0.45?'#ffffff':cl<0.7?'#ffe14d':cl<0.85?'#b58be0':'#ff8fb0');
    for(let m2=0;m2<3;m2++){const xx=x+(r()-0.5)*1.4,yy=y+(r()-0.5)*1.4;if(W.at(xx,yy)!==t)continue;const s=0.7+r()*0.6;v.set(xx,W.hillAt(xx,yy),yy);q.setFromAxisAngle(up,r()*6.28);sc.set(s,s,s);M.compose(v,q,sc);fm.push(...M.elements);fc.push(col.r,col.g,col.b)}}
  c={tm:new Float32Array(tm2),tc:new Float32Array(tc),fm:new Float32Array(fm),fc:new Float32Array(fc)};
  if(gcCache.size>900)gcCache.delete(gcCache.keys().next().value);gcCache.set(key,c);return c}
function gcUpdate(){if(!Q.trees)return;if(!GC.tufts)gcInit();const f=camFocus();
  if(camAlt>30){GC.tufts.visible=GC.flow.visible=false;return}GC.tufts.visible=GC.flow.visible=true;
  const C0=GC.cell,ci=Math.floor(f.x/C0),cj=Math.floor(f.y/C0);if(ci===GC.lastX&&cj===GC.lastY)return;GC.lastX=ci;GC.lastY=cj;
  const R=Math.ceil(GC.R/C0),TM=GC.tufts.instanceMatrix.array,TC=GC.tufts.instanceColor?GC.tufts.instanceColor.array:null,FM=GC.flow.instanceMatrix.array,FC=GC.flow.instanceColor?GC.flow.instanceColor.array:null;
  const NT=GC.tufts.instanceMatrix.count,NF=GC.flow.instanceMatrix.count;let n=0,nf=0;let newCells=0;
  for(let dj=-R;dj<=R;dj++)for(let di=-R;di<=R;di++){if(di*di+dj*dj>R*R+1)continue;const key=(ci+di)*4096+(cj+dj);if(!gcCache.has(key)){if(newCells>=24)continue;newCells++}const c=gcCell(ci+di,cj+dj);
    const kt=Math.min(c.tm.length/16,NT-n);if(kt>0){TM.set(c.tm.subarray(0,kt*16),n*16);if(TC)TC.set(c.tc.subarray(0,kt*3),n*3);n+=kt}
    const kf=Math.min(c.fm.length/16,NF-nf);if(kf>0){FM.set(c.fm.subarray(0,kf*16),nf*16);if(FC)FC.set(c.fc.subarray(0,kf*3),nf*3);nf+=kf}}
  if(newCells>=24){GC.lastX=GC.lastY=1e9}   // more to work out: carry on next frame
  GC.tufts.count=n;GC.flow.count=nf;GC.tufts.instanceMatrix.needsUpdate=true;GC.flow.instanceMatrix.needsUpdate=true;if(GC.tufts.instanceColor)GC.tufts.instanceColor.needsUpdate=true;if(GC.flow.instanceColor)GC.flow.instanceColor.needsUpdate=true}
function camFocus(){if(R3.scope&&R3.scope.on&&R3.scope.focus)return R3.scope.focus;return cam.target||{x:600,y:640}}
/* ---------- the Tegernsee valley: terrain colours, the displaced ground, the mountains beyond the map edge ---------- */
const RY0=W.RY0||W.MAP,MAPH=W.MAPH||W.MAP;
let terrCv=null;
// sun-lit relief: meadow, mixed forest on the slopes, alpine pasture higher up, rock where it is steep, snow on the highest tops
function terrainColour(x,y,h,gx,gy){const sl=Math.hypot(gx,gy),f=W.reg&&W.reg.forestAt?W.reg.forestAt(x,y):0.5;
  let r,g,b;const mix=(c1,c2,t)=>[c1[0]+(c2[0]-c1[0])*t,c1[1]+(c2[1]-c1[1])*t,c1[2]+(c2[2]-c1[2])*t];
  let c=[124,154,85];
  const forest=f>0.44&&h<150?smooth(0.44,0.52,f)*(1-smooth(110,160,h)):0;
  c=mix(c,[66,100,52],forest*0.9);
  c=mix(c,[160,170,102],smooth(115,165,h)*(1-forest));          // alpine pasture
  c=mix(c,[156,150,140],Math.max(smooth(0.7,1.05,sl),smooth(170,205,h)));   // rock and scree
  c=mix(c,[240,243,246],smooth(208,228,h)*(1-smooth(0.9,1.3,sl)));   // snow on the tops
  const n=[-gx,-gy,1],l=Math.hypot(n[0],n[1],n[2]);const L=[-0.55,0.45,0.7],ll=Math.hypot(L[0],L[1],L[2]);
  const d=(n[0]*L[0]+n[1]*L[1]+n[2]*L[2])/(l*ll);const sh=0.8+0.3*Math.max(0,d);
  [r,g,b]=c;return[r*sh,g*sh,b*sh]}
function terrainCanvas(){if(terrCv)return terrCv;const S=2,N=W.MAP/S,H=(MAPH-RY0)/S;const c=document.createElement('canvas');c.width=N;c.height=H;const g=c.getContext('2d');const img=g.createImageData(N,H),d=img.data;
  const T=W.terrainAt;
  for(let j=0;j<H;j++)for(let i=0;i<N;i++){const x=i*S+1,y=RY0+j*S+1;const h=T(x,y);const k=(j*N+i)*4;if(h<0.25){d[k+3]=0;continue}
    const gx=(T(x+2,y)-T(x-2,y))/4,gy=(T(x,y+2)-T(x,y-2))/4;const col=terrainColour(x,y,h,gx,gy);d[k]=col[0];d[k+1]=col[1];d[k+2]=col[2];d[k+3]=Math.round(255*smooth(0.25,2.5,h))}
  g.putImageData(img,0,0);terrCv=c;return c}
// a chunk of ground follows the terrain (flat everywhere north of the valley)
function dispChunk(m,i,j){const flat=(j+1)*CHUNK<=RY0+1;if(flat&&!m.userData.disp)return;const pa=m.geometry.attributes.position,x0=(i+0.5)*CHUNK,z0=(j+0.5)*CHUNK;let any=false;
  for(let k=0;k<pa.count;k++){const h=flat?0:W.terrainAt(x0+pa.getX(k),z0-pa.getY(k));pa.setZ(k,h);if(h>0.02)any=true}
  pa.needsUpdate=true;m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();m.userData.disp=any}
let overview2=null;
function buildOverview2(){const N=Math.round((Q.overview||4096)/2);const c=document.createElement('canvas');c.width=c.height=N;const g=c.getContext('2d');drawGround(g,0,RY0,W.MAP,N/W.MAP,false);
  const sm=document.createElement('canvas');sm.width=sm.height=768;sm.getContext('2d').drawImage(c,0,0,768,768);overview2=sm;R3.overview2=sm;return c}
// the region's base plane (seen from high up, under the detailed chunks) and the mountains beyond the map edge
function regionGround(){if(MAPH<=RY0)return;
  const ov=buildOverview2();const t=new THREE.CanvasTexture(ov);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=maxAniso;renderer.initTexture&&renderer.initTexture(t);t.image={width:ov.width,height:ov.height};ov.width=ov.height=1;
  const SEG=250,g=new THREE.PlaneGeometry(W.MAP,MAPH-RY0,SEG,SEG);const pa=g.attributes.position;
  for(let k=0;k<pa.count;k++){const x=W.MAP/2+pa.getX(k),z=(RY0+MAPH)/2-pa.getY(k);const h=W.terrainAt(x,z);pa.setZ(k,h>0.05?h-0.9:-0.1)}
  g.computeVertexNormals();
  const mat=new THREE.MeshLambertMaterial({map:t,alphaTest:0.5,emissive:new THREE.Color('#1a1d18')});mat.onBeforeCompile=sh=>cloudInject(sh,'#include <map_fragment>');mat.customProgramCacheKey=()=>'baseCloudE';
  const base=new THREE.Mesh(g,mat);base.rotation.x=-Math.PI/2;base.position.set(W.MAP/2,0,(RY0+MAPH)/2);base.receiveShadow=true;scene.add(base);
  // beyond the edge: a ring of mountains (and low hills in the north), coloured like the slopes inside, fading into the haze
  const X0=-1800,X1=W.MAP+1800,Z0=RY0-400,Z1=MAPH+1900,ST=40,nx=Math.round((X1-X0)/ST),nz=Math.round((Z1-Z0)/ST);
  const pos=[],col=[],idx=[],vid=new Int32Array((nx+1)*(nz+1)).fill(-1);
  const inside=(x,z)=>x>ST&&x<W.MAP-ST&&z>RY0+ST&&z<MAPH-ST;
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){const x=X0+i*ST,z=Z0+j*ST;if(inside(x,z))continue;const h=W.terrainOut(x,z);
    const gx=(W.terrainOut(x+ST,z)-W.terrainOut(x-ST,z))/(2*ST),gy=(W.terrainOut(x,z+ST)-W.terrainOut(x,z-ST))/(2*ST);const c=terrainColour(x,z,Math.max(h,0.3),gx,gy);
    vid[j*(nx+1)+i]=pos.length/3;pos.push(x,h-(x>=0&&x<=W.MAP&&z<=MAPH?1.5:0.6),z);col.push(c[0]/255,c[1]/255,c[2]/255)}
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=vid[j*(nx+1)+i],b=vid[j*(nx+1)+i+1],c=vid[(j+1)*(nx+1)+i],d=vid[(j+1)*(nx+1)+i+1];if(a<0||b<0||c<0||d<0)continue;idx.push(a,c,b,b,c,d)}
  const bg=new THREE.BufferGeometry();bg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));const cc=new THREE.Float32BufferAttribute(col,3);
  for(let k=0;k<cc.count;k++){const c=new THREE.Color(cc.getX(k),cc.getY(k),cc.getZ(k)).convertSRGBToLinear();cc.setXYZ(k,c.r,c.g,c.b)}bg.setAttribute('color',cc);bg.setIndex(idx);bg.computeVertexNormals();
  const back=new THREE.Mesh(bg,new THREE.MeshLambertMaterial({vertexColors:true,emissive:new THREE.Color('#1a1d18')}));back.receiveShadow=false;scene.add(back)}

function detailTexture(){
  // close-up detail tiled over the ground (one tile = 4 m, aligned with the world): R asphalt aggregate, G paving slabs (0.5 m, the same grid as the
  // pavement pattern), B grass blades; the aggregate doubles as plain grain for everything else (no alpha: canvas would mangle it)
  const n=256,c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d');const r=rnd(31);
  const ch=fn=>{const cv=document.createElement('canvas');cv.width=cv.height=n;const q=cv.getContext('2d');q.fillStyle='rgb(128,128,128)';q.fillRect(0,0,n,n);fn(q);return q.getImageData(0,0,n,n).data};
  const wrap=(q,f)=>{for(const ox of[-n,0,n])for(const oy of[-n,0,n]){q.save();q.translate(ox,oy);f();q.restore()}};
  const A=ch(q=>{for(let i=0;i<5200;i++){const v=Math.floor(60+r()*150),x=r()*n,y=r()*n,s=0.8+r()*r()*3.2;q.fillStyle=`rgb(${v},${v},${v})`;wrap(q,()=>{q.beginPath();q.ellipse(x,y,s,s*(0.6+r()*0.4),r()*3,0,7);q.fill()})}
    for(let i=0;i<300;i++){q.fillStyle='rgba(20,20,20,.5)';q.fillRect(r()*n,r()*n,1,1)}});
  const S=32;const G=ch(q=>{for(let y=0;y<n;y+=S)for(let x=0;x<n;x+=S){const v=Math.floor(118+r()*26);q.fillStyle=`rgb(${v},${v},${v})`;q.fillRect(x,y,S,S);for(let k=0;k<40;k++){const w=Math.floor(v+(r()-0.5)*40);q.fillStyle=`rgb(${w},${w},${w})`;q.fillRect(x+r()*S,y+r()*S,1+r()*1.5,1+r()*1.5)}}
    q.fillStyle='rgb(40,40,40)';for(let k=0;k<n;k+=S){q.fillRect(k,0,1.6,n);q.fillRect(0,k,n,1.6)}q.fillStyle='rgb(160,160,160)';for(let k=0;k<n;k+=S){q.fillRect(k+1.6,0,0.8,n);q.fillRect(0,k+1.6,n,0.8)}});
  const B=ch(q=>{q.lineCap='round';for(let i=0;i<3800;i++){const v=Math.floor(r()<0.55?50+r()*60:170+r()*70),x=r()*n,y=r()*n,l=3+r()*7,a=-Math.PI/2+(r()-0.5)*1.4;q.strokeStyle=`rgb(${v},${v},${v})`;q.lineWidth=0.7+r()*0.9;
      wrap(q,()=>{q.beginPath();q.moveTo(x,y);q.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);q.stroke()})}
    for(let i=0;i<60;i++){const x=r()*n,y=r()*n;q.fillStyle=r()<0.5?'rgba(250,250,240,.9)':'rgba(255,230,90,.9)';wrap(q,()=>{q.beginPath();q.arc(x,y,1.2,0,7);q.fill()})}});   // the odd daisy / buttercup
  const img=g.createImageData(n,n);const v=new Float32Array(n*n);for(let i=0;i<n*n;i++)v[i]=r();
  for(let i=0;i<n*n;i++){const y=Math.floor(i/n),x=i%n;let sm=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)sm+=v[((y+dy+n)%n)*n+(x+dx+n)%n];
    img.data[i*4]=A[i*4];img.data[i*4+1]=G[i*4];img.data[i*4+2]=B[i*4];img.data[i*4+3]=255;void sm}
  g.putImageData(img,0,0);const t=new THREE.CanvasTexture(c);t.premultiplyAlpha=false;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t}
function groundMaterial(){
  const m=new THREE.MeshLambertMaterial({alphaTest:0.5,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  m.onBeforeCompile=sh=>{sh.uniforms.uDetail=U.detail;sh.uniforms.uWet=U.wet;sh.uniforms.uWetSky=U.wetSky;sh.fragmentShader='uniform sampler2D uDetail;uniform float uWet;uniform vec3 uWetSky;\n'+sh.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nfloat wetHard=0.0;\n#ifdef USE_MAP\nvec4 D4=texture2D(uDetail,vMapUv*25.0);float dtl=D4.r;{vec3 tc=diffuseColor.rgb;float L=dot(tc,vec3(0.3,0.59,0.11)),mx0=max(tc.r,max(tc.g,tc.b)),sat=(mx0-min(tc.r,min(tc.g,tc.b)))/max(mx0,0.001),grn=tc.g-max(tc.r,tc.b);float near=1.0-smoothstep(28.0,85.0,length(vViewPosition));float wG=smoothstep(0.015,0.06,grn);float grey=(1.0-wG)*(1.0-smoothstep(0.18,0.32,sat));float wA=grey*(1.0-smoothstep(0.1,0.17,L));float wW=grey*smoothstep(0.24,0.36,L)*(1.0-smoothstep(0.62,0.72,L));float wO=max(0.0,1.0-wG-wA-wW);float f=wA*(0.62+0.76*D4.r)+wW*(0.55+0.9*D4.g)+wG*(0.5+1.0*D4.b)+wO*(0.86+0.28*D4.r);diffuseColor.rgb*=mix(0.97+0.06*D4.r,f,near);}{vec3 tc=diffuseColor.rgb;float mx=max(tc.r,max(tc.g,tc.b));float rs=(mx-min(tc.r,min(tc.g,tc.b)))/max(mx,0.001);wetHard=1.0-smoothstep(0.3,0.55,rs);}float puddle=uWet*wetHard*smoothstep(0.35,0.75,texture2D(uDetail,vMapUv*6.0).r);diffuseColor.rgb*=1.0-0.3*uWet*(0.4+0.6*wetHard)-0.25*puddle;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(0.3,0.59,0.11))),0.3*uWet);\n#endif').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n{float fr=pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),4.0);totalEmissiveRadiance+=uWetSky*uWet*wetHard*(0.03+0.55*fr)*(0.5+texture2D(uDetail,vMapUv*6.0).r);}');cloudInject(sh,'#include <map_fragment>')};
  m.customProgramCacheKey=()=>'ground';return m;
}
let waterMat=null,regWater=null;
// the lake and the rivers in the south: the same water, its own shore distances, a little clearer and greener
function regWaterMat(){if(regWater)return regWater;const u=Object.assign({},waterMat.uniforms,{dist:{value:waterDistanceTexture(0,RY0,W.MAP,1000)},dOff:{value:new THREE.Vector2(0,RY0)},dSize:{value:new THREE.Vector2(W.MAP,MAPH-RY0)},deep:{value:new THREE.Color('#1b5865')},shallow:{value:new THREE.Color('#4fa399')}});
  regWater=new THREE.ShaderMaterial({uniforms:u,fog:true,side:THREE.DoubleSide,vertexShader:waterMat.vertexShader,fragmentShader:waterMat.fragmentShader});return regWater}
function waterDistanceTexture(X0,Y0,SZ,NN){
  // distance to the shore (chamfer transform) for colour depth and foam
  X0=X0||0;Y0=Y0||0;SZ=SZ||W.MAP;const N=NN||600,s=SZ/N,d=new Float32Array(N*N);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const g=W.waterMask[Math.floor(Y0+y*s+1)*W.MAP+Math.floor(X0+x*s+1)];d[y*N+x]=g?1e6:0}
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const i=y*N+x;if(!d[i])continue;let v=d[i];if(x>0)v=Math.min(v,d[i-1]+1);if(y>0)v=Math.min(v,d[i-N]+1);if(x>0&&y>0)v=Math.min(v,d[i-N-1]+1.414);if(x<N-1&&y>0)v=Math.min(v,d[i-N+1]+1.414);d[i]=v}
  for(let y=N-1;y>=0;y--)for(let x=N-1;x>=0;x--){const i=y*N+x;if(!d[i])continue;let v=d[i];if(x<N-1)v=Math.min(v,d[i+1]+1);if(y<N-1)v=Math.min(v,d[i+N]+1);if(x<N-1&&y<N-1)v=Math.min(v,d[i+N+1]+1.414);if(x>0&&y<N-1)v=Math.min(v,d[i+N-1]+1.414);d[i]=v}
  const data=new Uint8Array(N*N*4);for(let i=0;i<N*N;i++){const v=Math.round(clamp(d[i]*s/24,0,1)*255);data[i*4]=data[i*4+1]=data[i*4+2]=v;data[i*4+3]=255}
  const t=new THREE.DataTexture(data,N,N,THREE.RGBAFormat);t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;
}
function buildGround(){
  const ov=buildOverview();const t=new THREE.CanvasTexture(ov);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=maxAniso;renderer.initTexture&&renderer.initTexture(t);t.image={width:ov.width,height:ov.height};ov.width=ov.height=1;
  const baseMat=new THREE.MeshLambertMaterial({map:t,alphaTest:0.5});baseMat.onBeforeCompile=sh=>cloudInject(sh,'#include <map_fragment>');baseMat.customProgramCacheKey=()=>'baseCloud';
  const base=new THREE.Mesh(new THREE.PlaneGeometry(W.MAP,W.MAP),baseMat);base.rotation.x=-Math.PI/2;base.position.set(W.MAP/2,-0.1,W.MAP/2);base.receiveShadow=true;scene.add(base);
  // the green beyond the map edge: a frame around the map (not under it, so holes in the ground, like the railway cutting, stay open)
  for(const[cx,cz,w,d]of[[W.MAP/2,-1000,6000,2000],[W.MAP/2,MAPH+1000,6000,2000],[-1000,MAPH/2,2000,MAPH],[W.MAP+1000,MAPH/2,2000,MAPH]]){const outer=new THREE.Mesh(new THREE.PlaneGeometry(w,d),lam('#7a9f50'));outer.rotation.x=-Math.PI/2;outer.position.set(cx,-0.2,cz);scene.add(outer)}
  regionGround();
  U.detail.value=detailTexture();
  for(let i=0;i<20;i++){const m=new THREE.Mesh(new THREE.PlaneGeometry(CHUNK,CHUNK,25,25),groundMaterial());m.rotation.x=-Math.PI/2;m.receiveShadow=true;m.visible=false;m.userData.key=-1;m.renderOrder=1;scene.add(m);chunkMeshes.push(m)}
  // the Isar: animated waves, sun glints, sky reflection, foam along the banks
  const uni=THREE.UniformsUtils.merge([THREE.UniformsLib.fog,{deep:{value:new THREE.Color('#22636b')},shallow:{value:new THREE.Color('#4f9f9b')},sky:{value:new THREE.Color('#bcd6ea')},sunDir:{value:new THREE.Vector3(0,1,0)},sunCol:{value:new THREE.Color('#ffffff')},night:{value:0},dist:{value:null},dOff:{value:new THREE.Vector2(0,0)},dSize:{value:new THREE.Vector2(W.MAP,W.MAP)}}]);
  uni.time=U.time;uni.dist.value=waterDistanceTexture();
  waterMat=new THREE.ShaderMaterial({uniforms:uni,fog:true,side:THREE.DoubleSide,
    vertexShader:'varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){vec4 wp=modelMatrix*vec4(position,1.0);vW=wp.xyz;vec4 mvPosition=viewMatrix*wp;gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader:`uniform float time;uniform vec3 deep;uniform vec3 shallow;uniform vec3 sky;uniform vec3 sunDir;uniform vec3 sunCol;uniform float night;uniform sampler2D dist;varying vec3 vW;
#include <fog_pars_fragment>
float LO;
float H(vec2 p){p.y+=time*1.4;return sin(p.x*0.31+time*1.3)*0.5+sin(p.y*0.43-time*1.1+p.x*0.12)*0.4+(sin((p.x+p.y)*0.97+time*2.6)*0.18+sin((p.x*1.9-p.y*1.3)-time*3.4)*0.1)*LO+sin((p.x*3.7+p.y*2.9)+time*4.1)*0.05*LO*LO;}
uniform vec2 dOff;uniform vec2 dSize;
void main(){vec2 p=vW.xz;float d=texture2D(dist,(p-dOff)/dSize).r;float camD=length(cameraPosition-vW);LO=1.0-smoothstep(25.0,110.0,camD);   // fine ripples fade with distance (no moiré far out)
  vec3 n=normalize(vec3(H(p-vec2(0.35,0.0))-H(p+vec2(0.35,0.0)),0.9+smoothstep(80.0,400.0,camD)*1.6,H(p-vec2(0.0,0.35))-H(p+vec2(0.0,0.35))));
  vec3 v=normalize(cameraPosition-vW);float fres=pow(1.0-max(dot(n,v),0.0),3.0);
  vec3 col=mix(shallow,deep,smoothstep(0.0,0.7,d));col=mix(col,sky,0.18+0.55*fres);
  vec3 r=reflect(-v,n);float sp=pow(max(dot(r,normalize(sunDir)),0.0),140.0);col+=sunCol*sp*1.6;
  float foam=(1.0-smoothstep(0.0,0.09,d))*(0.55+0.45*sin(d*90.0-time*2.2+p.y*0.05));col=mix(col,vec3(0.9,0.93,0.92)*(1.0-0.6*night),clamp(foam,0.0,1.0)*0.55);
  gl_FragColor=vec4(col,1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`});
  for(const w of W.draw.water){const sh=new THREE.Shape(w.outer.map(p=>new THREE.Vector2(p[0],p[1])));for(const h of w.holes)sh.holes.push(new THREE.Path(h.map(p=>new THREE.Vector2(p[0],p[1]))));
    const g=new THREE.ShapeGeometry(sh);g.rotateX(Math.PI/2);const south=w.lake||w.reg;const m=new THREE.Mesh(g,south?regWaterMat():waterMat);m.position.y=w.river?W.ISAR_Y:w.reg?-0.05:-0.04;scene.add(m)}
}

/* ---------- buildings ---------- */
// facade textures: one window bay (3.1 m × 3.2 m). Alpha 0.5 marks glass (lit at night, reflects the sky by day).
function glass(g,x,y,w,h,top,bot){   // drawn opaque; the facade pass gives glass its alpha 0.5 afterwards (no noisy half-transparent gradients)
  const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,top);gr.addColorStop(1,bot);g.fillStyle=gr;g.fillRect(x,y,w,h);
  const sh=g.createLinearGradient(x,y,x+w,y+h);sh.addColorStop(0,'rgba(255,255,255,.2)');sh.addColorStop(0.4,'rgba(255,255,255,0)');sh.addColorStop(0.55,'rgba(255,255,255,.12)');sh.addColorStop(0.7,'rgba(255,255,255,0)');g.fillStyle=sh;g.fillRect(x,y,w,h)}
// Each facade style is a list of layers drawn twice: once in colour (near-white, tinted by the building colour) and once as a
// height map that becomes a normal map, so window reveals, sills, lintels, bricks and mullions catch the sun.
// Alpha codes: 0.5 = glass (lit at night, reflects the sky), 0.85 = stone/frames that keep their own colour (not tinted).
function facadeLayers(style,r){
  const L=[];const R=(x,y,w,h,col,ht,k)=>L.push({x,y,w,h,col,ht,k:k||0});   // k: 0 tinted wall, 1 untinted, 2 glass, 3 colour only (shadow), 4 height only
  if(style===0){   // Munich Altbau: plaster, window surround, lintel, sill, Kreuzstock window, floor band
    R(0,0,128,128,'#f3eee5',0.5);R(0,114,128,7,'#e7ddcb',0.72);R(0,121,128,3,'rgba(40,30,20,.16)',0.42,3);
    R(33,21,62,82,'#f7f3ec',0.6,1);R(28,12,72,9,'#efe8db',0.82,1);R(31,10,66,3,'#f6f1e8',0.9,1);R(33,21,62,4,'rgba(40,30,20,.18)',0.5,3);
    R(39,27,50,70,'#fbfaf6',0.42,1);R(43,31,42,62,'',0.16,2);R(62,31,4,62,'#fbfaf6',0.4,1);R(43,50,42,4,'#fbfaf6',0.4,1);
    R(35,97,58,5,'#e2d7c4',0.88,1);R(37,102,54,3,'rgba(40,30,20,.2)',0.45,3);
    R(42,105,2,9,'rgba(60,50,40,.06)',0.5,3);R(84,105,2,9,'rgba(60,50,40,.06)',0.5,3);
  }else if(style===1){   // post-war plaster: plain wall, deep reveal, white frame, shutter box, slim sill
    R(0,0,128,128,'#f1f1ee',0.5);R(24,29,80,63,'#cfcfca',0.26,1);R(27,32,74,57,'#ffffff',0.34,1);R(30,35,68,51,'',0.12,2);R(62,35,4,51,'#ffffff',0.32,1);
    R(30,35,68,6,'rgba(50,50,50,.28)',0.3,3);R(21,92,86,4,'#c9c9c4',0.7,1);R(23,96,82,3,'rgba(0,0,0,.18)',0.45,3);
  }else if(style===2){   // office curtain wall: spandrel panel, glass, raised mullions and transom
    R(0,0,128,128,'#e7eaee',0.55);R(0,26,128,102,'',0.3,2);for(const x of[0,62,124])R(x,22,4,106,'#d5dade',0.66,1);R(0,21,128,5,'#c4cad0',0.68,1);R(0,26,128,2,'rgba(0,0,0,.12)',0.5,3);
  }else if(style===4||style===5){   // Upper Bavarian: plaster (4) or timber boards (5), a small window in a painted surround, green shutters, geraniums in a box under the sill
    if(style===4){R(0,0,128,128,'#f5f2eb',0.5);R(33,17,62,86,'#e6d8bc',0.55)}else{R(0,0,128,128,'#f3efe8',0.5);for(let y=4;y<128;y+=11)R(0,y,128,1.6,'#c9bfb0',0.38)}
    R(41,25,46,70,'#fbfaf5',0.47,1);R(45,29,38,62,'',0.14,2);R(62,29,4,62,'#fbfaf5',0.43,1);R(45,54,38,4,'#fbfaf5',0.43,1);
    for(const sx of[23,89]){R(sx,25,16,70,'#3e6a45',0.62,1);for(let y=29;y<92;y+=6)R(sx+1.5,y,13,2,'#2f5636',0.56,1)}
    R(39,95,50,4,'#ddd5c5',0.82,1);R(41,99,46,10,'#6b472b',0.72,1);R(41,97,46,3,'#3f7a3a',0.74,1);
    for(let i=0;i<9;i++)R(42+i*5,91+(i%3),4.4,6,i%2?'#e2505e':'#cf2b37',0.77,1);
  }else if(style===6){   // barn and boathouse: vertical boards, a few darker, the gaps between them
    R(0,0,128,128,'#efe9df',0.5);for(let x=0;x<128;x+=12.8){R(x,0,1.4,128,'#b8ad9e',0.36);if(r()<0.3)R(x+1.4,0,11.4,128,'#e2d9cb',0.48)}R(0,60,128,4,'#d8cfc0',0.6);
  }else{   // brick with stone dressings
    R(0,0,128,128,'#ffffff',0.55);L.push({brick:true});
    R(34,20,60,78,'#f2eee6',0.62,1);R(30,14,68,7,'#ebe5d9',0.82,1);R(40,26,48,66,'#f8f6f0',0.42,1);R(43,29,42,60,'',0.15,2);R(62,29,4,60,'#f8f6f0',0.4,1);R(43,46,42,4,'#f8f6f0',0.4,1);
    R(32,98,64,6,'#e6e0d4',0.86,1);R(34,104,60,3,'rgba(0,0,0,.18)',0.45,3);
  }
  return L;
}
function drawFacade(g,style,mode,r){   // mode 'col' | 'ht'
  const L=facadeLayers(style,r);let first=true;
  for(const l of L){if(!first&&mode==='col'&&l===L[1]&&style!==2)speck(g,520,128,r,['rgba(0,0,0,.035)','rgba(255,255,255,.06)','rgba(90,70,50,.03)'],1.6);first=false;
    if(l.brick){if(mode==='col'){g.fillStyle='rgba(0,0,0,.16)';for(let y=0;y<128;y+=8){g.fillRect(0,y,128,1.2);const o=(y/8)%2?0:8;for(let x=o;x<128;x+=16)g.fillRect(x,y,1.2,8)}
        for(let y=0;y<128;y+=8)for(let x=((y/8)%2?0:8)-16;x<128;x+=16){const v=r();g.fillStyle=v<0.3?'rgba(0,0,0,.06)':v>0.8?'rgba(255,255,255,.08)':'rgba(0,0,0,0)';g.fillRect(x+1.2,y+1.2,14.8,6.8)}}
      else{g.fillStyle='rgb(102,102,102)';for(let y=0;y<128;y+=8){g.fillRect(0,y,128,1.2);const o=(y/8)%2?0:8;for(let x=o;x<128;x+=16)g.fillRect(x,y,1.2,8)}}continue}
    if(mode==='col'){if(l.k===4)continue;
      if(l.k===2){glass(g,l.x,l.y,l.w,l.h,style===2?'#6f8aa3':'#56708a',style===2?'#2f4052':'#27323e');continue}
      g.fillStyle=l.col;g.fillRect(l.x,l.y,l.w,l.h);
    }else{if(l.k===3)continue;const v=Math.round(l.ht*255);g.fillStyle='rgb('+v+','+v+','+v+')';g.fillRect(l.x,l.y,l.w,l.h)}
  }
  if(mode==='col'){
    // weathering: plaster grain, faint streaks
    // untinted stone and frames: alpha 0.85 (the glass keeps 0.5)
    const sc=g.getTransform?g.getTransform().a:1,N=Math.round(128*sc),img=g.getImageData(0,0,N,N),d=img.data;
    const mask=document.createElement('canvas');mask.width=mask.height=N;const mg=mask.getContext('2d');mg.scale(sc,sc);
    for(const l of L){if(l.brick||l.k>2)continue;mg.fillStyle=l.k===1?'#fff':l.k===2?'rgb(0,0,255)':'#000';mg.fillRect(l.x,l.y,l.w,l.h)}
    const md=mg.getImageData(0,0,N,N).data;for(let i=0;i<d.length;i+=4){if(md[i+2]>128&&md[i]<128)d[i+3]=128;else if(md[i]>128)d[i+3]=217}
    g.putImageData(img,0,0);
  }
}
function heightToNormal(hc,strength){
  const N=hc.width,src=hc.getContext('2d').getImageData(0,0,N,N).data,out=document.createElement('canvas');out.width=out.height=N;const og=out.getContext('2d'),img=og.createImageData(N,N),d=img.data;
  const H=(x,y)=>src[(((y+N)%N)*N+((x+N)%N))*4]/255;const k=strength*N/128;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const dx=(H(x+1,y)-H(x-1,y))*k,dy=(H(x,y+1)-H(x,y-1))*k;let nx=-dx,ny=dy,nz=1;const l=Math.hypot(nx,ny,nz);const i=(y*N+x)*4;d[i]=(nx/l*0.5+0.5)*255;d[i+1]=(ny/l*0.5+0.5)*255;d[i+2]=(nz/l*0.5+0.5)*255;d[i+3]=255}
  og.putImageData(img,0,0);const t=new THREE.CanvasTexture(out);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t;
}
function facadeTex(style){
  const F=Q.facade||256;return canvasTex(F,F,(g)=>{g.scale(F/128,F/128);drawFacade(g,style,'col',rnd(style*13+5))},true);
}
function facadeNormal(style){
  const F=Q.facade||256;const c=document.createElement('canvas');c.width=c.height=F;const g=c.getContext('2d');g.scale(F/128,F/128);drawFacade(g,style,'ht',rnd(style*13+5));
  // soften the edges a touch so the bevels read as rounded plaster rather than pixel steps
  const b=document.createElement('canvas');b.width=b.height=F;const bg=b.getContext('2d');bg.filter='blur('+(F/256)+'px)';bg.drawImage(c,0,0);
  return heightToNormal(bg.filter!=='none'?b:c,3.2);
}
// ground-floor shop fronts: 4 variants stacked vertically (each 128 px = 3.8 m); one bay = 4 m
// ground-floor shop fronts: 8 variants stacked vertically (each 128 px = 3.8 m); one bay = 4 m.
// Drawn opaque first (interiors, goods, reflections), then the glass areas get alpha 0.5 for the night lighting.
const SHOPS=[['BÄCKEREI','#6b4a2b','#f3e3c0','bakery'],['CAFÉ','#1f3d33','#e9dcb8','cafe'],['APOTHEKE','#f4f2ee','#c8202a','pharmacy'],['MODE','#202226','#f2efe8','fashion'],
  ['METZGEREI','#8a1f22','#f6efe4','butcher'],['KIOSK','#1f4f8a','#f6d45a','kiosk'],[null,null,null,'garage'],['FRISEUR','#3b2a4a','#efe6f2','salon']];
function shopTex(){
  const F=Math.min(2,(Q.facade||256)/128);const W0=128,H0=128*SHOPS.length;
  return canvasTex(128*F,H0*F,(g)=>{g.scale(F,F);const r=rnd(21);const glassR=[];
    const pane=(x,y,w,h,kind)=>{   // shop window: dark interior, shelves or goods, ceiling lights, a diagonal sheen
      const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,'#2b3036');gr.addColorStop(0.55,'#3c4249');gr.addColorStop(1,'#1c1f23');g.fillStyle=gr;g.fillRect(x,y,w,h);
      g.fillStyle='rgba(255,236,200,.35)';for(let i=0;i<3;i++)g.fillRect(x+w*(0.2+i*0.3)-4,y+3,8,2);
      if(kind==='bakery'||kind==='cafe'){g.fillStyle='#8a5a32';g.fillRect(x+2,y+h*0.62,w-4,4);for(let i=0;i<w/9;i++){g.fillStyle=['#d9a55a','#c98a3e','#e8c27a','#b57a3a'][Math.floor(r()*4)];g.beginPath();g.ellipse(x+5+i*9+r()*2,y+h*0.6,3.2,2,0,0,7);g.fill()}
        if(kind==='cafe'){for(let i=0;i<2;i++){g.fillStyle='#5a3a24';g.fillRect(x+w*(0.25+i*0.45),y+h*0.75,10,2);g.fillRect(x+w*(0.25+i*0.45)+4,y+h*0.75,2,h*0.25)}}}
      else if(kind==='pharmacy'){g.fillStyle='#e8eef0';for(let k=0;k<3;k++)g.fillRect(x+2,y+h*(0.3+k*0.22),w-4,2);for(let i=0;i<w/6;i++)for(let k=0;k<3;k++){g.fillStyle=['#f2f2f2','#c8e0f0','#f0d0d0','#d8ecd0'][Math.floor(r()*4)];g.fillRect(x+3+i*6,y+h*(0.3+k*0.22)-6,4,6)}}
      else if(kind==='fashion'){for(let i=0;i<3;i++){const cx=x+w*(0.22+i*0.28);g.fillStyle=['#b8352c','#e8e2d6','#2f4f7a','#c58b2b'][Math.floor(r()*4)];g.fillRect(cx-5,y+h*0.35,10,h*0.35);g.fillStyle='#d8c8b4';g.beginPath();g.arc(cx,y+h*0.3,3.2,0,7);g.fill();g.fillStyle='#55585c';g.fillRect(cx-0.6,y+h*0.7,1.2,h*0.3)}}
      else if(kind==='butcher'){g.fillStyle='#f2f2f0';g.fillRect(x+2,y+h*0.6,w-4,h*0.4);for(let i=0;i<w/8;i++){g.fillStyle=['#b8434a','#d06a6a','#9a2f34','#e8b0a0'][Math.floor(r()*4)];g.fillRect(x+4+i*8,y+h*0.62,6,5)}}
      else if(kind==='kiosk'){for(let k=0;k<4;k++)for(let i=0;i<w/5;i++){g.fillStyle=['#e8433a','#f6d45a','#3a8ad8','#f2f2f2','#4aa85a'][Math.floor(r()*5)];g.fillRect(x+2+i*5,y+h*(0.2+k*0.17),4,h*0.14)}}
      else if(kind==='salon'){g.fillStyle='#d8d2de';g.fillRect(x+4,y+h*0.25,w*0.3,h*0.4);g.fillStyle='#2b2b30';g.fillRect(x+w*0.5,y+h*0.55,10,h*0.2);g.fillRect(x+w*0.75,y+h*0.55,10,h*0.2)}
      const sh=g.createLinearGradient(x,y,x+w,y+h);sh.addColorStop(0,'rgba(255,255,255,.18)');sh.addColorStop(0.35,'rgba(255,255,255,.04)');sh.addColorStop(0.5,'rgba(255,255,255,.16)');sh.addColorStop(0.62,'rgba(255,255,255,.02)');sh.addColorStop(1,'rgba(255,255,255,.08)');g.fillStyle=sh;g.fillRect(x,y,w,h);
      glassR.push([x,y,w,h])};
    SHOPS.forEach(([name,bg,fg,kind],k)=>{const y0=k*128;
      g.fillStyle='#ddd6c9';g.fillRect(0,y0,W0,128);speck(g,160,128,r,['rgba(0,0,0,.04)','rgba(255,255,255,.06)'],1.5);g.fillStyle='#b9b2a5';g.fillRect(0,y0+118,W0,10);g.fillStyle='rgba(0,0,0,.12)';g.fillRect(0,y0+117,W0,1.5);
      if(kind==='garage'){g.fillStyle='#8f9296';g.fillRect(8,y0+30,112,88);g.fillStyle='rgba(0,0,0,.2)';for(let y=y0+33;y<y0+118;y+=5)g.fillRect(8,y,112,1);g.fillStyle='rgba(255,255,255,.08)';for(let y=y0+34;y<y0+118;y+=5)g.fillRect(8,y,112,1);
        g.fillStyle='#3a3d42';g.fillRect(8,y0+22,112,8);g.fillStyle='rgba(40,40,40,.25)';for(let i=0;i<5;i++)g.fillRect(14+r()*90,y0+60+r()*50,6+r()*10,2+r()*6);return}
      // fascia with the shop name
      g.fillStyle=bg;g.fillRect(4,y0+8,120,20);g.fillStyle='rgba(0,0,0,.25)';g.fillRect(4,y0+28,120,2);
      g.fillStyle=fg;g.font='700 15px "Barlow Condensed","Arial Narrow",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(name,64,y0+19);
      if(kind==='pharmacy'){g.fillStyle='#c8202a';g.fillRect(104,y0+10,16,16);g.fillStyle='#fff';g.font='700 14px serif';g.fillText('A',112,y0+19)}
      // awning on some
      if(kind==='bakery'||kind==='cafe'||kind==='butcher'){const ac=kind==='butcher'?'#8a1f22':kind==='cafe'?'#1f3d33':'#b8352c';for(let i=0;i<8;i++){g.fillStyle=i%2?ac:'#f1ede2';g.fillRect(4+i*15,y0+31,15,9)}g.fillStyle='rgba(0,0,0,.28)';g.fillRect(4,y0+40,120,3)}
      const top=kind==='bakery'||kind==='cafe'||kind==='butcher'?44:33;
      // frame, display window, door
      g.fillStyle='#2a2d33';g.fillRect(6,y0+top-2,116,118-top+2);
      pane(9,y0+top+1,74,112-top,kind);
      g.fillStyle='#2a2d33';g.fillRect(84,y0+top,3,118-top);
      g.fillStyle='#3a3026';g.fillRect(88,y0+top+1,30,117-top);pane(92,y0+top+5,22,48,kind);g.fillStyle='#c9b37a';g.fillRect(110,y0+top+60,2,9);
      g.fillStyle='rgba(0,0,0,.35)';g.fillRect(6,y0+115,116,3)});
    // glass gets alpha 0.5
    const N=Math.round(128*F),M=Math.round(H0*F),img=g.getImageData(0,0,N,M),d=img.data;
    for(const[x,y,w,h]of glassR){for(let yy=Math.round(y*F);yy<Math.round((y+h)*F);yy++)for(let xx=Math.round(x*F);xx<Math.round((x+w)*F);xx++)d[(yy*N+xx)*4+3]=128}
    g.putImageData(img,0,0);
  },true);
}
function roofTileNormal(){   // each row of tiles overlaps the one below: a ramp per row plus the gaps between tiles
  const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');g.scale(2,2);
  for(let row=0;row<4;row++){const y=row*16,o=(row%2)*8;const gr=g.createLinearGradient(0,y,0,y+16);gr.addColorStop(0,'rgb(70,70,70)');gr.addColorStop(0.85,'rgb(200,200,200)');gr.addColorStop(1,'rgb(60,60,60)');g.fillStyle=gr;g.fillRect(0,y,64,16);
    g.fillStyle='rgb(60,60,60)';for(let x=-8;x<64;x+=16)g.fillRect(x+o-0.5,y,1.5,15)}
  return heightToNormal(c,2.2);
}
function roofTileTex(){return canvasTex(128,128,(g)=>{g.scale(2,2);const w=64,h=64;const r=rnd(9);g.fillStyle='#ffffff';g.fillRect(0,0,w,h);for(let row=0;row<4;row++){const y=row*16,o=(row%2)*8;for(let x=-8;x<w;x+=16){const v=225+Math.floor(r()*30);g.fillStyle='rgb('+v+','+v+','+v+')';g.fillRect(x+o+1,y,14,14)}g.fillStyle='rgba(0,0,0,.35)';g.fillRect(0,y+14,w,2)}},true)}
function gravelTex(){return canvasTex(128,128,(g,w,h)=>{const r=rnd(3);g.fillStyle='#ffffff';g.fillRect(0,0,w,h);speck(g,2400,128,r,['#d9d9d9','#c4c4c4','#efefef','#b8b8b8'],1.6)},true)}
// soft occlusion towards the ground on walls (street level reads darker, like real light between houses)
// drifting cloud shadows on sunny days: soft patches of shade wander over streets, lawns, walls and roofs
const CLOUD_GLSL='uniform float uCloudK;uniform vec2 uCloudOff;varying vec2 vCW;\nfloat cH(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat cN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(cH(i),cH(i+vec2(1,0)),f.x),mix(cH(i+vec2(0,1)),cH(i+vec2(1,1)),f.x),f.y);}\nfloat cloudShade(){if(uCloudK<0.01)return 1.0;vec2 p=vCW*0.017+uCloudOff;float n=0.5+0.28*sin(p.x*1.3+sin(p.y*0.7))*sin(p.y*1.1+0.6*sin(p.x*0.9))+0.18*sin(p.x*2.9-p.y*1.7+1.3)*sin(p.y*2.3+p.x*0.8);float k=(step(0.56,n)+step(0.585,n)+step(0.61,n)+step(0.635,n))*0.25;return 1.0-uCloudK*0.42*k;}\n';
function cloudInject(sh,afterChunk){
  if(!Q.normals)return;sh.uniforms.uCloudK=U.cloudK;sh.uniforms.uCloudOff=U.cloudOff;
  sh.vertexShader='varying vec2 vCW;\n'+sh.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvCW=(modelMatrix*vec4(transformed,1.0)).xz;');
  sh.fragmentShader=CLOUD_GLSL+sh.fragmentShader.replace(afterChunk,afterChunk+'\ndiffuseColor.rgb*=cloudShade();');
}
function aoInject(sh){
  sh.vertexShader='varying float vWY;\n'+sh.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvWY=(modelMatrix*vec4(transformed,1.0)).y;');
  sh.fragmentShader='varying float vWY;\n'+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=mix(0.58,1.0,smoothstep(-0.2,5.5,vWY))*mix(1.0,0.93,smoothstep(0.0,1.0,1.0-vWY*0.25));');
  cloudInject(sh,'#include <color_fragment>');
}
const nightShader=(kind)=>sh=>{aoInject(sh);if(kind==='wall')sh.fragmentShader='#define WALL_KIND\n'+sh.fragmentShader;
  sh.uniforms.uLit=U.lit;sh.uniforms.uNightK=U.nightK;sh.uniforms.uShopK=U.shopK;sh.uniforms.uSkyRefl=U.skyRefl;
  sh.vertexShader='attribute float aSeed;\nvarying float vSeed;\n'+sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvSeed=floor(aSeed*997.0)+0.5;');
  const em=kind==='shop'
    ?'float fres=0.2+0.8*pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),3.0);totalEmissiveRadiance+=wGlass*(vec3(1.0,0.78,0.5)*uShopK*0.6*step(0.25,hh(vec2(floor(vMapUv.x),seedQ)))+uSkyRefl*fres*1.6);'
    :'vec2 cell=floor(vMapUv);float rn=hh(cell+seedQ*91.7);float on=step(rn,uLit*(0.6+0.8*hh(vec2(seedQ,3.1))));vec3 wc=mix(vec3(1.0,0.8,0.5),vec3(0.78,0.86,1.0),step(0.8,hh(cell*1.7+seedQ)));float fres=0.3+0.7*pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),3.0);totalEmissiveRadiance+=wGlass*(on*wc*uNightK*0.5+uSkyRefl*fres*1.5);';
  sh.fragmentShader='uniform float uLit;uniform float uNightK;uniform float uShopK;uniform vec3 uSkyRefl;varying float vSeed;\nfloat hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\n'+sh.fragmentShader.replace('void main() {','void main() {\nfloat seedQ=floor(vSeed)*0.001003;')
    .replace('#include <color_fragment>','#include <color_fragment>\nfloat wGlass=1.0-step(0.75,sampledDiffuseColor.a);float wFrame=step(0.75,sampledDiffuseColor.a)*(1.0-step(0.93,sampledDiffuseColor.a));diffuseColor.rgb=mix(diffuseColor.rgb,sampledDiffuseColor.rgb*vec3(1.0,0.985,0.96),max(wGlass,wFrame));\n#ifdef WALL_KIND\ndiffuseColor.rgb*=mix(1.0,0.6+0.5*hh(floor(vMapUv)+seedQ*13.7),wGlass);\n#else\ndiffuseColor.rgb*=mix(1.0,0.62,wGlass);\n#endif\ndiffuseColor.a=1.0;')
    .replace('#include <emissivemap_fragment>',em);
};
let wallMats=[],shopMat,roofTileMat,roofFlatMat,trimMat;
function newAcc(){const a={};for(const k of['w0','w1','w2','w3','w4','w5','w6','shop'])a[k]={p:[],n:[],u:[],c:[],s:[]};for(const k of['rt','rf'])a[k]={p:[],n:[],u:[],c:[]};a.trim={p:[],n:[],c:[]};return a}
function quadTo(B,a,b,c,d,n,col,uv,seed,colTop){ // a,b,c,d counter-clockwise seen from outside; uv: [[u,v]x4]; colTop tints c,d
  for(const i of[0,1,2,0,2,3]){const v=[a,b,c,d][i];const cc=colTop&&i>=2?colTop:col;B.p.push(v[0],v[1],v[2]);B.n.push(n[0],n[1],n[2]);B.c.push(cc.r,cc.g,cc.b);if(B.u)B.u.push(uv?uv[i][0]:0,uv?uv[i][1]:0);if(B.s)B.s.push(seed||0)}
}
function boxTo(B,cx,cy,cz,lx,ly,lz,ry,col){const g=new THREE.BoxGeometry(lx,ly,lz).toNonIndexed();g.applyMatrix4(tm(cx,cy,cz,ry));const pa=g.attributes.position.array,na=g.attributes.normal.array;for(let k=0;k<pa.length;k+=3){B.p.push(pa[k],pa[k+1],pa[k+2]);B.n.push(na[k],na[k+1],na[k+2]);B.c.push(col.r,col.g,col.b)}g.dispose()}
function addBuildingGeo(acc,b){
  if(b.alp){addAlpineGeo(acc,b);return}
  const P=b.pts,h=b.h;let cx=0,cy=0;for(const p of P){cx+=p[0];cy+=p[1]}cx/=4;cy/=4;
  const r=rnd(Math.floor(b.seed*1e6)+7);
  const wc=new THREE.Color(b.wall),rc=new THREE.Color(b.roof),trimC=wc.clone().multiplyScalar(0.86),darkC=wc.clone().multiplyScalar(0.62);
  const style=b.style||0,WB=acc['w'+style];
  const shopFront=b.street&&style!==2&&h>9&&(style===0?r()<0.85:r()<0.5)&&!b.noShop;
  const gf=shopFront?3.8:0;const shopRow=Math.floor(r()*SHOPS.length);
  for(let i=0;i<4;i++){const a=P[i],c=P[(i+1)%4];let nx=-(c[1]-a[1]),ny=c[0]-a[0];const len=hypot(nx,ny)||1;nx/=len;ny/=len;const mx=(a[0]+c[0])/2-cx,my=(a[1]+c[1])/2-cy;let A=a,Cc=c;if(nx*mx+ny*my<0){nx=-nx;ny=-ny;A=c;Cc=a}
    // keep the outward winding consistent: walk A->Cc so that the normal points outwards
    const u1=Math.max(1,Math.round(len/3.1)),shade=0.94+0.06*nx;const col=wc.clone().multiplyScalar(shade);
    const n=[nx,0,ny];
    if(gf>0){const us=Math.max(1,Math.round(len/4));const v0=1-(shopRow+1)/SHOPS.length+0.001,v1=1-shopRow/SHOPS.length-0.001;
      quadTo(acc.shop,[A[0],0,A[1]],[Cc[0],0,Cc[1]],[Cc[0],gf,Cc[1]],[A[0],gf,A[1]],n,col.clone().multiplyScalar(0.74),[[0,v0],[us,v0],[us,v1],[0,v1]],b.seed,col);
      // band above the shops
      const o=0.18;quadTo(acc.trim,[A[0]+nx*o,gf-0.05,A[1]+ny*o],[Cc[0]+nx*o,gf-0.05,Cc[1]+ny*o],[Cc[0]+nx*o,gf+0.35,Cc[1]+ny*o],[A[0]+nx*o,gf+0.35,A[1]+ny*o],n,trimC);
      quadTo(acc.trim,[A[0],gf+0.35,A[1]],[A[0]+nx*o,gf+0.35,A[1]+ny*o],[Cc[0]+nx*o,gf+0.35,Cc[1]+ny*o],[Cc[0],gf+0.35,Cc[1]],[0,1,0],trimC)}
    else{const o=0.06;quadTo(acc.trim,[A[0]+nx*o,0,A[1]+ny*o],[Cc[0]+nx*o,0,Cc[1]+ny*o],[Cc[0]+nx*o,0.7,Cc[1]+ny*o],[A[0]+nx*o,0.7,A[1]+ny*o],n,darkC)}
    const v1=(h-gf)/3.2;
    if(gf>0)quadTo(WB,[A[0],gf,A[1]],[Cc[0],gf,Cc[1]],[Cc[0],h,Cc[1]],[A[0],h,A[1]],n,col.clone().multiplyScalar(0.94),[[0,0],[u1,0],[u1,v1],[0,v1]],b.seed,col.clone().multiplyScalar(1.03));
    else{const yb=Math.min(3.2,h*0.5),vb=yb/3.2;   // darker towards the ground, like ambient occlusion
      quadTo(WB,[A[0],0,A[1]],[Cc[0],0,Cc[1]],[Cc[0],yb,Cc[1]],[A[0],yb,A[1]],n,col.clone().multiplyScalar(0.92),[[0,0],[u1,0],[u1,vb],[0,vb]],b.seed,col);
      quadTo(WB,[A[0],yb,A[1]],[Cc[0],yb,Cc[1]],[Cc[0],h,Cc[1]],[A[0],h,A[1]],n,col,[[0,vb],[u1,vb],[u1,v1],[0,v1]],b.seed,col.clone().multiplyScalar(1.04))}
    // cornice for old buildings
    if(style===0||style===3){const o=0.32,y0=h-0.55;quadTo(acc.trim,[A[0]+nx*o,y0,A[1]+ny*o],[Cc[0]+nx*o,y0,Cc[1]+ny*o],[Cc[0]+nx*o,h,Cc[1]+ny*o],[A[0]+nx*o,h,A[1]+ny*o],n,trimC);
      quadTo(acc.trim,[A[0],y0,A[1]],[Cc[0],y0,Cc[1]],[Cc[0]+nx*o,y0,Cc[1]+ny*o],[A[0]+nx*o,y0,A[1]+ny*o],[0,-1,0],darkC)}
  }
  const pushRoof=(B,q,col,uvf)=>{const ax=q[1][0]-q[0][0],ay=q[1][1]-q[0][1],az=q[1][2]-q[0][2],bx=q[2][0]-q[0][0],by=q[2][1]-q[0][1],bz=q[2][2]-q[0][2];let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const l=hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;if(ny<0){nx=-nx;ny=-ny;nz=-nz;q=[q[0],q[2],q[1]]}for(const v of q){B.p.push(v[0],v[1],v[2]);B.n.push(nx,ny,nz);B.c.push(col.r,col.g,col.b);const uv=uvf(v);B.u.push(uv[0],uv[1])}};
  if(b.pitched){
    let Qd=P;const A=hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]),B=hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]);if(B>A)Qd=[P[1],P[2],P[3],P[0]];
    const LA=Math.max(A,B),SB=Math.min(A,B),dx=(Qd[1][0]-Qd[0][0])/LA,dy=(Qd[1][1]-Qd[0][1])/LA,rh=SB*0.42;const ins=Math.min(SB/2,LA/2-0.2);
    const m03=[(Qd[0][0]+Qd[3][0])/2,(Qd[0][1]+Qd[3][1])/2],m12=[(Qd[1][0]+Qd[2][0])/2,(Qd[1][1]+Qd[2][1])/2];
    const R0=[m03[0]+dx*ins,h+rh,m03[1]+dy*ins],R1=[m12[0]-dx*ins,h+rh,m12[1]-dy*ins];const v=i=>[Qd[i][0],h,Qd[i][1]];
    const uvf=p=>[(p[0]*dx+p[2]*dy)/1.2,(-p[0]*dy+p[2]*dx)/0.8+p[1]*0.9];
    const c1=rc.clone().multiplyScalar(1.06),c2=rc.clone().multiplyScalar(0.84),c3=rc.clone().multiplyScalar(0.95);
    pushRoof(acc.rt,[v(0),v(1),R1],c1,uvf);pushRoof(acc.rt,[v(0),R1,R0],c1,uvf);pushRoof(acc.rt,[v(2),v(3),R0],c2,uvf);pushRoof(acc.rt,[v(2),R0,R1],c2,uvf);pushRoof(acc.rt,[v(1),v(2),R1],c3,uvf);pushRoof(acc.rt,[v(3),v(0),R0],c3,uvf);
    // chimneys
    const nch=r()<0.75?1+Math.floor(r()*2):0;const chC=new THREE.Color(r()<0.5?'#8c4a3a':'#9a9a96');
    for(let k=0;k<nch;k++){const t=0.2+r()*0.6,side=(r()<0.5?-1:1)*SB*0.22;const px=R0[0]+(R1[0]-R0[0])*t-dy*side,pz=R0[2]+(R1[2]-R0[2])*t+dx*side;const by=h+rh*(1-Math.abs(side)/(SB/2));boxTo(acc.trim,px,by+0.5,pz,0.7,1.6,0.7,0,chC)}
  }else{
    const v=i=>[P[i][0],h,P[i][1]],uvf=p=>[p[0]/3,p[2]/3];pushRoof(acc.rf,[v(0),v(1),v(2)],rc,uvf);pushRoof(acc.rf,[v(0),v(2),v(3)],rc,uvf);
    // parapet
    const ph=0.75,ins=0.28,pc=wc.clone().multiplyScalar(0.9),inner=P.map(p=>{const dx=cx-p[0],dy=cy-p[1],l=hypot(dx,dy)||1;return[p[0]+dx/l*ins*1.41,p[1]+dy/l*ins*1.41]});
    for(let i=0;i<4;i++){let a=P[i],c=P[(i+1)%4],ia=inner[i],ic=inner[(i+1)%4];let nx=-(c[1]-a[1]),ny=c[0]-a[0];const l=hypot(nx,ny)||1;nx/=l;ny/=l;const mx=(a[0]+c[0])/2-cx,my=(a[1]+c[1])/2-cy;if(nx*mx+ny*my<0){nx=-nx;ny=-ny;[a,c]=[c,a];[ia,ic]=[ic,ia]}
      quadTo(acc.trim,[a[0],h,a[1]],[c[0],h,c[1]],[c[0],h+ph,c[1]],[a[0],h+ph,a[1]],[nx,0,ny],pc);
      quadTo(acc.trim,[ic[0],h,ic[1]],[ia[0],h,ia[1]],[ia[0],h+ph,ia[1]],[ic[0],h+ph,ic[1]],[-nx,0,-ny],pc.clone().multiplyScalar(0.8));
      quadTo(acc.trim,[a[0],h+ph,a[1]],[c[0],h+ph,c[1]],[ic[0],h+ph,ic[1]],[ia[0],h+ph,ia[1]],[0,1,0],pc.clone().multiplyScalar(1.05))}
    // rooftop units, vents and the odd solar panel
    const n=Math.floor(r()*3)+(h>30?2:0);
    for(let i=0;i<n;i++){const u=0.22+r()*0.56,vv=0.22+r()*0.56;const x=P[0][0]+(P[1][0]-P[0][0])*u+(P[3][0]-P[0][0])*vv,z=P[0][1]+(P[1][1]-P[0][1])*u+(P[3][1]-P[0][1])*vv;const s=1.2+r()*1.6;
      const ang=Math.atan2(P[1][1]-P[0][1],P[1][0]-P[0][0]);
      if(r()<0.3){boxTo(acc.trim,x,h+0.35,z,s*1.6,0.12,s,-ang,new THREE.Color('#2d3a52'))}else boxTo(acc.trim,x,h+0.5,z,s,0.9+r(),s*0.8,-ang,new THREE.Color(r()<0.5?'#a3a9af':'#8a8f95'))}
  }
}
// Upper Bavarian houses in the Tegernsee valley: plastered ground floor, a timber upper floor or plaster with painted window surrounds,
// green shutters and geraniums, wooden balconies with flower boxes, a shallow roof with deep eaves and timber soffits.
// Farmhouses carry the barn under the same roof; hay barns and boathouses are all boards.
function addAlpineGeo(acc,b){const A=b.alp,P=b.pts,r=rnd(Math.floor(b.seed*1e6)+11);
  const dA=hypot(P[1][0]-P[0][0],P[1][1]-P[0][1]),dB=hypot(P[2][0]-P[1][0],P[2][1]-P[1][1]);const Q=dB>dA?[P[1],P[2],P[3],P[0]]:P;
  const LA=Math.max(dA,dB),SB=Math.min(dA,dB),ux=(Q[1][0]-Q[0][0])/LA,uy=(Q[1][1]-Q[0][1])/LA;let vx=(Q[3][0]-Q[0][0])/SB,vy=(Q[3][1]-Q[0][1])/SB;
  const h=b.h,rise=SB*(A.pitch||0.27),over=A.over||1.1,og=over*0.85,slope=rise/(SB/2),he=h-over*slope;
  const plaster=new THREE.Color(b.wall),woodC=new THREE.Color(A.kind==='stadl'||A.kind==='boathouse'?b.wall:['#8a5a35','#7b4f2e','#946039','#6f4529'][Math.floor(r()*4)]),roofC=new THREE.Color(b.roof),dark=new THREE.Color('#4a3020'),soffitC=new THREE.Color('#7a5233');
  const all6=A.kind==='stadl'||A.kind==='boathouse';
  const gf=all6?h:(A.kind==='hotel'||A.kind==='dorf'?3.2:3.0),fh=(h-gf)/Math.max(1,A.floors-1);
  const W4=acc.w4,W5=acc.w5,W6=acc.w6;
  const pt=(p,y)=>[p[0],y,p[1]];
  // one wall band between heights y0..y1 from corner a to c (outward normal n), texture style by band
  const band=(B,a,c,y0,y1,n,col,uOff)=>{const len=hypot(c[0]-a[0],c[1]-a[1]),u1=len/3.1,v1=(y1-y0)/3.2;const sh=0.94+0.06*n[0];const cc=col.clone().multiplyScalar(sh);
    quadTo(B,pt(a,y0),pt(c,y0),pt(c,y1),pt(a,y1),n,cc,[[uOff||0,0],[(uOff||0)+u1,0],[(uOff||0)+u1,v1],[uOff||0,v1]],b.seed,cc)};
  const walls=[[Q[0],Q[1]],[Q[1],Q[2]],[Q[2],Q[3]],[Q[3],Q[0]]];const cx=(Q[0][0]+Q[2][0])/2,cy=(Q[0][1]+Q[2][1])/2;
  const barnL=A.barn?LA*A.barn:0;   // the barn end of a farmhouse (at Q1/Q2)
  for(let wi=0;wi<4;wi++){let[a,c]=walls[wi];let nx=-(c[1]-a[1]),ny=c[0]-a[0];const len=hypot(nx,ny)||1;nx/=len;ny/=len;if(nx*((a[0]+c[0])/2-cx)+ny*((a[1]+c[1])/2-cy)<0){nx=-nx;ny=-ny;[a,c]=[c,a]}
    const n=[nx,0,ny];const longWall=wi===0||wi===2;
    const segs=[];   // [a, c, kind] kind: 'live' | 'barn'
    if(barnL&&longWall){const t=barnL/LA;const towardQ1=hypot(a[0]-Q[1][0],a[1]-Q[1][1])<hypot(c[0]-Q[1][0],c[1]-Q[1][1]);const m=towardQ1?[a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t]:[c[0]+(a[0]-c[0])*t,c[1]+(a[1]-c[1])*t];
      if(towardQ1){segs.push([a,m,'barn'],[m,c,'live'])}else{segs.push([a,m,'live'],[m,c,'barn'])}}
    else if(barnL&&!longWall&&(wi===1))segs.push([a,c,'barn']);else segs.push([a,c,all6?'barn':'live']);
    for(const[s0,s1,k]of segs){
      if(k==='barn'){band(W6,s0,s1,0,h,n,woodC)}
      else{band(W4,s0,s1,0,Math.min(gf,h),n,plaster);for(let f=1;f<A.floors;f++){const y0=gf+(f-1)*fh;band(A.wood?W5:W4,s0,s1,y0,y0+fh,n,A.wood?woodC:plaster)}}
      // plinth: a darker strip at the foot
      const o=0.05;quadTo(acc.trim,[s0[0]+nx*o,0,s0[1]+ny*o],[s1[0]+nx*o,0,s1[1]+ny*o],[s1[0]+nx*o,0.55,s1[1]+ny*o],[s0[0]+nx*o,0.55,s0[1]+ny*o],n,k==='barn'?woodC.clone().multiplyScalar(0.6):plaster.clone().multiplyScalar(0.72))}
    // gable triangle on the short walls
    if(!longWall){const mid=[(a[0]+c[0])/2,(a[1]+c[1])/2];const gk=(barnL&&wi===1)||all6?W6:(A.wood||r()<0.6?W5:W4),gc=gk===W4?plaster:woodC;const len2=hypot(c[0]-a[0],c[1]-a[1]),u1=len2/3.1,vr=rise/3.2;
      const B=gk;for(const i of[0,1,2]){const v=[pt(a,h),pt(c,h),pt(mid,h+rise)][i];B.p.push(v[0],v[1],v[2]);B.n.push(nx,0,ny);B.c.push(gc.r,gc.g,gc.b);B.u.push([0,u1,u1/2][i],[0,0,vr][i]);B.s.push(b.seed)}}}
  // the roof: two planes with deep eaves and overhanging verges, timber fascias and soffits
  const m0=[(Q[0][0]+Q[3][0])/2,(Q[0][1]+Q[3][1])/2],m1=[(Q[1][0]+Q[2][0])/2,(Q[1][1]+Q[2][1])/2];
  const off=(p,du,dv)=>[p[0]+ux*du+vx*dv,p[1]+uy*du+vy*dv];
  const R0=off(m0,-og,0),R1=off(m1,og,0);
  const pushT=(B,v,col)=>{const ax=v[1][0]-v[0][0],ay=v[1][1]-v[0][1],az=v[1][2]-v[0][2],bx=v[2][0]-v[0][0],by=v[2][1]-v[0][1],bz=v[2][2]-v[0][2];let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const l=hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;if(ny<0){nx=-nx;ny=-ny;nz=-nz;v=[v[0],v[2],v[1]]}
    for(const q of v){B.p.push(q[0],q[1],q[2]);B.n.push(nx,ny,nz);B.c.push(col.r,col.g,col.b);if(B.u)B.u.push((q[0]*ux+q[2]*uy)/1.2,(-q[0]*uy+q[2]*ux)/0.8+q[1]*0.9)}};
  for(const sd of[-1,1]){const e0=off(sd<0?Q[0]:Q[3],-og,sd*over),e1=off(sd<0?Q[1]:Q[2],og,sd*over);const col=roofC.clone().multiplyScalar(sd<0?1.06:0.86);
    const E0=pt(e0,he),E1=pt(e1,he),T0=pt(R0,h+rise),T1=pt(R1,h+rise);pushT(acc.rt,[E0,E1,T1],col);pushT(acc.rt,[E0,T1,T0],col);
    // the underside of the roof boards (seen from below, at the eaves and the gable overhangs, the roof is no longer see-through)
    {const dn=q=>[q[0],q[1]-0.06,q[2]],U=[dn(E0),dn(E1),dn(T1),dn(T0)];const und=soffitC.clone().multiplyScalar(0.85);
      for(const v of[[U[0],U[1],U[2]],[U[0],U[2],U[3]]]){const ax=v[1][0]-v[0][0],ay=v[1][1]-v[0][1],az=v[1][2]-v[0][2],bx=v[2][0]-v[0][0],by=v[2][1]-v[0][1],bz=v[2][2]-v[0][2];let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;const l=hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;
        let w=v;if(ny>0){nx=-nx;ny=-ny;nz=-nz;w=[v[0],v[2],v[1]]}for(const q of w){acc.trim.p.push(q[0],q[1],q[2]);acc.trim.n.push(nx,ny,nz);acc.trim.c.push(und.r,und.g,und.b);if(acc.trim.u)acc.trim.u.push(0,0);if(acc.trim.s)acc.trim.s.push(b.seed)}}}
    // fascia along the eaves and up the verges, soffit under the overhang
    const fd=0.24,nE=[vx*sd,0,vy*sd];quadTo(acc.trim,[E0[0],he-fd,E0[2]],[E1[0],he-fd,E1[2]],[E1[0],he+0.02,E1[2]],[E0[0],he+0.02,E0[2]],nE,dark);
    const w0=sd<0?Q[0]:Q[3],w1=sd<0?Q[1]:Q[2];quadTo(acc.trim,[E1[0],he-fd,E1[2]],[E0[0],he-fd,E0[2]],pt(off(w0,-og,0),h-0.02),pt(off(w1,og,0),h-0.02),[0,-1,0],soffitC);
    for(const[E,T,du]of[[E0,T0,-1],[E1,T1,1]]){const nV=[ux*du,0,uy*du];quadTo(acc.trim,[E[0],E[1]-fd,E[2]],[T[0],T[1]-fd,T[2]],[T[0],T[1]+0.02,T[2]],[E[0],E[1]+0.02,E[2]],nV,dark)}}
  // ridge cap
  boxTo(acc.trim,(R0[0]+R1[0])/2,h+rise+0.05,(R0[1]+R1[1])/2,hypot(R1[0]-R0[0],R1[1]-R0[1]),0.16,0.3,-Math.atan2(uy,ux),roofC.clone().multiplyScalar(0.7));
  // chimney
  if(!all6&&r()<0.8){const t=0.3+r()*0.4,sd=(r()<0.5?-1:1)*SB*0.2;const p=off([m0[0]+(m1[0]-m0[0])*t,m0[1]+(m1[1]-m0[1])*t],0,sd);const by=h+rise*(1-Math.abs(sd)/(SB/2));boxTo(acc.trim,p[0],by+0.55,p[1],0.65,1.5,0.65,-Math.atan2(uy,ux),new THREE.Color('#d9d4ca'))}
  // balconies: on the gable ends (and along the lake or street side of hotels), each storey above the ground floor; geraniums along the rail
  if(A.bal&&A.floors>=2){const sides=[];const fr=b.front;
    const wallMid=(a,c)=>[(a[0]+c[0])/2,(a[1]+c[1])/2];
    const gab=[[Q[1],Q[2],[ux,uy]],[Q[3],Q[0],[-ux,-uy]]],lng=[[Q[0],Q[1],[-vx,-vy]],[Q[2],Q[3],[vx,vy]]];
    const dist=(s)=>{const m=wallMid(s[0],s[1]);return hypot(m[0]-fr.x,m[1]-fr.y)};
    if(A.kind==='hotel'){lng.sort((p,q)=>dist(p)-dist(q));sides.push(lng[0])}else{gab.sort((p,q)=>dist(p)-dist(q));sides.push(gab[0]);if(r()<0.5)sides.push(gab[1])}
    if(A.kind!=='hotel'&&r()<0.35){lng.sort((p,q)=>dist(p)-dist(q));sides.push(lng[0])}
    const slabC=new THREE.Color('#5c3b22'),railC=new THREE.Color('#6d4628').lerp(woodC,0.3),boxC=new THREE.Color('#4e3420'),flC=[new THREE.Color('#d0303a'),new THREE.Color('#e8607a'),new THREE.Color('#c42a2a')];
    for(const[a,c,nn]of sides){const len=hypot(c[0]-a[0],c[1]-a[1])+0.3,m=wallMid(a,c),ang=-Math.atan2(c[1]-a[1],c[0]-a[0]),dep=1.25;
      for(let f=1;f<A.floors;f++){const y=gf+(f-1)*fh;const px=m[0]+nn[0]*dep/2,pz=m[1]+nn[1]*dep/2;
        boxTo(acc.trim,px,y-0.09,pz,len,0.18,dep,ang,slabC);
        const rx=m[0]+nn[0]*(dep-0.06),rz=m[1]+nn[1]*(dep-0.06);boxTo(acc.trim,rx,y+0.5,rz,len,0.92,0.09,ang,railC);
        for(const e of[-1,1]){const ex=m[0]+nn[0]*dep/2+(c[0]-a[0])/len*e*(len/2-0.05),ez=m[1]+nn[1]*dep/2+(c[1]-a[1])/len*e*(len/2-0.05);boxTo(acc.trim,ex,y+0.5,ez,0.09,0.92,dep,ang,railC)}
        boxTo(acc.trim,rx,y+0.98,rz,len+0.05,0.06,0.16,ang,railC.clone().multiplyScalar(1.15));
        const bx=m[0]+nn[0]*(dep+0.08),bz=m[1]+nn[1]*(dep+0.08);boxTo(acc.trim,bx,y+0.88,bz,len*0.92,0.22,0.24,ang,boxC);
        boxTo(acc.trim,bx,y+1.03,bz,len*0.9,0.12,0.3,ang,new THREE.Color('#3f7a3a'));boxTo(acc.trim,bx,y+1.11,bz,len*0.84,0.08,0.22,ang,flC[Math.floor(r()*3)])}}}
}
function accMeshes(acc,shadow){
  const out=[];
  const mk=(B,mat,uv,seed)=>{if(!B.p.length)return;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(B.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(B.n,3));g.setAttribute('color',new THREE.Float32BufferAttribute(B.c,3));if(uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(B.u,2));if(seed)g.setAttribute('aSeed',new THREE.Float32BufferAttribute(B.s,1));g.computeBoundingSphere();
    const m=new THREE.Mesh(g,mat);m.castShadow=shadow;m.receiveShadow=true;scene.add(m);out.push(m)};
  for(let s=0;s<7;s++)if(wallMats[s])mk(acc['w'+s],wallMats[s],true,true);
  mk(acc.shop,shopMat,true,true);mk(acc.rt,roofTileMat,true);mk(acc.rf,roofFlatMat,true);mk(acc.trim,trimMat,false);
  return out;
}
function buildBuildings(){
  const nSt=W.buildings.some(b=>b.alp)?7:4;for(let s=0;s<nSt;s++){const m=new THREE.MeshLambertMaterial({map:facadeTex(s),vertexColors:true});if(Q.normals){m.normalMap=facadeNormal(s);m.normalScale=new THREE.Vector2(1,1)}m.onBeforeCompile=nightShader('wall');m.customProgramCacheKey=()=>'wall';wallMats.push(m)}
  const st=shopTex();st.wrapT=THREE.ClampToEdgeWrapping;shopMat=new THREE.MeshLambertMaterial({map:st,vertexColors:true});shopMat.onBeforeCompile=nightShader('shop');shopMat.customProgramCacheKey=()=>'shop';
  roofTileMat=new THREE.MeshLambertMaterial({map:roofTileTex(),vertexColors:true});if(Q.normals){roofTileMat.normalMap=roofTileNormal();roofTileMat.normalScale=new THREE.Vector2(1,1)}roofFlatMat=new THREE.MeshLambertMaterial({map:gravelTex(),vertexColors:true});for(const m of[roofTileMat,roofFlatMat]){m.onBeforeCompile=sh=>cloudInject(sh,'#include <color_fragment>');m.customProgramCacheKey=()=>'roofCloud'}trimMat=new THREE.MeshLambertMaterial({vertexColors:true});trimMat.onBeforeCompile=aoInject;trimMat.customProgramCacheKey=()=>'trimAO';
  const SEC=150,secs=new Map();
  for(const b of W.buildings){const k=Math.floor(b.cx/SEC)*100+Math.floor(b.cy/SEC);let a=secs.get(k);if(!a)secs.set(k,a=newAcc());addBuildingGeo(a,b)}
  for(const a of secs.values())accMeshes(a,true);
  // shop signs
  for(const s of W.shops){const lbl=s.reg?{boot:'BOOTSVERLEIH',jagd:'JAGD & FISCHEREI',fisch:'FISCHEREI',wild:'WILDBRET',imbiss:s.name.startsWith('Rasthaus')?'RASTHAUS · BROTZEIT':'BRÄUSTÜBERL'}[s.k]||s.name.toUpperCase():s.k==='waffen'?'WAFFEN':'BROTZEIT';const sp=iconLabel(s.k,lbl,'#ffc61a',1.7);sp.position.set(s.x,4.8,s.y);scene.add(sp);s.sprite=sp}
}
/* gothic brick (Frauenkirche) and stone (Rathaus tower) walls: one bay per texture, colour + matching normal map */
function drawGothic(g,kind,pal,mode){   // 128 x 512 units; kind 'nave': one tall lancet window per bay; 'tower': four storeys with small windows
  const ht=v=>{const c=Math.round(v*255);return'rgb('+c+','+c+','+c+')'};const r=rnd(kind==='nave'?71:72);
  const base=pal==='brick'?['#a2614a','#975740','#ab6b52','#8f513d']:['#9a958a','#8f8a80','#a39e93','#88837a'],mortar=pal==='brick'?'#c9b9a4':'#b8b2a6';
  g.fillStyle=mode==='ht'?ht(0.4):mortar;g.fillRect(0,0,128,512);
  for(let y=0;y<512;y+=6){const o=(y/6)%2?0:6;for(let x=o-12;x<128;x+=12){g.fillStyle=mode==='ht'?ht(0.55+r()*0.06):base[Math.floor(r()*4)];g.fillRect(x+0.8,y+0.8,10.6,4.6)}}
  const win=(x,y,w,h)=>{   // pointed (lancet) window with a stone frame
    const path=(ins)=>{g.beginPath();g.moveTo(x+ins,y+h);g.lineTo(x+ins,y+w*0.6);g.quadraticCurveTo(x+ins,y+ins,x+w/2,y+ins-w*0.15);g.quadraticCurveTo(x+w-ins,y+ins,x+w-ins,y+w*0.6);g.lineTo(x+w-ins,y+h);g.closePath()};
    g.fillStyle=mode==='ht'?ht(0.62):'#d9d1c1';path(-3);g.fill();g.fillStyle=mode==='ht'?ht(0.18):'#2e3a48';path(1);g.fill();
    if(mode!=='ht'){const gr=g.createLinearGradient(x,y,x+w,y+h);gr.addColorStop(0,'rgba(120,150,190,.35)');gr.addColorStop(1,'rgba(20,30,40,.1)');g.fillStyle=gr;path(1);g.fill()}
    g.fillStyle=mode==='ht'?ht(0.4):'#b8ad98';g.fillRect(x+w/2-1,y+w*0.3,2,h-w*0.3);for(let yy=y+w*0.9;yy<y+h;yy+=w*0.9)g.fillRect(x+1,yy,w-2,1.5)};
  if(kind==='nave'){
    g.fillStyle=mode==='ht'?ht(0.72):(pal==='brick'?'#8f513d':'#8a857b');g.fillRect(0,0,12,512);g.fillRect(116,0,12,512);   // buttresses
    win(40,70,48,380);
    g.fillStyle=mode==='ht'?ht(0.66):mortar;g.fillRect(0,470,128,6);g.fillRect(0,20,128,4)}
  else{for(let k=0;k<4;k++){const y0=k*128;g.fillStyle=mode==='ht'?ht(0.7):(pal==='brick'?'#d4c8b2':'#c8c2b6');g.fillRect(0,y0+120,128,6);win(52,y0+38,24,64)}
    g.fillStyle=mode==='ht'?ht(0.72):(pal==='brick'?'#8f513d':'#85807a');g.fillRect(0,0,8,512);g.fillRect(120,0,8,512)}
}
const gothicMats={};
function gothicMat(kind,pal){const k=kind+pal;if(gothicMats[k])return gothicMats[k];
  const S=Math.min(2,(Q.facade||256)/128);const mk=mode=>{const c=document.createElement('canvas');c.width=128*S;c.height=512*S;const g=c.getContext('2d');g.scale(S,S);drawGothic(g,kind,pal,mode);return c};
  const t=new THREE.CanvasTexture(mk('col'));t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;
  const m=new THREE.MeshLambertMaterial({map:t});if(Q.normals)m.normalMap=heightToNormalRect(mk('ht'),2.4);
  m.onBeforeCompile=aoInject;m.customProgramCacheKey=()=>'gothicAO';landmarkMats.add(m);return gothicMats[k]=m}
function heightToNormalRect(hc,strength){const Wd=hc.width,Hd=hc.height,src=hc.getContext('2d').getImageData(0,0,Wd,Hd).data,out=document.createElement('canvas');out.width=Wd;out.height=Hd;const og=out.getContext('2d'),img=og.createImageData(Wd,Hd),d=img.data;
  const H=(x,y)=>src[(((y+Hd)%Hd)*Wd+((x+Wd)%Wd))*4]/255;const k=strength*Wd/128;
  for(let y=0;y<Hd;y++)for(let x=0;x<Wd;x++){const dx=(H(x+1,y)-H(x-1,y))*k,dy=(H(x,y+1)-H(x,y-1))*k;const l=Math.hypot(dx,dy,1);const i=(y*Wd+x)*4;d[i]=(-dx/l*0.5+0.5)*255;d[i+1]=(dy/l*0.5+0.5)*255;d[i+2]=(1/l*0.5+0.5)*255;d[i+3]=255}
  og.putImageData(img,0,0);const t=new THREE.CanvasTexture(out);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t}
// a box with walls in world-scaled UVs (bayW metres per texture width, bayH per height); the top gets a plain lid
function bayBox(x0,z0,x1,z1,y0,h,mat,bayW,bayH,topCol){
  const p=[],n=[],u=[];const quad=(ax,az,bx,bz,nx,nz)=>{const L=Math.hypot(bx-ax,bz-az),U=L/bayW,V0=0,V1=h/bayH;for(const[px,py,pz,uu,vv]of[[ax,y0,az,0,V0],[bx,y0,bz,U,V0],[bx,y0+h,bz,U,V1],[ax,y0,az,0,V0],[bx,y0+h,bz,U,V1],[ax,y0+h,az,0,V1]]){p.push(px,py,pz);n.push(nx,0,nz);u.push(uu,vv)}};
  quad(x0,z1,x1,z1,0,1);quad(x1,z1,x1,z0,1,0);quad(x1,z0,x0,z0,0,-1);quad(x0,z0,x0,z1,-1,0);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));
  const m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;scene.add(m);
  if(topCol)addMesh(new THREE.BoxGeometry(x1-x0,0.4,z1-z0),lam(topCol),(x0+x1)/2,y0+h-0.2,(z0+z1)/2);return m}
// a steep tiled saddle roof (gable) with the roof-tile texture scaled to the roof size
function tiledGable(x0,z0,x1,z1,y,h,color){const m=gable(x0,z0,x1,z1,y,h,color);if(!roofTileMat)return m;const L=x1-x0,Wd=z1-z0;
  const t=roofTileMat.map.clone();t.needsUpdate=true;t.repeat.set(L/2.4,Wd/1.8);const mat=new THREE.MeshLambertMaterial({map:t,color});if(roofTileMat.normalMap){const nt=roofTileMat.normalMap.clone();nt.needsUpdate=true;nt.repeat.copy(t.repeat);mat.normalMap=nt}
  landmarkMats.add(mat);m.material=mat;return m}
function texturedBox(x0,z0,x1,z1,h,color,y0,style){
  const acc=newAcc();addBuildingGeo(acc,{pts:[[x0,z0],[x1,z0],[x1,z1],[x0,z1]],h,wall:color,roof:shadeHex(color,-0.25),pitched:false,seed:0.5,style:style||0,street:false,noShop:true});
  const ms=accMeshes(acc,true);for(const m of ms)m.position.y=y0||0;return{m:ms[0]};
}

/* ---------- landmarks ---------- */
function addMesh(geo,mat,x,y,z,o){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);if(o&&o.ry)m.rotation.y=o.ry;if(o&&o.rx)m.rotation.x=o.rx;if(o&&o.rz)m.rotation.z=o.rz;m.castShadow=!(o&&o.noShadow);m.receiveShadow=true;scene.add(m);return m}
function gable(x0,z0,x1,z1,y,h,color){const L=x1-x0,Wd=z1-z0;const s=Wd/Math.SQRT2;const m=addMesh(new THREE.BoxGeometry(L,s,s),lam(color),(x0+x1)/2,y,(z0+z1)/2,{rx:Math.PI/4});m.scale.y=h/(Wd/2);return m}
function onion(x,y,z,r,col){addMesh(new THREE.CylinderGeometry(r*0.9,r*0.9,r*1.3,8),lam('#a0634c'),x,y,z);const s=addMesh(new THREE.SphereGeometry(r,10,8),lam(col),x,y+r*1.3,z);s.scale.y=1.25;addMesh(new THREE.ConeGeometry(r*0.25,r*1.6,6),lam(col),x,y+r*2.8,z)}
let wheel=null;const wheelLights=[];
// roof prism along x without faces that coincide with the walls (no z-fighting)
function prismRoof(cx,cz,len,wid,y,h,mat,over){over=over||0.6;const sh=new THREE.Shape();sh.moveTo(-wid/2-over,0);sh.lineTo(wid/2+over,0);sh.lineTo(0,h);sh.closePath();
  const g=new THREE.ExtrudeGeometry(sh,{depth:len+over*2,bevelEnabled:false});g.translate(0,0,-(len+over*2)/2);g.rotateY(Math.PI/2);const m=addMesh(g,mat,cx,y+0.02,cz);return m}
function ruhmeshalle(halls){
  const st=lam('#d9d0bc'),dk=lam('#b8ae98');
  halls.forEach(([x0,z0,x1,z1],k)=>{const w=x1-x0,d=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2;
    addMesh(new THREE.BoxGeometry(w+1,1.2,d+1),dk,cx,0.6,cz);                              // podium
    addMesh(new THREE.BoxGeometry(k?w:2,8,k?2:d),st,k?cx:x0+1,5.2,k?(k===1?z0+1:z1-1):cz); // back wall
    addMesh(new THREE.BoxGeometry(w+0.6,1.4,d+0.6),st,cx,9.9,cz);                              // entablature
    addMesh(new THREE.BoxGeometry(w+0.2,0.5,d+0.2),dk,cx,10.85,cz);
    const colG=new THREE.CylinderGeometry(0.42,0.5,8,10);
    if(k===0){for(let z=z0+1.6;z<=z1-1.6;z+=2.6)addMesh(colG,st,x1-0.6,5.2,z)}
    else{const fz=k===1?z1-0.6:z0+0.6;for(let x=x0+3.5;x<=x1-0.8;x+=2.6)addMesh(colG,st,x,5.2,fz)}});
  // broad stairs down to the Wiesn
  for(let i=0;i<5;i++)addMesh(new THREE.BoxGeometry(2,0.25*(5-i),24),lam('#cfc6b2'),150+i*2,0.125*(5-i),862);
}
function festzelt(x,y,w,d,name,i){
  const wallTex=canvasTex(128,64,(g)=>{g.fillStyle='#f1ead8';g.fillRect(0,0,128,64);g.fillStyle='#7a4f2e';g.fillRect(0,46,128,18);g.fillStyle='#2a5fb0';g.fillRect(0,40,128,4);
    for(let k=0;k<4;k++){g.fillStyle='#ffe7b0';g.fillRect(8+k*32,12,18,22);g.strokeStyle='#5a3a22';g.lineWidth=2;g.strokeRect(8+k*32,12,18,22);g.beginPath();g.moveTo(17+k*32,12);g.lineTo(17+k*32,34);g.stroke()}},true);
  wallTex.repeat.set(w/8,1);
  const walls=new THREE.Mesh(new THREE.BoxGeometry(w,6,d),[lam('#efe8d6'),lam('#efe8d6'),lam('#efe8d6'),lam('#efe8d6'),new THREE.MeshLambertMaterial({map:wallTex}),new THREE.MeshLambertMaterial({map:wallTex})]);
  walls.position.set(x,3,y);walls.castShadow=walls.receiveShadow=true;scene.add(walls);
  const stripe=canvasTex(64,64,(g)=>{for(let k=0;k<8;k++){g.fillStyle=k%2?'#ffffff':(i===1?'#b8352c':'#2a5fb0');g.fillRect(0,k*8,64,8)}},true);stripe.repeat.set(1,0.25);
  prismRoof(x,y,w,d,6,d*0.32,new THREE.MeshLambertMaterial({map:stripe}),0.9);
  // decorated entrance facade with tower and sign at the east end
  const fx=x+w/2+0.05;
  const facade=new THREE.Shape();facade.moveTo(-6,0);facade.lineTo(6,0);facade.lineTo(6,9);facade.lineTo(3,9);facade.lineTo(0,12.5);facade.lineTo(-3,9);facade.lineTo(-6,9);facade.closePath();
  const fg=new THREE.ExtrudeGeometry(facade,{depth:0.6,bevelEnabled:false});fg.rotateY(Math.PI/2);addMesh(fg,lam('#e9dcc0'),fx+0.95,0,y);
  const sign=labelSprite(name,'rgba(42,95,176,.92)','#ffffff',1.5);sign.position.set(fx+1.9,7.3,y);scene.add(sign);
  for(const sd of[-1,1]){addMesh(new THREE.BoxGeometry(2.4,13,2.4),lam('#e9dcc0'),fx+1.3,6.5,y+sd*7.6);addMesh(new THREE.ConeGeometry(1.9,3,4),lam('#7a3a2a'),fx+1.3,14.5,y+sd*7.6,{ry:Math.PI/4});
    addMesh(new THREE.CylinderGeometry(0.06,0.06,4,4),lam('#888'),fx+1.3,17.8,y+sd*7.6);addMesh(new THREE.BoxGeometry(0.05,1.1,1.8),lam(sd>0?'#ffffff':'#2a5fb0'),fx+1.3,19,y+sd*7.6+0.9)}
  addMesh(new THREE.BoxGeometry(0.3,3.6,5),lam('#3a2716'),fx+1.3,1.8,y);
  // beer garden in front of the long side
  const bench=new THREE.BoxGeometry(5,0.75,0.8),seat=new THREE.BoxGeometry(5,0.45,0.3);const bm=lam('#8a5a33');
  for(let k=0;k<Math.floor(w/7);k++)for(const r of[0,1]){const bx=x-w/2+4+k*7,bz=y+d/2+3+r*2.6;addMesh(bench,bm,bx,0.38,bz);addMesh(seat,bm,bx,0.23,bz-0.7);addMesh(seat,bm,bx,0.23,bz+0.7)}
}
function riesenrad(x,y){
  wheel=new THREE.Group();const st=lam('#f2f0ea'),R0=17,N=24;
  for(const z of[-1.3,1.3]){const t=new THREE.Mesh(new THREE.TorusGeometry(R0,0.32,6,64),st);t.position.z=z;wheel.add(t);const t2=new THREE.Mesh(new THREE.TorusGeometry(R0-1.6,0.16,4,64),st);t2.position.z=z;wheel.add(t2)}
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(1.1,1.1,3.6,14),lam('#c9c6bd'));hub.rotation.x=Math.PI/2;wheel.add(hub);
  for(let i=0;i<N*2;i++){const a=i/(N*2)*Math.PI*2;for(const z of[-1.3,1.3]){const sp=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,R0,4),st);sp.position.set(Math.cos(a)*R0/2,Math.sin(a)*R0/2,z*0.6);sp.rotation.z=a-Math.PI/2;sp.rotation.x=z>0?-0.08:0.08;wheel.add(sp)}}
  for(let i=0;i<N;i++){const a=i/N*Math.PI*2;const cb=new THREE.Mesh(new THREE.BoxGeometry(0.2,0.2,2.6),st);cb.position.set(Math.cos(a)*R0,Math.sin(a)*R0,0);wheel.add(cb);
    const gd=new THREE.Group();gd.position.set(Math.cos(a)*R0,Math.sin(a)*R0,0);gd.userData.gondola=true;
    const col=['#c0392b','#2e86c1','#f1c40f','#27ae60','#8e44ad','#e67e22'][i%6];
    const cab=new THREE.Mesh(new THREE.BoxGeometry(1.9,1.7,1.6),lam(col));cab.position.y=-1.6;gd.add(cab);
    const win=new THREE.Mesh(new THREE.BoxGeometry(1.95,0.7,1.3),lam('#dfeaf2',{emissive:'#26303a'}));win.position.y=-1.4;gd.add(win);
    const rf=new THREE.Mesh(new THREE.ConeGeometry(1.35,0.6,4),lam(col));rf.position.y=-0.5;rf.rotation.y=Math.PI/4;gd.add(rf);
    const hang=new THREE.Mesh(new THREE.BoxGeometry(0.1,0.6,0.1),st);hang.position.y=-0.1;gd.add(hang);wheel.add(gd)}
  // light bulbs along both rims
  const bulbG=new THREE.SphereGeometry(0.14,5,4);const bm=new THREE.MeshBasicMaterial({color:'#ffe9a8'});const n=96;const im=new THREE.InstancedMesh(bulbG,bm,n*2);let k=0;
  for(const z of[-1.45,1.45])for(let i=0;i<n;i++){const a=i/n*Math.PI*2;im.setMatrixAt(k++,M4().makeTranslation(Math.cos(a)*(R0+0.35),Math.sin(a)*(R0+0.35),z))}wheel.add(im);wheelLights.push(im);
  wheel.position.set(x,20,y);wheel.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh)o.castShadow=true});scene.add(wheel);
  // A-frame supports on both sides, cabin at the base
  for(const dz of[-3.2,3.2])for(const dx of[-7.5,7.5]){const len=Math.hypot(dx,20);const leg=addMesh(new THREE.CylinderGeometry(0.28,0.4,len,6),st,x+dx/2,10,y+dz);leg.rotation.z=Math.atan2(dx,20)}
  addMesh(new THREE.CylinderGeometry(0.3,0.3,6.6,6),st,x,20,y,{rx:Math.PI/2});
  addMesh(new THREE.BoxGeometry(10,3,5),lam('#b8352c'),x,1.5,y+8);addMesh(new THREE.BoxGeometry(10.6,0.4,5.6),lam('#f2f0ea'),x,3.2,y+8);
  const sg=labelSprite('RIESENRAD','rgba(184,53,44,.9)','#fff',1.1);sg.position.set(x,4.6,y+8);scene.add(sg);
}
// LMU: on each side of Ludwigstrasse a main building set back behind its square, two wings framing the square and a projecting entrance block,
// ochre stucco with rows of round-arched windows (Gaertner's Rundbogenstil), shallow hipped roofs, one large shell fountain per square
function uniFacadeTex(h,kind){const k='unifac'+h+kind;let t=matCache.get(k);if(t)return t;const ppm=16,W=64,H=Math.round(h*ppm);
  t=canvasTex(W,H,(g)=>{const Y=m=>H-m*ppm;g.fillStyle='#e6d2a2';g.fillRect(0,0,W,H);
    g.fillStyle='#cdb685';g.fillRect(0,Y(1.1),W,1.1*ppm);                                   // plinth
    for(let yy=Y(5.4);yy<Y(1.1);yy+=10){g.fillStyle='rgba(120,95,60,.18)';g.fillRect(0,yy,W,1.5)}   // rusticated ground floor
    const arch=(cx,y0,y1,w,col,frame)=>{const r=w/2;g.fillStyle=frame;g.beginPath();g.moveTo(cx-r-3,Y(y0)+2);g.lineTo(cx-r-3,Y(y1)+r*ppm/16*0);g.arc(cx,Y(y1)+r,r+3,Math.PI,0);g.lineTo(cx+r+3,Y(y0)+2);g.fill();
      g.fillStyle=col;g.beginPath();g.moveTo(cx-r,Y(y0));g.lineTo(cx-r,Y(y1)+r);g.arc(cx,Y(y1)+r,r,Math.PI,0);g.lineTo(cx+r,Y(y0));g.fill();
      g.fillStyle='rgba(255,255,255,.16)';g.fillRect(cx-r+2,Y(y1)+r,2,(y1-y0)*ppm-r-2);g.fillStyle='rgba(230,220,200,.55)';g.fillRect(cx-1,Y(y1)+r,2,(y1-y0)*ppm-r)}
    if(kind==='ris'){arch(32,0.2,5.6,34,'#2c2620','#d9c38f')}else arch(32,1.4,5,22,'#2a313a','#d6bf8c');
    g.fillStyle='#f0e3c0';g.fillRect(0,Y(5.9),W,6);g.fillStyle='rgba(90,70,40,.25)';g.fillRect(0,Y(5.9)+6,W,2);   // string course
    const fl=kind==='ris'?[[7,12.6,26],[13.6,18.6,22]]:[[7,10.2,18],[11.2,14.4,18],[15.4,18.6,18]];
    for(const[a,b,w]of fl){if(b>h-1.8)continue;arch(32,a,b,w,'#28303a','#d9c590');g.fillStyle='#efe2bd';g.fillRect(14,Y(a)-1,36,4)}
    g.fillStyle='#f2e6c6';g.fillRect(0,Y(h-0.4),W,0.4*ppm+1);g.fillStyle='#e9dab2';g.fillRect(0,Y(h-1.2),W,0.8*ppm);g.fillStyle='rgba(90,70,40,.3)';g.fillRect(0,Y(h-1.2)+0.8*ppm,W,2);   // cornice
    g.fillStyle='rgba(120,95,60,.12)';for(let x=0;x<W;x+=8)g.fillRect(x,Y(h-1.2)+2,4,5)},true);
  matCache.set(k,t);return t}
function uniFace(x0,z0,x1,z1,h,nx,nz,kind){const L=Math.hypot(x1-x0,z1-z0);if(L<1)return;const tex=uniFacadeTex(h,kind).clone();tex.needsUpdate=true;tex.repeat.set(Math.max(1,Math.round(L/4)),1);
  const m=new THREE.Mesh(new THREE.PlaneGeometry(L,h),new THREE.MeshLambertMaterial({map:tex,emissiveMap:tex}));m.position.set((x0+x1)/2+nx*0.13,h/2,(z0+z1)/2+nz*0.13);m.rotation.y=Math.atan2(nx,nz);m.receiveShadow=true;scene.add(m);landmarkMats.add(m.material)}
function hipRoof(x0,z0,x1,z1,y,rise,mat,over){over=over||0.5;const a=x0-over,b=x1+over,c=z0-over,d=z1+over,L=b-a,D=d-c,ins=Math.min(L,D)/2;
  const lx=L>=D,R0=lx?[a+ins,y+rise,(c+d)/2]:[(a+b)/2,y+rise,c+ins],R1=lx?[b-ins,y+rise,(c+d)/2]:[(a+b)/2,y+rise,d-ins];const P=[[a,y,c],[b,y,c],[b,y,d],[a,y,d]];
  const tri=lx?[[0,1,R1],[0,R1,R0],[2,3,R0],[2,R0,R1],[1,2,R1],[3,0,R0]]:[[1,2,R1],[1,R1,R0],[3,0,R0],[3,R0,R1],[0,1,R0],[2,3,R1]];const pos=[];
  const V=e=>Array.isArray(e)?e:P[e];for(const[i,j,k]of tri)pos.push(...V(i),...V(j),...V(k));const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
  const m=new THREE.Mesh(g,mat);m.material.side=THREE.DoubleSide;m.castShadow=true;m.receiveShadow=true;scene.add(m);return m}
function uniBuildings(L){
  const wall='#e3cd9c',roofM=lam('#5d6a6b',{side:THREE.DoubleSide});
  for(const S of L.sides){const s=S.s;
    for(const[x0,z0,x1,z1,h]of S.parts){texturedBox(x0,z0,x1,z1,h,wall,0,0);hipRoof(x0,z0,x1,z1,h+0.9,Math.min(4,Math.min(x1-x0,z1-z0)*0.16),roofM,0.6);
      addMesh(new THREE.BoxGeometry(x1-x0+0.8,0.95,z1-z0+0.8),lam('#efe2c0'),(x0+x1)/2,h+0.37,(z0+z1)/2)}
    const nw=S.parts[0],sw=S.parts[1],mb=S.parts[2],mf=S.front;
    // arched facades on everything that faces the square and the street
    for(const wg of[nw,sw]){const fx=s>0?wg[2]:wg[0],bx=s>0?wg[0]:wg[2],north=wg===nw;uniFace(fx,wg[1],fx,wg[3],wg[4],s,0);uniFace(bx,wg[1],bx,wg[3],wg[4],-s,0);   // wing ends: street and back
      const zf=north?wg[3]:wg[1],zo=north?wg[1]:wg[3];uniFace(Math.min(mf,fx),zf,Math.max(mf,fx),zf,wg[4],0,north?1:-1);uniFace(wg[0],zo,wg[2],zo,wg[4],0,north?-1:1)}   // square side, outer side
    {const bx=s>0?mb[0]:mb[2];uniFace(bx,mb[1],bx,mb[3],mb[4],-s,0)}
    uniFace(mf,mb[1],mf,S.ris[1],mb[4],s,0);uniFace(mf,S.ris[3],mf,mb[3],mb[4],s,0);                          // main front beside the entrance block
    // entrance block: taller, three big portals, a pediment-like attic with the name band
    const[r0,rz0,r1,rz1]=S.ris,rh=26,rf=s>0?r1:r0;texturedBox(r0,rz0,r1,rz1,rh,'#e8d3a3',0,0);
    uniFace(rf,rz0+0.01,rf,rz1-0.01,rh,s,0,'ris');uniFace(r0,rz0,r1,rz0,rh,0,-1);uniFace(r0,rz1,r1,rz1,rh,0,1);hipRoof(r0,rz0,r1,rz1,rh+0.9,2.2,roofM,0.5);addMesh(new THREE.BoxGeometry(r1-r0+1,0.95,rz1-rz0+1),lam('#f1e5c4'),(r0+r1)/2,rh+0.37,(rz0+rz1)/2);
    const fs=s>0?1:-1;
    addMesh(new THREE.BoxGeometry(0.4,1.2,rz1-rz0-4),lam('#d8c08a'),rf+fs*0.25,rh-2.4,(rz0+rz1)/2);
    for(const dz of[-6,6])addMesh(new THREE.BoxGeometry(2.2,0.35,1.4),lam('#bfb39a'),rf+fs*1.2,0.18,(rz0+rz1)/2+dz);   // steps
    addMesh(new THREE.BoxGeometry(3,0.3,22),lam('#c9bda4'),rf+fs*1.5,0.15,(rz0+rz1)/2)}
  const sg=labelSprite('LUDWIG-MAXIMILIANS-UNIVERSITÄT','rgba(30,40,60,.85)','#f3e6c4',1.3);sg.position.set(L.sides[0].ris[2],31,366);scene.add(sg);
  // the two shell fountains: a wide round basin, a pedestal and a shallow shell bowl spilling over
  const stone=lam('#d4ccb8'),waterM=new THREE.MeshPhongMaterial({color:'#4f8fb0',shininess:120,envMap:envCube,reflectivity:0.5,combine:THREE.MixOperation,transparent:true,opacity:0.88});
  for(const[fx,fz]of L.founts){addMesh(new THREE.CylinderGeometry(4.6,4.75,0.75,40),stone,fx,0.37,fz);const rim=new THREE.Mesh(new THREE.TorusGeometry(4.55,0.2,6,40),stone);rim.rotation.x=Math.PI/2;rim.position.set(fx,0.76,fz);scene.add(rim);
    const w=new THREE.Mesh(new THREE.CylinderGeometry(4.35,4.35,0.08,40),waterM);w.position.set(fx,0.68,fz);scene.add(w);
    addMesh(new THREE.CylinderGeometry(0.45,0.8,1.6,12),stone,fx,1.3,fz);const sh=new THREE.Mesh(new THREE.SphereGeometry(1.7,24,8,0,Math.PI*2,Math.PI*0.6,Math.PI*0.4),stone);sh.position.set(fx,2.7,fz);sh.castShadow=true;scene.add(sh);
    const sw2=new THREE.Mesh(new THREE.CylinderGeometry(1.45,1.45,0.06,24),waterM);sw2.position.set(fx,2.05,fz);scene.add(sw2);addMesh(new THREE.CylinderGeometry(0.18,0.3,0.9,8),stone,fx,2.4,fz);
    fountains.push({x:fx,y:fz,top:2.9,r:3.6})}
}
// Allianz Arena: the inflated "rubber boat" — a shell of diamond-shaped air cushions that bulges out, rolls over into the roof ring and
// leaves an oval opening above the pitch; inside, the steep stands and the pitch; at night the cushions glow red
let arenaMat=null;
function allianzArena(L){const rx=L.rx,ry=L.ry;
  const tex=canvasTex(64,64,(g,w,h)=>{g.fillStyle='#8f989f';g.fillRect(0,0,w,h);
    const pillow=(cx,cy,r)=>{const gr=g.createRadialGradient(cx-4,cy-5,1,cx,cy,r);gr.addColorStop(0,'#ffffff');gr.addColorStop(0.55,'#eef2f5');gr.addColorStop(1,'#c3ccd4');g.fillStyle=gr;g.beginPath();g.moveTo(cx,cy-r);g.lineTo(cx+r,cy);g.lineTo(cx,cy+r);g.lineTo(cx-r,cy);g.closePath();g.fill()};
    pillow(32,32,30);for(const[cx,cy]of[[0,0],[64,0],[0,64],[64,64]])pillow(cx,cy,30)},true);
  const lathe=(pts,seg)=>{const g=new THREE.LatheGeometry(pts.map(([r,y])=>new THREE.Vector2(r,y)),seg||72);g.scale(rx,1,ry);g.computeVertexNormals();return g};
  // the cushion shell: from the glass plinth up, bulging, then rolling over into the roof down to the opening
  const shell=lathe([[0.93,2.6],[0.965,8],[0.99,15],[1.0,22],[0.99,29],[0.955,35],[0.9,40],[0.83,43.6],[0.75,45.6],[0.67,46.4],[0.6,46.2],[0.555,45.5]]);
  const t2=tex.clone();t2.needsUpdate=true;t2.repeat.set(46,8);
  arenaMat=new THREE.MeshLambertMaterial({map:t2,emissiveMap:t2,emissive:new THREE.Color(0,0,0),side:THREE.DoubleSide});
  const m=addMesh(shell,arenaMat,L.x,0,L.y);void m;
  // glass plinth with the entrances, and the underside of the roof seen through the opening
  addMesh(lathe([[0.92,0],[0.925,1.3],[0.93,2.6]],72),lam('#2b3138'),L.x,0,L.y);
  addMesh(lathe([[0.94,2.5],[0.965,2.75]],72),lam('#cfd5da',{side:THREE.DoubleSide}),L.x,0,L.y);
  addMesh(lathe([[0.555,45.3],[0.7,43.6],[0.84,39.5],[0.92,33]],72),lam('#565c63',{side:THREE.DoubleSide}),L.x,0,L.y);
  // stands: steep red tiers all the way round, a dark concourse gap between the two rings
  const st=canvasTex(8,64,(g,w,h)=>{for(let i=0;i<h;i+=4){g.fillStyle=i%8?'#a8282c':'#8c1f23';g.fillRect(0,i,w,3);g.fillStyle='#3a3133';g.fillRect(0,i+3,w,1)}},true);st.repeat.set(60,5);
  addMesh(lathe([[0.43,0.4],[0.52,7],[0.62,15],[0.64,16.5],[0.72,22],[0.84,31],[0.92,36]],72),new THREE.MeshLambertMaterial({map:st,side:THREE.DoubleSide}),L.x,0,L.y);
  // pitch with mown stripes and lines
  const pt=canvasTex(256,160,(g,w,h)=>{for(let i=0;i<12;i++){g.fillStyle=i%2?'#3f8a3a':'#4b9a43';g.fillRect(i*w/12,0,w/12+1,h)}g.strokeStyle='rgba(255,255,255,.9)';g.lineWidth=2;g.strokeRect(8,8,w-16,h-16);
    g.beginPath();g.moveTo(w/2,8);g.lineTo(w/2,h-8);g.stroke();g.beginPath();g.arc(w/2,h/2,18,0,Math.PI*2);g.stroke();g.strokeRect(8,h/2-36,34,72);g.strokeRect(w-42,h/2-36,34,72)});
  addMesh(new THREE.CylinderGeometry(1,1,0.4,48),lam('#3c7f37'),L.x,0.2,L.y).scale.set(rx*0.44,1,ry*0.44);
  const pitch=new THREE.Mesh(new THREE.PlaneGeometry(rx*0.62,ry*0.5),new THREE.MeshLambertMaterial({map:pt}));pitch.rotation.x=-Math.PI/2;pitch.position.set(L.x,0.42,L.y);pitch.receiveShadow=true;scene.add(pitch);
  for(const sd of[-1,1])addMesh(new THREE.BoxGeometry(0.15,2.4,7.3),lam('#ffffff'),L.x+sd*rx*0.3,1.6,L.y);
}
/* Olympiastadion: a bowl of stepped stands (high on the covered north side, low and set into a grass embankment in the south),
   the Marathon gates at both ends, the translucent tent roof on its cable net held by masts, floodlights, video boards and the flame bowl */
function olympiaStadion(L){const cx=L.x,cz=L.y,RXI=40,RYI=28,RXO=58,RYO=44,PI=Math.PI;
  const rx=t=>RXI+(RXO-RXI)*t,ry=t=>RYI+(RYO-RYI)*t;
  const P=(th,t,h)=>[cx+rx(t)*Math.cos(th),h,cz+ry(t)*Math.sin(th)];
  const wN=th=>smooth(-0.35,0.35,-Math.sin(th));   // 1 on the covered north side (z < cz), 0 in the south
  const NR=22;
  const prof=th=>{const w=wN(th),tb=0.74+0.2*w,H=7+7*w,h0=1.3,t=[],h=[];for(let r=0;r<=NR;r++){const k=r/NR;t.push(0.02+(tb-0.02)*k);h.push(h0+(H-h0)*Math.pow(k,1.12))}return{w,tb,H,t,h}};
  const pos=[],col=[];const C=new THREE.Color();
  const tri=(a,b,c,cl)=>{pos.push(...a,...b,...c);C.set(cl);for(let i=0;i<3;i++)col.push(C.r,C.g,C.b)};
  const quad=(a,b,c,d,cl)=>{tri(a,b,c,cl);tri(a,c,d,cl)};
  const quadC=(a,b,c,d,c1,c2)=>{const A=new THREE.Color(c1),B=new THREE.Color(c2);pos.push(...a,...b,...c,...a,...c,...d);for(const q of[A,A,B,A,B,B])col.push(q.r,q.g,q.b)};
  const SEAT=['#4d6a8b','#56759a','#4a6584','#5f7fa3'],RISER='#cdc8bc',WALK='#b9b4a8',GRASS='#6d9748',FACADE='#8e8a82';
  const thG=Math.asin(6/RYI);   // the Marathon gates at the east and west ends
  const halves=[[thG,PI-thG],[PI+thG,2*PI-thG]];const NS=64;
  for(const[a0,a1]of halves){
    for(let k=0;k<NS;k++){const ta=a0+(a1-a0)*k/NS,tb2=a0+(a1-a0)*(k+1)/NS,A=prof(ta),B=prof(tb2);const sec=Math.floor(k/8);
      // front wall
      quad(P(ta,0,0),P(tb2,0,0),P(tb2,0,A.h[0]),P(ta,0,A.h[0]),'#e6e1d6');quad(P(ta,0,A.h[0]),P(tb2,0,B.h[0]),P(tb2,A.t[0],B.h[0]),P(ta,A.t[0],A.h[0]),WALK);
      for(let r=0;r<NR;r++){const seat=SEAT[(sec+(r>7?1:0))%4];
        quad(P(ta,A.t[r],A.h[r]),P(tb2,B.t[r],B.h[r]),P(tb2,B.t[r],B.h[r+1]),P(ta,A.t[r],A.h[r+1]),RISER);
        quad(P(ta,A.t[r],A.h[r+1]),P(tb2,B.t[r],B.h[r+1]),P(tb2,B.t[r+1],B.h[r+1]),P(ta,A.t[r+1],A.h[r+1]),seat)}
      // walkway along the top, then the back: a grass embankment in the south, a ribbed concrete facade in the north
      const tw=t=>Math.min(1,t+0.04);
      quad(P(ta,A.tb,A.H),P(tb2,B.tb,B.H),P(tb2,tw(B.tb),B.H),P(ta,tw(A.tb),A.H),WALK);
      const ea=lerp(0.7,0,A.w),eb=lerp(0.7,0,B.w),cA=new THREE.Color(GRASS).lerp(new THREE.Color(FACADE),A.w).getStyle(),cB=new THREE.Color(GRASS).lerp(new THREE.Color(FACADE),B.w).getStyle();
      quadC(P(ta,tw(A.tb),A.H),P(tb2,tw(B.tb),B.H),P(tb2,1,eb),P(ta,1,ea),cA,cB);
      if(ea>0.05)quad(P(ta,1,ea),P(tb2,1,eb),P(tb2,1,0),P(ta,1,0),'#a59f92')}
    // the side walls of the gates
    for(const th of[a0,a1]){const A=prof(th);for(let r=0;r<NR;r++)quad(P(th,A.t[r],0),P(th,A.t[r+1],0),P(th,A.t[r+1],A.h[r+1]),P(th,A.t[r],A.h[r+1]),'#c4bfb3');
      quad(P(th,0,0),P(th,A.t[0],0),P(th,A.t[0],A.h[0]),P(th,0,A.h[0]),'#c4bfb3');
      quad(P(th,A.t[NR],0),P(th,1,0),P(th,1,lerp(0.7,0,A.w)),P(th,Math.min(1,A.tb+0.04),A.H),'#bdb8ac');quad(P(th,A.tb,0),P(th,A.tb+0.04,0),P(th,A.tb+0.04,A.H),P(th,A.tb,A.H),'#bdb8ac')}}
  {const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();
    const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));m.castShadow=m.receiveShadow=true;scene.add(m);landmarkMats.add(m.material)}
  // ribs on the north facade
  {const parts=[];for(let k=0;k<=28;k++){const th=PI+thG+0.08+(PI-2*thG-0.16)*k/28;const A=prof(th);if(A.w<0.6)continue;const p=P(th,1,0);
      parts.push({g:new THREE.BoxGeometry(1.0,A.H,0.7),color:'#cbc6ba',m:tm(p[0],A.H/2,p[2],-Math.atan2(ry(1)*Math.cos(th),-rx(1)*Math.sin(th)))})}
    if(parts.length){const m=new THREE.Mesh(mergeGeos(parts),new THREE.MeshLambertMaterial({vertexColors:true}));m.castShadow=m.receiveShadow=true;scene.add(m)}}
  // the floor: tartan track with lanes, a mown pitch with its lines
  {const S=6.25,w=82*S,h=58*S;const tx=canvasTex(512,364,(g)=>{g.save();g.scale(512/w,364/h);const ox=w/2,oy=h/2;
      g.fillStyle='#b14f39';g.beginPath();g.ellipse(ox,oy,40*S,28*S,0,0,PI*2);g.fill();
      g.strokeStyle='rgba(255,255,255,.75)';g.lineWidth=0.09*S;for(let i=1;i<=6;i++){g.beginPath();g.ellipse(ox,oy,(40-i*1.05)*S,(28-i*1.05)*S,0,0,PI*2);g.stroke()}
      g.save();g.beginPath();g.ellipse(ox,oy,32.6*S,20.6*S,0,0,PI*2);g.clip();for(let i=0;i<16;i++){g.fillStyle=i%2?'#3f8a3a':'#4a9842';g.fillRect(ox-33*S+i*66*S/16,oy-21*S,66*S/16+1,42*S)}g.restore();
      g.strokeStyle='rgba(255,255,255,.92)';g.lineWidth=0.14*S;const pw=25,ph=13.5;g.strokeRect(ox-pw*S,oy-ph*S,2*pw*S,2*ph*S);g.beginPath();g.moveTo(ox,oy-ph*S);g.lineTo(ox,oy+ph*S);g.stroke();
      g.beginPath();g.arc(ox,oy,4*S,0,PI*2);g.stroke();for(const sd of[-1,1]){g.strokeRect(ox+sd*pw*S-(sd>0?7*S:0),oy-8*S,7*S,16*S);g.strokeRect(ox+sd*pw*S-(sd>0?2.6*S:0),oy-3.6*S,2.6*S,7.2*S);
        g.beginPath();g.arc(ox+sd*(pw-5)*S,oy,3.6*S,sd>0?PI*0.62:-PI*0.38,sd>0?PI*1.38:PI*0.38);g.stroke()}
      g.fillStyle='#ffffff';g.beginPath();g.arc(ox,oy,0.3*S,0,PI*2);g.fill();g.restore()});
    const fl=new THREE.Mesh(new THREE.PlaneGeometry(82,58),new THREE.MeshLambertMaterial({map:tx,alphaTest:0.5,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-6}));fl.rotation.x=-PI/2;fl.position.set(cx,0.08,cz);fl.renderOrder=2;fl.receiveShadow=true;scene.add(fl);
    const white=lam('#f4f4f2'),net=lam('#ffffff',{transparent:true,opacity:0.35,side:THREE.DoubleSide,depthWrite:false});
    for(const sd of[-1,1]){const gx=cx+sd*25;for(const dz of[-2.4,2.4])addMesh(new THREE.CylinderGeometry(0.07,0.07,2.4,6),white,gx,1.2,cz+dz);addMesh(new THREE.BoxGeometry(0.12,0.12,4.9),white,gx,2.4,cz);
      const n=addMesh(new THREE.BoxGeometry(1.6,2.4,4.8),net,gx+sd*0.8,1.2,cz,{noShadow:true});void n}}
  // the tent roof over the north stand: a cable net with translucent panels, pulled up at three high points by masts outside
  {const ta=PI+0.3,tb3=2*PI-0.3,T0=-0.07,T1=1.42,peaks=[0.17,0.5,0.83];
    const RH=(f,t)=>{let h=23-6.8*t;for(const p of peaks)h+=6*Math.exp(-Math.pow((f-p)/0.11,2)-Math.pow((t-0.5)/0.42,2));h-=5.5*(1-smooth(0,0.16,f))+5.5*(1-smooth(0,0.16,1-f));h-=1.6*(1-smooth(0,0.25,t-T0));return h};
    const RP=(f,t)=>P(ta+(tb3-ta)*f,t,RH(f,t));
    const NU=72,NV=16,ps=[],uv=[],ix=[];for(let i=0;i<=NU;i++)for(let j=0;j<=NV;j++){const f=i/NU,t=T0+(T1-T0)*j/NV;ps.push(...RP(f,t));uv.push(f*34,j/NV*9)}
    for(let i=0;i<NU;i++)for(let j=0;j<NV;j++){const a=i*(NV+1)+j;ix.push(a,a+1,a+NV+1,a+1,a+NV+2,a+NV+1)}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(ps,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(ix);g.computeVertexNormals();
    const netTex=canvasTex(128,128,(c,w,h)=>{c.fillStyle='rgba(176,204,210,0.5)';c.fillRect(0,0,w,h);c.strokeStyle='rgba(48,58,62,0.95)';c.lineWidth=3;c.beginPath();c.moveTo(0,0);c.lineTo(w,h);c.moveTo(w,0);c.lineTo(0,h);c.stroke();
      c.strokeStyle='rgba(225,240,242,0.55)';c.lineWidth=1.5;c.strokeRect(1,1,w-2,h-2)},true);
    const roof=new THREE.Mesh(g,new THREE.MeshLambertMaterial({map:netTex,transparent:true,side:THREE.DoubleSide,depthWrite:false}));roof.renderOrder=2;scene.add(roof);
    const steel=lam('#c9ced2'),parts=[];
    const edge=(t,r)=>{const pts=[];for(let i=0;i<=NU;i++)pts.push(new THREE.Vector3(...RP(i/NU,t)));parts.push({g:new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),NU,r,5),color:'#d5d9dc'})};
    edge(T0,0.22);edge(T1,0.18);
    for(let i=0;i<=8;i++){const f=i/8,pts=[];for(let j=0;j<=NV;j++)pts.push(new THREE.Vector3(...RP(f,T0+(T1-T0)*j/NV)));parts.push({g:new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),NV,0.12,4),color:'#cfd3d6'})}
    for(const f of peaks){const th=ta+(tb3-ta)*f,base=P(th,1.8,0),top=P(th,1.64,38),hp=RP(f,0.5),he=RP(f,T1);
      parts.push({g:rodGeo(base,top,0.75,0.45,10),color:'#c4c9cd'});
      for(const q of[hp,he,RP(f-0.08,0.75),RP(f+0.08,0.75)])parts.push({g:rodGeo(top,q,0.09),color:'#5b6064'});
      for(const d of[-0.07,0.07]){const an=P(th+d,2.3,0.6);parts.push({g:rodGeo(top,an,0.12),color:'#5b6064'});parts.push({g:new THREE.BoxGeometry(2.4,1.2,2.4),color:'#b7b2a6',m:tm(an[0],0.6,an[2])})}
      parts.push({g:new THREE.SphereGeometry(0.9,10,8),color:'#d5d9dc',m:tm(top[0],top[1],top[2])})}
    // floodlights under the inner edge
    for(let i=1;i<24;i++){const f=i/24,p=RP(f,T0+0.02),th=ta+(tb3-ta)*f;parts.push({g:new THREE.BoxGeometry(1.3,0.55,0.8),color:'#eceae0',m:tm(p[0],p[1]-0.6,p[2],-th)})}
    const m=new THREE.Mesh(mergeGeos(parts),new THREE.MeshLambertMaterial({vertexColors:true}));m.castShadow=true;m.receiveShadow=true;scene.add(m);void steel}
  // video boards above the south curves, the Olympic flame bowl on the south-east rim
  {const tex=canvasTex(256,112,(g,w,h)=>{g.fillStyle='#0b0d10';g.fillRect(0,0,w,h);g.fillStyle='#ffb43a';g.font='bold 22px Bungee, sans-serif';g.textAlign='center';g.fillText('OLYMPIASTADION',w/2,34);
      g.fillStyle='#f4f4f4';g.font='bold 26px Bungee, sans-serif';g.fillText('ISAR  2 : 1  ALPEN',w/2,76);g.fillStyle='#7fd0ff';g.font='16px sans-serif';g.fillText("67'",w/2,100)});
    const bm=new THREE.MeshLambertMaterial({map:tex,emissiveMap:tex,emissive:new THREE.Color('#ffffff')});
    for(const th of[0.62,PI-0.62]){const A=prof(th),p=P(th,A.tb+0.02,A.H),a=Math.atan2(cx-p[0],cz-p[2]);
      for(const s of[-1,1])addMesh(new THREE.BoxGeometry(0.5,7,0.5),lam('#55595e'),p[0]+Math.cos(a)*s*5.5,A.H+3.5,p[2]-Math.sin(a)*s*5.5);
      const b=addMesh(new THREE.BoxGeometry(14,6,0.8),lam('#1b1d21'),p[0],A.H+8.5,p[2],{ry:a});void b;const sc=new THREE.Mesh(new THREE.PlaneGeometry(13.2,5.4),bm);sc.position.set(p[0]+Math.sin(a)*0.45,A.H+8.5,p[2]+Math.cos(a)*0.45);sc.rotation.y=a;scene.add(sc)}
    const th=0.32,A=prof(th),p=P(th,A.tb+0.02,A.H);addMesh(new THREE.CylinderGeometry(0.5,0.9,3,10),lam('#8b8f93'),p[0],A.H+1.5,p[2]);
    addMesh(new THREE.CylinderGeometry(2.2,0.7,1.4,16),lam('#6d6f72'),p[0],A.H+3.6,p[2])}
}
/* ---------- landmarks of the Tegernsee valley ---------- */
// an alpine building drawn through the house pipeline (station, grand hotel, club house)
// a slab along a polyline (platforms, canopies): one closed mesh, so no overlapping boxes flicker
function ribbonSlab(P,hw,y0,y1,off){off=off||0;const L=[],Rr=[];for(let i=0;i<P.length;i++){const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],l=hypot(dx,dy)||1,nx=-dy/l,ny=dx/l;L.push([P[i][0]+nx*(off-hw),P[i][1]+ny*(off-hw)]);Rr.push([P[i][0]+nx*(off+hw),P[i][1]+ny*(off+hw)])}
  const v=[];const q=(a,b,c,d)=>v.push(...a,...b,...c,...a,...c,...d);
  for(let i=0;i+1<P.length;i++){q([L[i][0],y1,L[i][1]],[Rr[i][0],y1,Rr[i][1]],[Rr[i+1][0],y1,Rr[i+1][1]],[L[i+1][0],y1,L[i+1][1]]);
    q([L[i][0],y0,L[i][1]],[L[i][0],y1,L[i][1]],[L[i+1][0],y1,L[i+1][1]],[L[i+1][0],y0,L[i+1][1]]);q([Rr[i][0],y0,Rr[i][1]],[Rr[i+1][0],y0,Rr[i+1][1]],[Rr[i+1][0],y1,Rr[i+1][1]],[Rr[i][0],y1,Rr[i][1]]);
    if(y0>0.05)q([L[i][0],y0,L[i][1]],[L[i+1][0],y0,L[i+1][1]],[Rr[i+1][0],y0,Rr[i+1][1]],[Rr[i][0],y0,Rr[i][1]])}
  for(const i of[0,P.length-1])q([L[i][0],y0,L[i][1]],[Rr[i][0],y0,Rr[i][1]],[Rr[i][0],y1,Rr[i][1]],[L[i][0],y1,L[i][1]]);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));g.computeVertexNormals();return g}
function alpBuilding(box,floors,o){o=o||{};const[x0,z0,x1,z1]=box;const acc=newAcc();
  addAlpineGeo(acc,{pts:[[x0,z0],[x1,z0],[x1,z1],[x0,z1]],h:floors*2.85+0.4,wall:o.wall||'#f3efe6',roof:o.roof||'#5b4a3e',seed:o.seed||0.37,front:o.front||{x:(x0+x1)/2,y:z1+5,nx:0,ny:1},
    alp:{kind:o.kind||'dorf',floors,wood:!!o.wood,bal:o.bal!==false,over:o.over||1.2,pitch:o.pitch||0.25,ridgeLong:true}});
  const ms=accMeshes(acc,true);if(o.y0)for(const m of ms)m.position.y=o.y0;return ms}
function churchTower(x,z,w,h,cap,col,capCol){const st=lam(col||'#f2eee4');addMesh(new THREE.BoxGeometry(w,h,w),st,x,h/2,z);
  addMesh(new THREE.BoxGeometry(w+0.4,0.4,w+0.4),lam('#d9d1bf'),x,h,z);
  const clock=lam('#2c2a26');for(const[dx,dz,ry]of[[w/2+0.02,0,Math.PI/2],[-w/2-0.02,0,-Math.PI/2],[0,w/2+0.02,0],[0,-w/2-0.02,Math.PI]]){const c=addMesh(new THREE.CircleGeometry(Math.min(1.15,w*0.17),16),clock,x+dx,h-w*1.4,z+dz,{ry,noShadow:true});void c;const d=addMesh(new THREE.CircleGeometry(Math.min(0.95,w*0.14),16),lam('#e9d9a6',{emissive:'#3a2e10'}),x+dx*1.004,h-w*1.4,z+dz*1.004,{ry,noShadow:true});void d}
  if(cap==='onion')onion(x,h+0.3,z,w*0.5,capCol||'#4d7a55');
  else if(cap==='spire'){addMesh(new THREE.ConeGeometry(w*0.72,w*2.6,4),lam(capCol||'#5d6b66'),x,h+w*1.3,z,{ry:Math.PI/4});addMesh(new THREE.ConeGeometry(0.12,1.6,6),lam('#d8b440'),x,h+w*2.6+0.8,z)}
  else{const pr=[[0.64,0],[0.68,0.08],[0.62,0.3],[0.48,0.52],[0.26,0.7],[0.15,0.8],[0.15,0.92],[0.24,0.98],[0.25,1.08],[0.15,1.16],[0.1,1.24],[0.17,1.32],[0.13,1.42],[0.04,1.5],[0.02,1.62]].map(([r,y])=>new THREE.Vector2(r*w,y*w));
    const cap=addMesh(new THREE.LatheGeometry(pr,16),lam(capCol||'#4f7c63'),x,h+0.35,z);void cap;addMesh(new THREE.BoxGeometry(w*1.02,0.7,w*1.02),lam('#e9e2d2'),x,h+0.35,z);addMesh(new THREE.ConeGeometry(0.08,1.2,6),lam('#d8b440'),x,h+0.35+w*1.62+0.6,z)}
  // the louvres of the bell chamber
  for(const[dx,dz,ry]of[[w/2+0.03,0,Math.PI/2],[-w/2-0.03,0,-Math.PI/2],[0,w/2+0.03,0],[0,-w/2-0.03,Math.PI]])addMesh(new THREE.PlaneGeometry(w*0.28,w*0.5),lam('#3a3631'),x+dx,h-w*0.75,z+dz,{ry,noShadow:true})}
function nave(box,h,roofCol,wall){const[x0,z0,x1,z1]=box;texturedBox(x0,z0,x1,z1,h,wall||'#f2eee4',0,1);const L=x1-x0,D=z1-z0;
  if(L>=D)prismRoof((x0+x1)/2,(z0+z1)/2,L,D,h,D*0.55,lam(roofCol||'#8c4a3a'),0.5);else{const m=prismRoof((x0+x1)/2,(z0+z1)/2,D,L,h,L*0.55,lam(roofCol||'#8c4a3a'),0.5);m.rotation.y=Math.PI/2}}
function regionLandmark(L){
  switch(L.k){
    case'schloss':{   // former abbey: three-storey wings round a courtyard, the church of St. Quirin between them, its two towers to the lake
      for(const w of L.wings){texturedBox(w[0],w[1],w[2],w[3],13,'#f3efe6',0,0);hipRoof(w[0],w[1],w[2],w[3],13,4.2,lam('#9a5643'),0.6)}
      nave(L.nave,17,'#9a5643');for(const t of L.towers){const x=(t[0]+t[2])/2,z=(t[1]+t[3])/2;churchTower(x,z,t[2]-t[0],31,'dome','#f3efe6','#4f7c63')}
      const lb=labelSprite('Herzogliches Bräustüberl','rgba(60,34,18,.85)','#ffe3a8',1.4);lb.position.set(1246,16.5,2876);scene.add(lb);
      const lb2=labelSprite('Schloss Tegernsee','rgba(20,22,26,.72)','#fff',1.8);lb2.position.set(L.x,40,L.y);scene.add(lb2);break}
    case'laurentius':{nave(L.nave,9.5,'#8a4536');const t=L.tower;churchTower((t[0]+t[2])/2,(t[1]+t[3])/2,t[2]-t[0],21,'spire','#f4f0e6','#4c5a55');
      // the low wall of the churchyard
      for(const[a,b,c,d]of[[1146,3498,1190,3499],[1146,3521,1190,3522],[1146,3498,1147,3522],[1189,3498,1190,3522]])addMesh(new THREE.BoxGeometry(c-a,1.1,d-b),lam('#e8e2d4'),(a+c)/2,0.55,(b+d)/2);break}
    case'aegidius':{nave(L.nave,9,'#7e4434');const t=L.tower;churchTower((t[0]+t[2])/2,(t[1]+t[3])/2,t[2]-t[0],20,'onion','#f2eee4','#3f6e52');break}
    case'leonhard':{nave(L.nave,7.5,'#7e4434');const t=L.tower;churchTower((t[0]+t[2])/2,(t[1]+t[3])/2,t[2]-t[0],15,'onion','#f2eee4','#3f6e52');break}
    case'spielbank':{const[x0,z0,x1,z1]=L.box;texturedBox(x0,z0,x1,z1,7.5,'#d8dadc',0,2);addMesh(new THREE.BoxGeometry(x1-x0+4,0.5,z1-z0+4),lam('#5a3d26'),(x0+x1)/2,7.75,(z0+z1)/2);
      for(let z=z0+1;z<z1;z+=3.2)addMesh(new THREE.BoxGeometry(0.25,7.5,0.35),lam('#7a5233'),x1+0.2,3.75,z);
      const lb=labelSprite('SPIELBANK','rgba(25,20,16,.86)','#e8c66a',1.6);lb.position.set((x0+x1)/2,11,(z0+z1)/2);scene.add(lb);break}
    case'grandhotel':{alpBuilding(L.box,5,{kind:'hotel',wall:'#f4efe4',roof:'#4f4b48',front:{x:L.box[0]-10,y:(L.box[1]+L.box[3])/2,nx:1,ny:0},seed:0.71});
      const lb=labelSprite('Seehotel Überfahrt','rgba(20,22,26,.72)','#fff',1.4);lb.position.set(L.x,22,L.y);scene.add(lb);break}
    case'bahnhof':{const[x0,z0,x1,z1]=L.box;alpBuilding(L.box,2,{kind:'dorf',wall:'#efe5cf',roof:'#5b4a3e',wood:true,bal:false,front:{x:(x0+x1)/2,y:z1+6,nx:0,ny:-1},seed:L.terminus?0.12:0.55});
      const lb=labelSprite(L.name.replace('Bahnhof ',''),'rgba(20,60,140,.9)','#fff',1.3);lb.position.set((x0+x1)/2,8.2,(z0+z1)/2);scene.add(lb);
      // platform canopy
      const st=(W.reg.stations||[]).find(s=>L.name.endsWith(s.name));if(st){const P=st.pts,roofM=lam('#5d4532'),post=lam('#3e4248');const n=P.length,i0=Math.floor(n*0.25),i1=Math.floor(n*0.75);
        addMesh(ribbonSlab(P.slice(i0,i1+1),1.8,3.3,3.5),roofM,0,0,0);for(let i=i0;i<=i1;i+=3)addMesh(new THREE.CylinderGeometry(0.09,0.09,3.3,6),post,P[i][0],1.65,P[i][1]);
        // platform edge
        addMesh(ribbonSlab(P,1.6,0,0.4),lam('#bdb8ad'),0,0,0,{noShadow:true});for(const o of[-1.42,1.42])addMesh(ribbonSlab(P,0.12,0.4,0.43,o),lam('#f2efe6'),0,0,0,{noShadow:true})}
      if(L.terminus){const R=W.reg.rail,e=W.pointAt(R.pts,R.cum,R.len-0.8);const a=-Math.atan2(e.ty,e.tx);addMesh(new THREE.BoxGeometry(0.5,1.1,3),lam('#b8352c'),e.x,0.55,e.y,{ry:a})}break}
    case'wallbergbahn':{const[x0,z0,x1,z1]=L.box;texturedBox(x0,z0,x1,z1,8,'#e6e2da',0,1);addMesh(new THREE.BoxGeometry(x1-x0+2,0.6,z1-z0+2),lam('#5a3d26'),(x0+x1)/2,8.3,(z0+z1)/2);
      const lb=labelSprite('Wallbergbahn','rgba(180,30,30,.88)','#fff',1.4);lb.position.set((x0+x1)/2,11.5,(z0+z1)/2);scene.add(lb);
      const T=L.top,B=L.bot,hT=W.terrainAt(T.x,T.y),[a0,b0,a1,b1]=L.topBox;
      texturedBox(a0,b0,a1,b1,7,'#e6e2da',hT-0.3,1);
      addMesh(new THREE.BoxGeometry(a1-a0+2,0.6,b1-b0+2),lam('#5a3d26'),(a0+a1)/2,hT+7.2,(b0+b1)/2);
      // the summit cross
      addMesh(new THREE.BoxGeometry(0.4,7,0.4),lam('#6b4a2e'),T.x+16,W.terrainAt(T.x+16,T.y+6)+3.5,T.y+6);addMesh(new THREE.BoxGeometry(3,0.35,0.35),lam('#6b4a2e'),T.x+16,W.terrainAt(T.x+16,T.y+6)+5.4,T.y+6);
      // two cables, pylons, gondolas (moved in the frame loop)
      const p0=new THREE.Vector3(B.x,7.5,B.y),p1=new THREE.Vector3(T.x,hT+6,T.y);const cab=lam('#2a2d31'),pyl=lam('#8e959c');const dir=new THREE.Vector3().subVectors(p1,p0),len=dir.length(),side=new THREE.Vector3(-dir.z,0,dir.x).normalize();
      const sag=t=>-Math.sin(Math.PI*t)*len*0.035;const cablePt=(t,s)=>new THREE.Vector3().lerpVectors(p0,p1,t).addScaledVector(side,s*2.2).add(new THREE.Vector3(0,sag(t),0));
      for(const s of[-1,1]){const pts=[];for(let i=0;i<=40;i++)pts.push(cablePt(i/40,s));addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),60,0.06,4),cab,0,0,0,{noShadow:true})}
      for(const t of[0.22,0.48,0.74]){const c=cablePt(t,0),g=W.terrainAt(c.x,c.z);const hh=c.y-g+1.2;addMesh(new THREE.BoxGeometry(1.0,hh,1.0),pyl,c.x,g+hh/2,c.z);addMesh(new THREE.BoxGeometry(0.6,0.4,6),pyl,c.x,c.y+1,c.z,{ry:-Math.atan2(dir.z,dir.x)})}
      const gond=[];const gg=mergeGeos([{g:new THREE.BoxGeometry(2.2,2.0,1.8),color:'#c0262d',m:tm(0,-2.3,0)},{g:new THREE.BoxGeometry(2.25,0.8,1.85),color:'#9fc4dc',m:tm(0,-1.9,0)},{g:new THREE.CylinderGeometry(0.05,0.05,2.2,4),color:'#2a2d31',m:tm(0,-0.6,0)}]);
      for(let i=0;i<8;i++){const m=new THREE.Mesh(gg,new THREE.MeshLambertMaterial({vertexColors:true}));m.castShadow=true;scene.add(m);gond.push({m,t0:i/8,s:i%2?1:-1})}
      R3.gondolas={list:gond,pt:cablePt};break}
    case'portal':{const x=L.x,z=L.y,h0=W.terrainAt(x-2,z)||0;const conc=lam('#a9a59c');
      for(const s of[-1,1])addMesh(new THREE.BoxGeometry(2.2,11,9.5),conc,x+0.6,5.5,z+s*8.25);addMesh(new THREE.BoxGeometry(2.2,4.4,7),conc,x+0.6,8.8,z);   // the face round the opening
      const dark=new THREE.MeshBasicMaterial({color:'#08090a'});addMesh(new THREE.PlaneGeometry(7,6.6),dark,x+2.2,3.3,z,{ry:-Math.PI/2,noShadow:true});
      for(const s of[-1,1])addMesh(new THREE.PlaneGeometry(1.6,6.6),dark,x+1.4,3.3,z+s*3.48,{ry:s>0?Math.PI:0,noShadow:true});addMesh(new THREE.PlaneGeometry(1.6,7),dark,x+1.4,6.58,z,{rx:Math.PI/2,ry:Math.PI/2,noShadow:true});
      for(const s of[-1,1])addMesh(new THREE.BoxGeometry(16,7,1.2),conc,x-7,3.5,z+s*14,{ry:s*0.2});void h0;
      const lb=labelSprite('Taubenbergtunnel','rgba(20,22,26,.72)','#fff',1.2);lb.position.set(x+1,13,z);scene.add(lb);break}
    case'rast':{const R0=L.R,sd=R0.sd,bb=q=>{const xs=q.map(p=>p[0]),ys=q.map(p=>p[1]);return[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]};
      // fuel station: canopy on four posts with a lit underside, pump islands, the shop, the price pylon at the service road
      {const[x0,z0,x1,z1]=bb(R0.canopy),cx=(x0+x1)/2,cz=(z0+z1)/2,w=x1-x0,d=z1-z0;
       for(const dx of[-w/2+1.5,w/2-1.5])for(const dz of[-d/2+2,d/2-2])addMesh(new THREE.BoxGeometry(0.45,5.4,0.45),lam('#d9dcde'),cx+dx,2.7,cz+dz);
       addMesh(new THREE.BoxGeometry(w,0.9,d),lam('#f2f3f1'),cx,5.85,cz);
       for(const[ox,oz,lx,lz]of[[0,-d/2,w+0.1,0.06],[0,d/2,w+0.1,0.06],[-w/2,0,0.06,d+0.1],[w/2,0,0.06,d+0.1]]){addMesh(new THREE.BoxGeometry(lx||0.06,0.42,lz||0.06),lam('#2f8a4a'),cx+ox,5.7,cz+oz,{noShadow:true});addMesh(new THREE.BoxGeometry(lx||0.06,0.12,lz||0.06),lam('#f2c230'),cx+ox,6.0,cz+oz,{noShadow:true})}
       const under=new THREE.Mesh(new THREE.PlaneGeometry(w-1,d-1),new THREE.MeshBasicMaterial({color:'#f4f6f2'}));under.rotation.x=Math.PI/2;under.position.set(cx,5.39,cz);scene.add(under);
       for(const[px,pz]of R0.pumps){addMesh(new THREE.BoxGeometry(1.6,0.25,2.8),lam('#b9bdc0'),px,0.12,pz);addMesh(new THREE.BoxGeometry(0.6,1.7,0.9),lam('#e9ecee'),px,1.1,pz);addMesh(new THREE.BoxGeometry(0.62,0.35,0.92),lam('#2f8a4a'),px,1.85,pz);addMesh(new THREE.BoxGeometry(0.02,0.4,0.5),lam('#203040',{emissive:'#1a3040'}),px+0.31,1.35,pz,{noShadow:true});addMesh(new THREE.BoxGeometry(0.02,0.4,0.5),lam('#203040',{emissive:'#1a3040'}),px-0.31,1.35,pz,{noShadow:true})}
       const lb=labelSprite('TANKSTELLE','rgba(47,138,74,.95)','#fff',1.1);lb.position.set(cx,7.4,cz);scene.add(lb)}
      {const[x0,z0,x1,z1]=bb(R0.shop);texturedBox(x0,z0,x1,z1,4.6,'#e4e6e3',0,2);addMesh(new THREE.BoxGeometry(x1-x0+0.4,0.55,z1-z0+0.4),lam('#2f8a4a'),(x0+x1)/2,4.4,(z0+z1)/2);addMesh(new THREE.BoxGeometry(x1-x0+0.5,0.12,z1-z0+0.5),lam('#f2c230'),(x0+x1)/2,4.73,(z0+z1)/2);
       const lb=labelSprite('Shop · Kaffee · WC','rgba(20,22,26,.8)','#fff',0.8);lb.position.set((x0+x1)/2,6.2,(z0+z1)/2);scene.add(lb)}
      {const px=R0.X+sd*5,pz=1612,tex=canvasTex(128,192,(g,w,h)=>{g.fillStyle='#173d26';g.fillRect(0,0,w,h);g.fillStyle='#2f8a4a';g.fillRect(0,0,w,36);g.fillStyle='#fff';g.font='bold 22px sans-serif';g.textAlign='center';g.fillText('TANKEN',w/2,26);
         g.textAlign='left';g.font='bold 14px sans-serif';const rows=[['Super E10','1,79⁹'],['Super','1,85⁹'],['Diesel','1,69⁹']];rows.forEach(([n,v],i)=>{g.fillStyle='#e9efe9';g.fillText(n,8,70+i*40);g.fillStyle='#ffd34d';g.textAlign='right';g.fillText(v,w-8,70+i*40);g.textAlign='left'})});
       addMesh(new THREE.BoxGeometry(0.5,6,0.5),lam('#8c9196'),px,3,pz);const pl=new THREE.Mesh(new THREE.BoxGeometry(2.2,3.3,0.35),[lam('#173d26'),lam('#173d26'),lam('#173d26'),lam('#173d26'),new THREE.MeshLambertMaterial({map:tex,emissiveMap:tex,emissive:new THREE.Color('#ffffff')}),new THREE.MeshLambertMaterial({map:tex,emissiveMap:tex,emissive:new THREE.Color('#ffffff')})]);pl.position.set(px,6.6,pz);pl.rotation.y=Math.PI/2;scene.add(pl)}
      // the Rasthaus with its terrace
      {const[x0,z0,x1,z1]=bb(R0.haus);alpBuilding([x0,z0,x1,z1],2,{kind:'dorf',wood:true,wall:'#f1e8d6',roof:'#5b4a3e',front:{x:(x0+x1)/2,y:z1+6,nx:0,ny:1},seed:sd<0?0.21:0.64,bal:false});
       const lb=labelSprite('Rasthaus · Brotzeit','rgba(60,34,18,.88)','#ffe3a8',1.1);lb.position.set((x0+x1)/2,12,(z0+z1)/2);scene.add(lb)}
      // the blue signs 500 m before the exit, on the right of the carriageway
      {const y=sd<0?1380:1960,x=W.MAP?(sd<0?1272-10.5:1271+10.5):0;const tex=canvasTex(256,160,(g,w,h)=>{g.fillStyle='#1d4f9c';g.fillRect(0,0,w,h);g.strokeStyle='#fff';g.lineWidth=5;g.strokeRect(5,5,w-10,h-10);g.fillStyle='#fff';g.textAlign='center';g.font='bold 24px sans-serif';g.fillText('Holzkirchen',w/2,44);
          g.font='18px sans-serif';g.fillText('Tank- und Rastanlage',w/2,76);g.font='bold 34px sans-serif';g.fillText('⛽  🍴  P  WC',w/2,122);g.font='bold 18px sans-serif';g.fillText('500 m',w/2,148)});
       for(const dx of[-1.4,1.4])addMesh(new THREE.CylinderGeometry(0.07,0.07,4,6),lam('#9aa0a6'),x,2,y+dx);const pl=new THREE.Mesh(new THREE.PlaneGeometry(3.6,2.25),new THREE.MeshLambertMaterial({map:tex,side:THREE.DoubleSide}));pl.position.set(x,4.3,y);pl.rotation.y=sd<0?Math.PI:0;pl.rotation.y=Math.PI/2*(sd<0?1:-1)+Math.PI/2;scene.add(pl)}
      break}
    case'airstrip':{const S=L.S,[x0,z0,x1,z1]=S.hangar;const wood=lam('#7a5236'),roofM=lam('#6d7176');
      addMesh(new THREE.BoxGeometry(x1-x0,6.5,1.2),wood,(x0+x1)/2,3.25,z0+0.6);for(const xx of[x0+0.6,x1-0.6])addMesh(new THREE.BoxGeometry(1.2,6.5,z1-z0),wood,xx,3.25,(z0+z1)/2);
      const rf=addMesh(new THREE.BoxGeometry(x1-x0+1.5,0.35,z1-z0+1.2),roofM,(x0+x1)/2,6.7,(z0+z1)/2);void rf;
      alpBuilding(S.club,1,{kind:'chalet',wood:true,bal:false,wall:'#ece4d4',front:{x:(S.club[0]+S.club[2])/2,y:S.y,nx:0,ny:-1},seed:0.83});
      const lb=labelSprite('Flugplatz Gmund · Fliegerstüberl','rgba(20,22,26,.72)','#fff',1.1);lb.position.set((S.club[0]+S.club[2])/2,8,(S.club[1]+S.club[3])/2);scene.add(lb);
      // windsock
      const wx=S.x0+30,wz=S.y+S.w/2+8;addMesh(new THREE.CylinderGeometry(0.07,0.09,6,6),lam('#d8d8d4'),wx,3,wz);
      const sockTex=canvasTex(64,16,(g)=>{for(let i=0;i<5;i++){g.fillStyle=i%2?'#ffffff':'#e8541e';g.fillRect(i*12.8,0,12.8,16)}});
      const sock=new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.18,2.6,10,1,true),new THREE.MeshLambertMaterial({map:sockTex,side:THREE.DoubleSide}));sock.rotation.z=Math.PI/2+0.25;sock.position.set(wx+1.3,5.6,wz);sock.castShadow=true;scene.add(sock);R3.windsock=sock;break}
  }
}
// piers, hunting hides, beer-garden tables, signs
function regionProps(){const RG=W.reg;if(!RG)return;
  const deck=lam('#8a6a4a'),post=lam('#5a4330');
  for(const P of RG.piers){const c=Math.cos(P.a),s2=Math.sin(P.a),cx=P.x+c*P.len/2,cz=P.y+s2*P.len/2;addMesh(new THREE.BoxGeometry(P.len,0.22,3.2),deck,cx,0.42,cz,{ry:-P.a});
    for(let d=2;d<P.len;d+=4)for(const o of[-1.4,1.4])addMesh(new THREE.CylinderGeometry(0.14,0.14,1.6,6),post,P.x+c*d-s2*o,-0.4,P.y+s2*d+c*o,{noShadow:true});
    const e=P.end;addMesh(new THREE.BoxGeometry(4.5,0.22,6),deck,e.x+c*1.5,0.42,e.y+s2*1.5,{ry:-P.a});
    const sg=labelSprite('Schiffsanlegestelle '+P.name,'rgba(20,60,140,.88)','#fff',0.9);sg.position.set(P.x,3.2,P.y);scene.add(sg)}
  // hochsitz: four legs, a ladder, a small cabin with a roof
  const hs=mergeGeos([...[[-0.8,-0.8],[0.8,-0.8],[-0.8,0.8],[0.8,0.8]].map(([x,z])=>({g:new THREE.CylinderGeometry(0.08,0.1,4.2,5),color:'#6b4a2e',m:tm(x,2.1,z,0,1,1,1,0)})),
    {g:new THREE.BoxGeometry(1.9,0.12,1.9),color:'#7a5233',m:tm(0,4.2,0)},{g:new THREE.BoxGeometry(1.9,1.0,0.08),color:'#7a5233',m:tm(0,4.75,0.92)},{g:new THREE.BoxGeometry(1.9,1.0,0.08),color:'#7a5233',m:tm(0,4.75,-0.92)},{g:new THREE.BoxGeometry(0.08,1.0,1.9),color:'#7a5233',m:tm(-0.92,4.75,0)},
    {g:new THREE.BoxGeometry(2.3,0.12,2.3),color:'#4b3a2a',m:tm(0,5.95,0,0,1,1,1,0.12)},...[0.9,1.8,2.7,3.6].map(y=>({g:new THREE.BoxGeometry(0.06,0.06,0.7),color:'#6b4a2e',m:tm(1.35,y,0)})),{g:rodGeo([1.25,0,-0.35],[1.0,4.2,-0.35],0.05),color:'#6b4a2e'},{g:rodGeo([1.25,0,0.35],[1.0,4.2,0.35],0.05),color:'#6b4a2e'}]);
  for(const h of RG.hides){const m=new THREE.Mesh(hs,new THREE.MeshLambertMaterial({vertexColors:true}));m.position.set(h.x,W.terrainAt(h.x,h.y),h.y);m.rotation.y=h.a;m.castShadow=true;scene.add(m)}
  // signs on posts
  for(const S of RG.signs){const town=S.kind==='town',mw=S.kind==='mw';const tex=canvasTex(256,mw?160:96,(g,w,h)=>{g.fillStyle=mw?'#1d4f9c':'#f3c62b';g.fillRect(0,0,w,h);g.strokeStyle=mw?'#fff':'#111';g.lineWidth=6;g.strokeRect(5,5,w-10,h-10);
      g.fillStyle=mw?'#fff':'#111';g.textAlign='center';g.textBaseline='middle';if(mw){g.font='bold 30px sans-serif';g.fillText('Ende der',w/2,40);g.fillText('Autobahn',w/2,78);g.strokeStyle='#d9302b';g.lineWidth=8;g.beginPath();g.moveTo(30,140);g.lineTo(226,100);g.stroke()}
      else{g.font=(town?'bold ':'')+(S.text.length>14?'26':'34')+'px sans-serif';g.fillText(S.text,w/2,town?52:48);if(town){g.font='18px sans-serif';g.fillText('Landkreis Miesbach',w/2,82)}}});
    const pl=new THREE.Mesh(new THREE.PlaneGeometry(mw?2.4:2.6,mw?1.5:1.0),new THREE.MeshLambertMaterial({map:tex,side:THREE.DoubleSide}));pl.position.set(S.x,2.4,S.y);pl.rotation.y=-S.a+Math.PI/2;scene.add(pl);
    addMesh(new THREE.CylinderGeometry(0.05,0.05,2.4,6),lam('#9aa0a6'),S.x,1.2,S.y)}
}
function dorfkirche(x,y){
  const wall=lam('#f1ece0');addMesh(new THREE.BoxGeometry(16,8,10),wall,x+1,4,y);prismRoof(x+1,y,16,10,8,4.5,lam('#9c4b3a'),0.5);
  addMesh(new THREE.BoxGeometry(4.6,20,4.6),wall,x-8.5,10,y);onion(x-8.5,20,y,2.3,'#4f7a52');
  const clock=new THREE.Mesh(new THREE.CircleGeometry(0.9,16),lam('#2a2a2a'));clock.position.set(x-10.82,16,y);clock.rotation.y=-Math.PI/2;scene.add(clock);
}
/* ---------- aircraft ---------- */
const LIVERY={isar:{body:'#f4f5f7',tail:'#1f4f8a',stripe:'#1f4f8a',eng:'#1f4f8a',name:'ISAR AIR'},alpen:{body:'#f4f5f7',tail:'#c8102e',stripe:'#c8102e',eng:'#d9dadc',name:'ALPENFLUG'},
  bavaria:{body:'#f4f5f7',tail:'#5aa9e6',stripe:'#5aa9e6',eng:'#f4f5f7',name:'BAVARIA JET'},edelweiss:{body:'#f4f5f7',tail:'#3d3a8c',stripe:'#e0a526',eng:'#3d3a8c',name:'ENZIAN'},
  nordlicht:{body:'#1b2740',tail:'#33c48d',stripe:'#33c48d',eng:'#1b2740',name:'NORDLICHT'},cargo:{body:'#f4f5f7',tail:'#f28c28',stripe:'#6b6e73',eng:'#f28c28',name:'MUC CARGO'},
  privat:{body:'#1d1f24',tail:'#c9a227',stripe:'#c9a227',eng:'#2a2c31',belly:'#26282d',name:'ISAR ONE'},luftwaffe:{body:'#7d8790',tail:'#6c757d',stripe:'#2f3338',eng:'#5b6269',belly:'#9aa3ab',name:''}};
const planeCache=new Map();
const PLANE_T={narrow:{len:38,span:35,r:2.0,eng:2,er:1.0,el:4.6},wide:{len:64,span:62,r:3.0,eng:2,er:1.65,el:7},jumbo:{len:70,span:64,r:3.2,eng:4,er:1.25,el:5.2},
  regio:{len:27,span:27,r:1.35,eng:2,er:0.55,el:4.2,prop:true,high:true},cessna:{len:8.3,span:11,r:0.62,eng:0,prop:true,high:true,nose:true,small:true},
  bizjet:{len:15,span:13.5,r:0.85,eng:2,er:0.42,el:2.5,rear:true,ttail:true,cy:1.95},fighter:{len:15.5,span:10,r:0.75,small:true,fighter:true,cy:1.9}};
function planeDims(type){const T=PLANE_T[type]||PLANE_T.narrow;return{T,cy:T.cy||(T.small?1.15:T.r+(T.high?1.0:1.7))}}
// smooth engine pod made by rotating a profile (front lip, fat middle, tapered exhaust)
function nacelleGeo(R,L){const pts=[[0.001,-L*0.62],[R*0.32,-L*0.6],[R*0.5,-L*0.5],[R*0.72,-L*0.32],[R*0.95,-L*0.05],[R,L*0.18],[R*0.98,L*0.4],[R*0.9,L*0.5],[R*0.8,L*0.47]].map(p=>new THREE.Vector2(p[0],p[1]));
  const g=new THREE.LatheGeometry(pts,18);g.rotateZ(-Math.PI/2);return g}
/* smooth parametric surfaces for aircraft: fuselages/pods as cross-sections along x, wings as airfoil lofts */
const E1=t=>t>=1?1:t<=0?0:Math.sqrt(1-(1-t)*(1-t));
const linA=(a,b,n)=>{const r=[];for(let i=0;i<=n;i++)r.push(a+(b-a)*i/n);return r};
// point on a section: S(x)->{yt,yb,w,n}; a=0 top, +pi/2 the +z side; n>2 makes it boxier (superellipse); 4th value = section centre height
function secP(S,x,a){const s=S(x),c=Math.cos(a),si=Math.sin(a),e=2/(s.n||2),yc=(s.yt+s.yb)/2,ry=Math.max(0.006,(s.yt-s.yb)/2);
  return[x,yc+ry*Math.sign(c)*Math.pow(Math.abs(c),e),Math.max(0.006,s.w)*Math.sign(si)*Math.pow(Math.abs(si),e),yc]}
// angle on section S at x whose surface height is y (on the +z side)
function secA(S,x,y){const s=S(x),yc=(s.yt+s.yb)/2,ry=Math.max(0.006,(s.yt-s.yb)/2),q=clamp((y-yc)/ry,-1,1),n=s.n||2;return Math.acos(Math.sign(q)*Math.pow(Math.abs(q),n/2))}
function orientedGeo(pos,nor,idx){
  for(let k=0;k<idx.length;k+=3){const i=idx[k]*3,j=idx[k+1]*3,m=idx[k+2]*3;
    const ux=pos[j]-pos[i],uy=pos[j+1]-pos[i+1],uz=pos[j+2]-pos[i+2],vx=pos[m]-pos[i],vy=pos[m+1]-pos[i+1],vz=pos[m+2]-pos[i+2];
    const fx=uy*vz-uz*vy,fy=uz*vx-ux*vz,fz=ux*vy-uy*vx;
    if(fx*(nor[i]+nor[j]+nor[m])+fy*(nor[i+1]+nor[j+1]+nor[m+1])+fz*(nor[i+2]+nor[j+2]+nor[m+2])<0){const q=idx[k+1];idx[k+1]=idx[k+2];idx[k+2]=q}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setIndex(idx);return g}
// grid over a parametric surface F(u,v)->[x,y,z,(yc)], normals from the surface itself, lifted by `off` along them (decals: windows, stripes)
function surfGrid(F,us,vs,off,ref){const pos=[],nor=[],idx=[],e=1e-3,nv=vs.length;off=off||0;
  for(const u of us)for(const v of vs){const p=F(u,v),a1=F(u,v+e),a0=F(u,v-e),b1=F(u+e,v),b0=F(u-e,v);
    const A=[a1[0]-a0[0],a1[1]-a0[1],a1[2]-a0[2]],B=[b1[0]-b0[0],b1[1]-b0[1],b1[2]-b0[2]];
    let n=[A[1]*B[2]-A[2]*B[1],A[2]*B[0]-A[0]*B[2],A[0]*B[1]-A[1]*B[0]];const R=ref?ref(p):[0,p[1]-(p[3]===undefined?0:p[3]),p[2]];
    let l=Math.hypot(n[0],n[1],n[2]);if(l<1e-12){n=R.slice();l=Math.hypot(n[0],n[1],n[2])||1}
    if(n[0]*R[0]+n[1]*R[1]+n[2]*R[2]<0)l=-l;n=[n[0]/l,n[1]/l,n[2]/l];
    pos.push(p[0]+n[0]*off,p[1]+n[1]*off,p[2]+n[2]*off);nor.push(n[0],n[1],n[2])}
  for(let i=0;i<us.length-1;i++)for(let j=0;j<nv-1;j++){const a=i*nv+j;idx.push(a,a+1,a+nv,a+1,a+nv+1,a+nv)}
  return orientedGeo(pos,nor,idx)}
// flat fan closing a ring of points, facing along nrm
function fanCap(pts,nrm){const c=[0,0,0];for(const p of pts){c[0]+=p[0]/pts.length;c[1]+=p[1]/pts.length;c[2]+=p[2]/pts.length}
  const pos=[c[0],c[1],c[2]],nor=[...nrm],idx=[];for(const p of pts){pos.push(p[0],p[1],p[2]);nor.push(...nrm)}
  for(let k=1;k<pts.length;k++)idx.push(0,k,k+1);return orientedGeo(pos,nor,idx)}
// airfoil loft through sections {x,y,z: leading edge, c: chord (backwards along -x), t: thickness along td}
const AFU=[0,0.012,0.04,0.1,0.2,0.33,0.48,0.64,0.8,0.92,1];
const afH=u=>5*(0.2969*Math.sqrt(u)-0.126*u-0.3516*u*u+0.2843*u*u*u-0.1036*u*u*u*u);
function airfoil(secs,td,cap){td=td||[0,1,0];const ring=[];for(let k=AFU.length-1;k>=0;k--)ring.push([AFU[k],1]);for(let k=1;k<AFU.length;k++)ring.push([AFU[k],-1]);
  const nr=ring.length,pos=[],idx=[];
  for(const s of secs){const d=s.td||td;for(const[u,sg]of ring){const h=afH(u)*s.t*sg;pos.push(s.x-u*s.c+d[0]*h,s.y+d[1]*h,s.z+d[2]*h)}}
  for(let i=0;i<secs.length-1;i++)for(let j=0;j<nr-1;j++){const a=i*nr+j;idx.push(a,a+1,a+nr,a+1,a+nr+1,a+nr)}
  {const m=5,P=k=>[pos[k*3],pos[k*3+1],pos[k*3+2]],p0=P(m),p1=P(m+1),p2=P(m+nr);const u=[p1[0]-p0[0],p1[1]-p0[1],p1[2]-p0[2]],v=[p2[0]-p0[0],p2[1]-p0[1],p2[2]-p0[2]];
    const f=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];if(f[0]*td[0]+f[1]*td[1]+f[2]*td[2]<0)for(let k=0;k<idx.length;k+=3){const q=idx[k+1];idx[k+1]=idx[k+2];idx[k+2]=q}}
  if(cap!==false){const n0=secs.length-1,b=n0*nr,s=secs[n0],s1=secs[n0-1];const sp=[s.x-s1.x,s.y-s1.y,s.z-s1.z],l=Math.hypot(...sp)||1;
    const c0=pos.length/3;let cx=0,cy2=0,cz=0;for(let j=0;j<nr;j++){cx+=pos[(b+j)*3]/nr;cy2+=pos[(b+j)*3+1]/nr;cz+=pos[(b+j)*3+2]/nr}pos.push(cx,cy2,cz);
    for(let j=0;j<nr;j++)pos.push(pos[(b+j)*3],pos[(b+j)*3+1],pos[(b+j)*3+2]);
    for(let j=1;j<nr;j++){const i0=c0,i1=c0+j,i2=c0+j+1>c0+nr?c0+1:c0+j+1;const A=[pos[i1*3]-pos[i0*3],pos[i1*3+1]-pos[i0*3+1],pos[i1*3+2]-pos[i0*3+2]],B=[pos[i2*3]-pos[i0*3],pos[i2*3+1]-pos[i0*3+1],pos[i2*3+2]-pos[i0*3+2]];
      const f=[A[1]*B[2]-A[2]*B[1],A[2]*B[0]-A[0]*B[2],A[0]*B[1]-A[1]*B[0]];if(f[0]*sp[0]+f[1]*sp[1]+f[2]*sp[2]>=0)idx.push(i0,i1,i2);else idx.push(i0,i2,i1)}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return g}
// Catmull-Rom interpolated sections from key rows [x,yt,yb,w,n] (x descending)
function keySec(K){return x=>{let i=0;while(i<K.length-2&&x<K[i+1][0])i++;const a=K[Math.max(0,i-1)],b=K[i],c=K[i+1],d=K[Math.min(K.length-1,i+2)];const t=clamp((b[0]-x)/(b[0]-c[0]),0,1);
  const cr=k=>0.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(-a[k]+3*b[k]-3*c[k]+d[k])*t*t*t);return{yt:cr(1),yb:cr(2),w:Math.max(0.006,cr(3)),n:cr(4)}}}
// cylinder between two points
function rodGeo(p0,p1,r0,r1,seg){const d=new THREE.Vector3(p1[0]-p0[0],p1[1]-p0[1],p1[2]-p0[2]),L=d.length();const g=new THREE.CylinderGeometry(r1===undefined?r0:r1,r0,L,seg||8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));g.translate((p0[0]+p1[0])/2,(p0[1]+p1[1])/2,(p0[2]+p1[2])/2);return g}
/* ---------- aircraft layout: one place for fuselage shape, wing, engines, props, tail (geometry and lights/props use it) ---------- */
const planeLayCache=new Map();
function planeLayout(type){let Ly=planeLayCache.get(type);if(Ly)return Ly;
  const{T,cy}=planeDims(type);const r=T.r,len=T.len,xN=len/2,xE=-len/2;
  if(T.fighter){Ly={T,cy,fighter:true,props:[]};planeLayCache.set(type,Ly);return Ly}
  const cess=type==='cessna';
  const K=cess?null:({narrow:{nL:2.2,tL:3.7,tip:-0.28,ub:0.42,cp:0.4},wide:{nL:2.1,tL:3.6,tip:-0.3,ub:0.42,cp:0.4},jumbo:{nL:2.2,tL:3.6,tip:-0.34,ub:0.42,hump:true,cp:0.62},
    regio:{nL:2.0,tL:4.4,tip:-0.22,ub:0.6,cp:0.42},bizjet:{nL:3.0,tL:4.2,tip:-0.12,ub:0.5,cp:0.45}}[type]||{nL:2.2,tL:3.7,tip:-0.28,ub:0.42,cp:0.4});
  let sec,noseL,tailL;
  if(cess){noseL=1.5;tailL=3.9;
    sec=x=>{const u=Math.max(0,xN-x),v=x-xE;
      if(u<4.4)return{w:r*(0.5+0.5*E1(u/1.1)),yt:cy+r*(0.15+0.65*E1(u/1.3))+0.65*r*smooth(1.45,2.45,u),yb:cy-r*(0.3+0.6*E1(u/1.0)),n:2.6};
      const t=clamp(v/tailL,0,1);return{w:r*(0.14+0.86*(1-Math.pow(1-t,1.6))),yt:cy+0.3*r+1.15*r*t,yb:cy-0.9*r+1.05*r*Math.pow(1-t,1.4),n:2.6}}}
  else{noseL=K.nL*r;tailL=K.tL*r;const ytip=cy+K.tip*r;
    sec=x=>{const u=Math.max(0,xN-x),v=Math.max(0,x-xE);let yt=cy+r,yb=cy-r,w=r;
      if(u<noseL*1.3)yt=ytip+(cy+r-ytip)*Math.pow(E1(u/(noseL*1.3)),1.15);
      if(u<noseL*0.85)yb=ytip-(ytip-(cy-r))*E1(u/(noseL*0.85));
      if(u<noseL)w=r*Math.pow(E1(u/noseL),0.9);
      if(v<tailL){const q=1-v/tailL;yt=Math.min(yt,cy+r-0.3*r*q*q);yb=Math.max(yb,cy-r+(1+K.ub)*r*Math.pow(q,1.5));w=Math.min(w,r*(0.13+0.87*(1-Math.pow(q,1.8))))}
      if(K.hump)yt+=0.62*r*smooth(noseL*0.2,noseL*1.3,u)*(1-smooth(0.24*len,0.36*len,u));
      return{yt,yb,w,n:2}}}
  const half=T.span/2,root=T.small?1.5:T.prop?len*0.115:len*0.19,sweep=T.prop?root*0.06:root*0.78,tipC=root*(T.prop?0.6:0.3);
  const wingX=T.small?xN-2.6:0.65*r+len*0.06,wy=cess?cy+r*1.42:T.high?cy+r*0.92:cy-r*0.55,dih=T.high?0:0.085;
  const fr=z=>Math.max(0,(Math.abs(z)-r*0.5)/(half-r*0.5));
  const wyAt=z=>wy+Math.max(0,Math.abs(z)-r*0.5)*dih,leAt=z=>wingX+root*0.5-sweep*fr(z),chAt=z=>root+(tipC-root)*fr(z);
  const eng=[];
  if(T.rear)for(const sd of[1,-1])eng.push({x:-len*0.32,y:cy+r*0.3,z:sd*(r+T.er*1.15),er:T.er,el:T.el,rear:true,sd});
  else if(T.eng){const fs=T.eng===4?[0.2,0.36]:[T.prop?0.2:0.165];for(const sd of[1,-1])for(const f of fs){const ez=sd*T.span*f,lead=leAt(ez);
    eng.push(T.prop?{x:lead-T.el*0.18,y:wy-T.er*0.62,z:ez,er:T.er,el:T.el,prop:true,sd}:{x:lead+T.el*0.05,y:wyAt(ez)-T.er*1.15,z:ez,er:T.er,el:T.el,sd})}}
  const props=T.nose?[{x:xN+0.12,y:cy+0.02,z:0,rad:0.95,n:2}]:T.prop?eng.map(e=>({x:e.x+e.el*0.62,y:e.y,z:e.z,rad:e.er*3.2,n:4})):[];
  // tail: fin root/tip, stabiliser
  const xB=xE+tailL,finH=T.small?1.45:T.span*(T.prop?0.22:0.25),fr2=tailL*0.95,finX=xB-tailL*0.1;let fRoot,fTip;
  if(cess){fRoot={x:-2.1,y:cy+0.22*r,z:0,c:2.0,t:0.16};fTip={x:-3.3,y:cy+0.22*r+finH,z:0,c:0.8,t:0.08}}
  else{const y0=cy+r*0.6;fRoot={x:finX+fr2*0.15,y:y0,z:0,c:fr2*1.17,t:fr2*1.17*0.08};fTip={x:finX-fr2*0.55,y:y0+finH,z:0,c:fr2*0.4,t:fr2*0.4*0.09}}
  Ly={T,cy,r,len,xN,xE,xB,noseL,tailL,sec,K,cess,half,root,sweep,tipC,wingX,wy,wyAt,leAt,chAt,eng,props,finH,fr2,finX,fRoot,fTip,tt:(T.prop&&!T.small)||!!T.ttail};
  planeLayCache.set(type,Ly);return Ly}
function planeGeometry(type,liv){
  const key=type+liv;let g=planeCache.get(key);if(g)return g;const Lv=LIVERY[liv]||LIVERY.isar;const P=[];
  const Ly=planeLayout(type),{T,cy}=Ly;if(T.fighter){g=fighterGeometry(Lv,cy);planeCache.set(key,g);return g}
  const{r,len,xN,xE,xB,sec,noseL,tailL,half,root,wingX,wy,wyAt,leAt,chAt,cess}=Ly;const add=(geo,color,m)=>P.push({g:geo,color,m});
  const F=(x,a)=>secP(sec,x,a),small=T.small,off=small?0.01:0.022,PI=Math.PI;
  const dark=liv==='nordlicht'||liv==='privat',wingC=dark?shadeHex(Lv.body,0.12):'#d9dde2',bellyC=Lv.belly||(liv==='nordlicht'?'#2b3956':'#e1e4e8'),winC='#1a2330',frameC=dark?shadeHex(Lv.body,0.3):'#a9b0b8';
  // fuselage skin (upper body colour, belly colour below), tail cone closed by the APU exhaust
  const xs=[],push=x=>{if(!xs.length||x<xs[xs.length-1]-1e-4)xs.push(x)};const uA=cess?4.4:noseL*1.45;
  for(let k=0;k<=20;k++)push(xN-uA*Math.pow(k/20,1.6));
  {const nm=Math.max(2,Math.ceil((xN-uA-xB)/(len/16)));for(let k=1;k<=nm;k++)push(xN-uA-(xN-uA-xB)*k/nm)}
  for(let k=1;k<=16;k++)push(xB-tailL*Math.pow(k/16,0.8));
  const ab=small?1.05:0.95;
  add(surfGrid(F,xs,linA(-(PI-ab),PI-ab,34),0),Lv.body);add(surfGrid(F,xs,linA(PI-ab,PI+ab,10),0),bellyC);
  {const pts=[];for(let k=0;k<=18;k++)pts.push(F(xE,k/18*PI*2));add(fanCap(pts,[-1,0,0]),'#5b6067')}
  // decal bands that follow the skin between two heights (windows, stripes)
  const band=(x0,x1,y0,y1,sd,o2,nx,ns)=>surfGrid((x,s)=>{const a0=secA(sec,x,y1),a1=secA(sec,x,y0);return secP(sec,x,sd*(a0+(a1-a0)*s))},linA(x0,x1,nx||1),linA(0,1,ns||2),o2===undefined?off:o2);
  const outline=(x0,x1,y0,y1,sd,col)=>{const t=small?0.035:0.06;add(band(x0,x1,y1-t,y1,sd,off,3),col);add(band(x0,x1,y0,y0+t,sd,off,3),col);add(band(x0,x0-t,y0,y1,sd,off,1,8),col);add(band(x1+t,x1,y0,y1,sd,off,1,8),col)};
  if(!cess){
    const wy0=cy+r*0.3,wh=Math.min(0.42,r*0.2),ww=type==='bizjet'?0.36:Math.min(0.3,r*0.15),pitch=type==='regio'?0.78:type==='bizjet'?0.95:0.53;
    const dW=type==='regio'?0.75:type==='bizjet'?0.7:0.9,dH=type==='bizjet'?1.3:Math.min(1.9,r*0.95);const doors=[xN-noseL*1.22];
    if(type!=='bizjet')doors.push(xB+r*0.5+dW);if(type==='wide'||type==='jumbo')doors.push(len*0.17,-len*0.12);
    for(const sd of[1,-1]){
      for(const dx of doors)outline(dx,dx-dW,wy0+wh/2+0.12-dH,wy0+wh/2+0.12,sd,frameC);
      for(let x=xN-noseL*1.22-dW-0.7;x>xB+0.4;x-=pitch){if(doors.some(d=>x<d+0.45&&x>d-dW-0.45))continue;const S=sec(x);if(S.w<r*0.9||S.yt<wy0+wh)continue;add(band(x+ww/2,x-ww/2,wy0-wh/2,wy0+wh/2,sd),winC)}
      if(Ly.K.hump)for(let x=xN-noseL*1.45;x>xN-len*0.29;x-=pitch){const S=sec(x);if(S.yt<cy+r*1.5)continue;const y=cy+r*1.24;add(band(x+ww/2,x-ww/2,y-wh/2,y+wh/2,sd),winC)}
      // cheat line under the windows, thin accent below it
      const s0=xN-noseL*0.95,s1=xB-tailL*0.3;add(band(s0,s1,wy0-wh/2-r*0.15,wy0-wh/2-r*0.07,sd,off*0.7,30),Lv.stripe);add(band(s0-0.6,s1+0.6,wy0-wh/2-r*0.21,wy0-wh/2-r*0.18,sd,off*0.7,30),Lv.tail);
      // cockpit panes wrap around the nose
      const cu=Ly.K.cp;[[0.16,0.58],[0.64,1.0],[1.05,1.3]].forEach(([a0,a1],k)=>{const u0=noseL*(cu+0.06*k),u1=u0+noseL*(0.16-0.025*k);
        add(surfGrid(F,linA(xN-u0,xN-u1,3),linA(sd*a0,sd*a1,3),off*0.8),'#121820')})}
  }else{
    for(const sd of[1,-1]){
      add(surfGrid(F,linA(xN-1.5,xN-2.38,4),linA(sd*0.04,sd*1.18,5),off),'#18212c');
      add(band(1.82,0.95,cy+0.15*r,cy+1.3*r,sd,off,3,6),'#18212c');add(band(0.86,-0.05,cy+0.15*r,cy+1.3*r,sd,off,3,6),'#18212c');add(band(-0.3,-1.0,cy+0.55*r,cy+1.15*r,sd,off,3,4),'#18212c');
      add(band(xN-0.25,xE+0.35,cy-0.22*r,cy-0.05*r,sd,off*0.7,24),Lv.stripe)}
  }
  // wings: airfoil loft with kink (jets), dihedral, winglets, flap-track fairings, wing-body fairing
  const tk=small?0.13:0.11;
  for(const sd of[1,-1]){const z0=sd*(T.high?0.02:r*0.3),zk=sd*half*0.36,z1=sd*half;
    const S=z=>({x:leAt(z),y:wyAt(z),z,c:chAt(z),t:chAt(z)*tk});const secs=[S(z0)];
    if(!T.prop&&!small){const teR=wingX-root*0.5,ck=leAt(zk)-teR;secs.push({x:leAt(zk),y:wyAt(zk),z:zk,c:ck,t:ck*tk})}else if(!small)secs.push(S(sd*half*0.4));
    secs.push(S(z1));add(airfoil(secs),wingC);
    if(!T.prop){const tc=chAt(z1),wl=(small?0.9:r*0.7)*(type==='jumbo'?0.6:1);add(airfoil([{x:leAt(z1)-0.02,y:wyAt(z1)-0.02,z:z1,c:tc*0.95,t:tc*0.08,td:[0,0,1]},{x:leAt(z1)-tc*0.55,y:wyAt(z1)+wl,z:z1+sd*wl*0.22,c:tc*0.4,t:tc*0.05,td:[0,0,1]}],[0,0,1]),Lv.tail)}
    if(!small&&!T.prop)for(const f of[0.3,0.5,0.7]){const z=sd*half*f,te=leAt(z)-(f<0.36&&!T.prop?leAt(z)-(wingX-root*0.5):chAt(z));const sp=new THREE.SphereGeometry(1,10,6);add(sp,'#c4c9cf',tm(te+chAt(z)*0.12,wyAt(z)-0.12*r,z,0,chAt(z)*0.28,0.16*r,0.12*r))}}
  if(!T.high){const fair=new THREE.SphereGeometry(r*0.9,18,10);add(fair,bellyC,tm(wingX-root*0.05,cy-r*0.45,0,0,root*0.62/r,0.55,1.02))}
  // engines: lathe pods with intake lip and fan, airfoil pylons; turboprop nacelles under the high wing
  for(const e of Ly.eng){const{x:ex,y:ey,z:ez,er,el}=e;add(nacelleGeo(er,el),Lv.eng,tm(ex,ey,ez));
    if(e.prop){const sp=new THREE.ConeGeometry(er*0.45,er*1.2,14);sp.rotateZ(-Math.PI/2);add(sp,'#d9dde2',tm(ex+el*0.55,ey,ez));continue}
    const lip=new THREE.TorusGeometry(er*0.86,er*0.07,6,22);lip.rotateY(Math.PI/2);add(lip,'#c9ced3',tm(ex+el*0.49,ey,ez));
    const fan=new THREE.CircleGeometry(er*0.8,20);fan.rotateY(Math.PI/2);add(fan,'#3e434a',tm(ex+el*0.44,ey,ez));const sp=new THREE.ConeGeometry(er*0.22,er*0.45,12);sp.rotateZ(-Math.PI/2);add(sp,'#c9ced3',tm(ex+el*0.48,ey,ez));
    const ex2=new THREE.ConeGeometry(er*0.34,el*0.3,14);ex2.rotateZ(Math.PI/2);add(ex2,'#7d838b',tm(ex-el*0.66,ey,ez));
    if(e.rear)add(airfoil([{x:ex+el*0.2,y:ey,z:e.sd*r*0.5,c:el*0.55,t:0.22},{x:ex+el*0.15,y:ey,z:e.sd*(Math.abs(ez)-er*0.6),c:el*0.5,t:0.18}],[0,1,0],false),Lv.body);
    else add(airfoil([{x:ex+el*0.3,y:ey+er*0.6,z:ez,c:el*0.85,t:er*0.32,td:[0,0,1]},{x:Math.min(leAt(ez)+0.1,ex+el*0.4),y:wyAt(ez)+0.15,z:ez,c:el*0.7,t:er*0.28,td:[0,0,1]}],[0,0,1],false),wingC)}
  if(T.nose){const sp=new THREE.ConeGeometry(0.2,0.42,14);sp.rotateZ(-Math.PI/2);add(sp,'#d9dde2',tm(xN+0.2,cy+0.02,0))}
  // fin with dorsal fillet, stabiliser (T-tail on turboprop and bizjet)
  add(airfoil([Ly.fRoot,Ly.fTip],[0,0,1]),Lv.tail);
  if(!cess)add(airfoil([{x:Ly.fRoot.x+Ly.fr2*0.75,y:Ly.fRoot.y,z:0,c:Ly.fr2*0.8,t:Ly.fRoot.t*0.8},{x:Ly.fRoot.x-Ly.fr2*0.15,y:Ly.fRoot.y+Ly.finH*0.2,z:0,c:Ly.fr2*0.2,t:Ly.fRoot.t*0.5}],[0,0,1],false),Lv.tail);
  for(const sd of[1,-1]){
    if(cess){add(airfoil([{x:-3.22,y:cy+0.32*r,z:0,c:0.85,t:0.09},{x:-3.4,y:cy+0.34*r,z:sd*1.75,c:0.58,t:0.05}]),Lv.body);continue}
    const tt=Ly.tt,sY=tt?Ly.fTip.y-Ly.finH*0.04:cy+r*0.3,sLE=(tt?Ly.finX-Ly.fr2*0.7:xB-tailL*0.62)+tailL*0.18,sc=tailL*0.36,sp=T.span*0.17,z0=tt?0.05*sd:sd*r*0.2;
    add(airfoil([{x:sLE,y:sY,z:z0,c:sc,t:sc*0.1},{x:sLE-tailL*0.32,y:sY+sp*(tt?0.02:0.1),z:z0+sd*sp,c:tailL*0.15,t:tailL*0.015}]),tt?Lv.tail:wingC)}
  // landing gear: struts, bogies, tyres with hubs, gear doors (high wing: sponsons on the fuselage)
  const rod=(p0,p1,rr,col)=>add(rodGeo(p0,p1,rr),col||'#a3a9b0');
  const tyre=(x,z,wr,w)=>{const a=new THREE.CylinderGeometry(wr,wr,w,18);a.rotateX(Math.PI/2);add(a,'#151517',tm(x,wr,z));const h=new THREE.CylinderGeometry(wr*0.56,wr*0.56,w+0.02,12);h.rotateX(Math.PI/2);add(h,'#aab0b6',tm(x,wr,z))};
  if(cess){const nx=xN-0.42;rod([nx,0.2,0],[nx+0.12,cy-0.55*r,0],0.045);tyre(nx,0,0.2,0.13);add(new THREE.SphereGeometry(1,12,8),Lv.body,tm(nx,0.25,0,0,0.3,0.15,0.09));
    const gx=xN-2.8;for(const sd of[1,-1]){rod([gx,cy-0.8*r,sd*0.32],[gx-0.05,0.25,sd*1.0],0.05,Lv.body);tyre(gx-0.05,sd*1.07,0.25,0.15);add(new THREE.SphereGeometry(1,12,8),Lv.body,tm(gx-0.05,0.3,sd*1.07,0,0.36,0.17,0.1));
      rod([gx+0.05,cy-0.45*r,sd*0.5],[leAt(2.6)-0.45,wy-0.04,sd*2.6],0.04,wingC)}}
  else{const xg=xN-noseL*1.1,wn=len>50?0.55:len<20?0.3:0.42,wwn=len<20?0.2:0.3;rod([xg,wn,0],[xg,sec(xg).yb+0.15,0],small?0.07:0.13);for(const s2 of[1,-1])tyre(xg,s2*(wwn/2+0.06),wn,wwn);
    for(const s2 of[1,-1])add(new THREE.BoxGeometry(Math.min(1.6,noseL*0.3),Math.max(0.15,(sec(xg).yb-wn)*0.4),0.04),Lv.body,tm(xg-noseL*0.05,sec(xg).yb-(sec(xg).yb-wn)*0.3,s2*0.38*(small?0.6:1)));
    const gx=wingX-root*0.3,mz=T.high?r*0.95:Math.min(T.span*0.12,r*1.6),wm=len>50?0.65:len<20?0.4:0.55,big=len>50;
    for(const sd of[1,-1]){const z=sd*mz,top=T.high?cy-r*0.62:wyAt(z);
      if(T.high)add(new THREE.SphereGeometry(1,16,10),bellyC,tm(gx,cy-r*0.7,sd*r*0.74,0,root*0.45,0.42*r,0.4*r));
      rod([gx,wm,z],[gx,top,z],big?0.24:len<20?0.09:0.18);rod([gx,wm+(top-wm)*0.55,z],[gx,top-0.05,z*0.55],big?0.1:0.07);
      if(big){rod([gx-0.85,wm,z],[gx+0.85,wm,z],0.13);for(const dx of[-0.75,0.75])for(const dz of[-0.34,0.34])tyre(gx+dx,z+dz,wm,0.36)}
      else for(const dz of(len<20?[0]:[-0.3,0.3]))tyre(gx,z+dz,wm,len<20?0.24:0.34);
      if(!T.high)add(new THREE.BoxGeometry(root*0.18,Math.max(0.3,top-wm-0.7),0.05),Lv.body,tm(gx+0.1,(top+wm)/2+0.25,z+sd*(big?0.62:0.42)))}}
  g=mergeGeos(P);planeCache.set(key,g);return g;
}
// fighter jet: lofted fuselage with side intakes, bubble canopy, thin delta wings, canted twin fins, missiles
function fighterGeometry(Lv,cy){const P=[];const add=(geo,color,m)=>P.push({g:geo,color,m});const belly=Lv.belly||Lv.body,PI=Math.PI;
  const sec=keySec([[8.85,cy+0.01,cy-0.01,0.012,2],[8.4,cy+0.13,cy-0.1,0.14,2],[7.6,cy+0.27,cy-0.22,0.3,2],[6.6,cy+0.4,cy-0.33,0.45,2.1],[5.4,cy+0.5,cy-0.44,0.58,2.3],[4.2,cy+0.56,cy-0.54,0.68,2.6],
    [2.8,cy+0.58,cy-0.6,0.74,2.9],[1.0,cy+0.56,cy-0.64,0.8,3.1],[-1.0,cy+0.54,cy-0.62,0.8,3.1],[-3.0,cy+0.5,cy-0.58,0.76,2.8],[-4.6,cy+0.45,cy-0.5,0.66,2.3],[-5.3,cy+0.42,cy-0.46,0.62,2]]);
  const F=(x,a)=>secP(sec,x,a),xs=[];for(let k=0;k<=14;k++)xs.push(8.85-4.2*Math.pow(k/14,1.5));for(let k=1;k<=18;k++)xs.push(4.65-9.95*k/18);
  add(surfGrid(F,xs,linA(-2.0,2.0,30),0),Lv.body);add(surfGrid(F,xs,linA(2.0,2*PI-2.0,10),0),belly);
  {const pts=[];for(let k=0;k<=16;k++)pts.push(F(-5.3,k/16*PI*2));add(fanCap(pts,[-1,0,0]),'#2a2d31')}
  const noz=new THREE.CylinderGeometry(0.6,0.52,1.0,18,1,true);noz.rotateZ(PI/2);add(noz,'#53575d',tm(-5.75,cy-0.02,0));const hole=new THREE.CircleGeometry(0.5,16);hole.rotateY(-PI/2);add(hole,'#121316',tm(-6.2,cy-0.02,0));
  const can=new THREE.SphereGeometry(1,18,10,0,PI*2,0,PI/2);add(can,'#1b2633',tm(3.7,cy+0.5,0,0,1.9,0.5,0.48));add(new THREE.BoxGeometry(0.1,0.06,0.9),'#3a3e44',tm(3.0,cy+0.88,0,0,1,1,1,0.3));
  add(rodGeo([8.85,cy,0],[9.5,cy,0],0.03,0.012),'#3a3e44');
  for(const sd of[1,-1]){
    const ds=keySec([[3.3,cy+0.04,cy-0.5,0.28,3.6],[2.7,cy+0.1,cy-0.56,0.36,3.6],[0.4,cy+0.08,cy-0.56,0.34,3],[-1.4,cy-0.02,cy-0.38,0.1,2.4]]);const zc=sd*0.86;
    const Fd=(x,a)=>{const p=secP(ds,x,a);p[2]+=zc;return p},ref=p=>[0,p[1]-p[3],p[2]-zc];add(surfGrid(Fd,linA(3.3,-1.4,14),linA(0,2*PI,20),0,ref),Lv.body);
    {const pts=[];for(let k=0;k<=16;k++){const p=secP(ds,3.28,k/16*2*PI);pts.push([p[0],p[1],p[2]*0.86+zc])}add(fanCap(pts,[1,0,0]),'#0f1012')}
    add(airfoil([{x:2.2,y:cy-0.14,z:sd*0.7,c:6.6,t:0.3},{x:-3.2,y:cy-0.2,z:sd*5.1,c:0.9,t:0.06}]),Lv.body);
    add(airfoil([{x:-3.9,y:cy-0.1,z:sd*0.55,c:2.0,t:0.12},{x:-5.25,y:cy-0.15,z:sd*2.45,c:0.7,t:0.04}]),Lv.body);
    const cz=0.32,ty=[0,-sd*Math.sin(cz),Math.cos(cz)];add(airfoil([{x:-2.3,y:cy+0.42,z:sd*0.5,c:3.0,t:0.16,td:ty},{x:-4.25,y:cy+0.42+2.4*Math.cos(cz),z:sd*(0.5+2.4*Math.sin(cz)),c:0.9,t:0.05,td:ty}],ty),Lv.tail);
    // missiles: one under the wing, one on the tip rail
    for(const[mx,my,mz2,ml]of[[-1.4,cy-0.42,sd*3.2,2.8],[-2.4,cy-0.2,sd*5.2,2.2]]){const ms=new THREE.CylinderGeometry(0.1,0.1,ml,10);ms.rotateZ(PI/2);add(ms,'#e6e6e0',tm(mx,my,mz2));
      const mt=new THREE.ConeGeometry(0.1,0.38,10);mt.rotateZ(-PI/2);add(mt,'#c0392b',tm(mx+ml/2+0.19,my,mz2));for(const q of[0,PI/2])add(new THREE.BoxGeometry(0.35,0.36,0.02),'#c9c9c3',tm(mx-ml/2+0.2,my,mz2,0,1,1,1,0).multiply(new THREE.Matrix4().makeRotationX(q+PI/4)));
      add(new THREE.BoxGeometry(ml*0.55,0.1,0.06),'#8a9096',tm(mx,my+0.12,mz2))}
    rod2([-1.2,cy-0.45,sd*0.85],[-1.25,0.34,sd*1.25],0.08);{const wg=new THREE.CylinderGeometry(0.34,0.34,0.22,16);wg.rotateX(PI/2);add(wg,'#141416',tm(-1.25,0.34,sd*1.32))}
    add(new THREE.BoxGeometry(1.2,0.8,0.04),Lv.body,tm(-1.0,cy-0.75,sd*0.72))}
  function rod2(p0,p1,rr){add(rodGeo(p0,p1,rr),'#9aa0a6')}
  rod2([4.6,cy-0.5,0],[4.6,0.28,0],0.07);{const wg=new THREE.CylinderGeometry(0.28,0.28,0.18,16);wg.rotateX(PI/2);add(wg,'#141416',tm(4.6,0.28,0))}
  return mergeGeos(P)}
const planeMat=new THREE.MeshPhongMaterial({vertexColors:true,shininess:70,specular:new THREE.Color('#666'),side:THREE.DoubleSide});
function nameDecal(liv,len,r,cy,x0){const Lv=LIVERY[liv]||LIVERY.isar;const k='dec'+liv;let m=matCache.get(k);if(!m){m=new THREE.MeshBasicMaterial({map:canvasTex(256,48,(g)=>{g.fillStyle=liv==='nordlicht'?'#e8f7f0':Lv.tail;g.font='bold 34px Bungee, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(Lv.name,128,26)}),transparent:true,depthWrite:false});matCache.set(k,m)}
  const grp=new THREE.Group();for(const sd of[1,-1]){const pl=new THREE.Mesh(new THREE.PlaneGeometry(len*0.3,len*0.034),m);pl.position.set(x0===undefined?len*0.1:x0,cy+r*0.62,sd*(r*0.8+0.05));pl.rotation.x=sd*-0.65;if(sd<0)pl.rotation.y=Math.PI;grp.add(pl)}return grp}
const propBladeGeo=new THREE.BoxGeometry(0.06,1,0.16);const propDiscMat=new THREE.MeshBasicMaterial({color:'#2a2b2e',transparent:true,opacity:0.18,depthWrite:false,side:THREE.DoubleSide});
// navigation lights (red port, green starboard, white tail), flashing red beacons and white strobes (shared materials, flashed once per frame)
const navMat={r:new THREE.MeshBasicMaterial({color:'#ff2418'}),g:new THREE.MeshBasicMaterial({color:'#25ff6a'}),w:new THREE.MeshBasicMaterial({color:'#fffbea'})};
const beaconMat=new THREE.MeshBasicMaterial({color:'#ff2a1f'}),strobeMat=new THREE.MeshBasicMaterial({color:'#ffffff'});const navGeo=new THREE.SphereGeometry(1,8,6);
function flashAirLights(t){const ph=t%1.3;beaconMat.visible=ph<0.13;strobeMat.visible=(ph>0.55&&ph<0.6)||(ph>0.7&&ph<0.75)}
function planeObject(type,liv){const Ly=planeLayout(type),{T,cy}=Ly;const grp=new THREE.Group();const m=new THREE.Mesh(planeGeometry(type,liv),planeMat);m.castShadow=true;m.receiveShadow=true;grp.add(m);
  if(!T.small)grp.add(nameDecal(liv,T.len,T.r,cy,type==='jumbo'?-T.len*0.04:undefined));
  const s=T.small?0.08:0.16;const L=(mat,x,y,z,k)=>{const o=new THREE.Mesh(navGeo,mat);o.scale.setScalar(s*(k||1));o.position.set(x,y,z);grp.add(o)};
  if(Ly.fighter){for(const sd of[1,-1])L(sd>0?navMat.g:navMat.r,-3.3,cy-0.2,sd*5.0);L(beaconMat,0.5,cy+0.62,0);L(navMat.w,-4.7,cy+2.62,1.22,0.6)}
  else{const z1=Ly.half,tx=Ly.leAt(z1)-Ly.chAt(z1)*0.25,ty=Ly.wyAt(z1);for(const sd of[1,-1]){L(sd>0?navMat.g:navMat.r,tx,ty,sd*(z1+0.04));L(strobeMat,tx-Ly.chAt(z1)*0.45,ty,sd*(z1+0.04),0.8)}
    L(navMat.w,Ly.xE-0.06,(Ly.sec(Ly.xE).yt+Ly.sec(Ly.xE).yb)/2,0,0.8);const S=Ly.sec(Ly.wingX);L(beaconMat,Ly.wingX,S.yt+s*0.6,0);L(beaconMat,Ly.wingX-1,S.yb-s*0.6,0);
    if(Ly.cess)L(beaconMat,Ly.fTip.x-0.3,Ly.fTip.y+0.04,0,1.2)}
  // propellers as separate parts so they can spin
  grp.userData.props=[];
  for(const{x,y,z,rad,n}of Ly.props){const hub=new THREE.Group();hub.position.set(x,y,z);for(let k=0;k<n;k++){const b=new THREE.Mesh(propBladeGeo,lam('#222428'));b.scale.set(1,rad,1);b.position.y=rad/2;const arm=new THREE.Group();arm.rotation.x=k/n*Math.PI*2;arm.add(b);hub.add(arm)}
    const disc=new THREE.Mesh(new THREE.CircleGeometry(rad,24),propDiscMat);disc.rotation.y=Math.PI/2;disc.visible=false;hub.add(disc);hub.userData.disc=disc;grp.add(hub);grp.userData.props.push(hub)}
  return grp}
// helicopter model: police (blue/white, POLIZEI lettering, searchlight) or your armed one (olive, stub wings with rocket and gun pods, chin gun)
function makeHeliModel(o){const g=new THREE.Group();const P=[],GL=[];const add=(geo,color,m)=>P.push({g:geo,color,m}),gl=geo=>GL.push({g:geo,color:'#ffffff'});const PI=Math.PI;
  const body=o.body,belly=o.belly,dk='#1c1d20',mg='#4a4d52',skid='#2b2d31';
  const sec=keySec([[2.9,-0.3,-0.42,0.04,2],[2.8,0.0,-0.72,0.42,2.2],[2.5,0.42,-1.0,0.74,2.3],[2.0,0.8,-1.17,0.93,2.5],[1.3,1.03,-1.25,1.02,2.6],[0.4,1.1,-1.27,1.05,2.7],[-0.6,1.1,-1.2,1.02,2.7],
    [-1.4,1.02,-0.85,0.9,2.6],[-2.1,0.88,-0.3,0.62,2.4],[-2.8,0.76,0.05,0.38,2.2],[-3.6,0.7,0.18,0.27,2],[-6.2,0.6,0.32,0.15,2],[-6.8,0.57,0.37,0.1,2]]);
  const F=(x,a)=>secP(sec,x,a),xs=[];for(let k=0;k<=10;k++)xs.push(2.9-1.4*Math.pow(k/10,1.5));for(let k=1;k<=34;k++)xs.push(1.5-8.3*k/34);
  const ab=1.25;add(surfGrid(F,xs,linA(-(PI-ab),PI-ab,30),0),body);add(surfGrid(F,xs,linA(PI-ab,PI+ab,12),0),belly);
  {const pts=[];for(let k=0;k<=14;k++)pts.push(F(-6.8,k/14*PI*2));add(fanCap(pts,[-1,0,0]),body)}
  // glazing: bubble windscreen in two halves, chin windows, door and rear windows
  for(const sd of[1,-1]){gl(surfGrid(F,linA(2.82,1.5,8),linA(sd*0.05,sd*1.45,8),0.012));gl(surfGrid(F,linA(2.74,2.0,3),linA(sd*1.62,sd*2.25,3),0.012));
    gl(surfGrid(F,linA(1.3,0.1,3),linA(sd*0.52,sd*1.45,4),0.012));gl(surfGrid(F,linA(-0.15,-1.0,3),linA(sd*0.6,sd*1.4,4),0.012));
    add(surfGrid(F,linA(1.35,0.05,2),[sd*1.5,sd*1.53],0.014),mg);add(surfGrid(F,linA(1.35,1.32,1),linA(sd*0.45,sd*2.0,3),0.014),mg)}   // sliding door rail and seam
  // engine cowling with intakes and exhausts, mast and hub
  {const cs=keySec([[0.75,1.06,0.92,0.28,3],[0.4,1.42,0.92,0.52,3],[-1.6,1.48,0.86,0.56,3],[-2.5,1.2,0.78,0.38,3],[-2.95,0.96,0.74,0.2,3]]);const Fc=(x,a)=>secP(cs,x,a);
    add(surfGrid(Fc,linA(0.75,-2.95,16),linA(0,2*PI,24),0),body);for(const sd of[1,-1]){add(surfGrid(Fc,linA(0.15,-0.45,2),linA(sd*1.15,sd*1.65,2),0.01),dk);add(rodGeo([-2.2,1.25,sd*0.36],[-2.75,1.32,sd*0.5],0.13,0.15,12),mg)}}
  add(new THREE.CylinderGeometry(0.12,0.16,0.4,12),mg,tm(0,1.6,0));add(new THREE.CylinderGeometry(0.34,0.3,0.14,14),dk,tm(0,1.8,0));
  // tail: fin, ventral fin, stabiliser with end plates
  add(airfoil([{x:-5.95,y:0.45,z:0,c:0.95,t:0.12},{x:-6.55,y:1.72,z:0,c:0.62,t:0.07}],[0,0,1]),body);add(airfoil([{x:-6.05,y:0.45,z:0,c:0.62,t:0.08},{x:-6.4,y:-0.15,z:0,c:0.45,t:0.05}],[0,0,1]),body);
  for(const sd of[1,-1]){add(airfoil([{x:-4.85,y:0.5,z:0,c:0.55,t:0.07},{x:-4.95,y:0.5,z:sd*0.86,c:0.45,t:0.05}]),body);add(airfoil([{x:-4.9,y:0.28,z:sd*0.88,c:0.5,t:0.05,td:[0,0,1]},{x:-5.02,y:0.82,z:sd*0.88,c:0.42,t:0.04,td:[0,0,1]}],[0,0,1]),body)}
  // skids with upturned noses on curved cross tubes
  for(const sd of[1,-1]){const z=sd*0.98;add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-1.5,-1.55,z],[1.2,-1.55,z],[1.65,-1.47,z],[1.92,-1.22,z]].map(p=>new THREE.Vector3(...p))),24,0.05,6),skid);
    for(const x of[0.95,-0.85])add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[x,-1.1,sd*0.45],[x,-1.22,sd*0.8],[x,-1.55,z]].map(p=>new THREE.Vector3(...p))),10,0.045,6),skid)}
  if(o.armed){for(const sd of[1,-1]){add(airfoil([{x:0.45,y:-0.32,z:sd*0.9,c:0.95,t:0.13},{x:0.35,y:-0.42,z:sd*2.35,c:0.72,t:0.08}]),body);
      const pod=new THREE.CylinderGeometry(0.27,0.27,1.7,14);pod.rotateZ(PI/2);add(pod,dk,tm(0.1,-0.72,sd*2.12));const face=new THREE.CircleGeometry(0.26,14);face.rotateY(PI/2);add(face,mg,tm(0.96,-0.72,sd*2.12));
      for(let k=0;k<7;k++){const a=k/6*PI*2,rr=k===6?0:0.15;const hole=new THREE.CircleGeometry(0.045,8);hole.rotateY(PI/2);add(hole,'#0c0d0e',tm(0.97,-0.72+Math.cos(a)*rr,sd*2.12+Math.sin(a)*rr))}
      add(new THREE.BoxGeometry(0.5,0.22,0.08),dk,tm(0.2,-0.5,sd*2.12));
      const gp=new THREE.CylinderGeometry(0.13,0.13,1.1,12);gp.rotateZ(PI/2);add(gp,dk,tm(0.4,-0.62,sd*1.42));add(rodGeo([0.9,-0.62,sd*1.42],[2.1,-0.62,sd*1.42],0.04),'#3a3b3e')}
    add(new THREE.SphereGeometry(0.22,12,8),mg,tm(2.35,-1.12,0));add(rodGeo([2.45,-1.14,0],[3.55,-1.16,0],0.045),'#3a3b3e')}
  else{add(rodGeo([2.0,-1.18,0.5],[2.0,-1.36,0.5],0.14,0.16,12),mg);const lens=new THREE.CircleGeometry(0.13,12);lens.rotateX(PI/2);add(lens,'#f4f1dc',tm(2.0,-1.37,0.5))}
  const bm=new THREE.Mesh(mergeGeos(P),planeMat);g.add(bm);
  const glass=new THREE.Mesh(mergeGeos(GL),new THREE.MeshPhongMaterial({color:'#1d2a3a',specular:new THREE.Color('#8fa3b5'),shininess:120,envMap:envCube,reflectivity:0.3,combine:THREE.MixOperation}));g.add(glass);
  if(!o.armed){const m=new THREE.MeshBasicMaterial({map:canvasTex(256,48,(c)=>{c.fillStyle='#ffffff';c.font='bold 36px Bungee, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('POLIZEI',128,26)}),transparent:true,depthWrite:false});
    for(const sd of[1,-1]){const pl=new THREE.Mesh(new THREE.PlaneGeometry(1.75,0.33),m);const S=sec(-4.2);pl.position.set(-4.2,(S.yt+S.yb)/2+0.02,sd*(S.w+0.03));if(sd<0)pl.rotation.y=PI;g.add(pl)}}
  // main rotor: four tapered blades (spinning group), blurred disc when fast
  const rotor=new THREE.Group();const bladeG=airfoil([{x:0.16,y:0,z:0.35,c:0.34,t:0.05},{x:0.13,y:0,z:6.2,c:0.26,t:0.03}],[0,1,0]);bladeG.rotateY(PI/2);
  const bladeM=new THREE.MeshLambertMaterial({color:'#1b1c1f'});for(let i=0;i<4;i++){const bl=new THREE.Mesh(bladeG,bladeM);const arm=new THREE.Group();arm.rotation.y=i*PI/2;arm.add(bl);rotor.add(arm)}
  const disc=new THREE.Mesh(new THREE.CircleGeometry(6.3,32),new THREE.MeshBasicMaterial({color:'#222',transparent:true,opacity:0.12,depthWrite:false,side:THREE.DoubleSide}));disc.rotation.x=-PI/2;rotor.add(disc);rotor.position.y=1.85;g.add(rotor);rotor.userData.disc=disc;
  // tail rotor on the right of the fin
  const tail=new THREE.Group();tail.position.set(-6.45,1.12,0.2);const tb=new THREE.BoxGeometry(1.5,0.11,0.03);for(const q of[0,PI/2]){const b=new THREE.Mesh(tb,bladeM);b.rotation.z=q;tail.add(b)}
  {const h=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.08,0.12,8),lam(mg));h.rotation.x=PI/2;tail.add(h)}g.add(tail);
  const blink=new THREE.Mesh(new THREE.SphereGeometry(0.1,8,6),redOn);blink.position.set(-6.6,1.76,0);g.add(blink);
  for(const sd of[1,-1]){const nl=new THREE.Mesh(navGeo,sd>0?navMat.g:navMat.r);nl.scale.setScalar(0.07);nl.position.set(-4.95,0.86,sd*0.9);g.add(nl)}
  g.traverse(m=>{if(m.isMesh&&m.material!==propDiscMat&&!m.material.transparent)m.castShadow=true});return{g,rotor,tail,blink}}
let planeObjs=[];const jetObjs=[];
function airportBuild(A){
  const glass='#9fb4c4';
  for(const t of A.terminals){const[x0,z0,x1,z1]=t.box;texturedBox(x0,z0,x1,z1,15,glass,0,2);addMesh(new THREE.BoxGeometry(x1-x0+4,0.8,z1-z0+2),lam('#d8dcdf'),(x0+x1)/2-1,15.4,(z0+z1)/2);
    const sg=labelSprite(t.name.toUpperCase(),'rgba(20,32,52,.9)','#ffffff',1.6);sg.position.set(x0-3,18,(z0+z1)/2);scene.add(sg);
    addMesh(new THREE.BoxGeometry(4,0.5,z1-z0),lam('#c9ced3'),x0-2,6,(z0+z1)/2)}
  {const[x0,z0,x1,z1]=A.satellite;texturedBox(x0,z0,x1,z1,12,glass,0,2);addMesh(new THREE.BoxGeometry(x1-x0+2,0.7,z1-z0+2),lam('#d8dcdf'),(x0+x1)/2,12.3,(z0+z1)/2)}
  for(const b of A.garages){texturedBox(b[0],b[1],b[2],b[3],16,'#b9bcbf',0,1);const sg=labelSprite('P20 · PARKHAUS','rgba(31,79,138,.9)','#fff',1.1);sg.position.set((b[0]+b[2])/2,19,(b[1]+b[3])/2);scene.add(sg)}
  {const b=A.hotel;texturedBox(b[0],b[1],b[2],b[3],26,'#aebdcb',0,2)}
  // MAC forum: glass roof on four masts
  {const[x0,z0,x1,z1]=A.mac;const g=new THREE.PlaneGeometry(x1-x0,z1-z0,16,12);g.rotateX(-Math.PI/2);const pos=g.attributes.position;for(let i=0;i<pos.count;i++){const u=pos.getX(i)/((x1-x0)/2),v=pos.getZ(i)/((z1-z0)/2);pos.setY(i,(u*u-v*v)*2.2)}g.computeVertexNormals();
    const roof=new THREE.Mesh(g,new THREE.MeshPhongMaterial({color:'#e9f1f6',transparent:true,opacity:0.55,side:THREE.DoubleSide,shininess:90,depthWrite:false}));roof.position.set((x0+x1)/2,22,(z0+z1)/2);roof.renderOrder=6;scene.add(roof);
    for(const[x,z]of[[x0,z0],[x1,z0],[x0,z1],[x1,z1]])addMesh(new THREE.CylinderGeometry(0.4,0.5,24,8),lam('#d0d4d8'),x,12,z);
    const sg=labelSprite('MUNICH AIRPORT CENTER','rgba(20,32,52,.85)','#fff',1.1);sg.position.set((x0+x1)/2,25,(z0+z1)/2);scene.add(sg)}
  // tower
  {const t=A.tower;addMesh(new THREE.CylinderGeometry(1.8,2.6,52,14),lam('#e6e8ea'),t.x,26,t.y);addMesh(new THREE.CylinderGeometry(5.2,3.2,3,10),lam('#d0d4d8'),t.x,53.5,t.y);
    addMesh(new THREE.CylinderGeometry(5.6,5.0,3.4,10),new THREE.MeshPhongMaterial({color:'#2a3d52',shininess:120,envMap:envCube,reflectivity:0.6,combine:THREE.MixOperation}),t.x,56.7,t.y);
    addMesh(new THREE.CylinderGeometry(6,6,0.7,10),lam('#e6e8ea'),t.x,58.8,t.y);addMesh(new THREE.CylinderGeometry(0.15,0.15,8,4),lam('#c43'),t.x,63,t.y)}
  // hangars with barrel roofs
  A.hangars.forEach(([x0,z0,x1,z1],hi)=>{const w=x1-x0,d=z1-z0;
    if(hi===1){openShed(x0,z0,x1,z1,14,'#c9ced3','#aab2ba',0.28,true);const sg=labelSprite('DEIN HANGAR','rgba(31,79,138,.9)','#ffc61a',1.0);sg.position.set((x0+x1)/2,22,z1);scene.add(sg);return}
    addMesh(new THREE.BoxGeometry(w,14,d),lam('#c9ced3'),(x0+x1)/2,7,(z0+z1)/2);
    const rf=new THREE.CylinderGeometry(d/2,d/2,w,20,1,false,0,Math.PI);rf.rotateZ(Math.PI/2);rf.rotateX(-Math.PI/2);const m=addMesh(rf,lam('#aab2ba'),(x0+x1)/2,14,(z0+z1)/2);m.scale.y=0.28;
    addMesh(new THREE.BoxGeometry(w-6,11,0.3),lam('#5d6670'),(x0+x1)/2,5.5,z1+0.2)});
  // jet bridges
  const jb=lam('#cdd2d6');
  for(const st of A.stands){const c=Math.cos(st.a);if(st.type==='wide'||st.x>1540||st.y<60)continue;const face=c<0?(st.x<1420?1352:1486):1468;const nose=st.x+c*st.len*0.42;const doorX=nose-c*4;const len=Math.abs(doorX-face);
    const z=st.y-(st.type==='regio'?2.8:3.4);addMesh(new THREE.BoxGeometry(len,2.6,2.6),jb,(face+doorX)/2,4.6,z);addMesh(new THREE.BoxGeometry(0.5,3.3,0.5),lam('#777'),doorX-c*1.6,1.65,z)}
  airportFence(A);
  // parked aircraft
  // (the airliners at the gates are vehicles now: drawn with the other aircraft you can fly)
  // runway edge lights (night)
  const pts=[];for(const r of A.runways){for(let x=r.x0;x<=r.x1;x+=16)for(const o of[-r.w/2-0.6,r.w/2+0.6])pts.push([x,0.25,r.y+o,0]);for(let k=-6;k<=6;k++){pts.push([r.x0-0.8,0.25,r.y+k*1.1,1]);pts.push([r.x1+0.8,0.25,r.y+k*1.1,2])}}
  for(const t of A.taxis)for(let i=0;i+1<t.length;i++){const[a,b]=[t[i],t[i+1]];const L=Math.hypot(b[0]-a[0],b[1]-a[1]);for(let d=0;d<L;d+=12)pts.push([a[0]+(b[0]-a[0])*d/L,0.2,a[1]+(b[1]-a[1])*d/L,3])}
  const cols=['#fff6d8','#3dff6a','#ff3b3b','#3a7bff'];const lg=new THREE.SphereGeometry(0.22,5,4);
  for(let k=0;k<4;k++){const list=pts.filter(p=>p[3]===k);const im=new THREE.InstancedMesh(lg,new THREE.MeshBasicMaterial({color:cols[k]}),list.length);list.forEach((p,i)=>im.setMatrixAt(i,M4().makeTranslation(p[0],p[1],p[2])));im.frustumCulled=false;scene.add(im);runwayLights.push(im)}
  // apron vehicles: tugs and baggage carts next to the parked planes
  const tug=lam('#f2c400'),cart=lam('#8a9096');for(const st of A.stands){const c=Math.cos(st.a);const bx=st.x-c*st.len*0.2,bz=st.y+7;addMesh(new THREE.BoxGeometry(2.6,1.3,1.6),tug,bx,0.65,bz);for(let k=1;k<=2;k++)addMesh(new THREE.BoxGeometry(2.2,1.1,1.4),cart,bx-c*3.2*k,0.75,bz)}
}
const runwayLights=[];let gateBoom=null,gateAng=0,gateBoom2=null,gateAng2=0;const sheds=[];
// a hall that is open to the south (+z): two side walls, back wall, barrel roof; interior lights; the roof hides while you are inside
function openShed(x0,z0,x1,z1,h,wallC,roofC,flat,lights){const w=x1-x0,d=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2,wm=lam(wallC);
  addMesh(new THREE.BoxGeometry(2,h,d),wm,x0+1,h/2,cz);addMesh(new THREE.BoxGeometry(2,h,d),wm,x1-1,h/2,cz);addMesh(new THREE.BoxGeometry(w,h,2),wm,cx,h/2,z0+1);
  addMesh(new THREE.BoxGeometry(w,1.4,0.6),wm,cx,h-0.7,z1-0.3);
  const roof=new THREE.Group();const rf=new THREE.CylinderGeometry(d/2,d/2,w,20,1,false,0,Math.PI);rf.rotateZ(Math.PI/2);rf.rotateX(-Math.PI/2);const m=new THREE.Mesh(rf,lam(roofC,{side:THREE.DoubleSide}));m.scale.y=flat;m.castShadow=true;roof.add(m);
  const ceil=new THREE.Mesh(new THREE.PlaneGeometry(w,d),lam('#6d737a'));ceil.rotation.x=Math.PI/2;roof.add(ceil);roof.position.set(cx,h,cz);scene.add(roof);
  if(lights)for(let x=x0+6;x<x1-4;x+=10){const l=new THREE.Mesh(new THREE.BoxGeometry(3,0.15,0.5),new THREE.MeshBasicMaterial({color:'#fff6dc'}));l.position.set(x,h-0.4,cz);roof.add(l);l.position.sub(roof.position)}
  sheds.push({x0:x0+2,z0:z0+2,x1:x1-2,z1,roof})}
function fenceRun(poly,gaps,H,label){
  const tex=canvasTex(64,64,(g)=>{g.clearRect(0,0,64,64);g.strokeStyle='rgba(170,178,186,0.95)';g.lineWidth=2.2;for(let k=-64;k<128;k+=12){g.beginPath();g.moveTo(k,0);g.lineTo(k+64,64);g.stroke();g.beginPath();g.moveTo(k+64,0);g.lineTo(k,64);g.stroke()}g.fillStyle='rgba(120,126,132,1)';g.fillRect(0,0,64,3)},true);
  const pos=[],uv=[],posts=[];const inGap=(x,y)=>gaps.some(q=>x>=q[0]&&x<=q[2]&&y>=q[1]&&y<=q[3]);
  for(let k=0;k+1<poly.length;k++){const a=poly[k],b=poly[k+1];const L=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(let d0=0;d0<L-0.01;d0+=3.5){const d1=Math.min(L,d0+3.5),x0=a[0]+(b[0]-a[0])*d0/L,y0=a[1]+(b[1]-a[1])*d0/L,x1=a[0]+(b[0]-a[0])*d1/L,y1=a[1]+(b[1]-a[1])*d1/L;if(inGap((x0+x1)/2,(y0+y1)/2))continue;const l=d1-d0;
      pos.push(x0,0,y0, x1,0,y1, x1,H,y1, x0,0,y0, x1,H,y1, x0,H,y0);uv.push(0,0, l/2.2,0, l/2.2,1, 0,0, l/2.2,1, 0,1);posts.push([x0,y0])}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();tex.wrapS=THREE.RepeatWrapping;tex.wrapT=THREE.ClampToEdgeWrapping;
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({map:tex,transparent:true,alphaTest:0.35,side:THREE.DoubleSide}));m.receiveShadow=true;scene.add(m);
  const pg=new THREE.CylinderGeometry(0.06,0.07,H+0.25,6);pg.translate(0,(H+0.25)/2,0);const im=new THREE.InstancedMesh(pg,lam('#7c838b'),posts.length);posts.forEach((q,i)=>im.setMatrixAt(i,M4().makeTranslation(q[0],0,q[1])));scene.add(im);
  // barbed wire on top
  const wire=[];for(let k=0;k+1<poly.length;k++){const a=poly[k],b=poly[k+1];wire.push(new THREE.Vector3(a[0],H+0.25,a[1]),new THREE.Vector3(b[0],H+0.25,b[1]))}const wg=new THREE.BufferGeometry().setFromPoints(wire);scene.add(new THREE.LineSegments(wg,new THREE.LineBasicMaterial({color:'#5a5f66'})))}
function baseBuild(B){
  const wall='#a9a58f',bar='#8f8b74';
  for(const b of B.barracks){texturedBox(b[0],b[1],b[2],b[3],9.5,wall,0,1);addMesh(new THREE.BoxGeometry(b[2]-b[0]+1,0.5,b[3]-b[1]+1),lam('#5d6351'),(b[0]+b[2])/2,9.7,(b[1]+b[3])/2)}
  {const b=B.hq;texturedBox(b[0],b[1],b[2],b[3],12.5,'#b4b09a',0,2);addMesh(new THREE.CylinderGeometry(0.1,0.1,8,6),lam('#ccc'),b[2]-4,16,b[1]+4);const fl=new THREE.Mesh(new THREE.PlaneGeometry(2.4,1.4),new THREE.MeshBasicMaterial({map:canvasTex(48,28,(g)=>{g.fillStyle='#111';g.fillRect(0,0,48,10);g.fillStyle='#d42a22';g.fillRect(0,9,48,10);g.fillStyle='#f2c400';g.fillRect(0,18,48,10)}),side:THREE.DoubleSide}));fl.position.set(b[2]-2.8,19.2,b[1]+4);scene.add(fl)}
  {const b=B.guard;addMesh(new THREE.BoxGeometry(b[2]-b[0],3.4,b[3]-b[1]),lam('#d8d4c2'),(b[0]+b[2])/2,1.7,(b[1]+b[3])/2);addMesh(new THREE.BoxGeometry(b[2]-b[0]+1.4,0.35,b[3]-b[1]+1.4),lam('#4f5546'),(b[0]+b[2])/2,3.6,(b[1]+b[3])/2)}
  for(const[x0,z0,x1,z1]of B.shelters)openShed(x0,z0,x1,z1,6.5,'#9c9a8c','#8a8878',0.16,true);
  // watchtowers at the corners
  for(const[x,z]of[[B.x0+4,B.y0+4],[B.x1-4,B.y0+4],[B.x0+4,B.y1-4],[B.x1-4,B.y1-4]]){for(const[dx,dz]of[[-1,-1],[1,-1],[-1,1],[1,1]])addMesh(new THREE.CylinderGeometry(0.12,0.14,9,6),lam('#6a6d5c'),x+dx*1.2,4.5,z+dz*1.2);addMesh(new THREE.BoxGeometry(3.4,2,3.4),lam('#7c7f6c'),x,10,z);addMesh(new THREE.ConeGeometry(2.8,1.4,4),lam('#4f5546'),x,11.7,z,{ry:Math.PI/4})}
  fenceRun(B.fence,[[B.gate.x0-0.5,B.gate.y-1,B.gate.x1+1.5,B.gate.y+1],[B.hole.x-1,B.hole.y0-0.5,B.hole.x+1,B.hole.y1+1.5]],3.2);
  // gate: red-white barrier across the north entrance
  const boomTex=canvasTex(64,8,(g)=>{for(let k=0;k<8;k++){g.fillStyle=k%2?'#ffffff':'#d42a22';g.fillRect(k*8,0,8,8)}});
  gateBoom2=new THREE.Group();const bm=new THREE.Mesh(new THREE.BoxGeometry(B.gate.x1-B.gate.x0+2,0.18,0.18),new THREE.MeshLambertMaterial({map:boomTex}));bm.position.x=(B.gate.x1-B.gate.x0+2)/2;gateBoom2.add(bm);gateBoom2.position.set(B.gate.x0-0.5,1.05,B.gate.y-0.3);scene.add(gateBoom2);
  addMesh(new THREE.BoxGeometry(0.6,1.2,0.6),lam('#e8e2d0'),B.gate.x0-0.8,0.6,B.gate.y-0.3);
  const sg=labelSprite('FLIEGERHORST ISARTAL · MILITÄRISCHER SICHERHEITSBEREICH','rgba(40,48,32,.92)','#f2e9c8',0.85);sg.position.set(B.gate.x,6,B.gate.y-3);scene.add(sg);
  const lb=labelSprite('Fliegerhorst','rgba(20,22,26,.72)','#fff',2);lb.position.set(1740,30,1320);scene.add(lb)}
function airportFence(A){
  // chain-link panels (one geometry with UVs) on steel posts, with a lifting barrier at the gate
  const tex=canvasTex(64,64,(g)=>{g.clearRect(0,0,64,64);g.strokeStyle='rgba(170,178,186,0.95)';g.lineWidth=2.2;for(let k=-64;k<128;k+=12){g.beginPath();g.moveTo(k,0);g.lineTo(k+64,64);g.stroke();g.beginPath();g.moveTo(k+64,0);g.lineTo(k,64);g.stroke()}g.fillStyle='rgba(120,126,132,1)';g.fillRect(0,0,64,3)},true);
  const H=2.8,pos=[],uv=[],posts=[];
  for(let k=0;k+1<A.fence.length;k++){const a=A.fence[k],b=A.fence[k+1];const L=Math.hypot(b[0]-a[0],b[1]-a[1]);const ux=(b[0]-a[0])/L,uy=(b[1]-a[1])/L;
    // split around the gate
    const parts=[];const gx=A.gate.x;if(Math.abs(a[0]-gx)<0.5&&Math.abs(b[0]-gx)<0.5){const lo=Math.min(a[1],b[1]),hi=Math.max(a[1],b[1]);const s0=a[1]<b[1];
      const g0=A.gate.y0-0.5,g1=A.gate.y1+1.5;const seg=(y0,y1)=>parts.push([gx,y0,gx,y1]);if(s0){seg(a[1],g0);seg(g1,b[1])}else{seg(a[1],g1);seg(g0,b[1])}}else parts.push([a[0],a[1],b[0],b[1]]);
    for(const[x0,y0,x1,y1]of parts){const l=Math.hypot(x1-x0,y1-y0);if(l<0.5)continue;
      pos.push(x0,0,y0, x1,0,y1, x1,H,y1, x0,0,y0, x1,H,y1, x0,H,y0);uv.push(0,0, l/2.2,0, l/2.2,1, 0,0, l/2.2,1, 0,1);
      for(let d=0;d<=l;d+=3.5)posts.push([x0+(x1-x0)*d/l,y0+(y1-y0)*d/l])}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();
  tex.wrapS=THREE.RepeatWrapping;tex.wrapT=THREE.ClampToEdgeWrapping;
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({map:tex,transparent:true,alphaTest:0.35,side:THREE.DoubleSide,depthWrite:true}));m.receiveShadow=true;scene.add(m);
  const pg=new THREE.CylinderGeometry(0.06,0.07,H+0.25,6);pg.translate(0,(H+0.25)/2,0);const im=new THREE.InstancedMesh(pg,lam('#7c838b'),posts.length);posts.forEach((q,i)=>im.setMatrixAt(i,M4().makeTranslation(q[0],0,q[1])));im.castShadow=true;scene.add(im);
  // gate: guard hut, posts and the red-white barrier
  const gx=A.gate.x,gy0=A.gate.y0-0.5,gy1=A.gate.y1+1.5;
  addMesh(new THREE.BoxGeometry(3,2.8,3),lam('#d8dcdf'),gx-3.5,1.4,gy0-3);addMesh(new THREE.BoxGeometry(3.4,0.3,3.4),lam('#5d6670'),gx-3.5,2.95,gy0-3);
  addMesh(new THREE.BoxGeometry(0.6,1.2,0.6),lam('#e8e2d0'),gx,0.6,gy0-0.3);
  const boomTex=canvasTex(64,8,(g)=>{for(let k=0;k<8;k++){g.fillStyle=k%2?'#ffffff':'#d42a22';g.fillRect(k*8,0,8,8)}});
  gateBoom=new THREE.Group();const bm=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.16,gy1-gy0),new THREE.MeshLambertMaterial({map:boomTex}));bm.position.z=(gy1-gy0)/2;gateBoom.add(bm);gateBoom.position.set(gx,1.05,gy0-0.3);scene.add(gateBoom);
  const sg=labelSprite('FLUGHAFEN · NUR BERECHTIGTE','rgba(20,32,52,.9)','#fff',0.8);sg.position.set(gx-3.5,4.2,gy0-3);scene.add(sg);
}
function activitySigns(){
  // race starts: a chequered ring on the road with two flags and a sign
  if(W.raceDefs){const tex=canvasTex(256,256,(g)=>{g.clearRect(0,0,256,256);const N=24;for(let k=0;k<N;k++){for(let j=0;j<2;j++){g.beginPath();const a0=k/N*Math.PI*2,a1=(k+1)/N*Math.PI*2,r0=j?112:96,r1=j?126:112;g.arc(128,128,r1,a0,a1);g.arc(128,128,r0,a1,a0,true);g.closePath();g.fillStyle=(k+j)%2?'#111':'#f4f4f4';g.fill()}}});
    const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3});
    for(const r of W.raceDefs){const m=new THREE.Mesh(new THREE.PlaneGeometry(16,16),mat);m.rotation.x=-Math.PI/2;m.position.set(r.x,0.07,r.y);m.renderOrder=2;scene.add(m);
      for(const sd of[-1,1]){addMesh(new THREE.CylinderGeometry(0.06,0.06,4,6),lam('#ddd'),r.x+sd*7.6,2,r.y);const fl=new THREE.Mesh(new THREE.PlaneGeometry(1.2,0.8),new THREE.MeshBasicMaterial({map:canvasTex(32,24,(g)=>{for(let i=0;i<4;i++)for(let j=0;j<3;j++){g.fillStyle=(i+j)%2?'#111':'#fff';g.fillRect(i*8,j*8,8,8)}}),side:THREE.DoubleSide}));fl.position.set(r.x+sd*7.6+0.6,3.6,r.y);scene.add(fl)}
      const sg=labelSprite('RENNEN · '+r.name.toUpperCase(),'rgba(14,16,19,.85)','#ffc61a',0.9);sg.position.set(r.x,5,r.y);scene.add(sg)}}
  if(W.bank){const b=W.bank;const sg=labelSprite('ISARBANK','rgba(20,40,70,.92)','#e8c96a',1.5);sg.position.set(b.x,b.b.h+3,b.y);scene.add(sg);
    for(const sd of[-1,1]){const fx=b.b.front,tx=-fx.ny,ty=fx.nx;addMesh(new THREE.CylinderGeometry(0.35,0.4,7,10),lam('#e6dfcd'),b.x-fx.nx*1.2+tx*sd*2.4,3.5,b.y-fx.ny*1.2+ty*sd*2.4)}}
  if(W.casino){const c=W.casino;const tex=canvasTex(512,128,(g)=>{g.fillStyle='#14081c';g.fillRect(0,0,512,128);g.strokeStyle='#ff4fd8';g.lineWidth=6;g.strokeRect(6,6,500,116);g.font='64px Bungee, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#ffe36a';g.shadowColor='#ff4fd8';g.shadowBlur=18;g.fillText('SPIELBANK',256,66)});
    const m=new THREE.Mesh(new THREE.PlaneGeometry(14,3.5),new THREE.MeshBasicMaterial({map:tex}));const f=c.b.front;m.position.set(c.x-f.nx*1.0,9,c.y-f.ny*1.0);m.rotation.y=Math.atan2(-f.nx,-f.ny)+Math.PI;scene.add(m);
    const carpet=new THREE.Mesh(new THREE.PlaneGeometry(2.2,5),lam('#8e1b2c'));carpet.rotation.x=-Math.PI/2;carpet.rotation.z=-Math.atan2(f.ny,f.nx)+Math.PI/2;carpet.position.set(c.x,0.06,c.y);scene.add(carpet)}
}
// Forschungszentrum Garching: ESO's round building, the "Atom-Ei" and the FRM II chimney, signs on the institutes
function campusBuild(C){
  {const e=C.eso;addMesh(new THREE.CylinderGeometry(e.r,e.r,10.5,40),lam('#e4e2dc'),e.x,5.25,e.y);addMesh(new THREE.CylinderGeometry(e.r+0.4,e.r+0.4,1,40),lam('#9aa3ab'),e.x,10.8,e.y);
    addMesh(new THREE.CylinderGeometry(e.r*0.55,e.r*0.55,10.7,28),lam('#4a6b4c'),e.x,5.4,e.y);for(let k=0;k<3;k++)addMesh(new THREE.CylinderGeometry(e.r+0.05,e.r+0.05,0.9,40,1,true),lam('#3a4f68',{side:THREE.DoubleSide}),e.x,2.5+k*3,e.y);
    const sg=labelSprite('ESO · Europäische Südsternwarte','rgba(20,32,52,.88)','#fff',1.0);sg.position.set(e.x,15,e.y);scene.add(sg)}
  {const e=C.ei;const g=new THREE.SphereGeometry(e.r,28,18);const m=addMesh(g,new THREE.MeshPhongMaterial({color:'#ecebe6',shininess:40}),e.x,6,e.y);m.scale.set(1,1.3,1);addMesh(new THREE.CylinderGeometry(e.r+0.6,e.r+0.6,1.2,28),lam('#b9b6ae'),e.x,0.6,e.y);
    const sg=labelSprite('Atom-Ei','rgba(20,22,26,.8)','#fff',1.0);sg.position.set(e.x,20,e.y);scene.add(sg)}
  addMesh(new THREE.CylinderGeometry(1.4,1.9,46,16),lam('#d2d5d8'),1703,23,971);addMesh(new THREE.CylinderGeometry(1.45,1.45,1.2,16),lam('#c0392b'),1703,44,971);
  for(const b of C.buildings){const sg=labelSprite(b.name,'rgba(0,101,189,.9)','#fff',0.8);sg.position.set(b.x,b.h+3.5,b.y);scene.add(sg)}
  const sg=labelSprite('FORSCHUNGSZENTRUM GARCHING','rgba(0,101,189,.92)','#fff',1.2);sg.position.set(1740,7,906);scene.add(sg)}
// railway: station building (front + concourse), open glass hall over the platforms, tracks with sleepers, catenary, tunnel portal
function railwayBuild(Rr,box){
  const[x0,z0,x1,z1]=box,hx0=Rr.hall[0],hx1=Rr.hall[2],hz0=Rr.hall[1],hz1=Rr.hall[3],stone='#b9b2a5';
  // the station building: the front range on the Arnulfstraße with a gate through to the concourse, the concourse hall open to the Bahnhofplatz
  const C2=Rr.concourse||[hx1,hz0-2,x1,z1-2];
  // front ranges in glass and light stone (offices over the gates), each gate a tall glazed entrance hall with a canopy, the name and a clock
  const front='#d8d4cb';texturedBox(x0,z0,314,hz0-2,18,front,0,2);texturedBox(326,z0,x1,hz0-2,18,front,0,2);
  texturedBox(312,668,314,z1,18,front,0,2);texturedBox(326,668,x1,z1,18,front,0,2);
  const glassM=new THREE.MeshPhongMaterial({color:'#5d7d96',specular:new THREE.Color('#9fb5c6'),shininess:90,transparent:true,opacity:0.55,emissive:new THREE.Color('#1c2a36'),side:THREE.DoubleSide,depthWrite:false});
  for(const[zf,zb,nz]of[[z0,hz0-2,-1],[z1,668,1]]){const zc=(zf+zb)/2,zl=Math.abs(zb-zf);
    addMesh(new THREE.BoxGeometry(12.6,1.4,zl+0.5),lam('#bfbab0'),320,18.35,zc+nz*0.25);   // the roof over the entrance hall
    const gl=new THREE.Mesh(new THREE.PlaneGeometry(12,10),glassM);gl.position.set(320,13,zf+nz*0.02);if(nz<0)gl.rotation.y=Math.PI;gl.renderOrder=5;scene.add(gl);
    for(let x=314.2;x<=326;x+=2.95)addMesh(new THREE.BoxGeometry(0.22,18.6,0.4),lam('#4a525a'),x,9.3,zf+nz*0.1,{noShadow:true});
    for(const y of[8,12.5])addMesh(new THREE.BoxGeometry(12,0.25,0.4),lam('#4a525a'),320,y,zf+nz*0.1,{noShadow:true});
    addMesh(new THREE.BoxGeometry(16,0.35,5),lam('#9aa1a8'),320,5.4,zf+nz*2.5);for(const dx of[-7.5,7.5])addMesh(new THREE.CylinderGeometry(0.12,0.12,5.4,8),lam('#4a525a'),320+dx,2.7,zf+nz*4.8);
    const tx2=canvasTex(512,96,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#f4f1e8';g.font='bold 66px "Barlow Condensed",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('HAUPTBAHNHOF',w/2,52)});
    const nm=new THREE.Mesh(new THREE.PlaneGeometry(13,2.4),new THREE.MeshLambertMaterial({map:tx2,transparent:true,emissiveMap:tx2,emissive:new THREE.Color('#ffffff')}));nm.position.set(320,16.6,zf+nz*0.35);if(nz<0)nm.rotation.y=Math.PI;scene.add(nm);
    const ck=addMesh(new THREE.CylinderGeometry(1,1,0.2,24),lam('#f4f2ea',{emissive:'#3a382e'}),327.6,14.5,zf+nz*0.4,{rx:Math.PI/2,noShadow:true});void ck;addMesh(new THREE.BoxGeometry(0.1,0.75,0.05),lam('#111'),327.6,14.7,zf+nz*0.52,{noShadow:true});addMesh(new THREE.BoxGeometry(0.55,0.1,0.05),lam('#111'),327.8,14.5,zf+nz*0.52,{noShadow:true})}
  // the BOB ticket counter just inside the concourse
  {addMesh(new THREE.BoxGeometry(1.6,2.1,0.9),lam('#1f4f9c'),322.5,1.05,638.2);addMesh(new THREE.BoxGeometry(1.6,0.25,0.95),lam('#f2c230'),322.5,2.2,638.2);const lb=labelSprite('BOB · Fahrkarten','rgba(31,79,156,.92)','#fff',0.8);lb.position.set(322.5,3.4,638.2);scene.add(lb)}
  {const zc=(hz0-2+668)/2,zl=668-(hz0-2);addMesh(new THREE.BoxGeometry(x1-310+0.3,1.2,zl+1),lam('#8e8a82'),(x1+310+0.3)/2,16.45,zc);   // the roof of the hall
   addMesh(new THREE.BoxGeometry(1.4,9.5,zl),lam(stone),x1-0.7,12.2,zc);addMesh(new THREE.BoxGeometry(0.2,5.6,zl-4),new THREE.MeshLambertMaterial({color:'#6f8ea6',emissive:'#1a2430'}),x1+0.05,12.4,zc);
   for(let z=hz0+1;z<668;z+=7.7)addMesh(new THREE.BoxGeometry(1.0,7.5,1.0),lam('#a39c90'),x1-0.6,3.75,z);
   for(let z=hz0+3;z<668;z+=11)addMesh(new THREE.CylinderGeometry(0.3,0.36,15.8,8),lam('#59626b'),316,7.9,z);
   const tex=canvasTex(512,96,(g,w,h)=>{g.fillStyle='rgba(0,0,0,0)';g.clearRect(0,0,w,h);g.fillStyle='#f4f1e8';g.font='bold 64px "Barlow Condensed",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('HAUPTBAHNHOF',w/2,52)});
   const sign=new THREE.Mesh(new THREE.PlaneGeometry(30,5.6),new THREE.MeshLambertMaterial({map:tex,transparent:true,emissiveMap:tex,emissive:new THREE.Color('#ffffff')}));sign.position.set(x1+0.5,12.6,zc);sign.rotation.y=Math.PI/2;scene.add(sign);
   for(const zz of[620,670]){const g=canvasTex(256,64,(c,w,h)=>{c.fillStyle='#1f4f9c';c.fillRect(0,0,w,h);c.fillStyle='#fff';c.font='bold 30px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText('Eingang · Gleise',w/2,33)});
     const pl=new THREE.Mesh(new THREE.PlaneGeometry(6,1.5),new THREE.MeshLambertMaterial({map:g}));pl.position.set(320,9.3,zz<640?z0-0.06:z1+0.06);pl.rotation.y=zz<640?Math.PI:0;scene.add(pl)}}
  // hall: columns and a translucent barrel roof, open to the west
  for(let x=hx0+4;x<hx1;x+=13)for(const z of[hz0+0.6,hz1-0.6,648])addMesh(new THREE.CylinderGeometry(0.35,0.45,10,8),lam('#59626b'),x,5,z);
  {const g=new THREE.CylinderGeometry(1,1,1,24,1,true,0,Math.PI);const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:'#9fc2d6',transparent:true,opacity:0.5,side:THREE.DoubleSide,depthWrite:false}));m.rotation.set(0,0,Math.PI/2);m.scale.set((hz1-hz0)/2,hx1-hx0,6);m.position.set((hx0+hx1)/2,10,(hz0+hz1)/2);m.renderOrder=6;scene.add(m);
    for(let x=hx0;x<=hx1;x+=13){const rib=new THREE.Mesh(new THREE.TorusGeometry(1,0.012,4,24,Math.PI),lam('#4d555d'));rib.rotation.set(0,Math.PI/2,0);rib.scale.set((hz1-hz0)/2,6,1);rib.position.set(x,10,(hz0+hz1)/2);scene.add(rib)}}
  const sg=labelSprite('MÜNCHEN HBF','rgba(20,40,90,.9)','#fff',1.6);sg.position.set(hx0+2,14,648);scene.add(sg);
  // platforms with a white edge line, and the cross platform behind the buffer stops
  for(const[a,b,c,d]of Rr.platforms){addMesh(new THREE.BoxGeometry(c-a,0.4,d-b),lam('#b7b3aa'),(a+c)/2,0.2,(b+d)/2);for(const z of[b+0.25,d-0.25])addMesh(new THREE.BoxGeometry(c-a-0.1,0.03,0.18),lam('#f2efe6'),(a+c)/2,0.415,z,{noShadow:true});
    for(let x=a+12;x<c-8;x+=24){addMesh(new THREE.BoxGeometry(0.15,2.6,0.15),lam('#3d4248'),x,1.7,(b+d)/2);const sb=labelSprite('Gleis '+(Rr.platforms.indexOf(Rr.platforms.find(p=>p[1]===b))*2+1)+' · '+(Rr.platforms.indexOf(Rr.platforms.find(p=>p[1]===b))*2+2),'rgba(20,40,90,.9)','#fff',0.45);sb.position.set(x,3.3,(b+d)/2);scene.add(sb)}}
  // tracks: ballast, sleepers (instanced), two rails each
  const C=Rr.cut,ang=Math.atan2(C.depth,C.x1-C.x0-3),sx=C.x1;
  const sl=[];for(const y of Rr.tracks){addMesh(new THREE.BoxGeometry(Rr.buffer-sx+2,0.12,4.2),lam('#8a8378'),(sx+Rr.buffer)/2,0.06,y,{noShadow:true});for(let x=C.x0;x<Rr.buffer;x+=0.9)sl.push([x,y]);
    for(const o of[-0.72,0.72])addMesh(new THREE.BoxGeometry(Rr.buffer-sx+1,0.14,0.08),lam('#6d6f72'),(sx+Rr.buffer)/2,0.24,y+o,{noShadow:true});
    {const len=(C.x1-C.x0)/Math.cos(ang);for(const o of[-0.72,0.72]){const m=addMesh(new THREE.BoxGeometry(len,0.14,0.08),lam('#6d6f72'),(C.x0+C.x1)/2,railDepth((C.x0+C.x1)/2)+0.24,y+o,{noShadow:true});m.rotation.z=ang}}
    addMesh(new THREE.BoxGeometry(0.8,1.0,3.2),lam('#c43b2e'),Rr.buffer+0.4,0.5,y)}   // buffer stop
  {const g=new THREE.BoxGeometry(0.22,0.1,2.6);const im=new THREE.InstancedMesh(g,lam('#5a4a3c'),sl.length);sl.forEach((q,i)=>im.setMatrixAt(i,M4().makeTranslation(q[0],0.16+railDepth(q[0]),q[1])));scene.add(im)}
  // catenary masts and wires between the tunnel and the hall
  for(let x=C.x1+6;x<hx0;x+=22){for(const z of[Rr.y0+1.5,Rr.y1-1.5])addMesh(new THREE.CylinderGeometry(0.15,0.18,8,6),lam('#7c838b'),x,4,z);addMesh(new THREE.BoxGeometry(0.2,0.25,Rr.y1-Rr.y0-3),lam('#7c838b'),x,7.6,(Rr.y0+Rr.y1)/2)}
  {const pts=[];for(const y of Rr.tracks)pts.push(new THREE.Vector3(C.x0,6.2-C.depth,y),new THREE.Vector3(C.x1,6.2,y),new THREE.Vector3(C.x1,6.2,y),new THREE.Vector3(Rr.buffer,6.2,y));scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:'#3a3d40'})))}
  cuttingBuild(Rr);buildTrains()}
let trainObjs=[];const trainClip=[new THREE.Plane(new THREE.Vector3(1,0,0),-121.3)];
function trainCarGeo(type,end){const P=[];const ice=type==='ice',L=ice?19.4:16.6,Wd=3.0,H=ice?3.9:4.6,body=ice?'#f2f2ef':'#c8102e',add=(g,c,m)=>P.push({g,color:c,m});
  if(end){add(taperBox(L,H-0.6,Wd,ice?5.5:1.6,0,0.25),body,tm(0,0.6,0))}else add(new THREE.BoxGeometry(L,H-0.6,Wd),body,tm(0,0.6+(H-0.6)/2,0));
  add(new THREE.BoxGeometry(end?L*0.7:L-0.6,0.25,Wd-0.5),'#8d9196',tm(end?-L*0.15:0,H+0.02,0));
  for(const sd of[1,-1]){const z=sd*(Wd/2+0.005);
    if(ice){add(new THREE.BoxGeometry(end?L*0.62:L-2,0.75,0.02),'#1c2430',tm(end?-L*0.16:0,2.35,z));add(new THREE.BoxGeometry(end?L*0.75:L-0.4,0.18,0.02),'#d42a22',tm(end?-L*0.1:0,1.55,z))}
    else{for(const y of[1.55,3.15])add(new THREE.BoxGeometry(end?L*0.8:L-2,0.8,0.02),'#1c2430',tm(end?-L*0.06:0,y,z));for(const x of[-L*0.3,L*0.3])add(new THREE.BoxGeometry(1.3,2.0,0.03),'#e9e7e1',tm(x,1.5,z))}}
  if(end&&ice)add(new THREE.BoxGeometry(1.2,0.7,Wd-0.6),'#1c2430',tm(L/2-3.2,H-1.1,0,0,1,1,1,-0.5));if(end&&!ice)add(new THREE.BoxGeometry(0.05,1.0,Wd-0.6),'#1c2430',tm(L/2+0.01,3.0,0));
  for(const x of[-L*0.36,L*0.36])add(new THREE.BoxGeometry(3,0.6,Wd-0.4),'#2a2c30',tm(x,0.45,0));
  return mergeGeos(P)}
function buildTrains(){const mat=new THREE.MeshLambertMaterial({vertexColors:true,clippingPlanes:trainClip,clipShadows:true});const G={};for(const t of['ice','rb'])G[t]={mid:trainCarGeo(t,false),end:trainCarGeo(t,true)};
  trainObjs=(S.trains||[]).map(tr=>{const g=new THREE.Group();const cars=[];for(let k=0;k<tr.cars;k++){const end=k===0||k===tr.cars-1;const m=new THREE.Mesh(end?G[tr.type].end:G[tr.type].mid,mat);m.castShadow=true;if(k===tr.cars-1&&tr.cars>1)m.rotation.y=Math.PI;g.add(m);cars.push(m)}g.visible=false;scene.add(g);return{g,cars}})}
function syncTrains(){const T=S.trains||[];trainObjs.forEach((o,i)=>{const tr=T[i];o.g.visible=!!(tr&&tr.vis&&tr.xe>W.rail.portal);if(!o.g.visible)return;o.cars.forEach((m,k)=>{const x=tr.xe-(k+0.5)*tr.carLen,h=tr.carLen/2;const y0=railDepth(x-h),y1=railDepth(x+h);m.position.set(x,0.25+(y0+y1)/2,tr.y);m.rotation.z=(m.rotation.y?-1:1)*Math.atan2(y1-y0,tr.carLen)})})}
// Autobahn: guard rails on both sides, a concrete barrier in the middle, blue signs at the exits
function motorwayBuild(){
  const rail=[],posts=[],wall=[];
  const quad=(arr,a,b,y0,y1)=>arr.push(a[0],y0,a[1], b[0],y0,b[1], b[0],y1,b[1], a[0],y0,a[1], b[0],y1,b[1], a[0],y1,a[1]);
  // the barriers come from the world (they are solid there, so what you see is what you hit)
  for(const B of W.mwBarriers||[]){for(let i=1;i<B.pts.length;i++){const p0=B.pts[i-1],p1=B.pts[i];if(B.kind==='rail'){quad(rail,p0,p1,0.5,0.85);quad(rail,p0,p1,0.18,0.42)}else quad(wall,p0,p1,0,0.9)}
    if(B.kind==='rail')for(let i=0;i<B.pts.length;i+=2)posts.push(B.pts[i])}
  const mk=(arr,mat)=>{if(!arr.length)return;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(arr,3));g.computeVertexNormals();const m=new THREE.Mesh(g,mat);m.receiveShadow=true;scene.add(m)};
  mk(rail,new THREE.MeshLambertMaterial({color:'#b8bec4',side:THREE.DoubleSide}));mk(wall,new THREE.MeshLambertMaterial({color:'#c9c7bf',side:THREE.DoubleSide}));
  const pg=new THREE.BoxGeometry(0.12,0.9,0.12);pg.translate(0,0.45,0);const im=new THREE.InstancedMesh(pg,lam('#8a9096'),posts.length);posts.forEach((q,i)=>im.setMatrixAt(i,M4().makeTranslation(q[0],0,q[1])));scene.add(im);
  // blue gantry signs over the slip roads and at the junctions
  const sign=(x,y,t)=>{const sg=labelSprite(t,'rgba(31,79,154,.97)','#ffffff',0.85);sg.position.set(x,6.6,y);scene.add(sg);for(const d of[-3,3])addMesh(new THREE.CylinderGeometry(0.11,0.11,6,6),lam('#9aa0a6'),x+d,3,y)};
  for(const e of W.edges){if(!e.name)continue;const m=/^Ausfahrt (.+) \((1|2)\)$/.exec(e.name);if(!m)continue;const na=W.nodes[e.a],nb=W.nodes[e.b];const n=na.edges.some(i=>W.edges[i].mw)?na:nb,o=n===na?nb:na;
    const x=n.x+(o.x-n.x)*0.35,y=n.y+(o.y-n.y)*0.35;sign(x,y,(m[2]==='1'?'↘ ':'↗ ')+'Ausfahrt '+m[1])}
  for(const B of W.bridges||[])bridgeBuild(B);
  riverBuild();
  sign(1300,1046,'A92 · Garching · Fliegerhorst');sign(1300,1078,'A92 · Garching · Fliegerhorst');sign(1272,585,'A99 · München-Süd');sign(1700,1060,'Ende der Autobahn');
}
function bridgeBuild(B){
  // an Autobahn overpass: a concrete deck with a cornice and steel railings, a pier on the central reserve, abutments with stone-pitched slopes,
  // and grassed embankments on the approaches. Built along the road's own centre line (cross-sections every 1.5 m).
  const cap=0.55,top=B.ow+B.owalk+cap,L=B.uw+3+B.ramp,deck=B.uw+3,pos=[],col=[];
  const K=c=>new THREE.Color(c),cA=K(C.road),cW=K(C.walk),cG=K('#6f9a4e'),cG2=K('#6a954a'),cC=K('#c9c6bf'),cU=K('#8d8a84'),cM=K('#e9e6dc'),cR=K('#5d6b70'),cS=K('#9a958c'),cB=K('#7d7a74');
  const tri=(a,b,c,k)=>{pos.push(...a,...b,...c);for(let i=0;i<3;i++)col.push(k.r,k.g,k.b)};const quad=(a,b,c,d,k)=>{tri(a,b,c,k);tri(a,c,d,k)};
  const box=(cx,cy,cz,sx,sy,sz,ux,uz,k)=>{const vx=-uz,vz=ux,P=(a,b,c)=>[cx+ux*a*sx/2+vx*c*sz/2,cy+b*sy/2,cz+uz*a*sx/2+vz*c*sz/2];   // a box turned to (ux,uz)
    const f=[[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]],[[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]],[[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]],[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]],[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],[[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]];
    for(const q of f)quad(P(...q[0]),P(...q[1]),P(...q[2]),P(...q[3]),k)};
  const S=s=>{const p=W.pointAt(B.line,B.cum,s);const h=W.bridgeProfile(B,s)+0.03;return{x:p.x,y:p.y,nx:-p.ty,ny:p.tx,tx:p.tx,ty:p.ty,h}};
  const P=(q,off,h)=>[q.x+q.nx*off,h,q.y+q.ny*off];
  const T=0.95;   // deck thickness
  for(let s=B.sc-L;s<B.sc+L-0.01;s+=1.5){const A=S(s),Cq=S(Math.min(B.sc+L,s+1.5)),mid=s+0.75-B.sc,onDeck=Math.abs(mid)<deck;
    quad(P(A,-B.ow,A.h),P(A,B.ow,A.h),P(Cq,B.ow,Cq.h),P(Cq,-B.ow,Cq.h),cA);
    for(const o of[-0.12,0.12])quad(P(A,o-0.07,A.h+0.01),P(A,o+0.07,A.h+0.01),P(Cq,o+0.07,Cq.h+0.01),P(Cq,o-0.07,Cq.h+0.01),cM);   // centre line
    for(const o of[-B.ow+0.35,B.ow-0.35])quad(P(A,o-0.06,A.h+0.01),P(A,o+0.06,A.h+0.01),P(Cq,o+0.06,Cq.h+0.01),P(Cq,o-0.06,Cq.h+0.01),cM);   // edge lines
    for(const sd of[-1,1]){const iw=B.ow,ow=top;
      // pavement (if any) and the raised concrete cornice ("Kappe") along the edge
      if(B.owalk>0)quad(P(A,sd*iw,A.h+0.12),P(A,sd*(iw+B.owalk),A.h+0.12),P(Cq,sd*(iw+B.owalk),Cq.h+0.12),P(Cq,sd*iw,Cq.h+0.12),cW);
      const c0=iw+B.owalk;quad(P(A,sd*c0,A.h+0.2),P(A,sd*ow,A.h+0.2),P(Cq,sd*ow,Cq.h+0.2),P(Cq,sd*c0,Cq.h+0.2),cC);
      quad(P(A,sd*c0,A.h),P(A,sd*c0,A.h+0.2),P(Cq,sd*c0,Cq.h+0.2),P(Cq,sd*c0,Cq.h),cS);
      if(onDeck){quad(P(A,sd*ow,A.h-T),P(Cq,sd*ow,Cq.h-T),P(Cq,sd*ow,Cq.h+0.2),P(A,sd*ow,A.h+0.2),cC)}   // fascia of the deck
      else{const g=(Math.floor(s/3)%2)?cG:cG2;quad(P(A,sd*ow,A.h),P(Cq,sd*ow,Cq.h),P(Cq,sd*(ow+Cq.h*1.5),0.02),P(A,sd*(ow+A.h*1.5),0.02),g);   // grassed embankment
        quad(P(A,sd*ow,A.h+0.2),P(Cq,sd*ow,Cq.h+0.2),P(Cq,sd*ow,Cq.h),P(A,sd*ow,A.h),cS)}}
    if(onDeck)quad(P(A,-top,A.h-T),P(A,top,A.h-T),P(Cq,top,Cq.h-T),P(Cq,-top,Cq.h-T),cU)}   // soffit
  // steel railings: posts every 2 m and two rails, on the deck and where the approach is higher than a metre
  for(const sd of[-1,1]){let prevA=null;for(let s=B.sc-L;s<=B.sc+L;s+=2){const q=S(s);const hasR=q.h>1;
      if(hasR){const o=sd*(top-0.18);const p=P(q,o,q.h+0.2);box(p[0],q.h+0.75,p[2],0.07,1.1,0.07,q.tx,q.ty,cR);
        if(prevA){for(const y of[1.25,0.75]){const a=P(prevA,o,prevA.h+y),b=P(q,o,q.h+y);const dx=b[0]-a[0],dz=b[2]-a[2],l=Math.hypot(dx,dz)||1;box((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,l,0.06,0.06,dx/l,dz/l,cR)}}prevA=q}else prevA=null}}
  // abutments: a concrete wall under each end of the deck, stone pitching sloping down to the Autobahn in front of it
  for(const sd of[-1,1]){const q=S(B.sc+sd*deck),h=q.h,w=top+h*1.5;
    quad(P(q,-w,0),P(q,w,0),P(q,top,h-T),P(q,-top,h-T),cB);
    const fx=-sd*2.2,qa=[q.x+q.tx*fx,q.y+q.ty*fx];const Q2={x:qa[0],y:qa[1],nx:q.nx,ny:q.ny};quad(P(q,-w,0.02),P(Q2,-w,0.02),P(Q2,w,0.02),P(q,w,0.02),cS)}
  // pier on the central reserve: three round columns under a crosshead
  {const q=S(B.sc),h=q.h-T;for(const o of[-B.ow*0.6,0,B.ow*0.6]){const p=P(q,o,0);const n=10;for(let k=0;k<n;k++){const a0=k/n*Math.PI*2,a1=(k+1)/n*Math.PI*2,r=0.42;
        quad([p[0]+Math.cos(a0)*r,0,p[2]+Math.sin(a0)*r],[p[0]+Math.cos(a1)*r,0,p[2]+Math.sin(a1)*r],[p[0]+Math.cos(a1)*r,h,p[2]+Math.sin(a1)*r],[p[0]+Math.cos(a0)*r,h,p[2]+Math.sin(a0)*r],cC)}}
    const c=P(q,0,h-0.35);box(c[0],h-0.35,c[2],1.2,0.7,2*top-0.8,q.tx,q.ty,cC)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));m.castShadow=true;m.receiveShadow=true;scene.add(m)}
// the Isar in town: stone embankment walls down to the water, and proper bridges (stone arches on piers with cutwaters, parapets)
function riverBuild(){const WY=W.ISAR_Y;if(WY===undefined)return;const pos=[],col=[];const K=c=>new THREE.Color(c);
  const cW=K('#a9a191'),cW2=K('#9d9585'),cSt=K('#bdb3a0'),cCo=K('#d3cab8'),cPi=K('#aaa08d'),cIn=K('#8e8678'),cDk=K('#7f786c');
  const tri=(a,b,c,k)=>{pos.push(...a,...b,...c);for(let i=0;i<3;i++)col.push(k.r,k.g,k.b)};const quad=(a,b,c,d,k)=>{tri(a,b,c,k);tri(a,c,d,k)};
  // embankment walls along the water's edge (river banks and the island)
  const river=W.draw.water.find(w=>w.river);if(!river)return;
  for(const ring of[river.outer].concat(river.holes))for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];if(a[1]>RY0+10&&b[1]>RY0+10)continue;if(hypot(b[0]-a[0],b[1]-a[1])>30)continue;
    const k=(i%2)?cW:cW2;quad([a[0],0.04,a[1]],[b[0],0.04,b[1]],[b[0],WY-0.6,b[1]],[a[0],WY-0.6,a[1]],k)}
  // bridges: the stretch of each bridge road that lies over the water
  for(const e of W.edges){if(!e.bridge||e.pts[0][1]>=RY0||e.pts[e.pts.length-1][1]>=RY0)continue;
    const over=[];let cur=null;for(let s=0;s<=e.len;s+=0.5){const p=W.pointAt(e.pts,e.cum,s),w=!!W.waterMask[Math.floor(p.y)*W.MAP+Math.floor(p.x)];if(w&&!cur)cur=[s,s];if(w)cur[1]=s;if(!w&&cur){over.push(cur);cur=null}}if(cur)over.push(cur);
    const hw=e.w/2+e.walk,F=hw+0.42;   // half width of the deck, and of the faces with the parapet
    const S=s=>{const p=W.pointAt(e.pts,e.cum,clamp(s,0,e.len));return{x:p.x,y:p.y,nx:-p.ty,ny:p.tx}};const P=(q,o,h)=>[q.x+q.nx*o,h,q.y+q.ny*o];
    for(const[s0,s1]of over){if(s1-s0<4)continue;const a0=s0-0.6,a1=s1+0.6,deckB=-0.55,spring=WY+0.35,crown=-1.0;
      const n=Math.max(1,Math.round((a1-a0)/19)),sp=(a1-a0)/n,PT=2.4;   // spans and pier thickness
      // parapets: a solid stone wall with a coping, pillars every 8 m
      for(let s=a0-2;s<a1+2;s+=1){const A=S(s),B2=S(Math.min(a1+2,s+1));for(const sd of[-1,1]){const i0=sd*(hw+0.04),o0=sd*F;
          quad(P(A,i0,0.03),P(B2,i0,0.03),P(B2,i0,0.95),P(A,i0,0.95),cSt);quad(P(A,o0,0.95),P(B2,o0,0.95),P(B2,o0,deckB),P(A,o0,deckB),cSt);
          quad(P(A,i0-sd*0.05,1.05),P(B2,i0-sd*0.05,1.05),P(B2,o0+sd*0.05,1.05),P(A,o0+sd*0.05,1.05),cCo);quad(P(A,i0-sd*0.05,0.95),P(B2,i0-sd*0.05,0.95),P(B2,i0-sd*0.05,1.05),P(A,i0-sd*0.05,1.05),cCo);quad(P(A,o0+sd*0.05,1.05),P(B2,o0+sd*0.05,1.05),P(B2,o0+sd*0.05,0.95),P(A,o0+sd*0.05,0.95),cCo)}}
      for(let s=a0-2;s<=a1+2;s+=8)for(const sd of[-1,1]){const A=S(s),c=P(A,sd*(hw+0.24),0.68),q0=S(s-0.32),q1=S(s+0.32);const ix=sd*(hw+0.0),ox=sd*(F+0.06);
        for(const[u,v]of[[ix,ox]])quad(P(q0,u,1.3),P(q1,u,1.3),P(q1,v,1.3),P(q0,v,1.3),cCo),quad(P(q0,u,0.03),P(q1,u,0.03),P(q1,u,1.3),P(q0,u,1.3),cCo),quad(P(q1,v,0.03),P(q0,v,0.03),P(q0,v,1.3),P(q1,v,1.3),cCo),
          quad(P(q0,v,0.03),P(q0,u,0.03),P(q0,u,1.3),P(q0,v,1.3),cCo),quad(P(q1,u,0.03),P(q1,v,0.03),P(q1,v,1.3),P(q1,u,1.3),cCo);void c}
      // spans: spandrel walls on both faces over a segmental arch, the arch's underside across the bridge
      for(let k=0;k<n;k++){const sa=a0+k*sp+(k?PT/2:0),sb=a0+(k+1)*sp-(k<n-1?PT/2:0),N=14;
        for(let i=0;i<N;i++){const u0=i/N,u1=(i+1)/N,s0b=sa+(sb-sa)*u0,s1b=sa+(sb-sa)*u1,y0=spring+(crown-spring)*Math.sin(Math.PI*u0),y1=spring+(crown-spring)*Math.sin(Math.PI*u1),A=S(s0b),B2=S(s1b);
          for(const sd of[-1,1])quad(P(A,sd*F,deckB),P(B2,sd*F,deckB),P(B2,sd*F,y1),P(A,sd*F,y0),(i%2)?cSt:cPi);
          quad(P(A,-F,y0),P(A,F,y0),P(B2,F,y1),P(B2,-F,y1),cIn)}}
      // piers with pointed cutwaters, standing in the river
      for(let k=1;k<n;k++){const sc=a0+k*sp,q0=S(sc-PT/2),q1=S(sc+PT/2),qc=S(sc),top=spring+0.15,bot=WY-1.2,ext=F+1.6;
        for(const[A,B2]of[[q0,q1]]){for(const sd of[-1,1]){quad(P(A,sd*F,bot),P(B2,sd*F,bot),P(B2,sd*F,top),P(A,sd*F,top),cPi);
            quad(P(A,sd*F,bot),P(qc,sd*ext,bot),P(qc,sd*ext,top),P(A,sd*F,top),cDk);quad(P(qc,sd*ext,bot),P(B2,sd*F,bot),P(B2,sd*F,top),P(qc,sd*ext,top),cDk);
            tri(P(A,sd*F,top),P(qc,sd*ext,top),P(B2,sd*F,top),cCo)}
          quad(P(A,-F,bot),P(A,F,bot),P(A,F,top),P(A,-F,top),cPi);quad(P(B2,F,bot),P(B2,-F,bot),P(B2,-F,top),P(B2,F,top),cPi)}}}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));m.castShadow=true;m.receiveShadow=true;scene.add(m)}
// railway cutting west of the Hauptbahnhof: the ground is cut open there (see drawGround); a sloping trough with retaining walls leads into the tunnel
function railDepth(x){const C=W.rail&&W.rail.cut;if(!C||x>=C.x1)return 0;return -C.depth*Math.min(1,(C.x1-x)/(C.x1-C.x0-3))}
function cuttingBuild(Rr){const C=Rr.cut,L=C.x1-C.x0,ang=Math.atan2(C.depth,L-3);
  {const g=new THREE.PlaneGeometry(L,C.y1-C.y0,24,1);g.rotateX(-Math.PI/2);const pa=g.attributes.position;for(let i=0;i<pa.count;i++){const x=pa.getX(i)+(C.x0+C.x1)/2;pa.setY(i,railDepth(x)-0.15)}g.computeVertexNormals();const m=new THREE.Mesh(g,lam('#80796e'));m.position.set((C.x0+C.x1)/2,0,(C.y0+C.y1)/2);m.receiveShadow=true;scene.add(m)}
  // retaining walls along both sides (from the trough floor up to a parapet) and the tunnel face
  for(const z of[C.y0,C.y1]){const g=new THREE.PlaneGeometry(L,1,24,1);const pa=g.attributes.position;for(let i=0;i<pa.count;i++){const x=pa.getX(i)+(C.x0+C.x1)/2;pa.setY(i,pa.getY(i)>0?1.0:railDepth(x)-0.2)}g.computeVertexNormals();const m=new THREE.Mesh(g,lam('#a8a296',{side:THREE.DoubleSide}));m.position.set((C.x0+C.x1)/2,0,z);scene.add(m);
    addMesh(new THREE.BoxGeometry(L,0.3,0.5),lam('#bdb7ab'),(C.x0+C.x1)/2,1.05,z)}
  addMesh(new THREE.BoxGeometry(1.2,C.depth+1.6,C.y1-C.y0+1),lam('#a39d92'),C.x0-0.6,(1-C.depth)/2+0.2,(C.y0+C.y1)/2);
  for(const y of Rr.tracks)addMesh(new THREE.BoxGeometry(0.2,5.2,4.4),new THREE.MeshBasicMaterial({color:'#0b0c0e'}),C.x0+0.02,-C.depth+2.6,y);
  const lb=labelSprite('Bahntunnel','rgba(20,40,90,.85)','#fff',0.6);lb.position.set(C.x0,3,(C.y0+C.y1)/2);scene.add(lb)}
// the Monopteros hill: a smooth grassy mound with a gravel path and steps up the south side
function hillBuild(H){const g=new THREE.RingGeometry(0.01,H.r,64,16);const pa=g.attributes.position;for(let i=0;i<pa.count;i++){const x=pa.getX(i),y=pa.getY(i);pa.setZ(i,W.hillAt(H.x+x,H.y-y)+0.05)}g.rotateX(-Math.PI/2);g.computeVertexNormals();
  const gt=new THREE.CanvasTexture(PAT.grass.c);gt.colorSpace=THREE.SRGBColorSpace;gt.wrapS=gt.wrapT=THREE.RepeatWrapping;gt.repeat.set(H.r*2/PAT.grass.world,H.r*2/PAT.grass.world);gt.anisotropy=maxAniso;
  const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({map:gt,color:'#e4ecd8'}));m.position.set(H.x,0,H.y);m.receiveShadow=true;scene.add(m);
  const step=lam('#d8cfb8');for(let d=H.r-1;d>6.5;d-=0.9){const z=H.y+d,h=W.hillAt(H.x,z);addMesh(new THREE.BoxGeometry(3,0.25,0.9),step,H.x,h+0.05,z,{noShadow:true})}
  for(let a=0;a<6.28;a+=0.12){const r=7.2,x=H.x+Math.cos(a)*r,z=H.y+Math.sin(a)*r;addMesh(new THREE.BoxGeometry(1.0,0.06,1.0),step,x,W.hillAt(x,z)+0.04,z,{noShadow:true,ry:-a})}}
function buildLandmarks(){
  const before=new Set(matCache.values());activitySigns();
  for(const L of W.landmarks){
    switch(L.k){
      case'frauenkirche':{const[n0,n1,n2,n3]=L.nave;bayBox(n0,n1,n2,n3,0,22,gothicMat('nave','brick'),6,22,'#7d4636');tiledGable(n0,n1,n2,n3,22,12,'#7e3d2c');
        for(const t of L.towers){const cx=(t[0]+t[2])/2,cz=(t[1]+t[3])/2;bayBox(t[0],t[1],t[2],t[3],0,48,gothicMat('tower','brick'),t[2]-t[0],48/1.5,'#7d4636');onion(cx,48,cz,4.4,'#4f8a6e')}
        const lb=labelSprite('Frauenkirche','rgba(20,22,26,.72)','#fff',2.2);lb.position.set(L.x,66,L.y);scene.add(lb);break}
      case'rathaus':{const[x0,z0,x1,z1]=L.box;texturedBox(x0,z0,x1,z1,20,'#8e877a');tiledGable(x0,z0,x1,z1,20,8,'#6a655d');const[t0,t1,t2,t3]=L.tower;bayBox(t0,t1,t2,t3,0,46,gothicMat('tower','stone'),t2-t0,46/1.6,'#6f695f');addMesh(new THREE.ConeGeometry(5,16,4),lam('#3f5c4f'),(t0+t2)/2,54,(t1+t3)/2,{ry:Math.PI/4});
        for(let x=x0+4;x<x1;x+=7){addMesh(new THREE.ConeGeometry(0.8,4,4),lam('#7a7366'),x,22,z1)}break}
      case'siegestor':{const mat=lam('#d8d1c0');for(const[a,b]of[[504,509],[512.5,515],[525,527.5],[531,536]])addMesh(new THREE.BoxGeometry(b-a,15,8),mat,(a+b)/2,7.5,300);addMesh(new THREE.BoxGeometry(34,6,9),mat,520,18,300);addMesh(new THREE.BoxGeometry(36,1,10),lam('#c4bca9'),520,15.2,300);
        addMesh(new THREE.BoxGeometry(6,4,3),lam('#556a5a'),520,23,300);for(const dx of[-2.5,-0.8,0.8,2.5])addMesh(new THREE.BoxGeometry(0.8,2.4,1.2),lam('#556a5a'),520+dx,22.2,302);break}
      case'engel':{addMesh(new THREE.BoxGeometry(8,4,8),lam('#cfc8b6'),L.x,2,L.y);addMesh(new THREE.CylinderGeometry(1.5,1.8,28,12),lam('#e0d9c7'),L.x,18,L.y);addMesh(new THREE.CylinderGeometry(2.4,1.6,1.6,12),lam('#cfc8b6'),L.x,32.6,L.y);
        const gold=lam('#d6b13c',{emissive:'#3a2a00'});addMesh(new THREE.ConeGeometry(0.9,3.2,8),gold,L.x,35,L.y);addMesh(new THREE.SphereGeometry(0.45,8,6),gold,L.x,37,L.y);addMesh(new THREE.BoxGeometry(0.2,2.2,3.4),gold,L.x-0.3,35.8,L.y,{rz:0.2});break}
      case'maximilianeum':{const[x0,z0,x1,z1]=L.box;texturedBox(x0,z0,x1,z1,20,'#c9a98a');for(let z=z0+3;z<z1-2;z+=4.4)addMesh(new THREE.BoxGeometry(1.2,14,2.2),lam('#e0cdb3'),x0-0.4,7,z);addMesh(new THREE.CylinderGeometry(6,7,10,12),lam('#c9a98a'),(x0+x1)/2,25,(z0+z1)/2);addMesh(new THREE.SphereGeometry(6,12,8,0,Math.PI*2,0,Math.PI/2),lam('#5d7f6a'),(x0+x1)/2,30,(z0+z1)/2);break}
      case'museum':{const[x0,z0,x1,z1]=L.box;texturedBox(x0,z0,x1,z1,18,'#cfc6b6');const[t0,t1,t2,t3]=L.tower;addMesh(new THREE.BoxGeometry(t2-t0,48,t3-t1),lam('#c6bdac'),(t0+t2)/2,24,(t1+t3)/2);addMesh(new THREE.ConeGeometry(7.5,9,4),lam('#5a5f63'),(t0+t2)/2,52.5,(t1+t3)/2,{ry:Math.PI/4});break}
      case'olympiaturm':{addMesh(new THREE.CylinderGeometry(2.2,4.5,118,16),lam('#d3d6da'),L.x,59,L.y);addMesh(new THREE.CylinderGeometry(10,9,9,20),lam('#c3c7cc'),L.x,112,L.y);addMesh(new THREE.CylinderGeometry(9,10,3,20),lam('#8f969d'),L.x,118,L.y);addMesh(new THREE.CylinderGeometry(0.6,0.9,32,8),lam('#d84b3c'),L.x,135,L.y);break}
      case'stadion':olympiaStadion(L);break;
      case'bmw':{const silver=lam('#bcc3cb'),band=lam('#7d858e');for(const[dx,dy]of[[-7,-7],[7,-7],[-7,7],[7,7]]){addMesh(new THREE.CylinderGeometry(6.4,6.4,66,24),silver,L.x+dx,33,L.y+dy);addMesh(new THREE.CylinderGeometry(6.6,6.6,1.2,24),band,L.x+dx,40,L.y+dy)}
        addMesh(new THREE.CylinderGeometry(15,15,4,24),band,L.x,68,L.y);addMesh(new THREE.CylinderGeometry(10,7,10,24),lam('#d7dbe0'),L.bowl[0],5,L.bowl[1]);break}
      case'arena':allianzArena(L);break;
      case'chinaturm':{const wood=lam('#8a5a3c'),roof=lam('#3f6d4b');for(let i=0;i<5;i++){const s=9-i*1.5,y=i*5;addMesh(new THREE.BoxGeometry(s*0.75,4,s*0.75),wood,L.x,y+2,L.y);const r=addMesh(new THREE.ConeGeometry(s*0.85,2.2,4),roof,L.x,y+4.6,L.y,{ry:Math.PI/4});void r}addMesh(new THREE.ConeGeometry(0.3,3,6),lam('#d6b13c'),L.x,27,L.y);break}
      case'monopteros':{const st=lam('#e9e3d3'),y0=W.hill?W.hill.h-0.4:0;if(W.hill)hillBuild(W.hill);addMesh(new THREE.CylinderGeometry(6.5,7,1.6,24),st,L.x,y0+0.8,L.y);for(let i=0;i<10;i++){const a=i/10*Math.PI*2;addMesh(new THREE.CylinderGeometry(0.35,0.35,7,8),st,L.x+Math.cos(a)*5,y0+5,L.y+Math.sin(a)*5)}addMesh(new THREE.CylinderGeometry(5.8,5.8,1,24),st,L.x,y0+9,L.y);addMesh(new THREE.SphereGeometry(5.6,16,8,0,Math.PI*2,0,Math.PI/2),lam('#d9d2c0'),L.x,y0+9.4,L.y);break}
      case'bavaria':{const br=lam('#5d6b56');addMesh(new THREE.BoxGeometry(9,8,9),lam('#cfc6b2'),L.x,4,L.y);addMesh(new THREE.CylinderGeometry(1.4,2.2,13,10),br,L.x,14.5,L.y);addMesh(new THREE.SphereGeometry(1.1,10,8),br,L.x,21.8,L.y);addMesh(new THREE.BoxGeometry(0.4,5,0.4),br,L.x+1.6,23,L.y,{rz:-0.3});addMesh(new THREE.BoxGeometry(3,2,1.5),br,L.x+2,9,L.y+2.5);
        ruhmeshalle(L.hall);break}
      case'riesenrad':riesenrad(L.x,L.y);break;
      case'tents':{const names=['Isarbräu-Festzelt','Alpenrosen-Halle','Löwenhof-Zelt'];L.tents.forEach((t,i)=>festzelt(t[0],t[1],t[2],t[3],names[i%3],i));break}
      case'uni':uniBuildings(L);break;
      case'kirche':dorfkirche(L.x,L.y);break;
      case'airport':airportBuild(L.A);break;
      case'base':baseBuild(L.B);break;
      case'campus':campusBuild(L.C);break;
      case'hbf':{const[x0,z0,x1,z1]=L.box;if(!W.rail){texturedBox(x0,z0,x1,z0+16,18,'#b9b2a5');texturedBox(x0,z0+16,x0+14,z1,18,'#b9b2a5');addMesh(new THREE.BoxGeometry(x1-x0-14,12,z1-z0-16),lam('#9aa4ab'),(x0+14+x1)/2,6,(z0+16+z1)/2);
        const hall=new THREE.CylinderGeometry(1,1,1,16,1,false,0,Math.PI);const h=addMesh(hall,new THREE.MeshLambertMaterial({color:'#8fb1c4',transparent:true,opacity:0.75}),(x0+14+x1)/2,12,(z0+16+z1)/2,{rz:Math.PI/2});h.rotation.set(0,0,Math.PI/2);h.scale.set(8,x1-x0-14,(z1-z0-16)/2)}
        else railwayBuild(W.rail,L.box);
        const lb=labelSprite('Hauptbahnhof','rgba(20,22,26,.72)','#fff',2);lb.position.set((x0+x1)/2,26,(z0+z1)/2);scene.add(lb);break}
      case'maibaum':{const tex=canvasTex(32,128,(g)=>{for(let i=-4;i<12;i++){g.fillStyle=i%2?'#ffffff':'#2a6fd1';g.beginPath();g.moveTo(0,i*16);g.lineTo(32,i*16-16);g.lineTo(32,i*16);g.lineTo(0,i*16+16);g.fill()}},true);tex.repeat.set(1,8);
        addMesh(new THREE.CylinderGeometry(0.25,0.4,28,8),new THREE.MeshLambertMaterial({map:tex}),L.x,14,L.y);for(let i=0;i<4;i++){addMesh(new THREE.BoxGeometry(5,0.2,0.2),lam('#e9e2c8'),L.x,10+i*4,L.y,{ry:i*0.8})}addMesh(new THREE.ConeGeometry(1.2,1.6,8),lam('#3e7d3e'),L.x,28.5,L.y);break}
      case'mariensaeule':{const st=lam('#d9d2c0'),mar=lam('#bfb7a6');addMesh(new THREE.BoxGeometry(5.4,1.0,5.4),mar,L.x,0.5,L.y);addMesh(new THREE.BoxGeometry(3.4,3.2,3.4),st,L.x,2.6,L.y);
        for(const[dx,dz]of[[1,1],[1,-1],[-1,1],[-1,-1]]){addMesh(new THREE.BoxGeometry(0.9,1.4,0.9),mar,L.x+dx*2.2,1.7,L.y+dz*2.2);addMesh(new THREE.SphereGeometry(0.45,8,6),lam('#3c3a36'),L.x+dx*2.2,2.7,L.y+dz*2.2)}
        addMesh(new THREE.CylinderGeometry(0.55,0.7,13,12),lam('#9a3f38'),L.x,10.7,L.y);addMesh(new THREE.BoxGeometry(1.5,0.8,1.5),st,L.x,17.6,L.y);
        const gold=lam('#e2bb45',{emissive:'#4a3500'});addMesh(new THREE.ConeGeometry(0.55,2.2,8),gold,L.x,19.1,L.y);addMesh(new THREE.SphereGeometry(0.3,8,6),gold,L.x,20.4,L.y);addMesh(new THREE.TorusGeometry(0.42,0.06,4,14),gold,L.x,20.8,L.y,{rx:Math.PI/2});
        for(let i=0;i<4;i++){const a=i*Math.PI/2+Math.PI/4;addMesh(new THREE.BoxGeometry(0.4,0.7,0.9),lam('#4e5a52'),L.x+Math.cos(a)*1.9,4.6,L.y+Math.sin(a)*1.9,{ry:-a})}
        const r=new THREE.Mesh(new THREE.RingGeometry(3.2,9.5,40),lam('#b8b2a4',{side:THREE.DoubleSide}));r.rotation.x=-Math.PI/2;r.position.set(L.x,0.13,L.y);r.receiveShadow=true;r.renderOrder=2;scene.add(r);break}
      case'brunnen':{const st=lam('#c9c2b0');const basin=new THREE.CylinderGeometry(2.8,3.0,0.9,8,1,true);const b=addMesh(basin,lam('#c9c2b0',{side:THREE.DoubleSide}),L.x,0.45,L.y);void b;addMesh(new THREE.CylinderGeometry(3.05,3.05,0.14,8),st,L.x,0.92,L.y).scale.set(1,1,1);
        const wat=new THREE.Mesh(new THREE.CylinderGeometry(2.7,2.7,0.1,8),new THREE.MeshPhongMaterial({color:'#4f8fb0',shininess:120,specular:new THREE.Color('#ffffff'),envMap:envCube,reflectivity:0.5,combine:THREE.MixOperation,transparent:true,opacity:0.88}));wat.position.set(L.x,0.72,L.y);scene.add(wat);
        addMesh(new THREE.CylinderGeometry(0.45,0.7,2.6,8),st,L.x,1.6,L.y);addMesh(new THREE.CylinderGeometry(1.1,0.5,0.4,10),st,L.x,2.9,L.y);for(let i=0;i<3;i++){const a=i/3*Math.PI*2;addMesh(new THREE.BoxGeometry(0.9,0.4,0.3),lam('#4b6b5f'),L.x+Math.cos(a)*0.8,1.3,L.y+Math.sin(a)*0.8,{ry:-a})}
        addMesh(new THREE.BoxGeometry(0.5,1.2,0.4),lam('#4b6b5f'),L.x,3.7,L.y);
        fountains.push({x:L.x,y:L.y,top:3.2,r:2.4});break}
      case'xmas':{const wood=lam('#7a4a2c'),roofM=lam('#8a2a22'),snow=lam('#f4f6f8');const bulbs=[];
        for(const s of L.stalls){const[x,y,w,d]=s;addMesh(new THREE.BoxGeometry(w,2.4,d),wood,x,1.2,y);gable(x-w/2-0.3,y-d/2-0.4,x+w/2+0.3,y+d/2+0.4,2.4,1.4,pickXmas(x));
          addMesh(new THREE.BoxGeometry(w-0.4,0.12,0.5),lam('#5a3420'),x,1.1,y+(y>640?-d/2-0.2:d/2+0.2));addMesh(new THREE.BoxGeometry(w-0.6,0.8,0.05),lam('#ffe1a3',{emissive:'#7a5a20'}),x,1.6,y+(y>640?-d/2-0.01:d/2+0.01));
          for(let i=0;i<7;i++)bulbs.push([x-w/2+0.2+i*(w-0.4)/6,2.45,y+(y>640?-d/2-0.42:d/2+0.42)]);
          const sign=labelSprite(['Glühwein','Lebkuchen','Bratwurst','Krippen','Maroni','Christbaumkugeln','Gebrannte Mandeln','Holzspielzeug','Kerzen','Stollen','Punsch','Strohsterne'][Math.floor(x*7+y)%12],'rgba(60,20,14,.85)','#ffe1a3',0.8);sign.position.set(x,3.9,y);scene.add(sign)}
        const T0=L.tree;addMesh(new THREE.CylinderGeometry(0.4,0.6,3,8),lam('#5a3a24'),T0.x,1.5,T0.y);const fir=lam('#1f4d2e');
        for(let i=0;i<5;i++){const r=4.2-i*0.75,y=3+i*2.6;addMesh(new THREE.ConeGeometry(r,3.6,10),fir,T0.x,y+1.6,T0.y);for(let k=0;k<12;k++){const a=k/12*Math.PI*2+i;bulbs.push([T0.x+Math.cos(a)*r*0.82,y+0.4,T0.y+Math.sin(a)*r*0.82])}}
        addMesh(new THREE.OctahedronGeometry(0.7),lam('#ffd75a',{emissive:'#a07a00'}),T0.x,17.8,T0.y);
        const bg=new THREE.SphereGeometry(0.11,6,4);const bm=new THREE.InstancedMesh(bg,new THREE.MeshBasicMaterial({color:'#ffd27a'}),bulbs.length);bulbs.forEach((b,i)=>{bm.setMatrixAt(i,M4().makeTranslation(b[0],b[1],b[2]))});bm.frustumCulled=false;scene.add(bm);xmasBulbs=bm;
        const glowG=new THREE.PlaneGeometry(1.1,1.1);xmasGlow=new THREE.InstancedMesh(glowG,new THREE.MeshBasicMaterial({map:canvasTex(32,32,(g)=>{const gr=g.createRadialGradient(16,16,0,16,16,16);gr.addColorStop(0,'rgba(255,214,140,1)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,32,32)}),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0}),bulbs.length);
        xmasGlow.userData.pts=bulbs;xmasGlow.frustumCulled=false;xmasGlow.renderOrder=7;scene.add(xmasGlow);void snow;break}
      default:regionLandmark(L);break;
      case'stalls':{for(const s of L.stalls){const[x,y,w,d]=s;addMesh(new THREE.BoxGeometry(w,2.6,d),lam('#e3d6bd'),x+w/2,1.3,y+d/2);gable(x-0.3,y-0.3,x+w+0.3,y+d+0.3,2.6,1.6,pickCol(x))}break}
    }
  }
  for(const m of matCache.values())if(!before.has(m)&&m.emissive)landmarkMats.add(m);
  // zone pads: tinted area with a bold border and corner marks (mapped once onto the lot, no tiling)
  for(const z of W.zones){if(z.kind==='home')continue;const col=ZCOL[z.kind]||'#ffc61a';
    lotPad(z.lot,col);
    const name={werkstatt:'WERKSTATT',lack:'LACKIEREREI',hehler:'HEHLER',safe:'VERSTECK',klinik:'KLINIK · NOTARZT',feuerwache:'FEUERWACHE',depot:'MVG-BUSDEPOT',brauerei:'BRAUEREI'}[z.kind]||z.kind.toUpperCase();const sp=iconLabel(z.kind,name,col,2.3);sp.position.set(z.x,6.5,z.y);scene.add(sp)}
}
const ZCOL={werkstatt:'#3b82ff',lack:'#e0457b',hehler:'#ff7a1a',safe:'#3ddc84',klinik:'#f2f2f2',feuerwache:'#e8402e',depot:'#2a6fd1',brauerei:'#e0a526'};
function pickXmas(x){return['#8a2a22','#2f5a3a','#7a2a3e','#6b3a22'][Math.floor(x/7)%4]}
let xmasBulbs=null,xmasGlow=null;const fountains=[];
function pickCol(x){return['#c94a3a','#2f6db5','#3a8a52','#d9a42a'][Math.floor(x)%4]}



/* ---------- homes: signs at the door, marked garages for the ones you own ---------- */
const propVis=[];
function fmt$(v){return'$'+v.toLocaleString('de-DE')}
R3.refreshProps=function(){
  for(const o of propVis){scene.remove(o);if(o.material){if(o.material.map)o.material.map.dispose();o.material.dispose()}}propVis.length=0;
  const G=S.G;
  for(const p of W.properties){const own=G.owned&&G.owned.has(p.id);
    const sp=own?iconLabel('home',G.home===p.id?'ZUHAUSE':p.name.toUpperCase(),'#ffc61a',2.2):iconLabel('sale','ZU VERKAUFEN · '+fmt$(p.price),'#f1ede2',2.0);sp.position.set(p.x,(p.b?p.b.h+(p.b.pitched?6:2.5):5.6),p.y);scene.add(sp);propVis.push(sp);
    if(own&&p.hangar){const gs=iconLabel('garage','DEIN HANGAR','#ffc61a',2.0);gs.position.set(p.gx,9,p.gy);scene.add(gs);propVis.push(gs)}
    if(own&&p.lot){propVis.push(lotPad(p.lot,'#ffc61a'));const gs=iconLabel('garage','GARAGE','#ffc61a',2.0);gs.position.set(p.gx,6.2,p.gy);scene.add(gs);propVis.push(gs)}
    // a little door glow so homes are easy to find
    const ring=new THREE.Mesh(new THREE.RingGeometry(0.9,1.2,28),new THREE.MeshBasicMaterial({color:own?'#ffc61a':'#c8ccd2',transparent:true,opacity:0.8,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.set(p.x,0.13,p.y);ring.renderOrder=4;scene.add(ring);propVis.push(ring)}
};
R3.dropPed=function(id){const o=pedObjs.get(id);if(o){scene.remove(o.g);if(o.pool)scene.remove(o.pool);pedObjs.delete(id)}};

/* ---------- props (instanced) ---------- */
const propInst={};let lampHeadMat=null,poolMat=null;
function swayMat(base){
  const m=base;m.onBeforeCompile=sh=>{sh.uniforms.uTime=U.time;sh.uniforms.uSway=U.sway;sh.vertexShader='uniform float uTime;uniform float uSway;\n'+sh.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph=instanceMatrix[3].x*0.21+instanceMatrix[3].z*0.17;float k=max(position.y+1.6,0.0)*uSway;transformed.x+=sin(uTime*1.6+ph)*0.05*k;transformed.z+=cos(uTime*1.3+ph*1.3)*0.04*k;\n#endif')};
  m.customProgramCacheKey=()=>'sway';return m;
}
function buildProps(){
  const SEC=200,groups=new Map();
  const trees=W.props.filter(p=>p.k==='tree');
  const trunkG=new THREE.CylinderGeometry(0.16,0.26,3.2,6);trunkG.translate(0,1.6,0);
  // leafy crown: three overlapping blobs
  const canG=mergeGeos([{g:new THREE.IcosahedronGeometry(1.75,0),color:'#ffffff',m:tm(0,0.1,0)},{g:new THREE.IcosahedronGeometry(1.25,0),color:'#e8e8e8',m:tm(0.95,-0.35,0.35)},{g:new THREE.IcosahedronGeometry(1.2,0),color:'#f2f2f2',m:tm(-0.75,-0.25,-0.6)},{g:new THREE.IcosahedronGeometry(1.0,0),color:'#dcdcdc',m:tm(0.1,0.95,-0.2)}]);
  const conG=mergeGeos([{g:new THREE.ConeGeometry(1.7,3.0,7),color:'#ffffff',m:tm(0,-0.6,0)},{g:new THREE.ConeGeometry(1.25,2.6,7),color:'#eeeeee',m:tm(0,0.9,0)},{g:new THREE.ConeGeometry(0.75,1.8,7),color:'#e2e2e2',m:tm(0,2.2,0)}]);
  canG.computeVertexNormals();conG.computeVertexNormals();
  {const blobs=[[0,0.1,0,1.75],[0.95,-0.35,0.35,1.25],[-0.75,-0.25,-0.6,1.2],[0.1,0.95,-0.2,1.0]];const P=canG.attributes.position,N=canG.attributes.normal,Cc=canG.attributes.color;const rr=rnd(404);
    for(let i=0;i<P.count;i++){const x=P.getX(i),y=P.getY(i),z=P.getZ(i);let bi=0,bd=1e9;for(let k=0;k<blobs.length;k++){const b=blobs[k];const d=Math.abs(Math.hypot(x-b[0],y-b[1],z-b[2])-b[3]);if(d<bd){bd=d;bi=k}}
      const b=blobs[bi];let nx=x-b[0],ny=y-b[1],nz=z-b[2];const l=Math.hypot(nx,ny,nz)||1;const fx=N.getX(i),fy=N.getY(i),fz=N.getZ(i);N.setXYZ(i,nx/l*0.7+fx*0.3,ny/l*0.7+fy*0.3,nz/l*0.7+fz*0.3);
      const ao=0.55+0.45*clamp((y+1.4)/3.2,0,1),j=0.9+rr()*0.2;Cc.setXYZ(i,Cc.getX(i)*ao*j,Cc.getY(i)*ao*j,Cc.getZ(i)*ao*j)}
    N.needsUpdate=true;Cc.needsUpdate=true}
  {const P=conG.attributes.position,Cc=conG.attributes.color;const rr=rnd(405);for(let i=0;i<P.count;i++){const y=P.getY(i);const ao=0.6+0.4*clamp((y+2.1)/5,0,1),j=0.9+rr()*0.2;Cc.setXYZ(i,Cc.getX(i)*ao*j,Cc.getY(i)*ao*j,Cc.getZ(i)*ao*j)}Cc.needsUpdate=true}
  const trunkM=lam('#6b4f36'),canM=swayMat(new THREE.MeshLambertMaterial({vertexColors:true})),conM=swayMat(new THREE.MeshLambertMaterial({vertexColors:true}));
  const use=Q.trees;
  for(const t of trees){if(use<1&&t.hue>use)continue;const k=Math.floor(t.x/SEC)*100+Math.floor(t.y/SEC);let a=groups.get(k);if(!a)groups.set(k,a=[]);a.push(t)}
  const m=M4(),col=new THREE.Color(),q=new THREE.Quaternion(),e=new THREE.Euler();
  R3.treeSecs=[];
  for(const[k,list]of groups){
    const conif=list.filter(t=>t.conif!==undefined?t.conif:(W.at(t.x,t.y)===W.TY.PARK&&((t.hue*1000)%1)<0.28)||(t.forest&&((t.hue*1000)%1)<0.7)),cset=new Set(conif),leafy=list.filter(t=>!cset.has(t));
    const tr=new THREE.InstancedMesh(trunkG,trunkM,list.length),cn=new THREE.InstancedMesh(canG,canM,Math.max(1,leafy.length)),cf=new THREE.InstancedMesh(conG,conM,Math.max(1,conif.length));
    list.forEach((t,i)=>{const s=t.s;m.compose(new THREE.Vector3(t.x,(t.z||0)-0.15,t.y),q.setFromEuler(e.set(0,t.hue*6,0)),new THREE.Vector3(s,s,s));tr.setMatrixAt(i,m)});
    leafy.forEach((t,i)=>{const s=t.s;m.compose(new THREE.Vector3(t.x,3.9*s+(t.z||0),t.y),q.setFromEuler(e.set(t.hue*0.4,t.hue*9,0)),new THREE.Vector3(s*1.05,s*0.95,s*1.05));cn.setMatrixAt(i,m);
      col.setHSL(0.22+t.hue*0.1,0.38+t.hue*0.18,0.25+t.hue*0.1,THREE.SRGBColorSpace);cn.setColorAt(i,col)});
    conif.forEach((t,i)=>{const s=t.s;m.compose(new THREE.Vector3(t.x,3.4*s+(t.z||0)-0.15,t.y),q.setFromEuler(e.set(0,t.hue*9,0)),new THREE.Vector3(s,s*1.15,s));cf.setMatrixAt(i,m);col.setHSL(0.36+t.hue*0.04,0.35,0.2+t.hue*0.06,THREE.SRGBColorSpace);cf.setColorAt(i,col)});
    if(!leafy.length)cn.count=0;if(!conif.length)cf.count=0;
    tr.castShadow=cn.castShadow=cf.castShadow=true;cn.receiveShadow=cf.receiveShadow=true;tr.frustumCulled=cn.frustumCulled=cf.frustumCulled=false;scene.add(tr,cn,cf);
    R3.treeSecs.push({x:(Math.floor(k/100)+0.5)*SEC,y:(k%100+0.5)*SEC,meshes:[tr,cn,cf]});
  }
  // street furniture
  const lampG=mergeGeos([{g:new THREE.CylinderGeometry(0.07,0.11,6,6),color:'#3d4249',m:tm(0,3,0)},{g:new THREE.CylinderGeometry(0.16,0.2,0.5,6),color:'#30343a',m:tm(0,0.25,0)},{g:new THREE.BoxGeometry(1.6,0.09,0.09),color:'#3d4249',m:tm(0.8,6,0)},{g:new THREE.BoxGeometry(0.62,0.12,0.36),color:'#3d4249',m:tm(1.55,6.0,0)}]);
  const hydG=mergeGeos([{g:new THREE.CylinderGeometry(0.16,0.2,0.75,8),color:'#c4282d',m:tm(0,0.38,0)},{g:new THREE.SphereGeometry(0.17,8,6),color:'#c4282d',m:tm(0,0.78,0)},{g:new THREE.CylinderGeometry(0.05,0.05,0.5,6),color:'#a8a8a8',m:tm(0,0.5,0,0,1,1,1,Math.PI/2)}]);
  const binG=mergeGeos([{g:new THREE.CylinderGeometry(0.28,0.25,0.95,10),color:'#4c6555',m:tm(0,0.48,0)},{g:new THREE.CylinderGeometry(0.3,0.3,0.06,10),color:'#2f3d34',m:tm(0,0.98,0)}]);
  const vmat=new THREE.MeshLambertMaterial({vertexColors:true});
  const wood='#8a5a33',metal='#3a3d42';
  const benchG=mergeGeos([{g:new THREE.BoxGeometry(1.8,0.07,0.5),color:wood,m:tm(0,0.46,0)},{g:new THREE.BoxGeometry(1.8,0.4,0.06),color:wood,m:tm(0,0.78,-0.23)},{g:new THREE.BoxGeometry(0.08,0.46,0.5),color:metal,m:tm(-0.75,0.23,0)},{g:new THREE.BoxGeometry(0.08,0.46,0.5),color:metal,m:tm(0.75,0.23,0)}]);
  const planterG=mergeGeos([{g:new THREE.BoxGeometry(1.2,0.6,1.2),color:'#a7a49c',m:tm(0,0.3,0)},{g:new THREE.IcosahedronGeometry(0.55,0),color:'#4f7d3a',m:tm(0,0.75,0,0,1,0.55,1)},{g:new THREE.IcosahedronGeometry(0.2,0),color:'#d84b6b',m:tm(0.25,0.95,0.15)},{g:new THREE.IcosahedronGeometry(0.18,0),color:'#f2c94c',m:tm(-0.2,0.92,-0.2)}]);
  const bollardG=mergeGeos([{g:new THREE.CylinderGeometry(0.11,0.13,0.9,8),color:'#4a4d52',m:tm(0,0.45,0)},{g:new THREE.CylinderGeometry(0.115,0.115,0.08,8),color:'#e9e9e2',m:tm(0,0.72,0)}]);
  const bikeParts=[{g:new THREE.BoxGeometry(2.0,0.06,0.06),color:metal,m:tm(0,0.55,0)}];
  for(const x of[-0.65,0,0.65]){const col=['#c0392b','#2c6e9e','#2f7a3e'][Math.round(x/0.65)+1];for(const z of[-0.5,0.5]){const tg=new THREE.TorusGeometry(0.32,0.03,4,14);bikeParts.push({g:tg,color:'#202124',m:tm(x,0.34,z,Math.PI/2)})}bikeParts.push({g:new THREE.BoxGeometry(0.05,0.05,0.95),color:col,m:tm(x,0.55,0)},{g:new THREE.BoxGeometry(0.05,0.35,0.05),color:col,m:tm(x,0.55,0.2)},{g:new THREE.BoxGeometry(0.4,0.04,0.04),color:metal,m:tm(x,0.85,-0.4,Math.PI/2)})}
  const bikesG=mergeGeos(bikeParts);
  const tableG=mergeGeos([{g:new THREE.CylinderGeometry(0.45,0.45,0.05,12),color:'#e9e6df',m:tm(0,0.75,0)},{g:new THREE.CylinderGeometry(0.05,0.05,2.4,6),color:metal,m:tm(0,1.2,0)},{g:new THREE.BoxGeometry(0.42,0.45,0.42),color:'#6b4a2e',m:tm(0.75,0.23,0)},{g:new THREE.BoxGeometry(0.42,0.45,0.42),color:'#6b4a2e',m:tm(-0.75,0.23,0)},{g:new THREE.BoxGeometry(0.42,0.45,0.42),color:'#6b4a2e',m:tm(0,0.23,0.75)}]);
  const canopyG=new THREE.ConeGeometry(1.5,0.5,8);canopyG.translate(0,2.35,0);
  const btG=mergeGeos([{g:new THREE.BoxGeometry(2.2,0.06,0.7),color:'#a88352',m:tm(0,0.76,0)},{g:new THREE.BoxGeometry(2.2,0.05,0.3),color:'#a88352',m:tm(0,0.45,0.62)},{g:new THREE.BoxGeometry(2.2,0.05,0.3),color:'#a88352',m:tm(0,0.45,-0.62)},...[-0.9,0.9].map(x=>({g:new THREE.BoxGeometry(0.06,0.74,1.6),color:'#5f6368',m:tm(x,0.37,0)}))]);
  const KINDS={biertisch:[btG],lamp:[lampG],hydrant:[hydG],bin:[binG],bench:[benchG],planter:[planterG],bollard:[bollardG],bikes:[bikesG],parasol:[tableG,canopyG]};
  for(const kind in KINDS){
    const list=W.props.filter(p=>p.k===kind);if(!list.length)continue;propInst[kind]=[];
    KINDS[kind].forEach((geo,gi)=>{const canopy=kind==='parasol'&&gi===1;const im=new THREE.InstancedMesh(geo,canopy?new THREE.MeshLambertMaterial({color:'#ffffff'}):vmat,list.length);
      list.forEach((p,i)=>{p.ii=i;setPropMatrix(im,p,false);if(canopy)im.setColorAt(i,new THREE.Color(['#b8352c','#f1ede2','#2f6b4f','#1f4f8a','#c58b2b'][i%5]))});
      im.castShadow=kind!=='bollard';im.receiveShadow=true;im.frustumCulled=false;scene.add(im);propInst[kind].push(im)});
  }
  regionProps();
  // lamp glass and the pools of light they throw at night
  const lamps=W.props.filter(p=>p.k==='lamp');
  lampHeadMat=new THREE.MeshBasicMaterial({color:'#8d8b80'});
  const head=new THREE.InstancedMesh(new THREE.BoxGeometry(0.5,0.05,0.28),lampHeadMat,lamps.length);head.frustumCulled=false;scene.add(head);propInst.lampHead=head;
  const poolTex=canvasTex(64,64,(g)=>{const gr=g.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(255,214,150,1)');gr.addColorStop(0.45,'rgba(255,196,120,.45)');gr.addColorStop(1,'rgba(255,180,100,0)');g.fillStyle=gr;g.fillRect(0,0,64,64)});
  poolMat=new THREE.MeshBasicMaterial({map:poolTex,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-8});
  const pg=new THREE.PlaneGeometry(11,11);pg.rotateX(-Math.PI/2);
  const pools=new THREE.InstancedMesh(pg,poolMat,lamps.length);pools.frustumCulled=false;pools.renderOrder=4;scene.add(pools);propInst.pool=pools;
  lamps.forEach((p,i)=>{p.hi=i;setLampExtras(p,false)});
}
function setLampExtras(p,broken){
  const m=M4();const yaw=Math.atan2(p.ny,p.nx);const hx=p.x+Math.cos(yaw)*1.55,hz=p.y+Math.sin(yaw)*1.55;
  if(broken)m.makeScale(0,0,0);else m.compose(new THREE.Vector3(hx,5.93,hz),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-yaw,0)),new THREE.Vector3(1,1,1));
  propInst.lampHead.setMatrixAt(p.hi,m);propInst.lampHead.instanceMatrix.needsUpdate=true;
  if(broken)m.makeScale(0,0,0);else m.makeTranslation(hx,0.14,hz);propInst.pool.setMatrixAt(p.hi,m);propInst.pool.instanceMatrix.needsUpdate=true;
}
function setPropMatrix(im,p,broken){
  const m=M4();const yaw=p.k==='lamp'?Math.atan2(p.ny,p.nx):(p.a||0);
  if(!broken)m.compose(new THREE.Vector3(p.x,0,p.y),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-yaw,0)),new THREE.Vector3(1,1,1));
  else{const f=p.fall||0;m.compose(new THREE.Vector3(p.x,0.15,p.y),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-f,Math.PI/2*-0.98,'YXZ')),new THREE.Vector3(1,1,1));if(p.k!=='lamp')m.compose(new THREE.Vector3(p.x,0.1,p.y),new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI/2,-f,0,'YXZ')),new THREE.Vector3(1,1,1))}
  im.setMatrixAt(p.ii,m);im.instanceMatrix.needsUpdate=true;
}
R3.onProp=p=>{const ims=propInst[p.k];if(ims)for(const im of ims)setPropMatrix(im,p,true);if(p.k==='lamp'&&p.hi!==undefined)setLampExtras(p,true)};
R3.resetProps=()=>{for(const p of W.props){const ims=propInst[p.k];if(ims&&p.ii!==undefined)for(const im of ims)setPropMatrix(im,p,false);if(p.k==='lamp'&&p.hi!==undefined)setLampExtras(p,false)}};

/* ---------- traffic lights ---------- */
let lightHeads=null;const lightList=[];
function buildLights(){
  for(const n of W.nodes){if(!n.light)continue;for(const ei of n.edges){const e=W.edges[ei];const d=e.a===n.id?e.F:e.B;const s=n.r+1.2;if(s>e.len/2)continue;const p=W.pointAt(d.pts,d.cum,s);
    const ox=-p.ty,oy=p.tx;const off=-(e.w/2+0.9);lightList.push({x:p.x+ox*off,y:p.y+oy*off,n,ang:e.a===n.id?e.dirA:e.dirB,face:Math.atan2(p.ty,p.tx)})}}
  const poleG=mergeGeos([{g:new THREE.CylinderGeometry(0.08,0.1,3.4,6),color:'#30343a',m:tm(0,1.7,0)},{g:new THREE.BoxGeometry(0.3,1,0.36),color:'#22252a',m:tm(0,3.6,0)},{g:new THREE.BoxGeometry(0.06,1.1,0.5),color:'#f2f2f2',m:tm(-0.17,3.6,0)}]);
  const poles=new THREE.InstancedMesh(poleG,new THREE.MeshLambertMaterial({vertexColors:true}),lightList.length);
  lightHeads=new THREE.InstancedMesh(new THREE.BoxGeometry(0.12,0.28,0.26),new THREE.MeshBasicMaterial({color:'#ffffff'}),lightList.length);
  const m=M4();lightList.forEach((l,i)=>{m.compose(new THREE.Vector3(l.x,0,l.y),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-l.face,0)),new THREE.Vector3(1,1,1));poles.setMatrixAt(i,m);
    m.compose(new THREE.Vector3(l.x+Math.cos(l.face)*0.17,3.6,l.y+Math.sin(l.face)*0.17),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-l.face,0)),new THREE.Vector3(1,1,1));lightHeads.setMatrixAt(i,m);lightHeads.setColorAt(i,new THREE.Color('#22d36b'))});
  poles.frustumCulled=lightHeads.frustumCulled=false;poles.castShadow=true;scene.add(poles,lightHeads);
}
const LCOL={g:new THREE.Color('#2bff7a'),y:new THREE.Color('#ffc21a'),r:new THREE.Color('#ff2a1a')};
let lightT=0;
function updateLights(dt){lightT-=dt;if(lightT>0||!lightHeads)return;lightT=0.25;lightList.forEach((l,i)=>lightHeads.setColorAt(i,LCOL[S.lightState(l.n,l.ang)]));lightHeads.instanceColor.needsUpdate=true}

/* ---------- phones & pickups & markers ---------- */
const phoneMeshes=[],pickupMeshes=[],pkgMeshes=[],pigeons=[];let heliG,heliRotor,heliTail,heliBlink,heliCone,heliPool,pigeonMesh,fountainParts;let beacon,beaconRing,beacon2,arrow3d,playerRing,wpBeacon,playerMark;
function buildMarkers(){
  const boothG=mergeGeos([{g:new THREE.BoxGeometry(0.9,2.3,0.9),color:'#5d6168',m:tm(0,1.15,0)},{g:new THREE.BoxGeometry(0.95,0.35,0.95),color:'#2fb56c',m:tm(0,2.35,0)},{g:new THREE.BoxGeometry(0.6,0.8,0.05),color:'#cfe9da',m:tm(0,1.4,0.47)}]);
  const vm=new THREE.MeshLambertMaterial({vertexColors:true});
  const bm=new THREE.MeshBasicMaterial({color:'#3ddc84',transparent:true,opacity:0.35,depthWrite:false,side:THREE.DoubleSide});
  for(const ph of W.phones){const g=new THREE.Group();const b=new THREE.Mesh(boothG,vm);b.castShadow=true;g.add(b);const beam=new THREE.Mesh(new THREE.CylinderGeometry(1.4,1.4,9,16,1,true),bm);beam.position.y=4.5;g.add(beam);g.position.set(ph.x,0,ph.y);g.userData.beam=beam;scene.add(g);phoneMeshes.push({ph,g})}
  const icon=(bg,fn)=>canvasTex(64,64,(g)=>{g.fillStyle=bg;g.fillRect(0,0,64,64);fn(g)});
  const icons={health:icon('#f1f3f4',g=>{g.fillStyle='#d62e2e';g.fillRect(26,10,12,44);g.fillRect(10,26,44,12)}),armor:icon('#2f5db0',g=>{g.fillStyle='#dfe7f5';g.beginPath();g.moveTo(32,8);g.lineTo(54,18);g.lineTo(50,44);g.lineTo(32,56);g.lineTo(14,44);g.lineTo(10,18);g.fill()}),
    pistol:icon('#c9a227',g=>{g.fillStyle='#3a2c00';g.fillRect(12,22,40,10);g.fillRect(16,30,10,20)}),smg:icon('#3b3f47',g=>{g.fillStyle='#ffc61a';g.fillRect(8,24,48,10);g.fillRect(20,32,8,18);g.fillRect(36,32,6,12)}),
    shotgun:icon('#7a4a2a',g=>{g.fillStyle='#f0d9b5';g.fillRect(6,26,52,8);g.fillRect(40,32,14,12)}),grenade:icon('#3e5a33',g=>{g.fillStyle='#cfe0b8';g.beginPath();g.arc(32,36,14,0,7);g.fill();g.fillRect(28,14,8,10)})};
  for(const p of W.pickups){const m=new THREE.Mesh(new THREE.BoxGeometry(0.8,0.8,0.8),new THREE.MeshLambertMaterial({map:icons[p.k],emissive:'#333'}));m.castShadow=true;m.position.set(p.x,0.9,p.y);scene.add(m);pickupMeshes.push({p,m})}
  const ym=new THREE.MeshBasicMaterial({color:'#ffc61a',transparent:true,opacity:0.3,depthWrite:false,side:THREE.DoubleSide});
  beacon=new THREE.Mesh(new THREE.CylinderGeometry(3,3,40,24,1,true),ym);beacon.position.y=20;beacon.visible=false;scene.add(beacon);
  beacon2=new THREE.Mesh(new THREE.CylinderGeometry(2,2,24,20,1,true),new THREE.MeshBasicMaterial({color:'#ffc61a',transparent:true,opacity:0.14,depthWrite:false,side:THREE.DoubleSide}));beacon2.position.y=12;beacon2.visible=false;scene.add(beacon2);
  beaconRing=new THREE.Mesh(new THREE.RingGeometry(2.6,3.2,32),new THREE.MeshBasicMaterial({color:'#ffc61a',transparent:true,opacity:0.9,side:THREE.DoubleSide}));beaconRing.rotation.x=-Math.PI/2;beaconRing.position.y=0.15;beaconRing.visible=false;scene.add(beaconRing);
  const ag=new THREE.ConeGeometry(0.7,2.2,4);ag.rotateZ(-Math.PI/2);arrow3d=new THREE.Mesh(ag,new THREE.MeshLambertMaterial({color:'#ffc61a',emissive:'#5a4300'}));arrow3d.visible=false;scene.add(arrow3d);
  // marker that shows through buildings when the player is hidden behind them
  playerMark=new THREE.Sprite(new THREE.SpriteMaterial({map:canvasTex(64,64,(g)=>{g.fillStyle='#ffc61a';g.strokeStyle='rgba(0,0,0,.85)';g.lineWidth=5;g.beginPath();g.moveTo(10,14);g.lineTo(54,14);g.lineTo(32,52);g.closePath();g.fill();g.stroke()}),depthTest:false,transparent:true}));
  playerMark.scale.set(1.6,1.6,1);playerMark.renderOrder=30;playerMark.visible=false;scene.add(playerMark);
  wpBeacon=new THREE.Mesh(new THREE.CylinderGeometry(2.2,2.2,30,20,1,true),new THREE.MeshBasicMaterial({color:'#c48bff',transparent:true,opacity:0.22,depthWrite:false,side:THREE.DoubleSide}));wpBeacon.visible=false;scene.add(wpBeacon);
  // stunt ramps
  const rampMat=new THREE.MeshLambertMaterial({map:canvasTex(64,64,(g)=>{g.fillStyle='#d8a21c';g.fillRect(0,0,64,64);g.fillStyle='#1d1d1f';for(let i=-2;i<6;i++){g.beginPath();g.moveTo(i*16,0);g.lineTo(i*16+8,0);g.lineTo(i*16+40,64);g.lineTo(i*16+32,64);g.fill()}},true)});
  for(const r of W.ramps){const sh=new THREE.Shape();sh.moveTo(-r.len/2,0);sh.lineTo(r.len/2,r.h);sh.lineTo(r.len/2,0);sh.closePath();const g=new THREE.ExtrudeGeometry(sh,{depth:r.wid,bevelEnabled:false});g.translate(0,0,-r.wid/2);
    const m=new THREE.Mesh(g,[lam('#4a4d52'),rampMat]);m.position.set(r.x,0.02,r.y);m.rotation.y=-r.a;m.castShadow=m.receiveShadow=true;scene.add(m)}
  // hidden packages: white paper bags with a blue-white band
  const bagG=mergeGeos([{g:new THREE.BoxGeometry(0.5,0.62,0.34),color:'#f1ece0',m:tm(0,0.31,0)},{g:new THREE.BoxGeometry(0.52,0.14,0.36),color:'#2a6fd1',m:tm(0,0.46,0)},{g:new THREE.BoxGeometry(0.3,0.05,0.05),color:'#c9b48a',m:tm(0,0.66,0)}]);
  const bagM=new THREE.MeshLambertMaterial({vertexColors:true,emissive:'#202020'});
  for(const p of W.packages){const m=new THREE.Mesh(bagG,bagM);m.position.set(p.x,0,p.y);m.castShadow=true;scene.add(m);pkgMeshes.push({p,m})}
  const sp=new THREE.MeshBasicMaterial({color:'#bfe3ff',transparent:true,opacity:0.18,depthWrite:false,side:THREE.DoubleSide});
  for(const pm of pkgMeshes){const b=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,5,10,1,true),sp);b.position.set(pm.p.x,2.5,pm.p.y);scene.add(b);pm.beam=b}
  // police helicopter
  {const H=makeHeliModel({body:'#1f3c88',belly:'#eef1f4'});heliG=H.g;heliRotor=H.rotor;heliTail=H.tail;heliBlink=H.blink}
  heliG.traverse(o=>{if(o.isMesh)o.castShadow=true});heliG.visible=false;scene.add(heliG);
  const coneTex=canvasTex(32,128,(g)=>{const gr=g.createLinearGradient(0,0,0,128);gr.addColorStop(0,'rgba(255,255,240,.0)');gr.addColorStop(1,'rgba(255,255,235,.55)');g.fillStyle=gr;g.fillRect(0,0,32,128)});
  heliCone=new THREE.Mesh(new THREE.CylinderGeometry(0.5,7,1,24,1,true),new THREE.MeshBasicMaterial({map:coneTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,opacity:0.5}));heliCone.renderOrder=7;scene.add(heliCone);heliCone.visible=false;
  heliPool=new THREE.Mesh(new THREE.CircleGeometry(7,32),new THREE.MeshBasicMaterial({map:canvasTex(64,64,(g)=>{const gr=g.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(255,255,235,.9)');gr.addColorStop(0.7,'rgba(255,255,235,.5)');gr.addColorStop(1,'rgba(255,255,235,0)');g.fillStyle=gr;g.fillRect(0,0,64,64)}),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));heliPool.rotation.x=-Math.PI/2;heliPool.renderOrder=4;scene.add(heliPool);heliPool.visible=false;
  // pigeons: small instanced flock per spot
  const pg=mergeGeos([{g:new THREE.SphereGeometry(0.13,6,4),color:'#8a8f98',m:tm(0,0.14,0,0,1.4,1,1)},{g:new THREE.SphereGeometry(0.08,6,4),color:'#5c6570',m:tm(0.17,0.24,0)},{g:new THREE.BoxGeometry(0.14,0.03,0.4),color:'#7b808a',m:tm(-0.02,0.2,0)}]);
  const PN=W.pigeons.length*9;pigeonMesh=new THREE.InstancedMesh(pg,new THREE.MeshLambertMaterial({vertexColors:true}),PN);pigeonMesh.frustumCulled=false;scene.add(pigeonMesh);
  const pr2=rnd(77);for(const[x,y]of W.pigeons)for(let i=0;i<9;i++){const a=pr2()*6.28,d=0.4+pr2()*2.6;pigeons.push({hx:x+Math.cos(a)*d,hy:y+Math.sin(a)*d,x:x+Math.cos(a)*d,y:y+Math.sin(a)*d,z:0,a:pr2()*6.28,fly:0,vx:0,vy:0,ph:pr2()*10})}
  // spray for the fountain
  fountainParts=[];
  playerRing=new THREE.Mesh(new THREE.RingGeometry(0.55,0.7,24),new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:0.6}));playerRing.rotation.x=-Math.PI/2;playerRing.position.y=0.12;scene.add(playerRing);
}

/* ---------- cars ---------- */
const carGeoCache=new Map();
let paintMat,glassMat,darkMat,lightMat,carMats;
const tailOff=new THREE.MeshLambertMaterial({color:'#6e1416'}),tailOn=new THREE.MeshBasicMaterial({color:'#ff2a1f'}),revOn=new THREE.MeshBasicMaterial({color:'#ffffff'});
const blueOn=new THREE.MeshBasicMaterial({color:'#5aa2ff'}),blueOff=new THREE.MeshLambertMaterial({color:'#1d3a78'}),redOn=new THREE.MeshBasicMaterial({color:'#ff3b30'});
let beamMat,glareMat,tailGlowMat,sirenGlowB,sirenGlowR,beamGeo,glareGeo,tailGlowGeo,sirenGeo;
function buildCarMaterials(){
  paintMat=new THREE.MeshPhongMaterial({vertexColors:true,shininess:90,specular:new THREE.Color('#5a5a5a'),envMap:envCube,reflectivity:0.2,combine:THREE.MixOperation});
  glassMat=new THREE.MeshPhongMaterial({vertexColors:true,shininess:120,specular:new THREE.Color('#9aa4ad'),envMap:envCube,reflectivity:0.42,combine:THREE.MixOperation});
  darkMat=new THREE.MeshLambertMaterial({vertexColors:true});
  lightMat=new THREE.MeshPhongMaterial({vertexColors:true,shininess:60,emissive:new THREE.Color('#222222')});
  carMats=[paintMat,glassMat,darkMat,lightMat];
  const beamTex=canvasTex(64,128,(g)=>{const gr=g.createLinearGradient(0,128,0,0);gr.addColorStop(0,'rgba(255,240,200,.95)');gr.addColorStop(0.4,'rgba(255,236,190,.4)');gr.addColorStop(1,'rgba(255,230,180,0)');g.fillStyle=gr;g.beginPath();g.moveTo(26,128);g.lineTo(38,128);g.lineTo(64,0);g.lineTo(0,0);g.closePath();g.fill();
    const s=g.createLinearGradient(0,0,64,0);s.addColorStop(0,'rgba(0,0,0,1)');s.addColorStop(0.3,'rgba(0,0,0,0)');s.addColorStop(0.7,'rgba(0,0,0,0)');s.addColorStop(1,'rgba(0,0,0,1)');g.globalCompositeOperation='destination-out';g.fillStyle=s;g.fillRect(0,0,64,128)});
  const dot=(c)=>canvasTex(32,32,(g)=>{const gr=g.createRadialGradient(16,16,0,16,16,16);gr.addColorStop(0,c);gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,32,32)});
  const add={transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:0};
  beamMat=new THREE.MeshBasicMaterial(Object.assign({map:beamTex},add));glareMat=new THREE.MeshBasicMaterial(Object.assign({map:dot('rgba(255,248,225,1)')},add));
  tailGlowMat=new THREE.MeshBasicMaterial(Object.assign({map:dot('rgba(255,40,30,1)')},add));
  sirenGlowB=new THREE.MeshBasicMaterial(Object.assign({map:dot('rgba(70,140,255,1)')},add,{opacity:0.8}));sirenGlowR=new THREE.MeshBasicMaterial(Object.assign({map:dot('rgba(255,50,40,1)')},add,{opacity:0.8}));
  beamGeo=new THREE.PlaneGeometry(7,16);beamGeo.rotateX(-Math.PI/2);beamGeo.rotateY(-Math.PI/2);beamGeo.translate(8.2,0,0);
  glareGeo=new THREE.PlaneGeometry(1.1,1.1);tailGlowGeo=new THREE.PlaneGeometry(0.9,0.9);sirenGeo=new THREE.PlaneGeometry(9,9);sirenGeo.rotateX(-Math.PI/2);
}
function shadeHex(hex,f){const c=new THREE.Color(hex);if(f<0)c.multiplyScalar(1+f);else c.lerp(new THREE.Color('#ffffff'),f);return'#'+c.getHexString()}
function lookKey(c){const u=c.up;if(!u)return'';return(u.spoiler?'s'+u.spoiler:'')+(u.kit?'k':'')+(u.stripes?'t':'')+(u.rims?'r'+u.rims:'')+(u.tint?'g':'')}
function carKey(c){const dmg=c.dead?'d':c.hp<c.maxHp*0.4?'h':'';return c.type+c.color+dmg+(c.cop?'p':'')+(c.label||'')+lookKey(c)}
/* ---------- car bodies v2: an extruded side silhouette with rounded edges, wheel arches, a narrower glasshouse
   (tumblehome), rounded corners seen from above, glass that follows the body, real lamps, grille, plates and mirrors ---------- */
// top outline per type: [metres from the front, height], front to back. win: side window [front-bottom, front-top, rear-top, rear-bottom] (m from front);
// ws/rw: index of the outline points at the bottom/top of the windscreen and the rear window; pil: extra pillars (m from front)
const PROF={
  kompakt:{cl:0.3,top:[[0,0.42],[0.03,0.62],[0.14,0.78],[0.85,0.89],[0.96,0.92],[1.68,1.45],[3.5,1.42],[3.94,1.0],[4.06,0.82],[4.1,0.44]],ws:[4,5],rw:[6,7],win:[1.12,1.74,3.42,3.86],pil:[2.62],tum:0.15,wr:0.33,wx:[0.78,0.76],lampY:0.7,tailY:0.92},
  limousine:{cl:0.3,top:[[0,0.42],[0.03,0.62],[0.13,0.77],[0.6,0.84],[1.32,0.91],[1.38,0.93],[2.08,1.45],[3.32,1.43],[3.94,0.99],[4.66,0.96],[4.78,0.8],[4.8,0.44]],ws:[5,6],rw:[7,8],win:[1.55,2.14,3.26,3.84],pil:[2.74],tum:0.16,wr:0.34,wx:[0.88,0.98],lampY:0.7,tailY:0.86},
  sport:{cl:0.24,top:[[0,0.34],[0.04,0.5],[0.18,0.64],[1.0,0.73],[1.46,0.78],[2.18,1.2],[2.92,1.17],[4.18,0.83],[4.44,0.72],[4.5,0.36]],ws:[4,5],rw:[6,7],win:[1.66,2.24,2.9,3.62],pil:[],tum:0.2,wr:0.34,wx:[0.86,0.86],lampY:0.58,tailY:0.74},
  super:{cl:0.18,top:[[0,0.28],[0.06,0.42],[0.65,0.55],[1.32,0.71],[2.02,1.12],[2.88,1.09],[3.62,0.92],[4.5,0.88],[4.58,0.72],[4.6,0.3]],ws:[3,4],rw:[5,6],win:[1.5,2.08,2.86,3.42],pil:[],tum:0.22,wr:0.35,wx:[0.92,0.86],lampY:0.48,tailY:0.8},
  suv:{cl:0.44,top:[[0,0.58],[0.03,0.86],[0.14,1.02],[1.0,1.1],[1.2,1.13],[1.92,1.8],[4.58,1.78],[4.82,1.12],[4.88,0.95],[4.9,0.58]],ws:[4,5],rw:[6,7],win:[1.36,1.98,4.5,4.56],pil:[2.72,3.82],tum:0.1,wr:0.4,wx:[0.92,0.92],lampY:0.96,tailY:1.2},
  transporter:{cl:0.34,top:[[0,0.48],[0.03,0.74],[0.16,0.94],[0.55,1.12],[0.64,1.16],[1.36,2.32],[1.5,2.4],[5.56,2.4],[5.6,2.3],[5.6,0.48]],ws:[4,5],rw:null,win:[0.8,1.46,1.98,1.98],pil:[],tum:0.05,wr:0.36,wx:[0.92,0.96],lampY:0.9,tailY:1.0,van:true},
};
PROF.taxi=PROF.limousine;PROF.polizei=PROF.limousine;PROF.polsuv=PROF.suv;
PROF.krankenwagen=Object.assign({},PROF.transporter,{top:[[0,0.48],[0.03,0.74],[0.16,0.94],[0.55,1.12],[0.64,1.16],[1.36,2.2],[1.5,2.24],[1.62,2.24],[1.66,2.6],[5.56,2.6],[5.6,2.5],[5.6,0.48]]});
// smooth shading across gentle angles, sharp creases above 'deg'
function smoothNormals(g,deg){
  const P=g.attributes.position,n=P.count,cosT=Math.cos(deg*Math.PI/180);const fn=new Float32Array(n*3);
  for(let i=0;i<n;i+=3){const ax=P.getX(i),ay=P.getY(i),az=P.getZ(i),bx=P.getX(i+1)-ax,by=P.getY(i+1)-ay,bz=P.getZ(i+1)-az,cx=P.getX(i+2)-ax,cy=P.getY(i+2)-ay,cz=P.getZ(i+2)-az;
    let x=by*cz-bz*cy,y=bz*cx-bx*cz,z=bx*cy-by*cx;const l=Math.hypot(x,y,z)||1;x/=l;y/=l;z/=l;for(let k=0;k<3;k++){fn[(i+k)*3]=x;fn[(i+k)*3+1]=y;fn[(i+k)*3+2]=z}}
  const map=new Map();const key=i=>Math.round(P.getX(i)*500)+','+Math.round(P.getY(i)*500)+','+Math.round(P.getZ(i)*500);
  for(let i=0;i<n;i++){const k=key(i);let a=map.get(k);if(!a)map.set(k,a=[]);a.push(i)}
  const out=new Float32Array(n*3);
  for(const idx of map.values())for(const i of idx){let x=0,y=0,z=0;for(const j of idx){const d=fn[i*3]*fn[j*3]+fn[i*3+1]*fn[j*3+1]+fn[i*3+2]*fn[j*3+2];if(d>=cosT){x+=fn[j*3];y+=fn[j*3+1];z+=fn[j*3+2]}}const l=Math.hypot(x,y,z)||1;out[i*3]=x/l;out[i*3+1]=y/l;out[i*3+2]=z/l}
  g.setAttribute('normal',new THREE.BufferAttribute(out,3));return g}
/* ---------- a generic rounded body piece (bus body, lorry cab, cargo box ...): side silhouette extruded across the width with rounded
   edges, wheel arches, ends that round off seen from above, and helpers that put lamps, glass, stripes and panels exactly on its surface ---------- */
function shellPiece(P,S0){
  const{xF,len,Wd,cl,wr=0.5,arches=[],bev=0.08,tum=0,color,grp=0}=S0;const R=S0.R||wr+0.1,SO=0.06;
  const X=d=>xF-d,top=S0.top.map(([d,y])=>[X(d),y]),H=top.reduce((m,p)=>Math.max(m,p[1]),0),beltY=S0.belt||H*0.5,xB=xF-len;
  const sh=new THREE.Shape();sh.moveTo(top[0][0],top[0][1]);for(let i=1;i<top.length;i++)sh.lineTo(top[i][0],top[i][1]);
  sh.lineTo(xB+0.02,cl);const ar=arches.slice().sort((a,b)=>a-b);for(const cx of ar){for(let k=0;k<=12;k++){const a=Math.PI-k/12*Math.PI;sh.lineTo(cx+R*Math.cos(a),Math.max(cl,wr+R*Math.sin(a)))}}sh.lineTo(xF-0.02,cl);sh.closePath();
  const depth=Wd-2*bev;let g=new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:true,bevelThickness:bev,bevelSize:SO,bevelSegments:3,curveSegments:4});g.translate(0,0,-depth/2);if(g.index)g=g.toNonIndexed();
  const tl=S0.taperLen||0.5,tk=S0.taperK===undefined?0.06:S0.taperK;
  const zHalf=(x,y)=>{const u=clamp((y-beltY)/Math.max(0.1,H-beltY),0,1);let k=1-tum*u;const e=Math.max(x-(xF-tl),(xB+tl)-x);if(e>0)k*=1-tk*Math.pow(Math.min(1,e/tl),2);return k};
  {const pa=g.attributes.position;for(let i=0;i<pa.count;i++){const x=pa.getX(i),y=pa.getY(i);pa.setZ(i,pa.getZ(i)*zHalf(x,y))}g.deleteAttribute('uv');smoothNormals(g,38)}
  P.push({g,color,grp});
  const zAt=(x,y)=>(Wd/2)*zHalf(x,y);
  const fI=S0.fTop===undefined?1:S0.fTop,rI=S0.rTop===undefined?top.length-2:S0.rTop;
  const FL=[[[xF-0.02,cl],...top.slice(0,fI+1)],[[xB+0.02,cl],...top.slice(rI).reverse()]];
  const surf=(end,y)=>{const p=FL[end>0?0:1];let k=p.length-2;for(let i=0;i<p.length-1;i++)if(y<=p[i+1][1]){k=i;break}const a=p[k],b=p[k+1];const u=clamp((y-a[1])/((b[1]-a[1])||1),0,1);
    let dx=b[0]-a[0],dy=b[1]-a[1];const l=Math.hypot(dx,dy)||1;let nx=dy/l,ny=-dx/l;if(end<0){nx=-nx;ny=-ny}return{x:a[0]+dx*u,y:a[1]+dy*u,nx,ny}};
  const flatZ=(end,y)=>(Wd/2-bev)*zHalf(end>0?xF-0.01:xB+0.01,y)-0.03;
  const faceM=(end,y,z,d,out)=>{const f=surf(end,y),off=SO+out-d/2;return tm(f.x+f.nx*off,f.y+f.ny*off,z,0,1,1,1,Math.atan2(f.ny,f.nx))};
  const onFace=(end,y,z,w,h,d,col,gp,out)=>P.push({g:new THREE.BoxGeometry(d,h,w),color:col,m:faceM(end,y,z,d,out===undefined?0.01:out),grp:gp===undefined?0:gp});
  const archTop=x=>{let t=cl;for(const wx of ar){const u=x-wx;if(Math.abs(u)<R)t=Math.max(t,wr+Math.sqrt(R*R-u*u))}return t};
  const clearOfArch=(y,x0,x1)=>{const out=[];let cur=x0;for(const wx of ar){const hw=y>=wr+R?0:y>wr?Math.sqrt(R*R-(y-wr)*(y-wr)):R;if(!hw)continue;const a0=wx-hw-0.05,a1=wx+hw+0.05;if(a1<cur||a0>x1)continue;if(a0>cur)out.push([cur,a0]);cur=Math.max(cur,a1)}if(cur<x1)out.push([cur,x1]);return out.filter(q=>q[1]-q[0]>0.08)};
  // a flat panel on the side (both sides), bent to follow the body; proud = how far it stands out
  const sidePanel=(x0,x1,y,h,col,gp,proud,thick)=>{for(const[a0,a1]of clearOfArch(y-h/2,x0,x1)){const n=Math.max(1,Math.ceil((a1-a0)/0.3));for(let i=0;i<n;i++){const xa=a0+(a1-a0)*i/n,xb=a0+(a1-a0)*(i+1)/n,pr=proud===undefined?0.008:proud,za=zAt(xa,y)+pr,zb=zAt(xb,y)+pr;
      for(const sd of[1,-1]){const ln=Math.hypot(xb-xa,zb-za)+0.004;P.push({g:new THREE.BoxGeometry(ln,h,thick||0.014),color:col,m:tm((xa+xb)/2,y,sd*(za+zb)/2,Math.atan2(-sd*(zb-za),xb-xa)),grp:gp||0})}}}};
  // glass flush with the side (follows the tumblehome at top and bottom edge)
  const glassG=[];const tri=(a,b,c2)=>glassG.push(...a,...b,...c2);
  const sideGlass=(x0,x1,yb,yt,slantF,slantR)=>{for(const sd of[1,-1]){const v=(x,y)=>[x,y,sd*(zAt(x,y)+0.013)];const a=v(x1,yb),b=v(x0,yb),c2=v(x0+(slantR||0),yt),d2=v(x1-(slantF||0),yt);if(sd>0){tri(b,a,d2);tri(b,d2,c2)}else{tri(b,d2,a);tri(b,c2,d2)}}};
  const faceGlass=(end,y0,y1,hw)=>{const f0=surf(end,y0),f1=surf(end,y1),o=SO+0.012;const z0=Math.min(hw,flatZ(end,y0)+0.02),z1=Math.min(hw,flatZ(end,y1)+0.02);const p0=[f0.x+f0.nx*o,f0.y+f0.ny*o],p1=[f1.x+f1.nx*o,f1.y+f1.ny*o];
    const a=[p0[0],p0[1],-z0],b=[p0[0],p0[1],z0],c2=[p1[0],p1[1],z1],d2=[p1[0],p1[1],-z1];if(end>0){tri(a,c2,b);tri(a,d2,c2)}else{tri(a,b,c2);tri(a,c2,d2)}};
  const finishGlass=(col)=>{if(!glassG.length)return;const gg=new THREE.BufferGeometry();gg.setAttribute('position',new THREE.Float32BufferAttribute(glassG,3));gg.computeVertexNormals();P.push({g:gg,color:col,grp:1});glassG.length=0};
  const lampBox=(end,y,z,w,h,d,out)=>{const gq=new THREE.BoxGeometry(d,h,w);gq.applyMatrix4(faceM(end,y,z,d,out));return gq};
  // inner wheel housings so you never look through the arches
  for(const x of ar){const y0=cl-0.02,y1=Math.min(wr+R*0.97,H-0.1);B0(P,x,(y0+y1)/2,0,2*R-0.08,y1-y0,Wd-0.4,'#101113',2)}
  return{X,top,H,SO,R,cl,beltY,xF,xB,zAt,zHalf,surf,flatZ,faceM,onFace,archTop,clearOfArch,sidePanel,sideGlass,faceGlass,finishGlass,lampBox};
}
function B0(P,x,y,z,lx,ly,lz,col,grp){P.push({g:new THREE.BoxGeometry(lx,ly,lz),color:col,m:tm(x,y,z),grp})}
function cylX(r1,r2,len,seg){const g=new THREE.CylinderGeometry(r1,r2,len,seg||12);g.rotateZ(Math.PI/2);return g}
/* ---------- buses and lorries ---------- */
function heavyBody(c,P,B,T,wheel,o){
  const ty=c.type,t=c.t,L=t.len,Wd=t.wid,dead=o.dead,body=o.body,glassC=o.glassC,dark='#17181b',chrome=o.chrome;
  const lampFrom=(sh,ly,tY,hz,hw,tz,tw,shT)=>{const st=shT||sh;return{H:Math.max(sh.H,st.H)+sh.SO,tailY:tY,lampY:ly,
    tails:sd=>st.lampBox(-1,tY,sd*tz,tw+0.012,0.24,0.012,0.011),heads:sd=>sh.lampBox(1,ly,sd*hz,hw,0.16,0.012,0.017),
    blinkF:sd=>sh.lampBox(1,ly,sd*(hz+hw/2+0.09),0.14,0.14,0.012,0.017),blinkR:sd=>st.lampBox(-1,tY+0.27,sd*tz,tw*0.7,0.12,0.012,0.011),
    glow:(end,sd)=>{const f=end>0?sh.surf(1,ly):st.surf(-1,tY);return{x:f.x+f.nx*(sh.SO+0.07),y:f.y+f.ny*(sh.SO+0.07),z:sd*(end>0?hz:tz)}}}};
  const tyreW=0.34;
  if(ty==='bus'){
    // MAN-style city bus: upright front with a big wrap-round windscreen, roof edge rounded, rear engine bay
    const cl=0.36,wr=0.5,ax=[L/2-2.75,-L/2+3.25],Hb=t.ht;
    const S=shellPiece(P,{xF:L/2,len:L,Wd,cl,wr,R:0.62,arches:ax,bev:0.1,color:body,belt:1.25,
      top:[[0,0.42],[0.03,0.95],[0.08,1.15],[0.12,2.75],[0.24,Hb-0.06],[0.5,Hb],[L-0.4,Hb],[L-0.18,Hb-0.1],[L-0.06,2.6],[L,0.55]],fTop:3,rTop:8,taperLen:0.35,taperK:0.05});
    // windows: windscreen, driver window, the passenger window band with black pillars, rear window
    S.faceGlass(1,1.2,2.62,Wd/2-0.12);S.sideGlass(L/2-2.15,L/2-0.25,1.2,2.6,0,0);
    const doors=[L/2-1.15,0.6,-L/2+2.0].filter((d,i)=>i<3);
    const winX=[[L/2-2.3,0.6+0.75],[0.6-0.75,-L/2+2.0+0.75],[-L/2+2.0-0.75,-L/2+0.6]];
    for(const[x1,x0]of winX)S.sideGlass(x0,x1,1.32,2.62,0,0);
    S.faceGlass(-1,1.7,2.5,Wd/2-0.25);S.finishGlass(glassC);
    for(const[x1,x0]of winX)for(let x=x0+1.25;x<x1-0.2;x+=1.25)S.sidePanel(x-0.05,x+0.05,1.97,1.32,'#121316',2,0.02);
    // doors (right side only in Germany; mirrored left stays panelled): glass leaves with rubber seals
    for(const dx of doors){const zz=S.zAt(dx,1.4)+0.022;B(dx,1.55,zz,1.22,2.42,0.02,'#2b3642',1);B(dx,1.55,zz+0.004,0.035,2.42,0.012,'#121316',2);B(dx,2.78,zz,1.26,0.06,0.02,'#121316',2);B(dx,0.33,zz-0.05,1.2,0.12,0.12,'#2a2c30',2)}
    // livery: MVG blue, white skirt band, destination display, roof AC unit, rear engine grille
    if(!dead){S.sidePanel(-L/2+0.2,L/2-0.25,0.86,0.12,'#f2f2f0',0,0.006);S.onFace(1,2.88,0,Wd*0.62,0.24,0.03,'#141518',2,0.006);S.onFace(1,2.88,0,Wd*0.56,0.15,0.03,'#ffb21f',3,0.014);
      S.onFace(1,0.75,0,Wd*0.5,0.26,0.03,'#141518',2,0.006)}
    B(-1.0,Hb+S.SO+0.16,0,3.2,0.32,Wd-0.7,'#d8dadd',0);B(-1.0,Hb+S.SO+0.33,0,3.0,0.04,Wd-0.9,'#9aa0a6',2);
    S.onFace(-1,1.0,0,Wd*0.7,0.6,0.03,'#202226',2,0.008);for(let k=0;k<6;k++)S.onFace(-1,0.78+k*0.09,0,Wd*0.66,0.025,0.03,'#3a3c40',2,0.014);
    S.onFace(1,0.45,0,Wd-0.1,0.28,0.18,dark,2,0.06);S.onFace(-1,0.45,0,Wd-0.1,0.26,0.18,dark,2,0.06);
    // bus mirrors on long arms
    for(const sd of[1,-1]){const zb=S.zAt(L/2-0.2,2.5);B(L/2+0.1,2.55,sd*(zb+0.12),0.06,0.06,0.3,'#141518',2);B(L/2+0.25,2.3,sd*(zb+0.27),0.08,0.45,0.18,'#141518',2)}
    // plates and lamps
    if(!dead){S.onFace(1,0.58,0,0.52,0.11,0.02,'#f1f1ec',3,0.075);S.onFace(-1,0.62,0,0.52,0.11,0.02,'#f1f1ec',3,0.075);for(const sd of[1,-1]){S.onFace(1,0.78,sd*(Wd/2-0.42),0.42,0.18,0.04,'#2a2c30',2,0.006);S.onFace(1,0.78,sd*(Wd/2-0.42),0.36,0.13,0.04,'#fff6dc',3,0.012)}}
    for(const sd of[1,-1])S.onFace(-1,1.05,sd*(Wd/2-0.28),0.26,0.42,0.04,dead?'#2a1515':'#8c1216',3,0.008);
    for(const x of ax)for(const sd of[1,-1])wheel(x,sd*(Wd/2-tyreW/2-0.1),wr,tyreW);
    return lampFrom(S,0.78,1.05,Wd/2-0.42,0.36,Wd/2-0.28,0.26);
  }
  // ---- lorries: a cab (rounded, tall windscreen) and a body behind it on a chassis ----
  const cabL=ty==='miltruck'?2.2:2.35,cl=ty==='miltruck'?0.62:0.5,wr=0.52,ax=ty==='miltruck'?[L/2-1.2,-L/2+1.3,-L/2+2.55]:[L/2-1.25,-L/2+1.5,-L/2+2.7];
  const cabC=ty==='feuerwehr'?body:ty==='bierlaster'?'#1f4f8a':body,Hc=ty==='miltruck'?2.85:2.95;
  const C=shellPiece(P,{xF:L/2,len:cabL,Wd,cl,wr,R:0.64,arches:[ax[0]],bev:0.1,tum:0.05,color:cabC,belt:1.55,
    top:[[0,0.62],[0.04,1.4],[0.1,1.55],[0.28,Hc-0.12],[0.45,Hc],[cabL-0.12,Hc],[cabL,Hc-0.2],[cabL,0.62]],fTop:3,rTop:6,taperLen:0.4,taperK:0.06});
  C.faceGlass(1,1.62,Hc-0.2,Wd/2-0.18);C.sideGlass(L/2-1.25,L/2-0.38,1.62,Hc-0.26,0.12,0);C.finishGlass(glassC);
  // cab details: grille, bumper, steps, mirrors, sun visor, door handle and seam
  C.onFace(1,1.05,0,Wd*0.62,0.55,0.03,'#202226',2,0.006);for(let k=0;k<5;k++)C.onFace(1,0.85+k*0.1,0,Wd*0.58,0.025,0.03,ty==='miltruck'?'#2a2d24':'#8a9096',3,0.014);
  C.onFace(1,0.55,0,Wd+0.02,0.34,0.22,ty==='miltruck'?'#2a2d24':'#2a2c30',2,0.08);
  if(!dead){C.onFace(1,0.58,0,0.52,0.11,0.02,'#f1f1ec',3,0.1);for(const sd of[1,-1]){C.onFace(1,0.92,sd*(Wd/2-0.33),0.36,0.2,0.04,'#2a2c30',2,0.006);C.onFace(1,0.92,sd*(Wd/2-0.33),0.3,0.15,0.04,'#fff6dc',3,0.012)}}
  C.onFace(1,Hc-0.02,0,Wd-0.3,0.08,0.4,shadeHex(cabC,-0.25),0,0.2);
  for(const sd of[1,-1]){const zb=C.zAt(L/2-0.6,2.2);B(L/2-0.1,2.35,sd*(zb+0.1),0.06,0.06,0.25,'#141518',2);B(L/2-0.02,2.1,sd*(zb+0.24),0.08,0.5,0.18,'#141518',2);
    B(L/2-1.3,1.0,sd*(C.zAt(L/2-1.3,1)+0.02),0.02,1.1,0.012,shadeHex(cabC,-0.4),0);B(L/2-1.15,1.55,sd*(C.zAt(L/2-1.15,1.5)+0.02),0.18,0.04,0.03,'#2a2c30',2);
    B(L/2-0.85,0.55,sd*(Wd/2-0.12),0.5,0.06,0.28,'#3a3c40',2)}
  if(ty==='feuerwehr'&&!dead)C.sidePanel(L/2-cabL+0.1,L/2-0.15,0.95,0.14,'#f2f2f0',0,0.008);
  // chassis frame, fuel tank, side guards, mudguards over the rear axles
  const xb0=L/2-cabL-0.12,boxL=xb0+L/2-0.05;
  B(xb0-boxL/2,0.82,0,boxL+0.4,0.26,Wd-1.0,'#1a1b1e',2);
  for(const sd of[1,-1]){B(-L/2+3.6,0.85,sd*(Wd/2-0.42),0.9,0.5,0.4,ty==='miltruck'?'#3a4030':'#9aa0a6',3);{const ga=ax[1]+0.75,gb=ax[0]-0.75;if(gb-ga>0.4){B((ga+gb)/2,0.72,sd*(Wd/2-0.08),gb-ga,0.06,0.04,'#c9ccd0',3);B((ga+gb)/2,0.9,sd*(Wd/2-0.08),gb-ga,0.06,0.04,'#c9ccd0',3)}}
    for(const x of ax.slice(1)){B(x,wr+0.62,sd*(Wd/2-0.18),1.25,0.06,0.42,'#1a1b1e',2)}B(-L/2+0.2,0.55,sd*(Wd/2-0.25),0.04,0.42,0.4,'#141518',2)}
  // the body
  let Bx;
  if(ty==='miltruck'){   // tarpaulin over hoops on a flatbed with drop sides
    B(xb0-boxL/2,1.15,0,boxL,0.32,Wd,'#3a4030',0);for(let x=xb0-0.2;x>xb0-boxL+0.1;x-=0.9)for(const sd of[1,-1])B(x,1.15,sd*(Wd/2+0.01),0.05,0.32,0.02,'#2a2f22',2);
    Bx=shellPiece(P,{xF:xb0,len:boxL,Wd:Wd-0.04,cl:1.3,wr:0,arches:[],bev:0.14,color:dead?'#2a2724':'#5c6447',belt:2,top:[[0,1.31],[0.03,2.9],[0.18,3.12],[boxL-0.18,3.12],[boxL-0.03,2.9],[boxL,1.31]],fTop:2,rTop:3,taperLen:0.2,taperK:0.02});
    for(let x=xb0-0.6;x>xb0-boxL+0.3;x-=1.1){Bx.sidePanel(x-0.03,x+0.03,2.2,1.7,shadeHex('#5c6447',-0.22),0,0.01)}
    Bx.sidePanel(xb0-boxL+0.1,xb0-0.1,2.75,0.04,'#3c412e',0,0.012);Bx.onFace(-1,2.2,0,Wd*0.7,1.4,0.03,shadeHex('#5c6447',-0.12),0,0.004)}
  else{
    const top=ty==='feuerwehr'?2.95:3.25;
    Bx=shellPiece(P,{xF:xb0,len:boxL,Wd,cl:1.0,wr:0,arches:[],bev:0.08,color:body,belt:2,top:[[0,1.01],[0.02,top-0.08],[0.1,top],[boxL-0.1,top],[boxL-0.02,top-0.08],[boxL,1.01]],fTop:2,rTop:3,taperLen:0.15,taperK:0.02});
    if(ty==='bierlaster'&&!dead){   // Bavarian blue-white diamonds and a brewery band
      const x0=xb0-boxL+0.25,x1=xb0-0.25,n=Math.floor((x1-x0)/0.55);for(let i=0;i<n;i++)for(let k=0;k<3;k++)if((i+k)%2===0)Bx.sidePanel(x0+i*(x1-x0)/n,x0+(i+1)*(x1-x0)/n,1.45+k*0.5,0.48,'#2a6fd1',0,0.008);
      Bx.sidePanel(x0,x1,2.95,0.3,'#1f4f8a',0,0.008);Bx.sidePanel(x0,x1,1.12,0.12,'#d6b13c',0,0.01)}
    if(ty==='feuerwehr'){   // roller shutters with handles, a white band, a ladder on the roof
      for(let i=0;i<3;i++){const xa=xb0-0.3-i*1.55,xc=xa-1.35;Bx.sidePanel(xc,xa,1.95,1.6,'#b9bdc2',3,0.012);for(let y=1.2;y<2.7;y+=0.09)Bx.sidePanel(xc,xa,y,0.015,'#8e9399',3,0.02);Bx.sidePanel(xc+0.6,xc+0.75,1.25,0.06,'#2a2c30',2,0.03)}
      if(!dead)Bx.sidePanel(xb0-boxL+0.1,xb0-0.1,1.07,0.12,'#f2f2f0',0,0.008);
      for(const sd of[1,-1])B(-0.4,top+Bx.SO+0.18,sd*0.42,L-1.6,0.08,0.08,'#c7ccd2',3);for(let x=-L/2+1.1;x<L/2-1.6;x+=0.42)B(x,top+Bx.SO+0.18,0,0.05,0.05,0.84,'#c7ccd2',3);
      for(const x of[L/2-cabL-0.6,-L/2+0.8])B(x,top+Bx.SO+0.07,0,0.1,0.14,0.9,'#3a3c40',2)}
    // rear doors with hinges, handles and lock bars
    Bx.onFace(-1,2.1,0,0.02,top-1.15,0.03,'#2a2c30',2,0.008);for(const sd of[1,-1]){for(const y of[1.3,2.1,2.9])Bx.onFace(-1,y,sd*(Wd/2-0.12),0.1,0.06,0.04,'#3a3c40',2,0.02);Bx.onFace(-1,2.1,sd*0.25,0.04,top-1.3,0.04,'#9aa0a6',3,0.025)}}
  // rear bumper (underride guard), lamps, plate, reflectors
  Bx.onFace(-1,1.05,0,Wd-0.4,0.12,0.06,'#c9ccd0',3,0.02);B(-L/2+0.08,0.62,0,0.12,0.12,Wd-0.3,'#2a2c30',2);
  for(const sd of[1,-1])Bx.onFace(-1,1.25,sd*(Wd/2-0.28),0.32,0.2,0.04,dead?'#2a1515':'#8c1216',3,0.01);if(!dead)Bx.onFace(-1,1.25,0,0.52,0.11,0.02,'#f1f1ec',3,0.012);
  for(const x of[xb0-0.5,xb0-boxL/2,xb0-boxL+0.5])for(const sd of[1,-1])B(x,1.12,sd*(Bx.zAt(x,1.12)+0.015),0.1,0.06,0.02,'#e8a417',3);
  for(const x of ax)for(const sd of[1,-1])wheel(x,sd*(Wd/2-tyreW/2-0.12),wr,tyreW);
  return lampFrom(C,0.92,1.25,Wd/2-0.33,0.3,Wd/2-0.28,0.32,Bx);
}
function flatLamp(L,Wd,H,lampY,tailY,hz,tz,hw,tw){
  const box=(end,y,z,w,h,d,out)=>{const g=new THREE.BoxGeometry(d,h,w);g.translate(end*(L/2+out-d/2),y,z);return g};
  return{H,tailY,lampY,tails:sd=>box(-1,tailY,sd*tz,tw,0.2,0.012,0.011),heads:sd=>box(1,lampY,sd*hz,hw,0.15,0.012,0.017),
    blinkF:sd=>box(1,lampY,sd*(hz+hw/2+0.08),0.12,0.13,0.012,0.017),blinkR:sd=>box(-1,tailY+0.24,sd*tz,0.18,0.12,0.012,0.011),
    glow:(end,sd)=>({x:end*(L/2+0.08),y:end>0?lampY:tailY,z:sd*(end>0?hz:tz)})};
}
function carBody2(c,P,B,T,wheel,o){
  const ty=c.type,t=c.t,L=t.len,Wd=t.wid,pr=PROF[ty],H=pr.top.reduce((m,p)=>Math.max(m,p[1]),0);const cl=pr.cl,wr=pr.wr;
  const X=d=>L/2-d;const top=pr.top.map(([d,y])=>[X(d),y]);
  const wfx=X(pr.wx[0]),wrx=-L/2+pr.wx[1];const beltY=top[pr.ws[0]][1];
  // silhouette: top outline front->back, then the underside back->front with arches over the wheels
  const sh=new THREE.Shape();sh.moveTo(top[0][0],top[0][1]);for(let i=1;i<top.length;i++)sh.lineTo(top[i][0],top[i][1]);
  const R=wr+0.08,arch=(cx)=>{for(let k=0;k<=10;k++){const a=Math.PI-k/10*Math.PI;const y=wr+R*Math.sin(a);sh.lineTo(cx+R*Math.cos(a),Math.max(cl,y))}};
  sh.lineTo(-L/2+0.02,cl);arch(wrx);arch(wfx);sh.lineTo(L/2-0.02,cl);sh.closePath();
  const bev=0.07,depth=Wd-2*bev;
  let g=new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:true,bevelThickness:bev,bevelSize:0.05,bevelSegments:3,curveSegments:4});g.translate(0,0,-depth/2);
  if(g.index)g=g.toNonIndexed();
  const tum=pr.tum,zHalf=(x,y)=>{const u=clamp((y-beltY)/Math.max(0.1,H-beltY),0,1);let k=1-tum*u;const e=Math.abs(x)-(L/2-0.7);if(e>0)k*=1-0.16*Math.pow(e/0.7,2);return k};
  {const pa=g.attributes.position;for(let i=0;i<pa.count;i++){const x=pa.getX(i),y=pa.getY(i);pa.setZ(i,pa.getZ(i)*zHalf(x,y))}g.deleteAttribute('uv');smoothNormals(g,38)}
  P.push({g,color:o.body,grp:0});
  const zAt=(x,y,inset)=>(Wd/2)*zHalf(x,y)-(inset||0);
  // inner wheel wells (dark), so you don't look through the arches
  const hAt=d=>{for(let i=0;i<pr.top.length-1;i++){const a=pr.top[i],b=pr.top[i+1];if(d>=a[0]&&d<=b[0])return a[1]+(b[1]-a[1])*(d-a[0])/((b[0]-a[0])||1)}return pr.top[d<1?0:pr.top.length-1][1]};
  for(const x of[wfx,wrx]){let hy=H;for(let k=-1;k<=1;k+=0.25)hy=Math.min(hy,hAt(L/2-(x+k*R)));
    const y0=cl-0.02,y1=Math.min(wr+R*0.98,hy-0.06);B(x,(y0+y1)/2,0,2*R-0.06,y1-y0,Wd-0.34,'#101113',2)}
  // glass: side windows bend with the tumblehome; windscreen and rear window lie on the slopes of the outline
  const glassG=[];const tri=(a,b,c2)=>glassG.push(...a,...b,...c2);
  const hY=d=>{const x=X(d);for(let i=0;i<top.length-1;i++){const a=top[i],b=top[i+1];if((x<=a[0]&&x>=b[0])){const u=(a[0]-x)/((a[0]-b[0])||1);return a[1]+(b[1]-a[1])*u}}return H};
  const[wf0,wf1,wr1,wr0]=pr.win;const yb=beltY+0.05,yt0=hY(wf1)-0.08,yt1=hY(wr1)-0.08;
  for(const sd of[1,-1]){const v=(d,y)=>[X(d),y,sd*(zAt(X(d),y)+0.012)];const a=v(wf0,yb),b=v(wr0,yb),c2=v(wr1,yt1),d2=v(wf1,yt0);if(sd>0){tri(a,b,c2);tri(a,c2,d2)}else{tri(a,c2,b);tri(a,d2,c2)}}
  const slope=(i0,i1,pil)=>{const A=top[i0],Bq=top[i1];const nx=Bq[1]-A[1],ny=A[0]-Bq[0];let l=Math.hypot(nx,ny)||1;let ux=nx/l,uy=ny/l;if(uy<0){ux=-ux;uy=-uy}
    const off=0.068,s0=0.06,s1=0.94;const p0=[A[0]+(Bq[0]-A[0])*s0+ux*off,A[1]+(Bq[1]-A[1])*s0+uy*off],p1=[A[0]+(Bq[0]-A[0])*s1+ux*off,A[1]+(Bq[1]-A[1])*s1+uy*off];
    const z0=zAt(p0[0],p0[1],pil),z1=zAt(p1[0],p1[1],pil);const a=[p0[0],p0[1],-z0],b=[p0[0],p0[1],z0],c2=[p1[0],p1[1],z1],d2=[p1[0],p1[1],-z1];
    if(A[0]>Bq[0]){tri(a,c2,b);tri(a,d2,c2)}else{tri(a,b,c2);tri(a,c2,d2)}};
  slope(pr.ws[0],pr.ws[1],0.1);if(pr.rw)slope(pr.rw[0],pr.rw[1],0.12);
  if(pr.van){const yb2=hY(5.0)*0.62,yt2=pr.top[pr.top.length-3][1]-0.3;const x=-L/2+0.01;for(const sd of[1,-1]){const zz=sd*0.48;tri([x-0.012,yb2,zz-0.4*sd],[x-0.012,yb2,zz+0.0],[x-0.012,yt2,zz+0.0]);tri([x-0.012,yb2,zz-0.4*sd],[x-0.012,yt2,zz+0.0],[x-0.012,yt2,zz-0.4*sd])}}
  // face every pane outwards (away from the middle of the car)
  for(let i=0;i<glassG.length;i+=9){const A=glassG.slice(i,i+3),Bv=glassG.slice(i+3,i+6),Cv=glassG.slice(i+6,i+9);const ux=Bv[0]-A[0],uy=Bv[1]-A[1],uz=Bv[2]-A[2],vx=Cv[0]-A[0],vy=Cv[1]-A[1],vz=Cv[2]-A[2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const mx=(A[0]+Bv[0]+Cv[0])/3,my=(A[1]+Bv[1]+Cv[1])/3-H*0.45,mz=(A[2]+Bv[2]+Cv[2])/3;
    if(nx*mx+ny*my+nz*mz<0){for(let k=0;k<3;k++){const t2=glassG[i+3+k];glassG[i+3+k]=glassG[i+6+k];glassG[i+6+k]=t2}}}
  {const gg=new THREE.BufferGeometry();gg.setAttribute('position',new THREE.Float32BufferAttribute(glassG,3));gg.computeVertexNormals();P.push({g:gg,color:o.glassC,grp:1})}
  // pillars between the side windows
  for(const d of pr.pil){const x=X(d),y=(yb+hY(d))/2-0.04,h=hY(d)-0.08-yb;for(const sd of[1,-1])B(x,y,sd*(zAt(x,y)+0.016),0.1,h,0.02,'#141518',2)}
  // ---- everything on the body is placed ON its surface: front/rear faces follow the outline (slope and all), side parts follow the
  //      narrowing towards the corners and stop at the wheel arches, so nothing floats or pokes through ----
  const dead=o.dead,SO=0.05;   // the bevel pushes the real surface 5 cm out of the outline
  const faceLine=end=>{const p=[];if(end>0){p.push([L/2-0.02,cl],top[0]);for(let i=1;i<=pr.ws[0];i++)if(top[i][1]>=p[p.length-1][1])p.push(top[i])}
    else{p.push([-L/2+0.02,cl],top[top.length-1]);const stop=pr.rw?pr.rw[1]:top.length-3;for(let i=top.length-2;i>=stop;i--)if(top[i][1]>=p[p.length-1][1])p.push(top[i])}return p};
  const FL=[faceLine(1),faceLine(-1)];
  const surf=(end,y)=>{const p=FL[end>0?0:1];let k=p.length-2;for(let i=0;i<p.length-1;i++)if(y<=p[i+1][1]){k=i;break}const a=p[k],b=p[k+1];const u=clamp((y-a[1])/((b[1]-a[1])||1),0,1);
    let dx=b[0]-a[0],dy=b[1]-a[1];const l=Math.hypot(dx,dy)||1;let nx=dy/l,ny=-dx/l;if(end<0){nx=-nx;ny=-ny}return{x:a[0]+dx*u,y:a[1]+dy*u,nx,ny}};
  const flatZ=(end,y)=>(Wd/2-bev)*zHalf(end*L/2*0.99,y)-0.03;   // half width of the flat part of the nose/tail
  const faceM=(end,y,z,d,out)=>{const f=surf(end,y),off=SO+out-d/2;return tm(f.x+f.nx*off,f.y+f.ny*off,z,0,1,1,1,Math.atan2(f.ny,f.nx))};
  const onFace=(end,y,z,w,h,d,col,grp,out)=>P.push({g:new THREE.BoxGeometry(d,h,w),color:col,m:faceM(end,y,z,d,out===undefined?0.01:out),grp});
  const archTop=x=>{let t=cl;for(const wx of[wfx,wrx]){const u=x-wx;if(Math.abs(u)<R)t=Math.max(t,wr+Math.sqrt(R*R-u*u))}return t};
  const clearOfArch=(y,x0,x1)=>{const out=[];let cur=x0;for(const wx of[wrx,wfx]){const hw=y>=wr+R?0:y>wr?Math.sqrt(R*R-(y-wr)*(y-wr)):R;if(!hw)continue;const a0=wx-hw-0.04,a1=wx+hw+0.04;if(a1<cur||a0>x1)continue;if(a0>cur)out.push([cur,a0]);cur=Math.max(cur,a1)}if(cur<x1)out.push([cur,x1]);return out.filter(q=>q[1]-q[0]>0.08)};
  // a strip along the side that hugs the body (bends in where the body narrows towards the ends)
  const sideStrip=(x0,x1,y,h,col,grp,proud)=>{for(const[a0,a1]of clearOfArch(y-h/2,x0,x1)){const n=Math.max(1,Math.ceil((a1-a0)/0.25));for(let i=0;i<n;i++){const xa=a0+(a1-a0)*i/n,xb=a0+(a1-a0)*(i+1)/n,za=zAt(xa,y)+(proud||0.006),zb=zAt(xb,y)+(proud||0.006);
      for(const sd of[1,-1]){const ln=Math.hypot(xb-xa,zb-za)+0.004;P.push({g:new THREE.BoxGeometry(ln,h,0.012),color:col,m:tm((xa+xb)/2,y,sd*(za+zb)/2,Math.atan2(-sd*(zb-za),xb-xa)),grp:grp||0})}}}};
  // bumpers and sills
  {const fz=flatZ(1,cl+0.1),rz=flatZ(-1,cl+0.12);onFace(1,cl+0.1,0,2*fz+0.04,0.16,0.16,o.dark,2,0.05);onFace(-1,cl+0.13,0,2*rz+0.04,0.2,0.16,o.dark,2,0.05)}
  sideStrip(-L/2+0.25,L/2-0.25,cl+0.06,0.1,o.dark,2,0.01);
  const noseY=top[1][1];if(ty!=='super'){const gy=Math.min(noseY-0.06,(cl+noseY)/2+0.06);onFace(1,gy,0,Wd*(ty==='suv'||ty==='polsuv'?0.5:0.36),Math.max(0.08,Math.min(0.16,noseY-cl-0.24)),0.04,'#0f1012',2,0.006)}
  // lamps: housing + lens in front, red lamps at the back; sized to the flat part of the face
  // a lamp must lie on one flat facet of the nose/tail profile: otherwise its upper or lower edge stands off the body where the profile bends
  const fitY=(end,y,h)=>{const p=FL[end>0?0:1];let k=p.length-2;for(let i=0;i<p.length-1;i++)if(y<=p[i+1][1]){k=i;break}const a=p[k],b=p[k+1],sl=Math.hypot(b[0]-a[0],b[1]-a[1])||1,u=(y-a[1])/((b[1]-a[1])||1)*sl,m=0.02;
    const hh=Math.max(0.05,Math.min(h,sl-2*m)),uc=clamp(u,m+hh/2,sl-m-hh/2);return[a[1]+(b[1]-a[1])*uc/sl,hh]};
  const[ly,hF]=fitY(1,pr.lampY,(ty==='super'?0.07:0.11)+0.04),hh=hF-0.04,hzF=flatZ(1,ly),bw=0.085,hw=Math.min(0.4,hzF*0.55-bw),hz=hzF-0.03-bw-hw/2,bzF=hzF-0.03-bw/2;
  // light clusters sit almost flush (1 cm proud): headlight lens with the indicator beside it, on the outside
  if(!dead)for(const sd of[1,-1]){onFace(1,ly,sd*(hz+bw/2),hw+bw+0.05,hh+0.04,0.02,'#2a2c30',2,0.004);onFace(1,ly,sd*hz,hw,hh,0.02,'#fff6dc',3,0.008);onFace(1,ly,sd*bzF,bw-0.01,hh,0.02,'#d9a441',3,0.008)}
  const[tY,tH]=fitY(-1,pr.tailY,0.15),tzF=flatZ(-1,tY),bwR=0.09,tw=Math.min(0.4,tzF*0.55-bwR),tz=tzF-0.03-bwR-tw/2,bzR=tzF-0.03-bwR/2;
  for(const sd of[1,-1]){onFace(-1,tY,sd*(tz+bwR/2),tw+bwR+0.03,tH+0.01,0.02,'#2a1a1a',2,0.004);onFace(-1,tY,sd*tz,tw,tH-0.02,0.02,dead?'#2a1515':'#8c1216',3,0.008);onFace(-1,tY,sd*bzR,bwR-0.01,tH-0.02,0.02,dead?'#2a2015':'#a8641c',3,0.008)}
  // number plates
  if(!dead){const fy=cl+0.2,ry=Math.max(cl+0.2,tY-0.26);onFace(1,fy,0,0.52,0.11,0.02,'#f1f1ec',3,0.012);onFace(1,fy,0.22,0.06,0.11,0.02,'#2a48a8',3,0.016);onFace(-1,ry,0,0.52,0.11,0.02,'#f1f1ec',3,0.012);onFace(-1,ry,0.22,0.06,0.11,0.02,'#2a48a8',3,0.016)}
  // mirrors: on a stalk at the front corner of the side window
  {const mx=top[pr.ws[0]][0]-0.16,my=beltY+0.07,zb=zAt(mx,beltY);for(const sd of[1,-1]){B(mx,my-0.02,sd*(zb+0.02),0.07,0.035,0.08,'#141518',2);B(mx-0.02,my+0.02,sd*(zb+0.09),0.11,0.09,0.11,o.body,0);B(mx-0.072,my+0.02,sd*(zb+0.09),0.012,0.07,0.09,'#6d7884',1)}}
  // door seams (they stop above the wheel arches) and handles
  const seam=shadeHex(o.body,-0.4);const sx=[X(pr.win[0]-0.05)];for(const d of pr.pil)sx.push(X(d));if(!pr.van&&!pr.pil.length)sx.push(X(pr.win[3]+0.02));
  for(const x of sx){const y0=Math.max(cl+0.12,archTop(x)+0.04),y1=beltY-0.06;if(y1-y0<0.1)continue;for(const sd of[1,-1]){B(x,(y0+y1)/2,sd*(zAt(x,(y0+y1)/2)+0.004),0.02,y1-y0,0.01,seam,0);B(x-0.32,beltY-0.1,sd*(zAt(x-0.32,beltY-0.1)+0.01),0.16,0.035,0.02,'#2a2c30',2)}}
  // exhaust pipe under the rear bumper
  {const f=surf(-1,cl+0.06);B(f.x-0.02,cl+0.04,-(flatZ(-1,cl)-0.25),0.2,0.07,0.07,'#3a3b3e',2)}
  // markings
  const U=o.U;
  if(c.cop&&!dead&&(ty==='polizei'||ty==='polsuv')){const y=(cl+beltY)/2+0.04;sideStrip(-L/2+0.2,L/2-0.2,y,0.2,'#1f4fbf',0);sideStrip(-L/2+0.2,L/2-0.2,y+0.15,0.035,'#f4f4f0',0,0.008);
    const rx=X(pr.win[1]+0.5);B(rx,hY(pr.win[1]+0.5)+SO+0.004,0,0.6,0.012,Wd*0.4,'#1f4fbf',0)}
  if(ty==='krankenwagen'&&!dead){sideStrip(-L/2+0.3,L/2-1.4,1.0,0.24,'#d42a22',0);sideStrip(-L/2+0.3,L/2-1.4,1.36,0.08,'#f2b705',0);B(-0.8,H+SO+0.008,0,1.0,0.02,0.28,'#d42a22',0);B(-0.8,H+SO+0.008,0,0.28,0.02,1.0,'#d42a22',0)}
  if(ty==='taxi'&&!dead){const tx=X(2.7);B(tx,hY(2.7)+SO+0.11,0,0.35,0.22,0.7,'#f7d24a',3)}
  if((ty==='suv'||ty==='polsuv'))for(const sd of[1,-1]){const rx=X(3.2);B(rx,H+SO+0.03,sd*(zAt(rx,H)-0.2),2.2,0.05,0.05,'#16171a',2)}
  if(c.label==='SEK'&&!dead)B(X(3.2),H+SO+0.015,0,L*0.4,0.03,Wd*0.55,'#e9eef5',0);
  // workshop looks
  if(!pr.van){const carbon='#141518';
    // where a spoiler goes: on the boot lid, or at the end of the roof on a hatchback
    const dB=L-0.35,yB=hY(dB);const hatch=yB>beltY+0.22;const sp=hatch?{x:top[pr.rw[0]][0]-0.12,y:top[pr.rw[0]][1]+SO}:{x:X(dB),y:yB+SO};
    if(U.spoiler===1)T(sp.x,sp.y-0.01,0,0.5,0.07,(flatZ(-1,sp.y)+bev)*2-0.06,0.0,0.12,0.02,dead?o.dark:o.body,0);
    if(U.spoiler===2){const zw=flatZ(-1,sp.y)+bev;for(const sd of[1,-1])B(sp.x-0.05,sp.y+0.19,sd*(zw-0.28),0.12,0.4,0.06,carbon,2);T(sp.x-0.05,sp.y+0.39,0,0.62,0.07,zw*2+0.1,0.08,0.02,0,carbon,2);for(const sd of[1,-1])B(sp.x-0.05,sp.y+0.41,sd*(zw+0.06),0.66,0.2,0.03,dead?o.dark:o.body,0)}
    if(U.kit){onFace(1,cl+0.02,0,2*flatZ(1,cl)+0.1,0.05,0.3,carbon,2,0.14);sideStrip(-L/2+0.4,L/2-0.4,cl+0.05,0.13,shadeHex(o.body,-0.3),0,0.035);
      onFace(-1,cl+0.06,0,2*flatZ(-1,cl)-0.1,0.1,0.18,carbon,2,0.08);for(const zz of[-0.45,-0.15,0.15,0.45])onFace(-1,cl+0.1,zz*flatZ(-1,cl)*1.6,0.03,0.12,0.16,carbon,2,0.1)}
    if(U.stripes&&!dead){const sc=new THREE.Color(o.body).getHSL({h:0,s:0,l:0}).l>0.55?'#17181b':'#f4f2ea';
      for(let i=1;i<top.length-2;i++){if(i===pr.ws[0]||(pr.rw&&i===pr.rw[0]))continue;const a=top[i],b=top[i+1];const dx=a[0]-b[0],dy=b[1]-a[1];const len=Math.hypot(dx,dy);if(len<0.15)continue;
        const ang=Math.atan2(-dy,dx),nx=Math.sin(ang)*-1,ny=Math.cos(ang);   // outward normal of this segment
        for(const zz of[-0.16,0.16]){const m=tm((a[0]+b[0])/2+nx*(SO+0.006),(a[1]+b[1])/2+ny*(SO+0.006),zz,0,1,1,1,ang);P.push({g:new THREE.BoxGeometry(len,0.012,0.18),color:sc,m,grp:0})}}}}
  // what the light overlays need: the exact pose of every lamp
  const lampBox=(end,y,z,w,h,d,out)=>{const g=new THREE.BoxGeometry(d,h,w);g.applyMatrix4(faceM(end,y,z,d,out));return g};
  const lamp={H:H+SO,tailY:tY,lampY:ly,clear:cl,
    tails:sd=>lampBox(-1,tY,sd*tz,tw,tH-0.02,0.012,0.011),heads:sd=>lampBox(1,ly,sd*hz,hw,hh,0.012,0.011),
    blinkF:sd=>lampBox(1,ly,sd*bzF,bw-0.01,hh,0.012,0.011),blinkR:sd=>lampBox(-1,tY,sd*bzR,bwR-0.01,tH-0.02,0.012,0.011),
    glow:(end,sd)=>{const f=end>0?surf(1,ly):surf(-1,tY);return{x:f.x+f.nx*(SO+0.06),y:f.y+f.ny*(SO+0.06),z:sd*(end>0?hz:tz)}}};
  // wheels (instanced, spinning, the front ones steer)
  {const tw=ty==='suv'||ty==='polsuv'||pr.van?0.28:0.25;for(const x of[wfx,wrx]){let k=1;for(let q=-1;q<=1;q+=0.5)k=Math.min(k,zHalf(x+q*wr,wr));   // tyres tucked inside the (narrowing) body
      const zo=Math.min(Wd/2-0.16,(Wd/2-bev*0.6)*k-tw/2+0.005);for(const sd of[1,-1])wheel(x,sd*zo,wr,tw)}}
  return lamp;
}
// boats: a lofted hull (sections from the bow to the transom, round bilge or a V), then per type the deck, cockpit, canopy, sails or decks
function boatGeo(c,P,dead){const ty=c.type,t=c.t,L=t.len,Wd=t.wid,PI=Math.PI;const add=(g,color,grp,m)=>P.push({g,color,m:m||null,grp:grp||0});const B=(x,y,z,lx,ly,lz,col,grp,ry,rz)=>add(new THREE.BoxGeometry(lx,ly,lz),col,grp,tm(x,y,z,ry||0,1,1,1,rz||0));
  const D={ruderboot:{f:0.44,d:0.26,n:2.3,v:0.8},elektroboot:{f:0.62,d:0.38,n:2.5,v:0.9},motorboot:{f:0.6,d:0.42,n:1.7,v:0.6},segelboot:{f:0.55,d:0.5,n:1.9,v:0.75},schiff:{f:1.5,d:1.4,n:3.2,v:0.95}}[ty]||{f:0.5,d:0.35,n:2,v:0.8};
  const hullC=dead?'#2a2724':ty==='motorboot'?'#8a4520':c.color,woodC=dead?'#2a2724':'#9a6b42',dk='#2a2b2e',cream='#efe7d4',chrome='#c9ced3';
  const g=x=>D.f*(1+0.28*smooth(0.15,0.5,x/L));   // the sheer rises towards the bow
  const W2=Wd/2,K=keySec([[L/2,g(L/2)*2-D.f*0.75,D.f*0.75,0.03,2],[L*0.42,g(L*0.42)*2+D.d*0.2,-D.d*0.2,W2*0.42,D.n*0.8],[L*0.3,g(L*0.3)*2+D.d*0.7,-D.d*0.7,W2*0.78,D.n],[L*0.1,g(L*0.1)*2+D.d,-D.d,W2*0.98,D.n],
    [-L*0.2,g(-L*0.2)*2+D.d,-D.d,W2,D.n],[-L*0.42,g(-L*0.42)*2+D.d*0.85,-D.d*0.85,W2*0.95,D.n],[-L/2,g(-L/2)*2+D.d*0.6,-D.d*0.6,W2*(ty==='ruderboot'?0.62:0.88),D.n]]);
  const F=(x,a)=>secP(K,x,a);const xs=[];for(let k=0;k<=8;k++)xs.push(L/2-L*0.25*Math.pow(k/8,1.4));for(let k=1;k<=12;k++)xs.push(L/4-L*0.75*k/12);
  add(surfGrid(F,xs,linA(PI/2,3*PI/2,16),0),hullC,0);
  // a stripe along the gunwale and the transom
  const stC=dead?'#222':ty==='motorboot'?'#e9e1cc':ty==='schiff'?'#1f4f8a':'#2f5f8a';
  for(const[a0,a1]of[[PI/2+0.02,PI/2+0.16],[3*PI/2-0.16,3*PI/2-0.02]])add(surfGrid(F,xs,linA(a0,a1,2),0.006),stC,0);
  const tp=linA(PI/2,3*PI/2,16).map(a=>F(-L/2,a));add(fanCap(tp,[-1,0,0]),hullC,0);
  const gun=sd=>xs.map(x=>{const p=F(x,sd>0?PI/2:3*PI/2);return new THREE.Vector3(p[0],p[1],p[2])});
  const deckAt=x=>{const p=F(x,PI/2);return{y:p[1],w:Math.abs(p[2])}};
  const deck=(col,grp,y0)=>{const pts=[];for(const x of xs){const p=F(x,PI/2);pts.push([p[0],y0===undefined?p[1]:y0,p[2]])}for(let i=xs.length-1;i>=0;i--){const p=F(xs[i],3*PI/2);pts.push([p[0],y0===undefined?p[1]:y0,p[2]])}add(fanCap(pts,[0,1,0]),col,grp||0)};
  const rail=(col,r)=>{for(const sd of[1,-1])add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gun(sd)),24,r||0.05,5),col,0)};
  if(ty==='ruderboot'){
    // open boat: the inside planks, three thwarts, oars in the rowlocks
    add(surfGrid(F,xs.slice(1,-1),linA(PI/2+0.1,3*PI/2-0.1,10),-0.05,p=>[0,-(p[1]-p[3]),-p[2]]),woodC,2);rail('#6b4a2e',0.06);
    for(const x of[L*0.22,-L*0.08,-L*0.36]){const d=deckAt(x);B(x,d.y-0.16,0,0.28,0.05,d.w*2-0.12,'#a57a4e',2)}
    for(const sd of[1,-1]){const d=deckAt(-L*0.05);add(rodGeo([-L*0.05,d.y+0.05,sd*(d.w-0.05)],[-L*0.32,-0.05,sd*(d.w+1.5)],0.04),'#c9a26a',2);B(-L*0.34,-0.06,sd*(d.w+1.6),0.5,0.03,0.16,'#c9a26a',2,0,0)}}
  else if(ty==='elektroboot'){
    deck('#b8946a',0);rail(chrome,0.04);
    for(const x of[L*0.18,-L*0.12]){const d=deckAt(x);B(x,d.y+0.28,0,0.55,0.18,d.w*1.8,cream,2);B(x-0.25,d.y+0.55,0,0.1,0.5,d.w*1.8,cream,2)}
    const top=deckAt(0).y+1.75;for(const x of[L*0.3,-L*0.32])for(const sd of[1,-1]){const d=deckAt(x);add(rodGeo([x,d.y,sd*(d.w-0.12)],[x,top,sd*(d.w-0.12)],0.035),chrome,3)}
    B(0,top+0.04,0,L*0.72,0.08,Wd*0.95,'#ece4cf',2);for(const sd of[1,-1])B(0,top-0.08,sd*Wd*0.475,L*0.72,0.18,0.03,'#1f4f8a',2);
    B(-L*0.47,deckAt(-L*0.45).y-0.2,0,0.3,0.8,0.25,dk,2);B(L*0.32,deckAt(L*0.32).y+0.42,0,0.3,0.5,0.6,dk,2)}
  else if(ty==='motorboot'){
    // mahogany runabout: varnished deck with pale seams, cream leather seats, a chrome-framed windscreen
    deck('#93501f',0);for(const z of[-0.5,0,0.5])B(0,deckAt(0).y+0.01,z*Wd*0.55,L*0.9,0.012,0.04,'#efe3c6',0);
    for(const x of[L*0.05,-L*0.22]){const d=deckAt(x);B(x,d.y-0.05,0,1.0,0.36,d.w*1.7,'#0f0f10',2);B(x-0.1,d.y+0.12,0,0.62,0.18,d.w*1.6,cream,2);B(x-0.42,d.y+0.38,0,0.14,0.55,d.w*1.6,cream,2)}
    const ws=deckAt(L*0.2);add(new THREE.BoxGeometry(0.05,0.42,ws.w*1.85),'#7aa0b8',1,tm(L*0.2,ws.y+0.24,0,0,1,1,1,0.5));B(L*0.2,ws.y+0.44,0,0.05,0.04,ws.w*1.9,chrome,3,0,0.5);
    rail(chrome,0.025);B(-L*0.5,deckAt(-L*0.45).y+0.28,0,0.04,0.6,0.04,chrome,3);B(-L*0.5,deckAt(-L*0.45).y+0.5,0.16,0.02,0.22,0.3,'#ffffff',2);B(-L*0.5,deckAt(-L*0.45).y+0.5,0.16,0.022,0.11,0.3,'#3b78c4',2)}
  else if(ty==='segelboot'){
    deck('#dcd6c8',0);rail(chrome,0.03);const d0=deckAt(L*0.12),top=d0.y+t.ht-0.6;add(rodGeo([L*0.12,d0.y,0],[L*0.12,top,0],0.07),'#d9d9d4',3);add(rodGeo([L*0.12,d0.y+1.1,0],[-L*0.42,d0.y+1.0,0],0.05),'#d9d9d4',3);
    const sail=(pts,z)=>{const s=new THREE.Shape();s.moveTo(pts[0][0],pts[0][1]);for(const p of pts.slice(1))s.lineTo(p[0],p[1]);s.closePath();const gS=new THREE.ExtrudeGeometry(s,{depth:0.03,bevelEnabled:false});gS.translate(0,0,z);return gS};
    add(sail([[L*0.1,d0.y+1.15],[-L*0.4,d0.y+1.1],[L*0.1,top-0.2]],-0.015),dead?'#333':'#f6f5f0',2);add(sail([[L*0.15,d0.y+0.9],[L*0.48,deckAt(L*0.45).y+0.3],[L*0.14,top-1.4]],-0.015),dead?'#333':'#eef2f6',2);
    B(-L*0.2,deckAt(-L*0.2).y-0.1,0,L*0.35,0.25,Wd*0.6,'#3a3b3e',2)}
  else if(ty==='schiff'){
    // passenger ship: two decks, a long saloon with windows, the open upper deck with benches, wheelhouse, funnel, name boards
    deck('#c9c2b2',2);const dy=deckAt(0).y,len=L*0.78,w=Wd*0.86,x0=-L*0.06;
    B(x0,dy+1.25,0,len,2.5,w,'#f4f4f2',0);add(new THREE.BoxGeometry(len*0.96,1.05,w+0.04),'#3b5a74',1,tm(x0,dy+1.45,0));
    B(x0,dy+2.55,0,len+0.4,0.12,w+0.5,'#d9d6cf',0);
    for(const sd of[1,-1]){B(x0,dy+3.1,sd*(w/2+0.2),len+0.4,0.05,0.05,'#d9d9d4',3);for(let x=x0-len/2;x<=x0+len/2;x+=1.6)B(x,dy+2.85,sd*(w/2+0.2),0.05,0.55,0.05,'#d9d9d4',3)}
    for(let x=x0-len/2+1.5;x<x0+len/2-5;x+=2.2)for(const sd of[1,-1])B(x,dy+2.85,sd*w*0.25,0.5,0.4,1.6,'#8a6a4a',2);
    const wx=x0+len/2-2.4;B(wx,dy+3.6,0,3.4,2.0,w*0.62,'#f4f4f2',0);add(new THREE.BoxGeometry(3.42,0.9,w*0.62+0.04),'#3b5a74',1,tm(wx,dy+3.8,0));B(wx,dy+4.65,0,3.8,0.15,w*0.7,'#1f4f8a',0);
    B(x0-len*0.15,dy+3.6,0,1.2,1.8,1.2,'#f4f4f2',0);B(x0-len*0.15,dy+4.6,0,1.25,0.4,1.25,'#1f4f8a',0);
    add(rodGeo([-L/2+1,dy+1,0],[-L/2+1,dy+5,0],0.05),'#d9d9d4',3);B(-L/2+1.35,dy+4.6,0,0.7,0.45,0.02,'#ffffff',2);B(-L/2+1.35,dy+4.6,0.012,0.7,0.22,0.02,'#3b78c4',2)}
  // the waterline: a darker band where the hull meets the water
  return null}
function carGeometry(c){
  const key=carKey(c);let g=carGeoCache.get(key);if(g)return g;
  const t=c.t,L=t.len,Wd=t.wid,H=t.ht,dead=c.dead,worn=!dead&&c.hp<c.maxHp*0.4;
  const U=c.up||{},body=dead?'#2a2724':worn?shadeHex(c.color,-0.25):c.color,glassC=dead?'#111214':U.tint?'#0b0e12':'#2b3946',dark='#18191c',chrome=U.rims==='b'?'#1f2023':U.rims==='g'?'#d4a82a':'#9ca3aa';
  const P=[];const B=(x,y,z,lx,ly,lz,col,grp)=>P.push({g:new THREE.BoxGeometry(lx,ly,lz),color:col,m:tm(x,y,z),grp});
  const T=(x,y,z,L2,H2,W2,inF,inB,inS,col,grp)=>P.push({g:taperBox(L2,H2,W2,inF,inB,inS),color:col,m:tm(x,y,z),grp});
  const ty=c.type;
  const WH=[];const wheel=(x,z,r,w)=>{if(ty!=='motorrad'){WH.push({x,z,r,w});return}const wg=new THREE.CylinderGeometry(r,r,w,12);wg.rotateX(Math.PI/2);P.push({g:wg,color:'#141416',m:tm(x,r,z),grp:2});const rg=new THREE.CylinderGeometry(r*0.58,r*0.58,w+0.02,8);rg.rotateX(Math.PI/2);P.push({g:rg,color:dead?'#333':chrome,m:tm(x,r,z),grp:3})};
  const fin=(lamp)=>{g=mergeGeos(P);g.userData.wheels=WH;g.userData.lamp=lamp||null;g.userData.rim=dead?'#2a2a2a':chrome;carGeoCache.set(key,g);return g};
  const heads=(x,y,zo)=>{if(!dead){B(x,y,zo,0.06,0.14,0.34,'#fff8dc',3);B(x,y,-zo,0.06,0.14,0.34,'#fff8dc',3)}};
  if(c.t.boat){boatGeo(c,P,dead);return fin(null)}
  if(ty==='motorrad'){
    // sport bike: tubular frame, engine with finned cylinders, teardrop tank, fairing with screen, fork, swingarm, exhaust, fenders
    wheel(0.72,0,0.33,0.13);wheel(-0.72,0,0.33,0.15);
    const add=(g2,col,grp,m)=>P.push({g:g2,color:col,m:m||null,grp});const rod=(p0,p1,r0,col,grp,r1)=>add(rodGeo(p0,p1,r0,r1),col,grp);
    const S=(x,y,z,sx,sy,sz,col,grp,rz)=>add(new THREE.SphereGeometry(1,14,10),col,grp,tm(x,y,z,0,sx,sy,sz,rz||0));
    const metal=dead?'#333':'#6f747a';
    for(const sd of[1,-1]){rod([0.56,1.0,sd*0.07],[-0.22,0.86,sd*0.12],0.028,metal,3);rod([0.5,0.92,sd*0.07],[0.12,0.38,sd*0.1],0.026,metal,3);rod([-0.22,0.86,sd*0.12],[-0.25,0.45,sd*0.12],0.028,metal,3);
      rod([-0.22,0.5,sd*0.1],[-0.72,0.33,sd*0.09],0.03,dark,2);rod([0.63,1.07,sd*0.085],[0.73,0.33,sd*0.085],0.025,chrome,3);rod([0.6,1.15,sd*0.085],[0.65,0.9,sd*0.085],0.034,dark,2)}
    add(new THREE.BoxGeometry(0.46,0.3,0.3),'#2a2c30',2,tm(0.02,0.47,0));for(let k=0;k<4;k++)add(new THREE.BoxGeometry(0.3,0.025,0.26),'#3b3e43',2,tm(0.18,0.62+k*0.05,0,0,1,1,1,-0.35));
    {const cv=new THREE.CylinderGeometry(0.12,0.12,0.04,14);cv.rotateX(Math.PI/2);add(cv,chrome,3,tm(-0.02,0.44,0.16))}
    S(0.2,0.99,0,0.3,0.15,0.17,body,0,-0.12);S(0.62,1.04,0,0.24,0.2,0.19,body,0,0.35);S(-0.31,0.92,0,0.3,0.06,0.14,'#141416',2);
    S(-0.72,0.97,0,0.32,0.08,0.11,body,0,0.12);S(0.72,0.6,0,0.2,0.04,0.08,body,0,-0.5);S(-0.78,0.68,0,0.26,0.035,0.08,'#141416',2,0.6);
    add(new THREE.BoxGeometry(0.03,0.22,0.3),glassC,1,tm(0.69,1.27,0,0,1,1,1,-0.75));
    rod([0.58,1.14,-0.36],[0.58,1.14,0.36],0.018,dark,2);for(const sd of[1,-1]){rod([0.58,1.14,sd*0.3],[0.58,1.14,sd*0.38],0.028,'#141416',2);rod([0.62,1.16,sd*0.2],[0.66,1.3,sd*0.3],0.01,dark,2);S(0.66,1.3,sd*0.3,0.02,0.035,0.06,dark,2)}
    rod([0.1,0.32,0.15],[-0.4,0.42,0.17],0.035,chrome,3);rod([-0.4,0.42,0.17],[-0.9,0.56,0.17],0.07,chrome,3,0.06);
    {const dsc=new THREE.CylinderGeometry(0.16,0.16,0.012,16);dsc.rotateX(Math.PI/2);add(dsc,metal,3,tm(0.72,0.33,0.075))}
    add(new THREE.BoxGeometry(0.02,0.1,0.16),'#e9ecef',3,tm(-0.98,0.72,0,0,1,1,1,0.3));
    if(!dead)add(new THREE.BoxGeometry(0.05,0.11,0.15),'#fff8dc',3,tm(0.85,1.0,0,0,1,1,1,0.3));
    return fin();
  }
  if(ty==='miltruck'||ty==='bus'||ty==='bierlaster'||ty==='feuerwehr')return fin(heavyBody(c,P,B,T,wheel,{body,glassC,dark,chrome,dead,U}));
  if(PROF[ty])return fin(carBody2(c,P,B,T,wheel,{body,glassC,dark,chrome,dead,U}));
  const sport=ty==='sport'||ty==='super',suv=ty==='suv'||ty==='polsuv',van=ty==='transporter'||ty==='krankenwagen';
  const clear=ty==='super'?0.2:sport?0.26:suv?0.46:0.32,bh=ty==='super'?0.42:sport?0.5:suv?0.7:0.58;   // ground clearance, body height
  if(van){
    const tall=ty==='krankenwagen';
    T(0,clear,0,L,1.05,Wd,0.25,0.05,0.04,body,0);
    B(tall?-0.5:-0.35,clear+1.05+(tall?0.9:0.55),0,L-(tall?1.4:0.9),tall?1.8:1.1,Wd-0.04,body,0);
    T(L/2-0.62,clear+1.05,0,0.9,1.0,Wd-0.12,0.55,0,0.08,glassC,1);
    if(!tall){B(-0.35,clear+1.5,Wd/2-0.01,L*0.12,0.5,0.03,glassC,1);B(-0.35,clear+1.5,-(Wd/2-0.01),L*0.12,0.5,0.03,glassC,1)}
    else{for(const sd of[1,-1]){B(-0.2,clear+0.95,sd*(Wd/2+0.005),L-0.4,0.26,0.02,'#d42a22',0);B(-0.2,clear+1.32,sd*(Wd/2+0.005),L-0.4,0.08,0.02,'#f2b705',0)}B(-0.7,H+0.01,0,1.0,0.02,0.28,'#d42a22',0);B(-0.7,H+0.01,0,0.28,0.02,1.0,'#d42a22',0)}
  }else{
    T(0,clear,0,L,bh,Wd,ty==='super'?0.5:0.22,0.12,0.06,body,0);                                // lower body
    const cl=ty==='super'?L*0.34:sport?L*0.4:suv?L*0.56:L*0.5,cx=ty==='super'?-L*0.12:sport?-L*0.08:suv?-L*0.06:-L*0.05,chh=H-clear-bh-0.06;
    T(cx,clear+bh,0,cl,chh,Wd-0.12,cl*(suv?0.22:0.36),cl*(suv?0.08:0.2),suv?0.1:0.16,glassC,1);               // glasshouse
    T(cx-cl*0.04,clear+bh+chh-0.02,0,cl*(suv?0.68:0.5),0.07,Wd-0.48,0.05,0.05,0.04,dead?'#333':shadeHex(body,0.05),0); // roof
    B(cx+cl*0.02,clear+bh+chh*0.5,Wd/2-0.17,0.12,chh*0.9,0.04,body,0);B(cx+cl*0.02,clear+bh+chh*0.5,-(Wd/2-0.17),0.12,chh*0.9,0.04,body,0); // B-pillars
    if(sport)B(-L/2+0.22,clear+bh+(ty==='super'?0.3:0.18),0,0.3,0.06,Wd-0.16,dark,2),B(-L/2+0.3,clear+bh+0.1,Wd/2-0.3,0.06,0.22,0.06,dark,2),B(-L/2+0.3,clear+bh+0.1,-(Wd/2-0.3),0.06,0.22,0.06,dark,2);
    if(ty==='super')for(const sd of[1,-1])B(-L*0.1,clear+0.3,sd*(Wd/2+0.004),L*0.22,0.2,0.02,dark,2);
    if(suv)for(const sd of[1,-1])B(cx,H+0.05,sd*(Wd/2-0.3),cl*0.7,0.05,0.05,dark,2);
  }
  // bumpers, grille, skirts, mirrors, plates
  B(L/2-0.04,clear+0.12,0,0.14,0.24,Wd-0.06,dark,2);B(-L/2+0.04,clear+0.12,0,0.14,0.24,Wd-0.06,dark,2);
  B(L/2-0.005,clear+0.36,0,0.04,0.14,Wd*0.42,dark,2);
  B(0,clear+0.04,Wd/2-0.02,L*0.6,0.1,0.04,dark,2);B(0,clear+0.04,-(Wd/2-0.02),L*0.6,0.1,0.04,dark,2);
  if(!van){const mx=sport?L*0.12:L*0.15,my=clear+bh+0.12;B(mx,my,Wd/2+0.08,0.14,0.1,0.16,body,0);B(mx,my,-(Wd/2+0.08),0.14,0.1,0.16,body,0)}
  B(L/2+0.01,clear+0.15,0,0.02,0.11,0.5,'#e9e9e2',3);B(-L/2-0.01,clear+0.2,0,0.02,0.11,0.5,'#e9e9e2',3);
  // door seams
  B(L*0.05,clear+bh*0.55,Wd/2+0.002,0.03,bh*0.75,0.01,shadeHex(body,-0.35),0);B(L*0.05,clear+bh*0.55,-(Wd/2+0.002),0.03,bh*0.75,0.01,shadeHex(body,-0.35),0);
  // wheels with rims
  const wr=suv?0.4:0.34;for(const sx of[1,-1])for(const sz of[1,-1])wheel(sx*(L/2-0.82),sz*(Wd/2-0.1),wr,suv?0.3:0.24);
  heads(L/2-0.02,clear+0.38,Wd/2-0.28);
  if(c.cop&&!dead&&(ty==='polizei'||ty==='polsuv')){B(0,clear+0.38,Wd/2+0.004,L*0.82,0.16,0.02,'#2a5bd7',0);B(0,clear+0.38,-Wd/2-0.004,L*0.82,0.16,0.02,'#2a5bd7',0);B(L*0.3,clear+bh+0.002,0,L*0.3,0.01,Wd*0.5,'#2a5bd7',0)}
  if(ty==='taxi'&&!dead)B(-L*0.06,H+0.13,0,0.35,0.22,0.7,'#f7d24a',3);
  if(c.label==='SEK'&&!dead){B(0,2.46,0,L*0.6,0.03,Wd*0.6,'#e9eef5',0)}
  // workshop looks: spoiler / GT wing, body kit, racing stripes
  if(!van){const top=clear+bh,carbon='#141518';
    if(U.spoiler===1)T(-L/2+0.3,top,0,0.5,0.07,Wd-0.3,0.0,0.12,0.02,dead?dark:body,0);
    if(U.spoiler===2){for(const sd of[1,-1])B(-L/2+0.42,top+0.2,sd*(Wd/2-0.42),0.12,0.4,0.06,carbon,2);T(-L/2+0.4,top+0.4,0,0.62,0.07,Wd-0.12,0.08,0.02,0,carbon,2);for(const sd of[1,-1])B(-L/2+0.4,top+0.42,sd*(Wd/2-0.05),0.66,0.2,0.03,dead?dark:body,0)}
    if(U.kit){B(L/2+0.06,clear+0.02,0,0.3,0.05,Wd+0.04,carbon,2);for(const sd of[1,-1])B(0,clear+0.05,sd*(Wd/2+0.03),L*0.62,0.13,0.07,shadeHex(body,-0.3),0);B(-L/2-0.04,clear+0.06,0,0.18,0.1,Wd-0.3,carbon,2);for(const zz of[-0.45,-0.15,0.15,0.45])B(-L/2-0.08,clear+0.1,zz*Wd/1.8,0.16,0.12,0.03,carbon,2);
      for(const sx of[1,-1])for(const sz of[1,-1])B(sx*(L/2-0.82),clear+0.42,sz*(Wd/2+0.01),0.95,0.08,0.06,carbon,2)}
    if(U.stripes&&!dead){const sc=new THREE.Color(body).getHSL({h:0,s:0,l:0}).l>0.55?'#17181b':'#f4f2ea';const cl2=ty==='super'?L*0.34:sport?L*0.4:suv?L*0.56:L*0.5,cx2=ty==='super'?-L*0.12:sport?-L*0.08:suv?-L*0.06:-L*0.05,chh2=H-clear-bh-0.06;
      for(const zz of[-0.16,0.16]){B(cx2+cl2/2+(L/2-cx2-cl2/2)/2,top+0.006,zz,L/2-cx2-cl2/2,0.012,0.18,sc,0);B(cx2-cl2/2+(-L/2-cx2+cl2/2)/2,top+0.006,zz,cx2-cl2/2+L/2,0.012,0.18,sc,0);B(cx2-cl2*0.04,top+chh2+0.056,zz,cl2*(suv?0.68:0.5),0.012,0.18,sc,0)}}}
  return fin();
}
const riderGeo=mergeGeos([{g:new THREE.BoxGeometry(0.34,0.62,0.44),color:'#ffffff',m:tm(-0.25,1.25,0,0,1,1,1,-0.35)},{g:new THREE.BoxGeometry(0.5,0.16,0.14),color:'#ffffff',m:tm(0.12,1.28,0.2,0,1,1,1,-0.5)},{g:new THREE.BoxGeometry(0.5,0.16,0.14),color:'#ffffff',m:tm(0.12,1.28,-0.2,0,1,1,1,-0.5)},
  {g:new THREE.BoxGeometry(0.5,0.18,0.16),color:'#2a3048',m:tm(-0.05,0.86,0.17)},{g:new THREE.BoxGeometry(0.5,0.18,0.16),color:'#2a3048',m:tm(-0.05,0.86,-0.17)},{g:new THREE.BoxGeometry(0.14,0.5,0.14),color:'#2a3048',m:tm(0.2,0.62,0.22)},{g:new THREE.BoxGeometry(0.14,0.5,0.14),color:'#2a3048',m:tm(0.2,0.62,-0.22)},
  {g:new THREE.SphereGeometry(0.19,10,8),color:'#1d1f22',m:tm(-0.08,1.7,0)}]);
const blinkMat=new THREE.MeshBasicMaterial({color:'#ffa51f'});
// lamp overlay geometries per car shape (cached with the body geometry's lamp info)
function lampGeo(c,kind,lp){lp.cache=lp.cache||{};if(lp.cache[kind])return lp.cache[kind];let g;
  if(kind==='tails')g=mergeGeos([{g:lp.tails(1),color:'#fff'},{g:lp.tails(-1),color:'#fff'}]);
  else{const sd=kind==='blinkL'?-1:1;g=mergeGeos([{g:lp.blinkF(sd),color:'#fff'},{g:lp.blinkR(sd),color:'#fff'}])}
  return lp.cache[kind]=g}
const tailGeo=mergeGeos([{g:new THREE.BoxGeometry(0.06,0.14,0.34),color:'#fff',m:tm(0,0,0.62)},{g:new THREE.BoxGeometry(0.06,0.14,0.34),color:'#fff',m:tm(0,0,-0.62)}]);
const barGeoL=new THREE.BoxGeometry(0.3,0.16,0.55),barGeoR=new THREE.BoxGeometry(0.3,0.16,0.55);
// crash damage: bend the body where it was hit (front/back pushed in, hood buckled, doors dented), scrape the paint, shatter glass
const dentKey=c=>{const d=c.dmg;if(!d||c.t.bike)return'';const q=[0,1,2,3].map(i=>Math.round(d[i]*6));return q.some(v=>v>0)?'|'+q.join('')+Math.round((d[4]||0)*3)+Math.round((d[5]||0)*3):''};
function dentGeometry(base,c){
  const g=base.clone(),pos=g.attributes.position,col=g.attributes.color.clone();g.setAttribute('color',col);const d=c.dmg,L2=c.t.len/2,W2=c.t.wid/2,H=c.t.ht;
  const zf=Math.min(c.t.len*0.34,1.7),zs=W2*0.85,seed=(c.id|0)*7.13+1;
  const hsh=(x,y,z)=>{const v=Math.sin(Math.round(x*16)*12.9898+Math.round(y*16)*78.233+Math.round(z*16)*37.719+seed)*43758.5453;return v-Math.floor(v)-0.5};
  let glassS=-1,glassE=-1;for(const gr of g.groups)if(gr.materialIndex===1){glassS=gr.start;glassE=gr.start+gr.count}
  for(let i=0;i<pos.count;i++){const x0=pos.getX(i),y0=pos.getY(i),z0=pos.getZ(i);let x=x0,y=y0,z=z0,scr=0;const yr=Math.max(0,Math.min(1,y0/H)),h=hsh(x0,y0,z0),h2=hsh(z0,x0,y0);
    if(d[0]>0&&x0>L2-zf){const t=(x0-(L2-zf))/zf,k=d[0]*t;x-=k*0.85*t;y-=d[0]*0.34*t*yr;y+=h*0.22*k;z+=h2*0.16*k;z*=1-d[0]*0.07*t;scr=Math.max(scr,k)}
    if(d[1]>0&&x0<-L2+zf){const t=(-L2+zf-x0)/zf,k=d[1]*t;x+=k*0.7*t;y-=d[1]*0.24*t*yr;y+=h*0.18*k;z+=h2*0.14*k;z*=1-d[1]*0.06*t;scr=Math.max(scr,k)}
    if(d[2]>0&&z0<-W2+zs){const t=(-W2+zs-z0)/zs,b=Math.exp(-Math.pow((x0/L2-(d[4]||0))/0.5,2)),k=d[2]*t*b;z+=k*0.46;y-=k*0.1;x+=h*0.14*k;y+=h2*0.11*k;scr=Math.max(scr,k)}
    if(d[3]>0&&z0>W2-zs){const t=(z0-(W2-zs))/zs,b=Math.exp(-Math.pow((x0/L2-(d[5]||0))/0.5,2)),k=d[3]*t*b;z-=k*0.46;y-=k*0.1;x+=h*0.14*k;y+=h2*0.11*k;scr=Math.max(scr,k)}
    pos.setXYZ(i,x,y,z);
    if(scr>0.05){const isGlass=i>=glassS&&i<glassE;if(isGlass&&scr>0.35){const w=0.55+h*0.3;col.setXYZ(i,w,w*1.03,w*1.06)}else if(!isGlass){const f=1-Math.min(0.42,scr*0.45)+h*0.08*scr;col.setXYZ(i,col.getX(i)*f,col.getY(i)*f,col.getZ(i)*f)}}}
  g.computeVertexNormals();g.computeBoundingSphere();return g}
function carBodyGeo(c){const base=carGeometry(c);return dentKey(c)?dentGeometry(base,c):base}
const carObjs=new Map();
function carObj(c){
  let o=carObjs.get(c.id);
  const key=carKey(c)+dentKey(c);
  if(o&&o.key!==key){if(o.dented)o.body.geometry.dispose();o.body.geometry=carBodyGeo(c);o.dented=!!dentKey(c);o.key=key;{const lp=(carGeometry(c).userData||{}).lamp;if(lp&&lp.tails&&!c.t.bike){o.tail.geometry=lampGeo(c,'tails',lp);if(o.blinkL){o.blinkL.geometry=lampGeo(c,'blinkL',lp);o.blinkR.geometry=lampGeo(c,'blinkR',lp)}}}if(o.barL&&(c.dead||!((c.cop&&!c.mil)||c.t.emerg))){o.sus.remove(o.barL,o.barR,o.sirB,o.sirR);o.barL=o.barR=null}}
  if(o)return o;
  const g=new THREE.Group();const sus=new THREE.Group();g.add(sus);const body=new THREE.Mesh(carBodyGeo(c),carMats);body.castShadow=true;body.receiveShadow=true;sus.add(body);
  const clear=c.type==='sport'?0.26:0.32;
  const ud=carGeometry(c).userData||{},lp=ud.lamp;
  // brake/reverse lamps and the night glow sit exactly on the body's lamps (same pose), inside the sprung group
  let tail;if(lp&&lp.tails){tail=new THREE.Mesh(lampGeo(c,'tails',lp),tailOff)}else{tail=new THREE.Mesh(tailGeo,tailOff);tail.position.set(-c.t.len/2-0.01,clear+0.42,0);tail.scale.set(1,1,(c.t.wid/2-0.3)/0.62)}sus.add(tail);
  const beam=new THREE.Mesh(beamGeo,beamMat);beam.position.set(c.t.len/2-0.2,0.12,0);beam.renderOrder=4;g.add(beam);
  const gl1=new THREE.Mesh(glareGeo,glareMat),gl2=new THREE.Mesh(glareGeo,glareMat),tg1=new THREE.Mesh(tailGlowGeo,tailGlowMat),tg2=new THREE.Mesh(tailGlowGeo,tailGlowMat);
  if(lp&&lp.glow){const a=lp.glow(1,1),b=lp.glow(1,-1),r1=lp.glow(-1,1),r2=lp.glow(-1,-1);gl1.position.set(a.x,a.y,a.z);gl2.position.set(b.x,b.y,b.z);tg1.position.set(r1.x,r1.y,r1.z);tg2.position.set(r2.x,r2.y,r2.z)}
  else{const gy=clear+0.4;gl1.position.set(c.t.len/2+0.05,gy,c.t.wid/2-0.33);gl2.position.set(c.t.len/2+0.05,gy,-(c.t.wid/2-0.33));tg1.position.set(-c.t.len/2-0.06,clear+0.42,c.t.wid/2-0.28);tg2.position.set(-c.t.len/2-0.06,clear+0.42,-(c.t.wid/2-0.28))}
  gl1.rotation.y=gl2.rotation.y=Math.PI/2;tg1.rotation.y=tg2.rotation.y=-Math.PI/2;sus.add(gl1,gl2,tg1,tg2);
  if(c.t.bike){sus.remove(tail,gl1,gl2,tg1,tg2);g.remove(beam);tail.geometry=tailGeo;tail.position.set(-1.0,0.8,0);tail.scale.set(1,0.4,0.16);body.add(tail);beam.position.set(0.9,0.12,0);beam.scale.set(0.8,1,0.5);body.add(beam);
    gl1.position.set(0.86,0.95,0);body.add(gl1);tg1.position.set(-1.03,0.8,0);tg1.scale.set(0.6,0.6,0.6);body.add(tg1)}
  const lights=c.t.bike?[beam,gl1,tg1]:[beam,gl1,gl2,tg1,tg2];
  let barL=null,barR=null,sirB=null,sirR=null;if((c.cop&&!c.mil)||c.t.emerg){barL=new THREE.Mesh(barGeoL,blueOff);barR=new THREE.Mesh(barGeoR,blueOff);const y=c.t.ht+0.1;
    const bx=lp&&lp.tails?-c.t.len*0.08:-c.t.len*0.04,by=lp&&lp.tails?lp.H+0.08:y;barL.position.set(bx,by,0.32);barR.position.set(bx,by,-0.32);sus.add(barL,barR);
    sirB=new THREE.Mesh(sirenGeo,sirenGlowB);sirB.position.set(0,0.16,2.2);sirR=new THREE.Mesh(sirenGeo,c.t.emerg?sirenGlowB:sirenGlowR);sirR.position.set(0,0.16,-2.2);sirB.renderOrder=sirR.renderOrder=4;sus.add(sirB,sirR)}
  let blinkL=null,blinkR=null;if(!c.t.bike){
    if(lp&&lp.blinkF){blinkL=new THREE.Mesh(lampGeo(c,'blinkL',lp),blinkMat);blinkR=new THREE.Mesh(lampGeo(c,'blinkR',lp),blinkMat)}
    else{const L2=c.t.len/2,W2=c.t.wid/2,fy=clear+0.4,ry=clear+0.42;const bg=sd=>mergeGeos([{g:new THREE.BoxGeometry(0.06,0.07,0.14),color:'#fff',m:tm(L2-0.02,fy,sd*(W2-0.1))},{g:new THREE.BoxGeometry(0.06,0.07,0.14),color:'#fff',m:tm(-L2+0.02,ry,sd*(W2-0.1))}]);blinkL=new THREE.Mesh(bg(-1),blinkMat);blinkR=new THREE.Mesh(bg(1),blinkMat)}
    blinkL.visible=blinkR.visible=false;blinkL.renderOrder=blinkR.renderOrder=4;sus.add(blinkL,blinkR)}
  let bomb=null;if(c.bomb){bomb=new THREE.Mesh(new THREE.SphereGeometry(0.22,8,6),redOn);bomb.position.set(0,(lp&&lp.H||c.t.ht)+0.22,0);sus.add(bomb)}
  let rider=null;if(c.t.bike){rider=new THREE.Mesh(riderGeo,new THREE.MeshLambertMaterial({vertexColors:true,color:'#c0392b'}));rider.castShadow=true;body.add(rider)}
  scene.add(g);o={g,sus,body,tail,barL,barR,sirB,sirR,bomb,key,lights,rider,blinkL,blinkR,dented:!!dentKey(c),spin:0,steer:0,pv:0,pit:0,pitV:0,rol:0,rolV:0,puff:0};carObjs.set(c.id,o);return o;
}
const neonGeo=new THREE.PlaneGeometry(2,2);neonGeo.rotateX(-Math.PI/2);const neonMats={};
function neonMat(k){return neonMats[k]||(neonMats[k]=new THREE.MeshBasicMaterial({map:canvasTex(64,64,(g)=>{const gr=g.createRadialGradient(32,32,2,32,32,32);const c=k==='p'?'255,60,200':'60,170,255';gr.addColorStop(0,'rgba('+c+',1)');gr.addColorStop(0.55,'rgba('+c+',.55)');gr.addColorStop(1,'rgba('+c+',0)');g.fillStyle=gr;g.fillRect(0,0,64,64)}),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}))}
const blobMat=new THREE.MeshBasicMaterial({color:'#000',transparent:true,opacity:0.3,depthWrite:false});const blobGeo=new THREE.CircleGeometry(1,20);blobGeo.rotateX(-Math.PI/2);
function poseHeliVeh(c,alive){
  alive.add(c.id);let o=carObjs.get(c.id);
  if(!o||o.key!=='heli'){if(o){scene.remove(o.g);if(o.blob)scene.remove(o.blob)}const H=makeHeliModel({body:'#3b4a3a',belly:'#2c352b',armed:true});H.g.position.y=1.65;const g=new THREE.Group();g.add(H.g);scene.add(g);o={g,key:'heli',H,spin:0,plane:true};carObjs.set(c.id,o)}
  o.g.visible=true;o.g.position.set(c.x-Math.cos(c.a)*0,(c.z||0)-(c.sink?Math.min(4,c.sink*2):0),c.y);o.g.rotation.set(c.roll||0,-c.a,c.pitch||0,'YZX');
  const thr=c.dead?0.3:c.remote?((c.z||0)>0.5?1:0.4):(c.thr||0);o.spin+=thr*40*(1/60);o.H.rotor.rotation.y=o.spin;o.H.tail.rotation.z=o.spin*1.4;
  const fast=thr>0.5;o.H.rotor.userData.disc.visible=fast;for(const a of o.H.rotor.children)if(a!==o.H.rotor.userData.disc)a.visible=!fast||Math.floor(o.spin*3)%2===0;
  o.H.blink.visible=Math.floor(S.G.time*2)%2===0;
  if(c.dead){o.g.traverse(m=>{if(m.isMesh&&m.material&&m.material.color&&!m.userData.burnt){m.material=m.material.clone();m.material.color.multiplyScalar(0.25);m.userData.burnt=true}})}
}
// main battle tank: bevelled hull with sloped glacis, track loops with grousers, 7 road wheels, sprocket and idler, segmented side skirts;
// wedge turret with mantlet, sights, hatches, smoke dischargers, bustle rack and a sleeved gun with fume extractor
function tankGeos(col,dead){const body=dead?'#2a2724':col,dark='#22251d',rub='#18191a',wh=dead?'#2a2724':shadeHex(col,-0.14),H=[],Tu=[];const a=(arr,geo,color,m)=>arr.push({g:geo,color,m});const PI=Math.PI;
  const shp=(pts)=>{const s=new THREE.Shape();s.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length;i++)s.lineTo(pts[i][0],pts[i][1]);s.closePath();return s};
  const ext=(s,depth,bev)=>{const g=new THREE.ExtrudeGeometry(s,{depth:depth-2*bev,bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev*0.8,bevelSegments:2,curveSegments:6});g.translate(0,0,-(depth-2*bev)/2);return g};
  // hull: lower body between the tracks, upper hull over the tracks
  a(H,ext(shp([[-3.55,0.5],[2.95,0.5],[3.72,1.3],[3.8,1.5],[2.3,1.93],[-3.62,1.93],[-3.76,1.6],[-3.7,0.9]]),2.3,0.06),body,null);
  a(H,ext(shp([[-3.7,1.3],[3.66,1.3],[3.8,1.5],[2.3,1.93],[-3.62,1.93],[-3.76,1.6]]),3.42,0.05),body,null);
  for(const sd of[1,-1]){const z=sd*1.43;
    const o=shp([[-3.0,0],[3.0,0],[3.62,0.5],[3.66,0.82],[3.35,1.12],[-3.35,1.12],[-3.7,0.85],[-3.62,0.5]]);o.holes.push(shp([[-2.95,0.09],[2.95,0.09],[3.52,0.52],[3.55,0.78],[3.3,1.03],[-3.3,1.03],[-3.58,0.82],[-3.52,0.52]]));
    a(H,ext(o,0.64,0.025),rub,tm(0,0,z));
    const path=[[-3.62,0.5],[-3.0,0],[3.0,0],[3.62,0.5],[3.66,0.82]];for(let i=0;i<path.length-1;i++){const[p,q]=[path[i],path[i+1]],L=Math.hypot(q[0]-p[0],q[1]-p[1]),n=Math.max(1,Math.round(L/0.19)),an=Math.atan2(q[1]-p[1],q[0]-p[0]);
      for(let k=0;k<n;k++){const t=(k+0.5)/n;a(H,new THREE.BoxGeometry(0.08,0.05,0.66),'#26272a',tm(p[0]+(q[0]-p[0])*t+Math.sin(an)*0.02,p[1]+(q[1]-p[1])*t-Math.cos(an)*0.02,z,0,1,1,1,an))}}
    for(let k=0;k<7;k++){const x=-2.64+k*0.88;const t=new THREE.CylinderGeometry(0.36,0.36,0.58,18);t.rotateX(PI/2);a(H,t,rub,tm(x,0.45,z));const d=new THREE.CylinderGeometry(0.29,0.29,0.62,16);d.rotateX(PI/2);a(H,d,wh,tm(x,0.45,z));
      const hb=new THREE.CylinderGeometry(0.1,0.12,0.68,10);hb.rotateX(PI/2);a(H,hb,dark,tm(x,0.45,z))}
    for(const[x,y]of[[-3.33,0.8],[3.32,0.72]]){const s=new THREE.CylinderGeometry(0.31,0.31,0.6,14);s.rotateX(PI/2);a(H,s,dark,tm(x,y,z));const h=new THREE.CylinderGeometry(0.14,0.14,0.66,10);h.rotateX(PI/2);a(H,h,wh,tm(x,y,z))}
    // skirts: armoured front panel, then thinner segments with rubber flaps
    a(H,new THREE.BoxGeometry(1.25,0.82,0.12),body,tm(2.95,0.95,sd*1.77,0,1,1,1,0));a(H,new THREE.BoxGeometry(0.32,0.55,0.12),body,tm(3.62,1.05,sd*1.77,0,1,1,1,-0.5));
    for(let k=0;k<5;k++){const x0=-3.35+k*1.24;a(H,new THREE.BoxGeometry(1.21,0.6,0.06),body,tm(x0+0.6,1.02,sd*1.76));a(H,new THREE.BoxGeometry(1.21,0.1,0.04),dark,tm(x0+0.6,0.68,sd*1.76))}
    a(H,new THREE.BoxGeometry(0.55,0.05,0.62),body,tm(3.5,1.32,z));
    // headlights and guards, rear lights, exhaust grilles, periscopes
    a(H,new THREE.BoxGeometry(0.22,0.22,0.34),dark,tm(3.55,1.6,sd*1.28));a(H,new THREE.BoxGeometry(0.03,0.13,0.2),'#e8e2c0',tm(3.67,1.6,sd*1.28));a(H,rodGeo([3.35,1.52,sd*1.08],[3.72,1.75,sd*1.08],0.025),dark);
    a(H,new THREE.BoxGeometry(0.04,0.1,0.16),'#7a1d16',tm(-3.78,1.72,sd*1.32));a(H,new THREE.BoxGeometry(0.06,0.34,0.8),dark,tm(-3.74,1.38,sd*0.78));
    a(H,new THREE.BoxGeometry(0.2,0.06,0.2),'#30332c',tm(-3.78,0.95,sd*0.9))}
  a(H,new THREE.BoxGeometry(1.9,0.04,2.3),dark,tm(-2.55,1.95,0));for(let k=0;k<8;k++)a(H,new THREE.BoxGeometry(0.05,0.05,2.2),body,tm(-3.38+k*0.24,1.97,0));
  a(H,new THREE.BoxGeometry(0.9,0.04,0.7),shadeHex(body,-0.08),tm(-0.8,1.95,1.25));a(H,new THREE.BoxGeometry(0.9,0.04,0.7),shadeHex(body,-0.08),tm(-0.8,1.95,-1.25));
  for(let k=0;k<3;k++)a(H,new THREE.BoxGeometry(0.12,0.08,0.22),'#14161a',tm(2.62,1.84-k*0.0,-0.35-k*0.25,0,1,1,1,0.3));a(H,new THREE.BoxGeometry(0.55,0.05,0.55),shadeHex(body,-0.1),tm(2.1,1.95,-0.6));
  // turret (around the ring at y=0): wedge outline extruded upwards, sides leaning in
  {const s=shp([[1.55,0.34],[2.45,0.62],[1.45,1.6],[-1.5,1.66],[-2.35,1.45],[-2.35,-1.45],[-1.5,-1.66],[1.45,-1.6],[2.45,-0.62],[1.55,-0.34]]);const h=0.82;
    const g=new THREE.ExtrudeGeometry(s,{depth:h-0.1,bevelEnabled:true,bevelThickness:0.05,bevelSize:0.04,bevelSegments:2});g.rotateX(PI/2);g.translate(0,h-0.05,0);
    const p=g.attributes.position;for(let i=0;i<p.count;i++){const k=1-0.075*clamp(p.getY(i)/h,0,1);p.setX(i,p.getX(i)*k+0.04*(1-k));p.setZ(i,p.getZ(i)*k)}g.deleteAttribute('normal');g.computeVertexNormals();a(Tu,g,body,null)}
  a(Tu,new THREE.BoxGeometry(0.5,0.56,0.64),body,tm(1.62,0.4,0));
  a(Tu,new THREE.BoxGeometry(0.62,0.32,0.46),body,tm(1.0,0.97,-0.98));a(Tu,new THREE.BoxGeometry(0.03,0.2,0.36),'#141a22',tm(1.32,0.99,-0.98));
  a(Tu,new THREE.CylinderGeometry(0.2,0.23,0.42,14),body,tm(0.35,1.0,-0.62));a(Tu,new THREE.BoxGeometry(0.34,0.24,0.34),dark,tm(0.35,1.3,-0.62));a(Tu,new THREE.BoxGeometry(0.03,0.13,0.24),'#141a22',tm(0.53,1.31,-0.62));
  for(const z of[0.62,-0.2])a(Tu,new THREE.CylinderGeometry(0.36,0.38,0.07,16),shadeHex(body,-0.1),tm(-0.75,0.84,z));
  for(const sd of[1,-1])for(let k=0;k<4;k++)a(Tu,rodGeo([-0.6+k*0.2,0.58,sd*1.62],[-0.42+k*0.2,0.78,sd*1.86],0.065),dark);
  a(Tu,new THREE.BoxGeometry(0.5,0.05,2.8),dark,tm(-2.62,0.22,0));a(Tu,new THREE.BoxGeometry(0.05,0.05,2.8),dark,tm(-2.86,0.68,0));for(const z of[-1.35,-0.45,0.45,1.35])a(Tu,new THREE.BoxGeometry(0.05,0.5,0.05),dark,tm(-2.86,0.45,z));
  a(Tu,rodGeo([-1.9,0.84,0.35],[-1.9,1.95,0.35],0.015),dark);
  // gun: tube with thermal sleeve rings, fume extractor, muzzle
  {const bar=rodGeo([1.75,0.42,0],[6.95,0.42,0],0.105,0.095,14);a(Tu,bar,body,null);for(const x of[2.6,3.4,5.0,5.9])a(Tu,rodGeo([x,0.42,0],[x+0.09,0.42,0],0.125,0.125,14),dark);
    a(Tu,rodGeo([3.95,0.42,0],[4.7,0.42,0],0.165,0.155,16),body,null);a(Tu,rodGeo([6.72,0.42,0],[6.97,0.42,0],0.12,0.12,14),dark);const mz=new THREE.CircleGeometry(0.075,12);mz.rotateY(PI/2);a(Tu,mz,'#0c0d0e',tm(6.975,0.42,0))}
  return{hull:mergeGeos(H),tur:mergeGeos(Tu)}}
const tankCache=new Map();
function poseTankVeh(c,alive){
  alive.add(c.id);const key='tank'+c.color+(c.dead?'d':'');let o=carObjs.get(c.id);
  if(!o||o.key!==key){if(o)scene.remove(o.g);let G2=tankCache.get(key);if(!G2){G2=tankGeos(c.color,c.dead);tankCache.set(key,G2)}const g=new THREE.Group();const hull=new THREE.Mesh(G2.hull,pedMat);hull.castShadow=true;hull.receiveShadow=true;g.add(hull);
    const tur=new THREE.Group();const tm2=new THREE.Mesh(G2.tur,pedMat);tm2.castShadow=true;tur.add(tm2);tur.position.set(-0.3,1.95,0);g.add(tur);scene.add(g);o={g,key,tur};carObjs.set(c.id,o)}
  const sinkY=c.sink?-Math.min(1.8,c.sink*1.2):0;o.g.position.set(c.x,sinkY+(c.z||0),c.y);o.g.rotation.set(0,-c.a,0);o.tur.rotation.y=-(c.tur||0);
}
function posePlaneVeh(c,alive){
  if(c.t.plane.heli){poseHeliVeh(c,alive);return}
  alive.add(c.id);const cls=c.cls||c.t.plane.cls,key='pl'+cls+(c.liv||'isar');let o=carObjs.get(c.id);
  if(!o||o.key!==key){if(o){scene.remove(o.g);if(o.blob)scene.remove(o.blob)}const g=planeObject(cls,c.liv||'isar');scene.add(g);const blob=new THREE.Mesh(blobGeo,blobMat.clone());blob.renderOrder=3;scene.add(blob);o={g,key,blob,plane:true,spin:0};carObjs.set(c.id,o)}
  o.g.visible=!c.dead||!!c.wreck;o.blob.visible=!c.dead&&(c.z||0)>30;
  o.g.position.set(c.x,(c.z||0)-(c.sink?Math.min(4,c.sink*2):0),c.y);o.g.rotation.set(c.roll||0,-c.a,c.pitch||0,'YZX');
  const thr=c.driver==='player'||c.remote?Math.max(c.thr||0,Math.min(1,(c.spd||0)/30)):0;o.spin+=(thr*45+(thr>0?8:0))*(1/60);
  for(const h of o.g.userData.props){h.rotation.x=o.spin;const fast=thr>0.25;h.userData.disc.visible=fast;for(const a of h.children)if(a!==h.userData.disc)a.visible=!fast}
  if(o.blob.visible){const z=c.z||0,sc=c.t.len*0.3;o.blob.scale.set(sc,1,sc*0.7);o.blob.position.set(c.x,0.12,c.y);o.blob.rotation.y=-c.a;o.blob.material.opacity=clamp(0.22-z/1400,0.06,0.2)}
}
function poseCar(c,alive){
  if(c.t.plane){posePlaneVeh(c,alive);return}
  if(c.t.tank){poseTankVeh(c,alive);return}
  alive.add(c.id);const o=carObj(c);o.car=c;{const ud=carGeometry(c).userData;o.wheels=ud.wheels;o.rim=ud.rim}
  const wetY=(W.waterY&&(c.sink||c.t.boat)&&W.at(c.x,c.y)===W.TY.WATER)?W.waterY(c.x,c.y)+0.04:0,sinkY=(c.sink?-Math.min(1.8,c.sink*1.2):0)+wetY;o.g.position.set(c.x,sinkY+(c.z||0)+W.hillAt(c.x,c.y)+(c.layer==='low'?0:W.bridgeH(c.x,c.y)),c.y);
  // on slopes (bridge ramps, the Monopteros hill) the car follows the ground: pitch from front/rear, roll from left/right
  let sp=0,sr=0;{const lowL=c.layer==='low',gh=(x,y)=>W.hillAt(x,y)+(lowL?0:W.bridgeH(x,y));const base=gh(c.x,c.y);
    if(base>0.01||W.hillAt(c.x+5,c.y)||W.bridgeH(c.x+6,c.y+6)||W.bridgeH(c.x-6,c.y-6)){const ca=Math.cos(c.a),sa=Math.sin(c.a),hl=c.t.len*0.4,hw=c.t.wid*0.45;
      sp=Math.atan2(gh(c.x+ca*hl,c.y+sa*hl)-gh(c.x-ca*hl,c.y-sa*hl),2*hl);sr=-Math.atan2(gh(c.x-sa*hw,c.y+ca*hw)-gh(c.x+sa*hw,c.y-ca*hw),2*hw)}}
  o.sp=(o.sp||0)+(sp-(o.sp||0))*0.25;o.sr=(o.sr||0)+(sr-(o.sr||0))*0.25;
  const ptT=c.air&&!c.t.plane?clamp(Math.atan2(c.vz||0,Math.max(4,hypot(c.vx||0,c.vy||0)))*0.85,-0.95,0.45):(c.pitch||0)+o.sp;o.pt=o.pt===undefined?ptT:o.pt+(ptT-o.pt)*Math.min(1,Math.max(frameDt,1/240)*7);const pitch=c.t.plane?ptT:o.pt;   /* the nose follows the ground, and in the air the flight path, without snapping */o.g.rotation.order='YZX';o.g.rotation.set((c.sink?Math.min(0.5,c.sink*0.4):0)+o.sr+(c.t.boat?c.roll||0:0),-c.a,pitch);
  if(c.t.bike)o.body.rotation.x=clamp((c.av||0)*Math.abs(c.vf||0)*0.05,-0.55,0.55);
  else{const vf=c.vf!==undefined?c.vf:hypot(c.vx||0,c.vy||0),dt=Math.max(frameDt,1/240);const acc=clamp((vf-o.pv)/dt,-20,20);o.pv=vf;
    const pT=clamp(acc*0.0042,-0.055,0.045)*(c.dead?0:1),rT=clamp(-(c.av||0)*vf*0.0034-(c.vl||0)*0.006,-0.075,0.075)*(c.dead?0:1);
    o.pitV+=((pT-o.pit)*90-o.pitV*11)*dt;o.pit+=o.pitV*dt;o.rolV+=((rT-o.rol)*80-o.rolV*10)*dt;o.rol+=o.rolV*dt;
    o.sus.rotation.x=o.rol;o.sus.rotation.z=o.pit;o.sus.position.y=-Math.abs(o.pit)*0.6;
    if(!c.dead&&(c.driver||c.remote)&&Math.abs(vf)<1.5&&Math.abs(c.x-camFocus().x)<30)o.sus.position.y+=Math.sin(S.G.time*46+c.id)*0.0035}   // engine idling
  if(o.rider){o.rider.visible=!!(c.driver||c.remote)&&!c.dead;if(o.rider.visible)o.rider.material.color.set(c.driver==='player'?S.player.shirt:c.remote?'#ff8a1c':['#c0392b','#2c3e70','#1d1f22','#5b6b4a'][c.id%4])}
  if(c.alarm>0){const on=Math.floor(S.G.time*4)%2===0;for(const l of o.lights)l.visible=on;if(on){glareMat.opacity=Math.max(glareMat.opacity,0.8)}}
  if(c.t.bike)o.body.rotation.z=clamp(-(c.acc||0)*0.004,-0.03,0.03);
  // turn signals (AI traffic) and hazard lights when a car is wrecked but still has power
  if(o.blinkL){const on=Math.floor(S.G.time*3)%2===0,b=c.dead?0:(c.blink||0);o.blinkL.visible=on&&b<0;o.blinkR.visible=on&&b>0}
  o.tail.material=c.dead?tailOff:c.rev?revOn:c.brake?tailOn:tailOff;
  const lit=!c.dead&&!c.sink&&(c.driver||c.remote)&&ENV.night+ENV.rain*0.4>0.12;
  for(const l of o.lights)l.visible=!!lit;
  if(lit){const k=c.brake?1.6:1;for(const j of o.lights.length===3?[2]:[3,4])if(o.lights[j])o.lights[j].scale.setScalar(k)}
  if(o.barL){const on=c.siren&&Math.floor(S.G.time*8)%2===0;o.barL.material=c.siren?(on?blueOn:blueOff):blueOff;o.barR.material=c.siren?(!on?blueOn:blueOff):blueOff;
    o.sirB.visible=!!c.siren&&on;o.sirR.visible=!!c.siren&&!on;const k=0.35+0.65*ENV.night;sirenGlowB.opacity=sirenGlowR.opacity=0.75*k}
  if(o.bomb)o.bomb.visible=Math.floor(S.G.time*4)%2===0;
  {const nn=c.up&&c.up.neon;if(nn&&!o.neon){o.neon=new THREE.Mesh(neonGeo,neonMat(nn));o.neon.scale.set(c.t.len*0.62,1,c.t.wid*0.75);o.neon.position.y=0.06;o.neon.renderOrder=3;o.g.add(o.neon);o.neonC=nn}
   if(o.neon){if(o.neonC!==nn&&nn){o.neon.material=neonMat(nn);o.neonC=nn}o.neon.visible=!!nn&&!c.dead&&!c.sink;if(o.neon.visible)o.neon.material.opacity=0.35+0.6*ENV.night}}
  if(c.burn>0&&!o.burnTint){o.burnTint=true}
}
/* instanced wheels: two draw calls for all the tyres and rims in view; they spin with the speed and the front ones steer */
let tireIM=null,rimIM=null;const WMAX=900;let frameDt=1/60;
function buildWheels(){
  const prof=[[0.6,-0.5],[0.9,-0.5],[0.975,-0.44],[1.0,-0.25],[1.0,0.25],[0.975,0.44],[0.9,0.5],[0.6,0.5]].map(([r,z])=>new THREE.Vector2(r,z));
  const tg=new THREE.LatheGeometry(prof,18);tg.rotateX(Math.PI/2);
  const parts=[];{const d=new THREE.CylinderGeometry(0.62,0.62,0.9,18);d.rotateX(Math.PI/2);parts.push({g:d,color:'#2a2b2e'})}
  for(const sd of[1,-1]){const h=new THREE.CylinderGeometry(0.16,0.18,0.06,10);h.rotateX(Math.PI/2);parts.push({g:h,color:'#ffffff',m:tm(0,0,sd*0.47)});
    for(let k=0;k<5;k++){const a=k/5*Math.PI*2;const sp=new THREE.BoxGeometry(0.5,0.13,0.05);parts.push({g:sp,color:'#ffffff',m:tm(Math.cos(a)*0.36,Math.sin(a)*0.36,sd*0.46,0,1,1,1,a)})}
    const ring=new THREE.TorusGeometry(0.6,0.05,6,24);parts.push({g:ring,color:'#ffffff',m:tm(0,0,sd*0.46)})}
  const rg=mergeGeos(parts);
  tireIM=new THREE.InstancedMesh(tg,new THREE.MeshLambertMaterial({color:'#1b1b1d'}),WMAX);
  rimIM=new THREE.InstancedMesh(rg,new THREE.MeshPhongMaterial({vertexColors:true,shininess:110,specular:new THREE.Color('#888'),envMap:envCube,reflectivity:0.35,combine:THREE.MixOperation}),WMAX);
  for(const m of[tireIM,rimIM]){m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;m.count=0;scene.add(m)}
  rimIM.setColorAt(0,new THREE.Color('#fff'));
}
const _wm=new THREE.Matrix4(),_wq=new THREE.Quaternion(),_we=new THREE.Euler(0,0,0,'YXZ'),_wv=new THREE.Vector3(),_ws=new THREE.Vector3(),_wc=new THREE.Color();
function syncWheels(){
  if(!tireIM)return;let n=0;
  for(const o of carObjs.values()){const c=o.car;if(!c||!o.wheels||!o.wheels.length||!o.g.visible)continue;o.g.updateMatrix();
    const vf=c.dead?0:(c.vf!==undefined?c.vf:hypot(c.vx||0,c.vy||0)),wb=Math.max(1.5,c.t.len*0.6);
    const st=clamp((c.av||0)*wb/Math.max(Math.abs(vf),2)*(vf<0?-1:1),-0.55,0.55);o.steer+=(st-o.steer)*0.3;
    o.spin-=vf*frameDt/(o.wheels[0].r||0.35);
    _wc.set(o.rim||'#9ca3aa');
    for(const w of o.wheels){if(n>=WMAX)break;_we.set(0,w.x>0?o.steer*-1:0,o.spin);_wq.setFromEuler(_we);_wm.compose(_wv.set(w.x,w.r,w.z),_wq,_ws.set(w.r,w.r,w.w));_wm.premultiply(o.g.matrix);
      tireIM.setMatrixAt(n,_wm);rimIM.setMatrixAt(n,_wm);rimIM.setColorAt(n,_wc);n++}}
  tireIM.count=rimIM.count=n;tireIM.instanceMatrix.needsUpdate=rimIM.instanceMatrix.needsUpdate=true;if(rimIM.instanceColor)rimIM.instanceColor.needsUpdate=true;
}
function carPuffs(c,o,f){
  if(c.t.bike||c.t.plane||c.t.tank||c.dead||c.sink||!(c.driver||c.remote)||Math.abs(c.x-f.x)>45||Math.abs(c.y-f.y)>45)return;
  const vf=Math.abs(c.vf!==undefined?c.vf:hypot(c.vx||0,c.vy||0));o.puff-=frameDt;if(o.puff>0)return;
  const ca=Math.cos(c.a),sa=Math.sin(c.a),L2=c.t.len/2,W2=c.t.wid/2,z0=(c.z||0)+W.hillAt(c.x,c.y)+(c.layer==='low'?0:W.bridgeH(c.x,c.y));
  if(ENV.rain>0.4&&vf>7){o.puff=0.05;for(const sd of[1,-1]){const u=-L2+0.6,v=sd*(W2-0.15);S.parts.push({k:'spray',x:c.x+ca*u-sa*v,y:c.y+sa*u+ca*v,z:z0+0.25,vx:-ca*vf*0.15+(Math.random()-0.5),vy:-sa*vf*0.15+(Math.random()-0.5),vz:0.6+Math.random()*0.6,life:0.55,max:0.55,size:0.35,grow:1.4})}return}
  if(vf<6){o.puff=0.22+Math.random()*0.12;const u=-L2-0.1,v=-(W2-0.4);S.parts.push({k:'vapor',x:c.x+ca*u-sa*v,y:c.y+sa*u+ca*v,z:z0+0.3,vx:-ca*0.6+(Math.random()-0.5)*0.3,vy:-sa*0.6+(Math.random()-0.5)*0.3,vz:0.35,life:1.3,max:1.3,size:0.12,grow:0.35})}
  else o.puff=0.5;
}
function syncCars(){
  const f=camFocus();const alive=new Set();
  for(const c of S.cars){if(Math.abs(c.x-f.x)>230||Math.abs(c.y-f.y)>230)continue;poseCar(c,alive);const o=carObjs.get(c.id);if(o&&!o.plane&&o.puff!==undefined)carPuffs(c,o,f)}
  for(const c of IH.remote.cars){if(Math.abs(c.x-f.x)>300||Math.abs(c.y-f.y)>300)continue;poseCar(c,alive)}
  for(const[id,o]of carObjs){if(!alive.has(id)){scene.remove(o.g);if(o.blob)scene.remove(o.blob);if(o.dented)o.body.geometry.dispose();carObjs.delete(id)}}
  syncWheels();
}

/* ---------- peds ---------- */
const pedGeoCache=new Map();const pedMat=new THREE.MeshLambertMaterial({vertexColors:true});
const SKIN=['#e9c3a0','#c99a72','#8d5a3b','#f1d0b4','#d8a982','#6b4128','#f3d6bf','#b07a52'];
const PANTS=['#2a3550','#3b3b40','#5a4a3a','#24262b','#4a5a6e','#6b5b45','#1f2a3d','#7a7468'];
const COATS=['#2b2d33','#5a4632','#3d4a5c','#7a2f2f','#c9b89a','#2f4a3a','#57504a','#1f2733'];
const ACCENT=['#c0392b','#e0b13a','#2e86c1','#f2efe8','#7d3c98','#1d6f5f','#d35400','#9aa3ad'];
// what someone wears: derived from the id, so a person always looks the same
function pedStyle(p,L){
  const i=L.idn,h=k=>((i*2654435761+k*40503)>>>0)%1000/1000;
  if(p.kind==='civ'&&p.jog)return{outfit:'tee',hair:L.female?'ponytail':'short',hat:null,acc:null,glasses:false,beard:false,scarf:null,legs:'shorts',coat:'#222'};
  if(p.kind!=='civ')return{outfit:p.kind==='player'?'jacket':'uniform',hair:'short',hat:null,acc:null,glasses:false,beard:false,scarf:null,legs:'pants'};
  const f=L.female;const r=h(1);
  let outfit=f?(r<0.2?'dress':r<0.35?'dirndl':r<0.6?'coat':r<0.8?'jacket':'tee'):(r<0.1?'tracht':r<0.4?'coat':r<0.65?'jacket':r<0.85?'hoodie':'tee');
  const hairs=f?['long','ponytail','bun','long','short','curly']:['short','short','side','curly','bald','short'];
  const hat=h(2)<0.18?(h(3)<0.6?'beanie':'cap'):outfit==='tracht'&&h(3)<0.7?'trachthut':null;
  return{outfit,hair:hairs[Math.floor(h(4)*hairs.length)],hat,acc:h(5)<0.18?'backpack':f&&h(6)<0.45?'bag':null,glasses:h(7)<0.2,beard:!f&&h(8)<0.25,
    scarf:(outfit==='coat'||outfit==='jacket')&&h(9)<0.45?ACCENT[Math.floor(h(10)*8)]:null,coat:COATS[Math.floor(h(11)*8)],
    legs:outfit==='tracht'?'shorts':outfit==='dress'||outfit==='dirndl'?'tights':h(12)<0.06?'shorts':'pants'};
}
function pedLook(p){const idn=typeof p.id==='number'?p.id:(p.skin||0);
  return{skin:p.kind==='cop'?(p.mil?SKIN[idn%8]:'#e2b99a'):SKIN[idn%8],pants:p.mil?'#3f4a33':p.kind==='cop'?'#1a2840':p.kind==='player'?'#2d3a56':PANTS[idn%PANTS.length],shoe:p.kind==='cop'?'#111':['#222','#3a2a1e','#ddd','#444','#5a3a22','#1d1f22'][idn%6],
    long:p.kind==='cop'||p.kind==='player'||idn%3===0,female:p.kind==='civ'&&idn%2===1,idn}}
const cyl=(rt,rb,h,seg)=>new THREE.CylinderGeometry(rt,rb,h,seg||8);
// a smooth rotational body part from a [radius, height] profile, squashed front-to-back by 'dx'
function lathe(prof,seg,dx,dz){if(prof[0][1]>prof[prof.length-1][1])prof=prof.slice().reverse();const g=new THREE.LatheGeometry(prof.map(([r,y])=>new THREE.Vector2(r,y)),seg||14);g.scale(dx||1,1,dz||1);return g}
function pedGeometry(p){
  const L=pedLook(p),St=pedStyle(p,L);const key='c'+p.shirt+p.hair+p.kind+L.skin+L.pants+L.female+(p.mil?'m':'')+JSON.stringify(St);let g=pedGeoCache.get(key);if(g)return g;
  const sk=L.skin,P=[],HP=[];const add=(geo,color,m)=>{geo.computeBoundingBox();const cy=(geo.boundingBox.min.y+geo.boundingBox.max.y)/2,my=m?new THREE.Vector3(0,cy,0).applyMatrix4(m).y:cy;(my>1.665?HP:P).push({g:geo,color,m})};const F=L.female;
  const top=St.outfit==='coat'?St.coat:St.outfit==='jacket'?(p.kind==='player'?p.shirt:St.coat):St.outfit==='dirndl'?'#2c2a3a':p.shirt;
  // pelvis and torso: one smooth shape (waist, chest, shoulders)
  add(lathe([[0.001,0.82],[0.15,0.84],[0.168,0.92],[0.16,1.0],[0.001,1.01]],14,0.68,1.25),St.outfit==='tracht'?'#5b3a22':L.pants,tm(0,0,0));
  const tp=F?[[0.001,0.97],[0.16,0.98],[0.142,1.1],[0.15,1.22],[0.168,1.36],[0.17,1.46],[0.15,1.55],[0.07,1.62],[0.001,1.63]]:[[0.001,0.97],[0.162,0.98],[0.155,1.1],[0.168,1.24],[0.19,1.4],[0.192,1.48],[0.16,1.56],[0.07,1.62],[0.001,1.63]];
  add(lathe(tp,16,0.64,1.18),top,tm(0,0,0));
  for(const sd of[1,-1])add(new THREE.SphereGeometry(0.074,10,8),top,tm(0,1.52,sd*0.198,0,1,0.9,1));     // shoulders
  // clothing details
  if(St.outfit==='jacket'||St.outfit==='coat'){add(new THREE.BoxGeometry(0.02,0.2,0.07),p.kind==='player'?'#1d1f22':p.shirt,tm(0.116,1.5,0));add(new THREE.BoxGeometry(0.012,0.46,0.012),shadeHex(top,-0.35),tm(0.118,1.2,0));add(new THREE.TorusGeometry(0.075,0.025,6,12,Math.PI*1.3),top,tm(0,1.6,0,Math.PI/2,1,1,1,0).multiply(M4().makeRotationX(Math.PI/2)));
    if(St.outfit==='coat')add(lathe([[0.17,0.98],[0.205,0.8],[0.22,0.66],[0.21,0.65]],14,0.7,1.15),top,tm(0,0,0))}   // coat skirt to mid-thigh
  if(St.outfit==='hoodie'){add(new THREE.SphereGeometry(0.12,10,6,0,Math.PI*2,0,Math.PI*0.5),shadeHex(p.shirt,-0.12),tm(-0.11,1.6,0,0,1,0.7,1.2));add(new THREE.BoxGeometry(0.03,0.12,0.2),shadeHex(p.shirt,-0.1),tm(0.105,1.12,0))}
  if(St.outfit==='tracht'){for(const sd of[1,-1])add(new THREE.BoxGeometry(0.025,0.5,0.035),'#4a2f1b',tm(0.1,1.24,sd*0.07));add(new THREE.BoxGeometry(0.026,0.05,0.16),'#4a2f1b',tm(0.105,1.32,0))}
  if(St.outfit==='dirndl'){add(new THREE.BoxGeometry(0.02,0.16,0.22),'#f4efe6',tm(0.1,1.47,0));add(lathe([[0.155,0.99],[0.2,0.8],[0.25,0.5],[0.26,0.46]],16,0.8,1.1),p.shirt,tm(0,0,0));add(new THREE.BoxGeometry(0.03,0.48,0.24),'#f1ece0',tm(0.19,0.72,0,0,1,1,1,0.14))}
  if(St.outfit==='dress')add(lathe([[0.15,0.98],[0.2,0.8],[0.24,0.62],[0.245,0.6]],16,0.8,1.1),p.shirt,tm(0,0,0));
  if(L.female&&p.kind==='civ'&&L.idn%4===1&&St.outfit!=='dress'&&St.outfit!=='dirndl')add(cyl(0.16,0.24,0.36,14),p.shirt,tm(0,0.86,0,0,0.8,1,1.2));   // skirt
  if(St.scarf){add(new THREE.TorusGeometry(0.075,0.035,6,14),St.scarf,tm(0,1.61,0).multiply(M4().makeRotationX(Math.PI/2)));add(new THREE.BoxGeometry(0.03,0.18,0.06),St.scarf,tm(0.1,1.5,0.05))}
  if(St.acc==='backpack'){add(new THREE.BoxGeometry(0.15,0.36,0.3),ACCENT[L.idn%8],tm(-0.19,1.32,0));for(const sd of[1,-1])add(new THREE.BoxGeometry(0.02,0.36,0.035),'#222',tm(0.105,1.36,sd*0.11))}
  if(St.acc==='bag'){add(new THREE.BoxGeometry(0.1,0.18,0.24),COATS[(L.idn+3)%8],tm(-0.02,1.0,0.26));add(new THREE.BoxGeometry(0.015,0.5,0.02),'#2a2a2a',tm(0,1.3,0.2,0,1,1,1,0.5))}
  // neck and head
  add(cyl(0.048,0.056,0.12,10),sk,tm(0,1.64,0));
  add(new THREE.SphereGeometry(0.112,18,14),sk,tm(0.005,1.775,0,0,0.98,1.12,0.9));
  add(new THREE.SphereGeometry(0.06,10,8),sk,tm(0.06,1.72,0,0,0.8,0.8,1.2));                       // jaw
  add(new THREE.BoxGeometry(0.04,0.05,0.032),sk,tm(0.115,1.765,0));                                 // nose
  for(const sd of[1,-1]){add(new THREE.BoxGeometry(0.012,0.022,0.034),'#f4f2ee',tm(0.1,1.795,sd*0.04));add(new THREE.BoxGeometry(0.014,0.016,0.016),'#2a1f1a',tm(0.106,1.795,sd*0.04));
    add(new THREE.BoxGeometry(0.012,0.01,0.04),shadeHex(p.hair||'#3a2a1e',-0.2),tm(0.104,1.825,sd*0.042));add(new THREE.SphereGeometry(0.025,6,4),sk,tm(-0.005,1.77,sd*0.102))}
  add(new THREE.BoxGeometry(0.01,0.012,0.05),'#8a4a44',tm(0.108,1.73,0));                            // mouth
  if(St.glasses){for(const sd of[1,-1])add(new THREE.BoxGeometry(0.008,0.032,0.046),'#16171a',tm(0.118,1.795,sd*0.042));add(new THREE.BoxGeometry(0.008,0.008,0.03),'#16171a',tm(0.118,1.8,0))}
  if(St.beard)add(new THREE.SphereGeometry(0.075,10,6,0,Math.PI*2,Math.PI*0.45,Math.PI*0.55),p.hair,tm(0.045,1.75,0,0,0.85,1,1.15));
  if(p.mil){add(new THREE.SphereGeometry(0.142,14,8,0,Math.PI*2,0,Math.PI*0.52),'#3d4a32',tm(-0.005,1.8,0,0,1.05,0.95,1.02));add(cyl(0.15,0.15,0.03,14),'#343f2b',tm(-0.005,1.79,0));
    add(new THREE.BoxGeometry(0.3,0.32,0.4),'#3f4a33',tm(0,1.36,0));add(cyl(0.165,0.165,0.05,12),'#2a2f22',tm(0,1.0,0,0,0.75,1,1.3))}
  else if(p.kind==='cop'){add(cyl(0.122,0.118,0.08,14),'#14223a',tm(-0.005,1.885,0));add(new THREE.BoxGeometry(0.11,0.015,0.2),'#0d1626',tm(0.1,1.852,0));add(new THREE.BoxGeometry(0.04,0.03,0.06),'#d6b13c',tm(0.115,1.89,0));
    add(new THREE.BoxGeometry(0.02,0.06,0.07),'#d6b13c',tm(0.118,1.42,0.09));add(cyl(0.165,0.165,0.05,12),'#111',tm(0,1.0,0,0,0.75,1,1.3));add(new THREE.BoxGeometry(0.03,0.04,0.2),'#e8e8e8',tm(-0.11,1.4,0))}
  else{
    const hc=p.hair||'#3a2a1e',hs=St.hair;
    if(hs!=='bald'||St.hat){add(new THREE.SphereGeometry(0.122,16,10,0,Math.PI*2,0,Math.PI*(hs==='curly'?0.6:0.55)),hc,tm(-0.012,1.79,0,0,1,1.02,0.97))}
    if(hs==='long')add(lathe([[0.11,1.82],[0.125,1.72],[0.12,1.58],[0.08,1.54]],12,0.8,1.05),hc,tm(-0.035,0,0));
    if(hs==='ponytail'){const pt=cyl(0.035,0.02,0.22,8);add(pt,hc,tm(-0.15,1.72,0,0,1,1,1,-0.5))}
    if(hs==='bun')add(new THREE.SphereGeometry(0.055,10,8),hc,tm(-0.1,1.87,0));
    if(hs==='side')add(new THREE.BoxGeometry(0.08,0.04,0.2),hc,tm(0.06,1.86,0.02,0,1,1,1,-0.2));
    if(hs==='curly')for(let k=0;k<7;k++){const a=k/7*Math.PI*2;add(new THREE.SphereGeometry(0.045,7,5),hc,tm(-0.02+Math.cos(a)*0.08,1.86,Math.sin(a)*0.08))}
    if(hs==='short'||hs==='side')add(new THREE.BoxGeometry(0.05,0.08,0.18),hc,tm(-0.085,1.74,0));
    if(St.hat==='beanie'){add(new THREE.SphereGeometry(0.13,14,8,0,Math.PI*2,0,Math.PI*0.5),St.scarf||ACCENT[(L.idn+5)%8],tm(-0.01,1.8,0,0,1,1.08,1));add(cyl(0.131,0.131,0.04,14),shadeHex(St.scarf||ACCENT[(L.idn+5)%8],-0.15),tm(-0.01,1.81,0))}
    if(St.hat==='cap'){add(new THREE.SphereGeometry(0.126,14,8,0,Math.PI*2,0,Math.PI*0.45),ACCENT[(L.idn+2)%8],tm(-0.01,1.81,0));add(new THREE.BoxGeometry(0.12,0.012,0.16),ACCENT[(L.idn+2)%8],tm(0.12,1.845,0,0,1,1,1,-0.12))}
    if(St.hat==='trachthut'){add(cyl(0.09,0.11,0.1,14),'#3a4a32',tm(-0.01,1.9,0));add(cyl(0.18,0.18,0.012,16),'#3a4a32',tm(-0.01,1.85,0));add(new THREE.BoxGeometry(0.01,0.09,0.02),'#e8e0c8',tm(-0.05,1.97,0.08))}
  }
  if(p.kind==='player'){add(cyl(0.165,0.165,0.05,12),'#2a2a2e',tm(0,1.0,0,0,0.68,1,1.25))}
  g=mergeGeos(P);pedGeoCache.set(key,g);const hg=mergeGeos(HP);hg.translate(0,-1.64,0);pedGeoCache.set(key+'H',hg);g.userData.head=hg;return g;
}
// limbs: smooth tapered shapes with knees, elbows, hands and shoes; sleeves, shorts and socks from the outfit
function limbGeometry(kind,a,b,c,d){const key=kind+a+b+c+(d||'');let g=pedGeoCache.get(key);if(g)return g;const P=[];const add=(geo,color,m)=>P.push({g:geo,color,m});
  if(kind==='uarm'){   // a = sleeve, b = skin, c = 1 long sleeve
    if(c)add(lathe([[0.001,0.02],[0.064,0],[0.066,-0.08],[0.058,-0.2],[0.052,-0.3],[0.001,-0.32]],10),a,tm(0,0,0));
    else{add(lathe([[0.001,0.02],[0.07,0],[0.07,-0.12],[0.001,-0.125]],10),a,tm(0,0,0));add(lathe([[0.05,-0.1],[0.055,-0.2],[0.05,-0.3],[0.001,-0.32]],10),b,tm(0,0,0))}
    add(new THREE.SphereGeometry(0.051,8,6),c?a:b,tm(0,-0.31,0))}
  else if(kind==='farm'){
    add(lathe([[0.001,0.01],[0.05,0],[0.052,-0.08],[0.04,-0.25],[0.034,-0.28],[0.001,-0.285]],10),c?a:b,tm(0,0,0));
    if(c)add(lathe([[0.046,-0.24],[0.05,-0.26],[0.046,-0.27]],10),shadeHex(a,-0.15),tm(0,0,0));
    add(new THREE.SphereGeometry(0.05,10,8),b,tm(0.01,-0.32,0,0,0.75,1.15,0.6));add(new THREE.SphereGeometry(0.02,6,5),b,tm(0.035,-0.3,0.025,0,1,1.6,1))}   // hand + thumb
  else if(kind==='thigh'){   // a = trousers, b = skin, c = 'shorts' | 'tights' | 'pants'
    if(c==='shorts'){add(lathe([[0.001,0.02],[0.098,0],[0.094,-0.2],[0.001,-0.21]],10,1,1),a,tm(0,0,0));add(lathe([[0.08,-0.19],[0.076,-0.36],[0.066,-0.46],[0.001,-0.47]],10),b,tm(0,0,0))}
    else add(lathe([[0.001,0.02],[0.095,0],[0.092,-0.15],[0.078,-0.36],[0.068,-0.46],[0.001,-0.47]],12),c==='tights'?'#2a2a30':a,tm(0,0,0));
    add(new THREE.SphereGeometry(0.066,8,6),c==='shorts'?b:c==='tights'?'#2a2a30':a,tm(0,-0.46,0))}
  else{   // shin + shoe; a = trousers, b = shoe, c = legs kind, d = skin
    const legC=c==='shorts'?d:c==='tights'?'#2a2a30':a;
    add(lathe([[0.001,0.01],[0.066,0],[0.07,-0.12],[0.055,-0.3],[0.046,-0.4],[0.001,-0.41]],12),legC,tm(0,0,0));
    if(c==='shorts')add(lathe([[0.05,-0.24],[0.052,-0.36],[0.048,-0.41],[0.001,-0.42]],10),'#e8e4da',tm(0,0,0));
    if(c==='pants')add(lathe([[0.062,-0.3],[0.066,-0.39],[0.001,-0.4]],10),shadeHex(a,-0.1),tm(0,0,0));
    add(new THREE.SphereGeometry(0.075,10,8),b,tm(0.06,-0.42,0,0,1.75,0.62,0.82));add(new THREE.BoxGeometry(0.27,0.025,0.11),shadeHex(b,-0.45),tm(0.06,-0.457,0))}   // shoe and sole
  g=mergeGeos(P);pedGeoCache.set(key,g);return g}
const WGEO={
  pistol:mergeGeos([{g:new THREE.BoxGeometry(0.05,0.24,0.045),color:'#1b1b1e',m:tm(0.02,-0.72,0)},{g:new THREE.BoxGeometry(0.1,0.05,0.04),color:'#26262a',m:tm(-0.03,-0.64,0)}]),
  shotgun:mergeGeos([{g:new THREE.BoxGeometry(0.06,0.9,0.05),color:'#2a2a2c',m:tm(0.03,-0.82,0)},{g:new THREE.BoxGeometry(0.08,0.3,0.06),color:'#6b4a2e',m:tm(0.03,-0.42,0)}]),
  mp:mergeGeos([{g:new THREE.BoxGeometry(0.07,0.52,0.05),color:'#1b1b1e',m:tm(0.03,-0.8,0)},{g:new THREE.BoxGeometry(0.16,0.05,0.04),color:'#1b1b1e',m:tm(-0.05,-0.74,0)}]),
  rifle:mergeGeos([{g:new THREE.BoxGeometry(0.055,1.15,0.05),color:'#2d2f2a',m:tm(0.03,-0.82,0)},{g:new THREE.BoxGeometry(0.09,0.35,0.06),color:'#5a4530',m:tm(0.03,-0.36,0)},{g:cyl(0.03,0.03,0.22,6),color:'#111',m:tm(0.09,-0.9,0)}]),
  bat:mergeGeos([{g:cyl(0.055,0.03,0.85,8),color:'#b88a55',m:tm(0,-1.02,0)}]),
  grenade:mergeGeos([{g:new THREE.SphereGeometry(0.06,8,6),color:'#3e5a33',m:tm(0,-0.68,0)}]),
  molotov:mergeGeos([{g:cyl(0.035,0.045,0.18,8),color:'#5c8a3a',m:tm(0,-0.7,0)},{g:new THREE.BoxGeometry(0.03,0.07,0.03),color:'#e8e2d0',m:tm(0,-0.82,0)}])};
const WKIND=[null,'pistol','shotgun','mp','grenade','bat','rifle','molotov',null,'rifle'];
const phoneGeo=mergeGeos([{g:new THREE.BoxGeometry(0.07,0.13,0.016),color:'#16171a'},{g:new THREE.BoxGeometry(0.058,0.11,0.004),color:'#3a5a7a',m:tm(0,0,0.009)}]);
const pedObjs=new Map();const bloodGeo=new THREE.CircleGeometry(1,20);bloodGeo.rotateX(-Math.PI/2);const bloodMat=new THREE.MeshBasicMaterial({color:'#5a0d0d',transparent:true,opacity:0.78,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
function pedObj(p){
  let o=pedObjs.get(p.id);if(o)return o;const L=pedLook(p);
  const g=new THREE.Group();const torso=new THREE.Group();g.add(torso);const bg=pedGeometry(p);const body=new THREE.Mesh(bg,pedMat);body.castShadow=true;torso.add(body);
  const head=new THREE.Mesh(bg.userData.head,pedMat);head.position.set(0,1.64,0);head.castShadow=true;torso.add(head);
  // two-segment legs: thigh pivots at the hip, shin at the knee
  const St=pedStyle(p,L);const tg=limbGeometry('thigh',L.pants,L.skin,St.legs),sg=limbGeometry('shin',L.pants,L.shoe,St.legs,L.skin);
  const mkLeg=(z)=>{const t=new THREE.Mesh(tg,pedMat);t.position.set(0,0.92,z);const s=new THREE.Mesh(sg,pedMat);s.position.y=-0.46;t.add(s);t.castShadow=true;t.shin=s;g.add(t);return t};
  const l1=mkLeg(0.095),l2=mkLeg(-0.095);
  const sleeve=St.outfit==='coat'?St.coat:St.outfit==='jacket'&&p.kind!=='player'?St.coat:St.outfit==='dirndl'?'#f4efe6':p.shirt,longS=St.outfit==='coat'||St.outfit==='jacket'||St.outfit==='hoodie'||(St.outfit!=='tee'&&St.outfit!=='dirndl'&&L.long);
  const ug=limbGeometry('uarm',sleeve,L.skin,longS?1:0),fg=limbGeometry('farm',sleeve,L.skin,longS?1:0);
  const mkArm=(z)=>{const u=new THREE.Mesh(ug,pedMat);u.position.set(0,1.52,z);const f=new THREE.Mesh(fg,pedMat);f.position.y=-0.31;u.add(f);u.fore=f;torso.add(u);return u};
  const a1=mkArm(0.255),a2=mkArm(-0.255);   // limbs below the hip and the arms don't cast shadows: invisible from above, saves draw calls
  let gun=null;if(p.kind!=='civ'){gun=new THREE.Mesh(WGEO.pistol,pedMat);gun.visible=false;gun.position.y=0.31;a1.fore.add(gun)}
  let wave=null;if(p.wave){wave=new THREE.Mesh(new THREE.RingGeometry(0.8,1.05,24),new THREE.MeshBasicMaterial({color:'#ffc61a',side:THREE.DoubleSide}));wave.rotation.x=-Math.PI/2;wave.position.y=0.1;g.add(wave)}
  let phone=null;if(p.kind==='civ'){phone=new THREE.Mesh(phoneGeo,pedMat);phone.position.set(0.03,-0.33,0.0);phone.visible=false;a2.fore.add(phone)}
  scene.add(g);o={g,torso,body,head,l1,l2,a1,a2,gun,wave,phone,pool:null,wk:null,yaw:p.a,hy:0,hp:0,look:0,lookT:0};pedObjs.set(p.id,o);return o;
}
// one stride of hip flexion (+ = thigh forward) and knee flexion in degrees, from typical gait data
const GAIT=(()=>{const K={wh:[[0,22],[0.12,18],[0.3,4],[0.5,-10],[0.6,-12],[0.7,-2],[0.85,20]],wk:[[0,4],[0.12,16],[0.3,6],[0.5,8],[0.62,38],[0.72,60],[0.85,30],[0.95,6]],
    rh:[[0,28],[0.1,16],[0.3,-12],[0.38,-16],[0.5,0],[0.65,38],[0.8,44],[0.92,34]],rk:[[0,18],[0.1,36],[0.3,20],[0.42,52],[0.55,105],[0.68,95],[0.8,55],[0.93,20]]};
  const out={};for(const k in K){const pts=K[k],n=pts.length,N=128,tab=new Float32Array(N);
    for(let i=0;i<N;i++){const t=i/N;let j=n-1;for(let q=0;q<n;q++)if(pts[q][0]<=t)j=q;const p1=pts[j],p2=pts[(j+1)%n],p0=pts[(j-1+n)%n],p3=pts[(j+2)%n];
      const t1=p1[0],t2=j+1<n?p2[0]:1+p2[0];const u=(t-t1)/(t2-t1);const u2=u*u,u3=u2*u;   // Catmull-Rom through the keys (periodic)
      tab[i]=0.5*((2*p1[1])+(-p0[1]+p2[1])*u+(2*p0[1]-5*p1[1]+4*p2[1]-p3[1])*u2+(-p0[1]+3*p1[1]-3*p2[1]+p3[1])*u3)}
    out[k]=t=>{const x=t*N,i=Math.floor(x)%N,f=x-Math.floor(x);return tab[i]+(tab[(i+1)%N]-tab[i])*f}}
  return out})();
function posePed(o,p,isPlayer){posePed0(o,p,isPlayer);const hz=W.hillAt(p.x,p.y)+W.bridgeH(p.x,p.y)+(W.platAt?W.platAt(p.x,p.y):0)-(p.swim&&!p.deep&&!p.inCar?0.4:0)+(p.swim&&!p.inCar&&W.waterY?W.waterY(p.x,p.y)+0.04:0);   // wading: knee-deep; in the Isar the water is well below the street
if(hz){o.g.position.y+=hz;if(o.pool)o.pool.position.y+=hz}}   // walking up the Monopteros hill
const wrapA=a=>{a=(a+Math.PI)%(Math.PI*2);if(a<0)a+=Math.PI*2;return a-Math.PI};
function posePed0(o,p,isPlayer){
  const T=S.G.time,dt=frameDt,idn=typeof p.id==='number'?p.id:0;
  // the body turns smoothly instead of snapping to a new heading
  if(p.state==='down'||p.state==='dead'||p.state==='sit'||isPlayer)o.yaw=p.a;else o.yaw+=wrapA(p.a-o.yaw)*Math.min(1,dt*9);
  o.g.position.set(p.x,0,p.y);o.g.rotation.set(0,-o.yaw,0);o.torso.rotation.set(0,0,0);o.torso.position.set(0,0,0);o.head.rotation.set(0,0,0);
  for(const a of[o.a1,o.a2]){a.rotation.set(0,0,0);a.fore.rotation.set(0,0,0)}
  if(o.phone)o.phone.visible=false;
  if(p.state==='sit'){   // pillion passenger: thighs forward, shins down, hands on the driver's hips
    o.g.position.set(p.x,p.sitZ-0.92,p.y);if(o.pool){scene.remove(o.pool);o.pool=null}
    for(const l of[o.l1,o.l2]){l.rotation.set(0,0,1.35);l.shin.rotation.set(0,0,-1.5)}o.l1.rotation.x=0.12;o.l2.rotation.x=-0.12;
    o.a1.rotation.set(0.15,0,0.75);o.a2.rotation.set(-0.15,0,0.75);o.a1.fore.rotation.set(0,0,0.5);o.a2.fore.rotation.set(0,0,0.5);o.torso.rotation.set(0,0,-0.12);if(o.gun)o.gun.visible=false;return}
  if(p.state==='down'||p.state==='dead'){
    o.g.rotation.set(0,-p.a,Math.PI/2*0.97,'YZX');o.g.position.y=0.13;o.l1.rotation.set(0.12,0,0.05);o.l2.rotation.set(-0.15,0,-0.08);o.l1.shin.rotation.set(0,0,-0.25);o.l2.shin.rotation.set(0,0,-0.05);o.a1.rotation.set(-1.25,0,0.25);o.a2.rotation.set(1.1,0,-0.2);if(o.gun)o.gun.visible=false;
    o.head.rotation.set(0.3,0,-0.2);
    if(p.state==='dead'){if(!o.pool){o.pool=new THREE.Mesh(bloodGeo,bloodMat);o.pool.renderOrder=3;scene.add(o.pool)}const k=Math.min(1,(p.deadT||0)/6);o.pool.scale.setScalar(0.35+k*0.9);o.pool.position.set(p.x-Math.cos(p.a)*0.7,0.03,p.y-Math.sin(p.a)*0.7)}
    return}
  if(o.pool){scene.remove(o.pool);o.pool=null}
  if(p.swim&&p.deep&&!p.inCar){   // swimming: breaststroke with the head out of the water; treading water when you stop
    const sp=p.spdNow||Math.hypot(p.vx||0,p.vy||0),mv=clamp((sp-0.2)/1.2,0,1);o.swimK=(o.swimK||0)+(mv-(o.swimK||0))*Math.min(1,dt*3);const k=o.swimK;
    o.swimPh=(o.swimPh||0)+dt*(1.6+k*2.6);const ph=o.swimPh,pull=0.5-0.5*Math.cos(ph),kick=Math.pow(0.5-0.5*Math.cos(ph+2.2),1.5);
    const tilt=0.25+k*1.07;o.g.rotation.set(0,-o.yaw,-tilt,'YZX');
    const back=k*1.2;o.g.position.x-=Math.cos(o.yaw)*back;o.g.position.z-=Math.sin(o.yaw)*back;
    o.g.position.y=-1.42+k*1.0+pull*0.06*k+Math.sin(T*1.7)*0.025;
    // arms: stretched forward, sweep out and back under the chest with bent elbows, then shoot forward again (treading: sculling at the sides)
    const az=lerp(0.35+Math.sin(ph)*0.15,2.95-1.15*pull,k),ax=lerp(1.0+Math.sin(ph)*0.25,0.15+0.85*pull,k),fz=lerp(0.6,0.2+1.3*pull*pull,k);
    o.a1.rotation.set(ax,0,az);o.a2.rotation.set(-ax,0,az);o.a1.fore.rotation.set(0,0,fz);o.a2.fore.rotation.set(0,0,fz);
    // legs: frog kick (knees up and out, then a snap back together); treading: slow cycling
    const tz=lerp(0.35+Math.sin(ph)*0.3,0.15+1.0*kick,k),sz=lerp(-0.6-Math.sin(ph+1)*0.3,-(0.2+1.7*kick),k),tx=lerp(0.1,0.45*kick,k);
    o.l1.rotation.set(tx,0,tz);o.l2.rotation.set(-tx,0,lerp(0.35-Math.sin(ph)*0.3,0.15+1.0*kick,k));o.l1.shin.rotation.set(0,0,sz);o.l2.shin.rotation.set(0,0,lerp(-0.6+Math.sin(ph+1)*0.3,-(0.2+1.7*kick),k));
    o.torso.rotation.set(0,0,0);o.head.rotation.set(0,0,tilt*0.85);if(o.gun)o.gun.visible=false;return}
  const act=p.state==='walk'?p.act:null;
  if(act==='sit'){   // on a park bench: thighs level, shins down, hands in the lap (some read their phone)
    o.g.position.y=-0.37;for(const l of[o.l1,o.l2]){l.rotation.set(0,0,1.5);l.shin.rotation.set(0,0,-1.45)}o.l1.rotation.x=0.06;o.l2.rotation.x=-0.06;o.torso.rotation.z=0.06;
    if(idn%3===0){phonePose(o);o.head.rotation.z=-0.5}else{o.a1.rotation.set(0.12,0,0.55);o.a2.rotation.set(-0.12,0,0.55);o.a1.fore.rotation.set(0,0,0.75);o.a2.fore.rotation.set(0,0,0.75)}
    o.torso.position.y=Math.sin(T*1.6+idn)*0.003;headLook(o,p,dt,0.9);return}
  const sp=p.spdNow||0,moving=sp>0.25;const ph=p.anim||0;
  const elder=!!p.elder,jog=!!p.jog,panic=p.state==='flee';
  // gait from motion-capture-like keyframe curves (hip and knee angle over one stride), blended from walking to running by speed;
  // the knee flexes after toe-off and reaches forward bent; arms swing against the legs; the hips follow the planted foot
  const tt=((ph/6.2832)%1+1)%1;let bl=moving?smooth(2.2,4.6,sp):0;if(jog&&moving)bl=Math.max(bl,0.82);
  const ampW=(moving?clamp(0.45+sp/2.6,0.45,1):0)*(elder?0.72:1),ampR=clamp(0.82+(sp-4)/14,0.82,1.12)*(jog?0.85:1);
  const leg=(o2,t)=>{const hip=(GAIT.wh(t)*(1-bl)*ampW+GAIT.rh(t)*bl*ampR)*0.01745,kn=(GAIT.wk(t)*(1-bl)*ampW+GAIT.rk(t)*bl*ampR)*0.01745+0.04+(elder?0.12:0);
    o2.rotation.set(0,0,hip);o2.shin.rotation.set(0,0,-kn);return[0.46*Math.cos(hip)+0.465*Math.cos(hip-kn),hip]};
  const[h1,hp1]=moving?leg(o.l1,tt):[0.925,0],[h2,hp2]=moving?leg(o.l2,(tt+0.5)%1):[0.925,0];
  if(!moving){   // standing: weight on one leg now and then, the other knee relaxed
    const w=Math.sin(T*0.35+idn*1.7);o.l1.rotation.set(0.03,0,0.02);o.l2.rotation.set(-0.03,0,-0.02);o.l1.shin.rotation.set(0,0,w>0.4?-0.16:-0.05);o.l2.shin.rotation.set(0,0,w<-0.4?-0.16:-0.05);
    o.torso.rotation.x=w>0.4?0.025:w<-0.4?-0.025:0}
  const lean=(moving?0.03+bl*0.16:0)+(elder?0.17:0)+(panic?0.08:0);
  const aK=(0.55+bl*0.35)*(panic?1.5:1)*(elder?0.6:1),aBias=bl*0.15;
  o.a1.rotation.set(0.07,0,aBias-aK*(hp1-0.12*bl)+lean*0.4);o.a2.rotation.set(-0.07,0,aBias-aK*(hp2-0.12*bl)+lean*0.4);
  const elb=0.18+bl*1.2+(panic?0.5:0)+(jog?0.3:0);o.a1.fore.rotation.set(0,0,elb+Math.max(0,-hp1)*0.4);o.a2.fore.rotation.set(0,0,elb+Math.max(0,-hp2)*0.4);
  o.torso.rotation.y=(hp2-hp1)*0.22;o.torso.rotation.z=-lean;
  // lean pivots at the hip joint (not at the ground), so the hips stay on top of the legs
  o.torso.position.set(-Math.sin(lean)*0.95,(1-Math.cos(lean))*0.95,0);
  if(elder)o.head.rotation.z=0.12;
  o.g.position.y=moving?Math.max(h1,h2)-0.925:0;
  if(!moving)o.torso.position.y+=Math.sin(T*1.7+idn)*0.0035;   // breathing
  // everyday actions
  if(p.kind==='civ'&&!panic){
    if(act==='call'){o.a2.rotation.set(0.5,0,1.45);o.a2.fore.rotation.set(0,0,2.35);o.head.rotation.x=-0.1;if(o.phone)o.phone.visible=true;o.a1.rotation.set(0.05,0,idn%2?0.05:-0.1);o.a1.fore.rotation.set(0,0,idn%2?0.3:1.2)}
    else if(act==='talk'){const speak=Math.floor(T/2.6+idn*0.37)%2===0;
      if(speak){o.a1.rotation.set(0.08,0,0.3+0.2*Math.sin(T*1.9+idn));o.a1.fore.rotation.set(0,0.2,1.0+0.5*Math.sin(T*2.7+idn));o.a2.rotation.set(-0.08,0,0.2+0.15*Math.sin(T*1.5+idn+1));o.a2.fore.rotation.set(0,-0.2,0.8+0.4*Math.sin(T*2.2+idn))}
      else{o.a1.rotation.set(-0.06,0,-0.05);o.a1.fore.rotation.set(0,0,0.35);o.a2.rotation.set(0.06,0,-0.05);o.a2.fore.rotation.set(0,0,0.35);o.head.rotation.z=-0.06+0.07*Math.sin(T*2.4+idn)}}
    else if(act==='window'){o.a1.rotation.set(0.12,0,-0.32);o.a1.fore.rotation.set(0,1.35,0.95);o.a2.rotation.set(-0.12,0,-0.32);o.a2.fore.rotation.set(0,-1.35,0.95);o.head.rotation.z=-0.08}
    else if(act==='look'){if(idn%2){o.a1.rotation.set(-0.12,0,-0.12);o.a1.fore.rotation.set(0,0,0.4);o.a2.rotation.set(0.12,0,-0.12);o.a2.fore.rotation.set(0,0,0.4)}else{o.a1.rotation.set(0.42,0,0.32);o.a1.fore.rotation.set(0,0.6,1.95);o.a2.rotation.set(-0.42,0,0.32);o.a2.fore.rotation.set(0,-0.6,1.95)}}
    else if(p.walkPhone>0||(!moving&&!act&&idn%5===2)){phonePose(o);o.head.rotation.z=-0.42}
    else if(!moving&&!act&&idn%4===1){o.a1.rotation.set(-0.12,0,-0.12);o.a1.fore.rotation.set(0,0,0.4);o.a2.rotation.set(0.12,0,-0.12);o.a2.fore.rotation.set(0,0,0.4)}   // hands in the pockets
  }
  headLook(o,p,dt,act==='look'?1:0.75);
  if(p.state==='wave'){o.a1.rotation.set(-2.6+Math.sin(S.G.time*8)*0.3,0,0);o.a1.fore.rotation.set(0,0,0.5)}
  // weapon in hand
  const w=isPlayer?S.player.weapon:p.remote?p.weapon:p.mil?6:(p.kind==='cop'&&S.stars()>=2?(S.stars()>=4?3:1):0);const wk=WKIND[w]||null;
  if(o.gun){o.gun.visible=!!wk;if(wk&&o.wk!==wk){o.gun.geometry=WGEO[wk];o.wk=wk}}
  const punch=isPlayer?S.player.punch:0,thr=isPlayer?S.player.throwT:0;
  if(wk==='bat'){o.a1.fore.rotation.set(0,0,0);if(punch>0){const u=1-punch/0.3;o.a1.rotation.set(0,1.3-u*2.6,1.25)}else{o.a1.rotation.set(0,0.15,0.35)}}
  else if(wk==='grenade'||wk==='molotov'){if(thr>0){const u=1-thr/0.35;o.a1.rotation.set(0,0,2.9-u*1.6)}}
  else if(wk){const two=wk!=='pistol';o.a1.rotation.set(0,two?0.12:0.22,1.5);o.a1.fore.rotation.set(0,0,0);if(two){o.a2.rotation.set(0,-0.62,1.3);o.a2.fore.rotation.set(0,0,0.35)}o.torso.rotation.z=0;o.torso.rotation.y=0;o.torso.position.set(0,0,0);o.head.rotation.set(0,0,0)}
  else if(punch>0){const u=1-punch/0.18;o.a1.rotation.set(0,0.2,Math.sin(u*Math.PI)*1.6);o.a1.fore.rotation.set(0,0,0.9*(1-Math.sin(u*Math.PI)))}
  if(o.wave)o.wave.visible=!!p.wave&&p.state==='wave';
}
function phonePose(o){o.a1.rotation.set(0.2,0,0.38);o.a1.fore.rotation.set(0,0,1.3);o.a2.rotation.set(-0.2,0,0.38);o.a2.fore.rotation.set(0,0,1.3);if(o.phone)o.phone.visible=true}
// where someone looks: at the person they talk to, a siren, a car racing past, the player close by, or now and then around
function headLook(o,p,dt,k){
  o.lookT-=dt;if(o.lookT<=0){o.lookT=0.3+Math.random()*0.3;let tx=null,ty=null;
    if(p.partner){tx=p.partner.x;ty=p.partner.y}
    else{const sv=S.G.sirens&&S.G.sirens.find(c=>Math.abs(c.x-p.x)<28&&Math.abs(c.y-p.y)<28);if(sv){tx=sv.x;ty=sv.y}
      else{const P=S.player,src=P.inCar||P;if(Math.abs(src.x-p.x)<9&&Math.abs(src.y-p.y)<9&&p.kind!=='player'){tx=src.x;ty=src.y}}
      if(tx===null&&p.state==='flee'){tx=p.fx;ty=p.fy}}
    if(tx!==null){const rel=wrapA(Math.atan2(ty-p.y,tx-p.x)-o.yaw);o.look=Math.abs(rel)<1.9?clamp(rel,-1.1,1.1):0}
    else{if(Math.random()<0.08)o.glance=(Math.random()-0.5)*1.4;else if(Math.random()<0.15)o.glance=0;o.look=(o.glance||0)*(p.act==='look'?1.4:0.6)}}
  o.hy+=(o.look-o.hy)*Math.min(1,dt*4);o.head.rotation.y=-o.hy*k;
}
function syncPeds(){
  const f=camFocus();const alive=new Set();
  for(const p of S.peds){if(Math.abs(p.x-f.x)>140||Math.abs(p.y-f.y)>140)continue;alive.add(p.id);posePed(pedObj(p),p,false)}
  for(const p of IH.remote.peds){if(Math.abs(p.x-f.x)>220||Math.abs(p.y-f.y)>220)continue;alive.add(p.id);posePed(pedObj(p),p,false)}
  // passengers: hidden inside cars and aircraft, sitting on the pillion of a motorbike
  const sitOn=(ped,car,seat)=>{if(!car||!car.t||!car.t.bike)return;const o=pedObj(ped);alive.add(ped.id);const u=-0.55,ca=Math.cos(car.a),sa=Math.sin(car.a);
    ped.x=car.x+ca*u;ped.y=car.y+sa*u;ped.a=car.a;ped.state='sit';ped.sitZ=(car.z||0)+0.98;posePed(o,ped,false);ped.state='walk'};
  for(const r of(IH.remote.riders||[]))sitOn(r.ped,r.car,r.seat);
  const P=S.player;
  if(S.G.state!=='menu'&&P.ride&&P.rideCar&&P.rideCar.t.bike){const proxy=P._sitProxy||(P._sitProxy=Object.assign({},P,{id:P.id+'_sit',kind:'player'}));proxy.shirt=P.shirt;proxy.weapon=P.weapon;sitOn(proxy,P.rideCar,P.ride.seat)}
  if(S.G.state!=='menu'&&!P.inCar&&!P.ride&&!P.hidden&&!(R3.scope&&R3.scope.on)){alive.add(P.id);const o=pedObj(P);posePed(o,P,true);P.throwT=Math.max(0,(P.throwT||0)-1/60)}
  for(const[id,o]of pedObjs){if(!alive.has(id)){scene.remove(o.g);if(o.pool)scene.remove(o.pool);pedObjs.delete(id)}}
}

/* ---------- particles ---------- */
const PMAX=1400;
function makePoints(additive){
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(PMAX*3),3));g.setAttribute('rgba',new THREE.BufferAttribute(new Float32Array(PMAX*4),4));g.setAttribute('size',new THREE.BufferAttribute(new Float32Array(PMAX),1));g.setDrawRange(0,0);
  const m=new THREE.ShaderMaterial({uniforms:{scale:{value:600}},transparent:true,depthWrite:false,blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
    vertexShader:'attribute float size;attribute vec4 rgba;varying vec4 vC;uniform float scale;void main(){vC=rgba;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=max(1.0,size*scale/-mv.z);gl_Position=projectionMatrix*mv;}',
    fragmentShader:'varying vec4 vC;void main(){vec2 d=gl_PointCoord-0.5;float r=length(d);if(r>0.5)discard;float a=vC.a*smoothstep(0.5,0.12,r);gl_FragColor=vec4(vC.rgb,a);}'});
  const pts=new THREE.Points(g,m);pts.frustumCulled=false;pts.renderOrder=5;scene.add(pts);return pts;
}
let ptsN,ptsA;
const tmpC=new THREE.Color();
function syncParticles(){
  const f=camFocus();const lk=1-0.55*ENV.night;
  const fill=(pts,pred)=>{const pa=pts.geometry.attributes.position.array,ca=pts.geometry.attributes.rgba.array,sa=pts.geometry.attributes.size.array;let n=0;
    const put=(x,y,z,r,g,b,a,s)=>{if(n>=PMAX)return;pa[n*3]=x;pa[n*3+1]=z;pa[n*3+2]=y;ca[n*4]=r;ca[n*4+1]=g;ca[n*4+2]=b;ca[n*4+3]=a;sa[n]=s;n++};
    pred(put);pts.geometry.setDrawRange(0,n);pts.geometry.attributes.position.needsUpdate=true;pts.geometry.attributes.rgba.needsUpdate=true;pts.geometry.attributes.size.needsUpdate=true};
  fill(ptsN,put=>{for(const p of S.parts){if(Math.abs(p.x-f.x)>160||Math.abs(p.y-f.y)>160)continue;const a=p.life/p.max;
    if(p.k==='smoke')put(p.x,p.y,p.z,0.75*lk,0.75*lk,0.75*lk,a*0.5,p.size*2);else if(p.k==='smokeD')put(p.x,p.y,p.z,0.18,0.17,0.16,a*0.6,p.size*2);
    else if(p.k==='drop')put(p.x,p.y,p.z,0.8*lk,0.92*lk,1*lk,a*0.9,p.size*2);else if(p.k==='vapor')put(p.x,p.y,p.z,0.95*lk,0.95*lk,0.97*lk,a*0.22,p.size*2);else if(p.k==='spray')put(p.x,p.y,p.z,0.78*lk,0.82*lk,0.86*lk,a*0.2,p.size*2);else if(p.k==='deb'){tmpC.set(p.col||'#333').convertLinearToSRGB();put(p.x,p.y,p.z,tmpC.r*lk,tmpC.g*lk,tmpC.b*lk,Math.min(1,a*2),p.size*2)}}});
  fill(ptsA,put=>{for(const p of S.parts){if(Math.abs(p.x-f.x)>160||Math.abs(p.y-f.y)>160)continue;const a=p.life/p.max;
    if(p.k==='fire')put(p.x,p.y,p.z,1,0.55+0.3*a,0.15,a,p.size*2);else if(p.k==='spark')put(p.x,p.y,p.z,1,0.85,0.4,a,0.22);else if(p.k==='flash')put(p.x,p.y,p.z,1,0.9,0.6,a,p.size*2);else if(p.k==='boom'){put(p.x,p.y,p.z,1,0.75,0.3,a,p.size*2);put(p.x,p.y,p.z+1,1,0.95,0.7,a,p.size)}}
    for(const b of S.bullets)put(b.x,b.y,b.z===undefined?1.2:b.z,1,0.9,0.5,0.9,0.3);
    for(const sh of S.shells||[]){put(sh.x,sh.y,sh.z,1,0.8,0.4,1,sh.missile?0.9:0.7);if(sh.missile)put(sh.x-sh.vx*0.01,sh.y-sh.vy*0.01,sh.z-sh.vz*0.01,1,0.5,0.15,0.9,1.4)}});
}
/* ---------- rain ---------- */
let rainMesh=null;
function buildRain(){
  const N=2200,pos=new Float32Array(N*2*3),end=new Float32Array(N*2);const r=rnd(44);
  for(let i=0;i<N;i++){const x=(r()-0.5)*110,z=(r()-0.5)*110,y=r();for(let k=0;k<2;k++){pos[(i*2+k)*3]=x;pos[(i*2+k)*3+1]=y;pos[(i*2+k)*3+2]=z;end[i*2+k]=k}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('aEnd',new THREE.BufferAttribute(end,1));
  const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{time:U.time,center:{value:new THREE.Vector3()},amount:{value:0},col:{value:new THREE.Color('#c9d4e0')}},
    vertexShader:'attribute float aEnd;uniform float time;uniform vec3 center;varying float vA;void main(){float H=45.0;float y=mod(position.y*H-time*24.0,H);vec3 p=vec3(center.x+position.x,y+aEnd*1.1,center.z+position.z);p.x+=aEnd*0.15;vA=aEnd;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);}',
    fragmentShader:'uniform float amount;uniform vec3 col;varying float vA;void main(){gl_FragColor=vec4(col,amount*0.35*(0.3+vA));\n#include <colorspace_fragment>\n}'});
  rainMesh=new THREE.LineSegments(g,m);rainMesh.frustumCulled=false;rainMesh.renderOrder=6;scene.add(rainMesh);
}
function updateRain(){if(!rainMesh)return;const a=ENV.rain;rainMesh.visible=a>0.03;if(!rainMesh.visible)return;const u=rainMesh.material.uniforms;u.amount.value=a;u.center.value.set(lookPos.x,0,lookPos.z);u.col.value.set(ENV.night>0.5?'#7f8b9c':'#c9d4e0')}

/* ---------- skids, decals, grenades ---------- */
let skidMesh,skidN=-1,skidLen=0;const SKMAX=1200;
function buildSkids(){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(SKMAX*18),3));g.setDrawRange(0,0);skidMesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:'#111214',transparent:true,opacity:0.32,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4}));skidMesh.frustumCulled=false;skidMesh.renderOrder=3;scene.add(skidMesh)}
function syncSkids(){const sk=S.skids;if(sk.length===skidLen&&sk[0]===skidN)return;skidLen=sk.length;skidN=sk[0];const a=skidMesh.geometry.attributes.position.array;let n=0;
  for(const s of sk){if(n>=SKMAX)break;const dx=s[2]-s[0],dy=s[3]-s[1],l=hypot(dx,dy)||1;const nx=-dy/l*0.11,ny=dx/l*0.11;const y=0.1;const q=[[s[0]+nx,s[1]+ny],[s[2]+nx,s[3]+ny],[s[2]-nx,s[3]-ny],[s[0]-nx,s[1]-ny]];const o=n*18;
    const v=(i,k)=>{a[o+k*3]=q[i][0];a[o+k*3+1]=y;a[o+k*3+2]=q[i][1]};v(0,0);v(1,1);v(2,2);v(0,3);v(2,4);v(3,5);n++}
  skidMesh.geometry.setDrawRange(0,n*6);skidMesh.geometry.attributes.position.needsUpdate=true}
const decalMeshes=[];let decalSeen=0,decalTex=null;
function syncDecals(){if(S.decals.length===decalSeen&&decalMeshes.length===S.decals.length)return;decalSeen=S.decals.length;
  if(!decalTex)decalTex=canvasTex(64,64,(g)=>{const gr=g.createRadialGradient(32,32,4,32,32,32);gr.addColorStop(0,'rgba(18,16,14,.95)');gr.addColorStop(0.6,'rgba(25,22,20,.6)');gr.addColorStop(1,'rgba(30,28,26,0)');g.fillStyle=gr;g.fillRect(0,0,64,64)});
  while(decalMeshes.length<S.decals.length){const m=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({map:decalTex,transparent:true,depthWrite:false}));m.rotation.x=-Math.PI/2;m.renderOrder=3;scene.add(m);decalMeshes.push(m)}
  S.decals.forEach((d,i)=>{const m=decalMeshes[i];m.position.set(d.x,0.11,d.y);m.scale.set(d.r*1.2,d.r,1);m.rotation.z=d.a||0;m.visible=true});for(let i=S.decals.length;i<decalMeshes.length;i++)decalMeshes[i].visible=false}
const grenadeMeshes=[];
const molMat=lam('#5c8a3a',{emissive:'#402000'}),grenMat=lam('#3e5a33');
function syncGrenades(){while(grenadeMeshes.length<S.grenades.length){const m=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.12,0.36,8),grenMat);scene.add(m);grenadeMeshes.push(m)}grenadeMeshes.forEach((m,i)=>{const g=S.grenades[i];m.visible=!!g;if(g){m.position.set(g.x,g.z,g.y);m.material=g.molotov?molMat:grenMat;m.rotation.set(S.G.time*9,0,S.G.time*7);if(g.molotov&&Math.random()<0.5)S.parts.push({k:'fire',x:g.x,y:g.y,z:g.z+0.2,vx:0,vy:0,vz:0.5,life:0.2,max:0.2,size:0.3})}})}

/* ---------- camera ---------- */
let camPos=new THREE.Vector3(600,60,700),lookPos=new THREE.Vector3(600,0,640),shake=0,lastDist=90,camHD=60,shadowSpan=0;
R3.shake=v=>{shake=Math.min(1.2,shake+v)};
let camAlt=0,camPrev=null,scopeWas=false;const _sF=new THREE.Vector3(),_sR=new THREE.Vector3(),_sU=new THREE.Vector3(),_sC=new THREE.Vector3();
function updateCamera(dt){
  const P=S.player,G=S.G;let tx,ty,vx=0,vy=0,heading=null,speed=0;
  if(G.state==='menu'){const t=cam.target;tx=t.x;ty=t.y;vx=t.vx||0;vy=t.vy||0;heading=t.a}
  else if(P.inCar||P.rideCar){const c=P.inCar||P.rideCar;tx=c.x;ty=c.y;vx=c.vx;vy=c.vy;heading=c.a;speed=hypot(vx,vy);if(c.t.plane){camAlt=lerp(camAlt,c.z||0,1-Math.exp(-3*dt));speed=Math.min(speed,60)}}
  else{tx=P.x;ty=P.y;vx=P.vx;vy=P.vy;if(hypot(vx,vy)>1)heading=P.a}
  const chase=IH.settings.cam==='chase'&&G.state!=='menu';
  // follow camera with free look (swipe outside the joystick): the follow direction (cam.base) turns behind you,
  // a swipe adds an offset (cam.look / cam.lookP). In vehicles the offset springs back after a moment of driving,
  // on foot a swipe turns the camera for good and pauses the auto-follow for a few seconds.
  if(cam.base===undefined)cam.base=cam.yaw;cam.look=cam.look||0;cam.lookP=cam.lookP||0;cam.lookHold=(cam.lookHold||0)-dt;cam.freeT=(cam.freeT||0)-dt;
  const inVeh=!!(P.inCar||P.rideCar)&&G.state!=='menu';
  if(chase&&heading!==null&&!(!inVeh&&cam.freeT>0)){const want=heading+Math.PI/2;let d=want-cam.base;while(d>Math.PI)d-=Math.PI*2;while(d<-Math.PI)d+=Math.PI*2;cam.base+=d*(1-Math.exp(-(inVeh?3.2:1.6)*dt))}
  else if(!chase){let d=-cam.base;while(d>Math.PI)d-=Math.PI*2;while(d<-Math.PI)d+=Math.PI*2;cam.base+=d*(1-Math.exp(-4*dt));cam.look=0;cam.lookP=0}
  if(chase&&inVeh&&cam.lookHold<=0&&speed>3){const k=Math.exp(-2.2*dt);cam.look*=k;cam.lookP*=k}
  // (on foot the up/down look stays where you put it, like the turn)
  cam.yaw=cam.base+cam.look;
  const veh=P.inCar||P.rideCar,foot=!veh&&G.state!=='menu';const zoom=IH.settings.zoom||1;
  const pc=veh&&veh.t.plane?veh:null;if(!pc)camAlt=lerp(camAlt,0,1-Math.exp(-3*dt));
  const az=pc?(cam.airZoom||1)*(pc.type==='kampfjet'?1.3:1):1;   // aircraft: pinch zoom (two fingers); the fast fighter sits a bit further away by default
  let dist=chase?(foot?12:pc?(pc.t.len*0.9+14)*az:16+speed*0.3):(foot?66:G.state==='menu'?150:(pc?(80+pc.t.len*1.2+camAlt*0.5)*az:92+speed*1.25))*zoom;dist=Math.min(dist,chase?(pc?70*Math.max(1,az):32):(pc?260*Math.max(1,az):170));
  lastDist=lerp(lastDist,dist,1-Math.exp(-1.5*dt));if(cam.snap){lastDist=dist}
  const pitch=chase?clamp((foot?0.42:0.36)+cam.lookP,-0.08,1.25):G.state==='menu'?0.85:1.13;
  const ahead=chase?0:Math.min(18,speed*0.45);
  const sp=hypot(vx,vy)||1;
  const lx=tx+(sp>1?vx/sp*ahead:0),ly=ty+(sp>1?vy/sp*ahead:0);
  const fx=Math.sin(cam.yaw),fy=-Math.cos(cam.yaw);
  let hd=Math.cos(pitch)*lastDist;
  if(chase&&!(pc&&camAlt>3)){let free=hd;for(let s=1.5;s<=hd;s+=0.75){const g=W.at(lx-fx*s,ly-fy*s);if(g===W.TY.BUILD||g===W.TY.SOLID){free=Math.max(2.2,s-1.4);break}}camHD=Math.min(lerp(camHD,free,1-Math.exp(-8*dt)),free);hd=camHD}else camHD=hd;
  const pv=P.inCar||null,hz=pc?0:W.hillAt(tx,ty)+(P.swim&&!P.inCar&&W.waterY?W.waterY(tx,ty)+0.04:0)+(pv&&pv.layer==='low'?0:W.bridgeH(tx,ty));
  const want=new THREE.Vector3(lx-fx*hd,Math.sin(pitch)*lastDist+(chase?1.5:0)+camAlt+hz,ly-fy*hd);
  const lookUp=chase&&!pc?Math.max(0,0.22-pitch)*30:0;   // looking up: the aim point rises (the mountains, the sky)
  if(chase)want.y=Math.max(want.y,W.hillAt(want.x,want.z)+1.1);   // never into a slope
  const wantLook=new THREE.Vector3(lx+(chase?fx*6:0),(chase?1.4:0)+camAlt*(chase?1:0.85)+hz+lookUp,ly+(chase?fy*6:0));
  // fast aircraft: carry the camera along with the vehicle first, so the smoothing only acts on the offset (no lag that loses the plane)
  if(pc&&camPrev&&!cam.snap){const mx=tx-camPrev.x,my=ty-camPrev.y;if(Math.abs(mx)+Math.abs(my)<40){camPos.x+=mx;camPos.z+=my;lookPos.x+=mx;lookPos.z+=my}}camPrev={x:tx,y:ty};
  const k=cam.snap?1:1-Math.exp(-6*dt);camPos.lerp(want,k);lookPos.lerp(wantLook,k);cam.snap=false;
  camera.position.copy(camPos);if(shake>0.01){camera.position.x+=(Math.random()-0.5)*shake*0.8;camera.position.y+=(Math.random()-0.5)*shake*0.5;camera.position.z+=(Math.random()-0.5)*shake*0.8;shake*=Math.exp(-5*dt)}
  camera.lookAt(lookPos);
  cam.target=G.state==='menu'?cam.target:{x:tx,y:ty};
  // sun follows the view; shadow frustum covers what the camera sees
  const span=chase?70:clamp(lastDist*0.78,48,130);if(sun.castShadow&&Math.abs(span-shadowSpan)>4){shadowSpan=span;const sc=sun.shadow.camera;sc.left=-span;sc.right=span;sc.top=span;sc.bottom=-span;sc.updateProjectionMatrix()}
  // sun and shadow camera follow the view, snapped to whole shadow-map texels in light space: shadows don't shimmer or jump while you move
  {const sd=ENV.sunDir;_sF.set(-sd.x,-sd.y,-sd.z).normalize();_sR.set(0,1,0).cross(_sF);if(_sR.lengthSq()<1e-6)_sR.set(1,0,0);_sR.normalize();_sU.copy(_sF).cross(_sR);
   _sC.set(lookPos.x,0,lookPos.z);if(sun.castShadow&&shadowSpan>0){const tx=2*shadowSpan/sun.shadow.mapSize.x;const a=Math.round(_sC.dot(_sR)/tx)*tx,b=Math.round(_sC.dot(_sU)/tx)*tx,d=_sC.dot(_sF);_sC.copy(_sR).multiplyScalar(a).addScaledVector(_sU,b).addScaledVector(_sF,d)}
   sun.target.position.copy(_sC);sun.position.set(_sC.x+sd.x*180,_sC.y+sd.y*180,_sC.z+sd.z*180)}
  if(R3.camOverride){const o=typeof R3.camOverride==="function"?R3.camOverride():R3.camOverride;camera.position.set(o[0],o[1],o[2]);camera.lookAt(o[3],o[4],o[5])}
  // riding the BOB: a high view from behind the train, above the trees
  if(IH.alpen&&IH.alpen.riding&&IH.alpen.riding()){const cs=IH.alpen.trainCars();if(cs.length){const T=IH.alpen.train,lead=T.dir>0?cs.reduce((a,b)=>a):cs[cs.length-1],dx=Math.cos(lead.a)*T.dir,dz=Math.sin(lead.a)*T.dir;
      const want=new THREE.Vector3(lead.x-dx*34,W.terrainAt(lead.x,lead.y)+20,lead.y-dz*34),look=new THREE.Vector3(lead.x+dx*30,2,lead.y+dz*30);
      if(!R3._ride){R3._ride={p:want.clone(),l:look.clone()}}const k=1-Math.exp(-3*dt);R3._ride.p.lerp(want,k);R3._ride.l.lerp(look,k);camera.position.copy(R3._ride.p);camera.lookAt(R3._ride.l)}}
  else R3._ride=null;
  // looking through the scope: from the eye, along the aim, narrow field of view; the rifle kicks up after a shot
  {const sc=R3.scope;if(sc&&sc.on&&sc.x!==undefined){sc.kick=(sc.kick||0)*Math.exp(-6*dt);const pi=sc.apitch+sc.kick*0.05,cp=Math.cos(pi);camera.position.set(sc.x,sc.z,sc.y);camera.lookAt(sc.x+Math.cos(sc.ayaw)*cp*100,sc.z+Math.sin(pi)*100,sc.y+Math.sin(sc.ayaw)*cp*100);if(camera.fov!==sc.fov){camera.fov=sc.fov;camera.updateProjectionMatrix()}scopeWas=true}
   else if(scopeWas){camera.fov=38;camera.updateProjectionMatrix();scopeWas=false}}
  if(skyMesh)skyMesh.position.copy(camera.position);
}

/* ---------- per-frame update ---------- */
let riesT=0;
/* ---------- animals, the BOB train, the fishing float ---------- */
const animalObjs=new Map(),animalGeo={};
// a smooth tube through key sections K=[[x,y,z,ry,rz],...] (Catmull-Rom); paler underneath (vertex colours)
function tubeGeo(K,n,seg,top,bot,b0){b0=b0===undefined?-0.2:b0;const cr=(a,b,c,d,t)=>0.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);const N=K.length,pts=[];
  for(let i=0;i<N-1;i++)for(let s=0;s<n;s++){const t=s/n,a=K[Math.max(0,i-1)],b=K[i],c=K[i+1],d=K[Math.min(N-1,i+2)];pts.push(b.map((_,k)=>cr(a[k],b[k],c[k],d[k],t)))}pts.push(K[N-1].slice());
  const pos=[],col=[],idx=[],nr=seg+1,cT=new THREE.Color(top),cB=new THREE.Color(bot||top),cc=new THREE.Color();
  for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[Math.min(pts.length-1,i+1)],o=pts[Math.max(0,i-1)];let tx=q[0]-o[0],ty=q[1]-o[1],tz=q[2]-o[2];const l=Math.hypot(tx,ty,tz)||1;tx/=l;ty/=l;tz/=l;
    let bx=-tx*tz,by=-ty*tz,bz=1-tz*tz;const bl=Math.hypot(bx,by,bz)||1;bx/=bl;by/=bl;bz/=bl;const nx=by*tz-bz*ty,ny=bz*tx-bx*tz,nz=bx*ty-by*tx;
    for(let j=0;j<=seg;j++){const th=j/seg*Math.PI*2,cs=Math.cos(th),sn=Math.sin(th);pos.push(p[0]-nx*p[3]*cs+bx*p[4]*sn,p[1]-ny*p[3]*cs+by*p[4]*sn,p[2]-nz*p[3]*cs+bz*p[4]*sn);
      const up=-cs*ny+sn*by*0.3;cc.copy(cT).lerp(cB,clamp((b0-up)/0.45,0,1));col.push(cc.r,cc.g,cc.b)}}
  for(let i=0;i<pts.length-1;i++)for(let j=0;j<seg;j++){const a=i*nr+j;idx.push(a,a+nr,a+1,a+1,a+nr,a+nr+1)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g}
const tmE=(x,y,z,rx,ry,rz,sx,sy,sz)=>M4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx||0,ry||0,rz||0)),new THREE.Vector3(sx||1,sy||1,sz||1));
// body plans per species: torso / neck / head as key sections [x/L, y/H, ry/H, rz/w]; legs: hip height, knee, radii
function animalSpec(d){
  if(d.boar)return{w:0.19,torso:[[-0.48,0.64,0.03,0.05],[-0.44,0.65,0.17,0.6],[-0.3,0.66,0.25,0.9],[-0.05,0.68,0.29,1],[0.18,0.73,0.33,1],[0.34,0.72,0.29,0.85],[0.43,0.66,0.18,0.6],[0.47,0.63,0.05,0.2]],
    pivot:[0.4,0.7],head:[[-0.04,0.02,0.25,0.72],[0.06,0,0.22,0.64],[0.14,-0.07,0.15,0.45],[0.24,-0.15,0.09,0.28],[0.3,-0.19,0.066,0.2],[0.306,-0.193,0.062,0.19]],nose:[0.31,-0.195],
    hip:0.56,fx:0.28,hx:-0.3,lz:0.5,r:[0.15,0.085,0.06,0.048],hock:0.06,knee:0.42,graze:1};
  if(d.fox)return{w:0.12,torso:[[-0.47,0.8,0.03,0.05],[-0.43,0.8,0.15,0.6],[-0.3,0.78,0.19,0.9],[0,0.76,0.19,0.9],[0.25,0.8,0.21,0.9],[0.39,0.84,0.16,0.62],[0.45,0.88,0.05,0.25]],
    pivot:[0.38,0.9],head:[[-0.03,-0.04,0.16,0.62],[0.05,0.09,0.14,0.55],[0.09,0.18,0.15,0.6],[0.15,0.2,0.13,0.55],[0.23,0.16,0.065,0.25],[0.3,0.13,0.035,0.13],[0.315,0.127,0.01,0.03]],nose:[0.315,0.127],
    hip:0.7,fx:0.3,hx:-0.32,lz:0.5,r:[0.09,0.05,0.035,0.025],hock:0.07,knee:0.38,ear:[0.11,0.29,0.28,0.12,0.06],graze:1};
  if(d.hare)return{w:0.2,torso:[[-0.46,0.62,0.03,0.05],[-0.4,0.66,0.3,0.65],[-0.2,0.72,0.38,0.9],[0.05,0.73,0.33,0.85],[0.25,0.72,0.27,0.7],[0.35,0.75,0.18,0.5],[0.39,0.78,0.05,0.2]],
    pivot:[0.32,0.85],head:[[0,0.02,0.01,0.01],[0.02,0.06,0.25,0.6],[0.12,0.05,0.22,0.52],[0.2,-0.01,0.12,0.3],[0.24,-0.04,0.02,0.05]],nose:[0.235,-0.035],
    hip:0.55,fx:0.24,hx:-0.28,lz:0.5,r:[0.09,0.05,0.04,0.03],hock:-0.02,knee:0.3,ear:[0.07,0.3,0.62,0.07,0.07],hare:true,graze:1};
  if(d.cow)return{w:0.2,torso:[[-0.5,0.79,0.04,0.1],[-0.47,0.8,0.2,0.7],[-0.38,0.8,0.25,0.95],[-0.1,0.74,0.29,1],[0.2,0.74,0.29,1],[0.36,0.78,0.25,0.9],[0.45,0.78,0.15,0.6],[0.49,0.76,0.04,0.15]],
    pivot:[0.42,0.84],head:[[-0.03,0,0.22,0.6],[0.08,0.02,0.17,0.5],[0.15,0.04,0.15,0.44],[0.21,-0.02,0.13,0.38],[0.27,-0.13,0.1,0.32],[0.3,-0.19,0.08,0.3],[0.31,-0.21,0.02,0.05]],nose:[0.305,-0.2],
    hip:0.6,fx:0.33,hx:-0.35,lz:0.55,r:[0.12,0.06,0.045,0.04],hock:0.05,knee:0.36,ear:[0.2,0.0,0.14,0.05,0.09,1.3],graze:1};
  const g=d.horns;   // roe deer, red deer, chamois
  return{w:g?0.16:0.14,torso:[[-0.47,0.78,0.03,0.05],[-0.44,0.79,0.14,0.55],[-0.35,0.78,0.22,0.9],[-0.15,0.74,0.22,0.95],[0.08,0.74,0.23,0.95],[0.27,0.77,0.24,0.85],[0.4,0.8,0.16,0.62],[0.45,0.84,0.05,0.3]],
    pivot:[0.36,0.86],head:g?[[-0.02,-0.05,0.16,0.6],[0.05,0.09,0.12,0.48],[0.11,0.24,0.1,0.42],[0.15,0.32,0.1,0.42],[0.2,0.31,0.08,0.36],[0.25,0.26,0.055,0.25],[0.28,0.23,0.035,0.16],[0.29,0.225,0.01,0.03]]
      :[[-0.02,-0.05,0.15,0.55],[0.06,0.12,0.11,0.45],[0.13,0.3,0.085,0.38],[0.17,0.43,0.085,0.4],[0.22,0.42,0.08,0.36],[0.28,0.37,0.055,0.25],[0.32,0.33,0.038,0.17],[0.335,0.325,0.01,0.03]],
    nose:g?[0.29,0.225]:[0.335,0.325],hip:0.7,fx:0.3,hx:-0.32,lz:0.55,r:[0.1,0.055,0.036,0.026],hock:0.07,knee:0.36,ear:g?[0.14,0.36,0.16,0.05,0.05]:[0.15,0.47,0.2,0.08,0.06],graze:1}}
function animalModel(a){const d=a.d,L=d.len,H=d.h,sp=animalSpec(d),w=L*sp.w,col=d.col,bel=d.belly,dk=shadeHex(col,-0.35),hoof='#2a2420';const P=[],NP=[];
  const K=(arr,ox,oy,sc)=>arr.map(k=>[ox+k[0]*L,oy+k[1]*H,0,k[2]*H*(sc||1),k[3]*w*(sc||1)]);
  const S=(arr,x,y,z,sx,sy,sz,c,rx,ry,rz)=>arr.push({g:new THREE.SphereGeometry(1,12,9),color:c,m:tmE(x,y,z,rx,ry,rz,sx,sy,sz)});
  const T=(arr,keys,n,c1,c2,b0)=>arr.push({g:tubeGeo(keys,n||5,14,c1,c2,b0),vc:true});
  const red=d.antler,roe=!d.antler&&!d.horns&&!d.boar&&!d.fox&&!d.hare&&!d.cow,gams=d.horns;
  // torso: a lofted barrel, paler underneath
  T(P,K(sp.torso,0,0),6,col,bel,d.boar?-0.9:-0.25);
  if(d.boar)T(P,[[0.05*L,0.98*H,0,0.03,0.03],[0.2*L,1.06*H,0,0.07,0.05],[0.36*L,1.0*H,0,0.05,0.04],[0.44*L,0.9*H,0,0.02,0.02]],4,'#24201d');   // the bristly ridge
  if(roe||red){S(P,-0.445*L,0.8*H,0,0.03*L,0.1*H,0.42*w,red?'#d9c39a':'#f3ece0')}   // the pale rump patch
  if(d.cow){S(P,0.1*L,0.8*H,0.6*w,0.18*L,0.17*H,0.45*w,'#f2eee6');S(P,-0.22*L,0.84*H,-0.62*w,0.15*L,0.15*H,0.42*w,'#f2eee6');S(P,-0.05*L,0.9*H,0.5*w,0.12*L,0.12*H,0.55*w,'#f2eee6');
    S(P,-0.22*L,0.47*H,0,0.09*L,0.08*H,0.5*w,'#e6b7a8');for(const[x,z]of[[-0.18,0.22],[-0.18,-0.22],[-0.26,0.22],[-0.26,-0.22]])P.push({g:new THREE.CylinderGeometry(0.02,0.015,0.08,6),color:'#d89c8c',m:tm(x*L,0.41*H,z*w)})}
  // tails
  if(d.fox){T(P,[[-0.43*L,0.8*H,0,0.04,0.04],[-0.6*L,0.7*H,0,0.07,0.07],[-0.8*L,0.58*H,0,0.085,0.085],[-0.98*L,0.5*H,0,0.07,0.07],[-1.06*L,0.48*H,0,0.01,0.01]],5,col,shadeHex(col,0.2));S(P,-1.03*L,0.49*H,0,0.05,0.04,0.04,'#f4efe6')}
  else if(d.hare)S(P,-0.47*L,0.72*H,0,0.04,0.035,0.035,'#f7f3ec');
  else if(d.cow){P.push({g:rodGeo([-0.5*L,0.85*H,0],[-0.53*L,0.3*H,0],0.025,0.015),color:dk});S(P,-0.53*L,0.27*H,0,0.04,0.08,0.04,'#3a2a20')}
  else if(d.boar)P.push({g:rodGeo([-0.47*L,0.7*H,0],[-0.52*L,0.45*H,0],0.02,0.01),color:'#24201d'});
  else if(gams)P.push({g:rodGeo([-0.46*L,0.82*H,0],[-0.5*L,0.68*H,0],0.025,0.012),color:dk});
  else if(red)P.push({g:rodGeo([-0.46*L,0.84*H,0],[-0.5*L,0.72*H,0],0.035,0.02),color:'#6a4a30'});
  // neck and head in one smooth piece (a group pivoting at the withers, so it can go down to graze)
  const[px,py]=sp.pivot,nx=px*L,ny=py*H,hc=d.cow?'#f2eee6':gams?'#d8cdb8':col;
  T(NP,K(sp.head,0,0),5,red?shadeHex(col,-0.25):col,d.fox?'#f4efe6':bel,d.fox?0.1:-0.3);
  const hd=sp.head,hk=hd[Math.floor(hd.length/2)],hx=hk[0]*L,hy=hk[1]*H,hr=hk[2]*H;
  // a pale face (cow: the white Fleckvieh head; chamois: white with a black band from the horns over the eye)
  if(d.cow||gams){const f=hd.length-5,k0=hd[f],ov=[[k0[0]-0.03,k0[1]+0.01,0.01,0.01],...hd.slice(f).map(k=>[k[0],k[1],k[2]*1.05+0.004/H,k[3]*1.05])];T(NP,K(ov,0,0),4,'#ece5d6','#ece5d6');
    if(gams){const A=hd[f+1],B=hd[hd.length-2],ang=Math.atan2((B[1]-A[1])*H,(B[0]-A[0])*L),ln=Math.hypot((B[0]-A[0])*L,(B[1]-A[1])*H);
      for(const sd of[1,-1])S(NP,(A[0]+B[0])/2*L,(A[1]+B[1])/2*H+0.01,sd*((A[3]+B[3])/2*w*1.02),ln*0.5,0.022,0.012,'#16120f',0,0,ang)}}
  const[tx,ty]=sp.nose;S(NP,tx*L,ty*H,0,d.boar?0.012:0.022*L,d.boar?0.06:0.03*H,d.boar?0.065:0.18*w,d.boar?'#8a6a64':d.cow?'#d9a090':'#1a1614');
  if(d.boar){for(const sd of[1,-1])NP.push({g:rodGeo([tx*L-0.08,ty*H-0.02,sd*0.05],[tx*L-0.04,ty*H+0.05,sd*0.08],0.012,0.004),color:'#f2ecdc'})}
  if(roe)S(NP,tx*L-0.03*L,ty*H-0.03*H,0,0.03*L,0.02*H,0.12*w,'#f1ebe2');   // white chin
  // eyes
  for(const sd of[1,-1]){const ex=hx+(d.boar?-0.02:0.01)*L,ey=hy+hr*0.35;S(NP,ex,ey,sd*(hk[3]*w*0.92),0.016*Math.max(1,H),0.014*Math.max(1,H),0.01,'#0d0b0a')}
  // ears
  if(sp.ear){const[ex,ey,el,ew,et,ry0]=sp.ear;for(const sd of[1,-1]){const x0=(hd[1][0]+ex*0.2)*L,y0=hd[1][1]*H+hd[1][2]*H*0.6;
    if(sp.hare){NP.push({g:tubeGeo([[x0,y0,sd*0.02,0.01,0.01],[x0-0.02*L,y0+0.25*H,sd*0.04,0.025*1,0.012],[x0-0.06*L,y0+el*H,sd*0.05,0.03,0.014],[x0-0.08*L,y0+(el+0.06)*H,sd*0.05,0.005,0.005]],4,8,col,'#1a1614',-0.95),vc:true});continue}
    S(NP,x0-0.01*L,y0+el*H*0.5,sd*(hd[1][3]*w*0.6),ew*H*0.5,el*H*0.5,0.012+et*0.05,d.fox?'#2a1d16':d.cow?col:dk,sd*(ry0?ry0:0.55),0,-0.25)}}
  // antlers: a main beam sweeping up, back and out, the tines pointing forwards; chamois: short black hooks
  if(d.antler&&a.tines){for(const sd of[1,-1]){const b=[hd[1][0]*L+0.02,hd[1][1]*H+hr*0.9,sd*0.05];
      const beam=[[b[0],b[1],b[2],0.03,0.03],[b[0]-0.05,b[1]+0.25,sd*0.16,0.028,0.028],[b[0]-0.16,b[1]+0.55,sd*0.3,0.024,0.024],[b[0]-0.18,b[1]+0.82,sd*0.33,0.02,0.02],[b[0]-0.12,b[1]+0.98,sd*0.3,0.006,0.006]];
      NP.push({g:tubeGeo(beam,4,7,'#cdb894','#8b7558',0.2),vc:true});
      const nt=Math.max(1,Math.round(a.tines/2));for(let i=0;i<nt;i++){const t=(i+0.6)/(nt+0.4),k=Math.min(3,Math.floor(t*4)),f=t*4-k,A=beam[k],B=beam[k+1],p=[A[0]+(B[0]-A[0])*f,A[1]+(B[1]-A[1])*f,A[2]+(B[2]-A[2])*f];
        NP.push({g:rodGeo(p,[p[0]+0.2-i*0.02,p[1]+0.1+i*0.04,p[2]+sd*0.02],0.018,0.004),color:'#dfcfae'})}}}
  if(gams)for(const sd of[1,-1]){const x0=hd[1][0]*L+0.03,y0=hd[1][1]*H+hr*0.8;NP.push({g:tubeGeo([[x0,y0,sd*0.03,0.013,0.013],[x0+0.01,y0+0.1,sd*0.035,0.011,0.011],[x0-0.01,y0+0.16,sd*0.04,0.008,0.008],[x0-0.05,y0+0.15,sd*0.042,0.006,0.006],[x0-0.06,y0+0.11,sd*0.042,0.002,0.002]],4,6,'#1b1714'),vc:true})}
  if(d.cow)for(const sd of[1,-1])NP.push({g:rodGeo([hd[1][0]*L+0.04,hd[1][1]*H+hr*0.8,sd*0.08],[hd[1][0]*L+0.06,hd[1][1]*H+hr*0.8+0.1,sd*0.2],0.025,0.01),color:'#e8dfc8'});
  const mat=new THREE.MeshLambertMaterial({vertexColors:true});
  const body=new THREE.Mesh(mergeGeos(P),mat);body.castShadow=true;
  const neck=new THREE.Group();neck.position.set(nx,ny,0);
  const nm=new THREE.Mesh(mergeGeos(NP),mat);nm.castShadow=true;neck.add(nm);
  const g=new THREE.Group();g.add(body,neck);
  // legs: upper segment from hip / shoulder to the knee (hock behind on the hind legs), lower one to the hoof; both swing in the walk cycle
  const legs=[],lows=[],hip=sp.hip*H,r=sp.r.map(v=>v*H),legC=d.cow?'#ece5d8':d.boar?'#2c2522':col,lowC=d.fox?'#1e1612':d.cow?'#e6ddd0':d.boar?'#24201d':shadeHex(col,-0.12);
  for(const[fx,sd]of[[sp.fx,1],[sp.fx,-1],[sp.hx,1],[sp.hx,-1]]){const hind=fx<0,kx=hind?-sp.hock*L:0.01*L,ky=sp.knee*H;
    const p=new THREE.Group();p.position.set(fx*L,hip,sd*sp.lz*w);
    const up=new THREE.Mesh(tubeGeo([[0,0.06*H,0,r[0]*(hind?1.2:1),r[0]*0.8],[kx*0.5,(ky-hip)*0.45,0,r[1]*(hind?1.5:1.15),r[1]],[kx,ky-hip,0,r[2],r[2]*0.9]],4,8,legC),new THREE.MeshLambertMaterial({vertexColors:true}));up.castShadow=true;
    const lo=new THREE.Group();lo.position.set(kx,ky-hip,0);
    const lm=new THREE.Mesh(tubeGeo([[kx*0.08,ky*0.08,0,r[2]*1.05,r[2]*0.95],[-kx*0.5,-ky*0.5,0,r[3],r[3]],[-kx,-ky+0.05*H,0,r[3]*1.05,r[3]*1.05]],3,7,sp.hare&&hind?col:lowC),new THREE.MeshLambertMaterial({vertexColors:true}));lm.castShadow=true;
    const hf=new THREE.Mesh(new THREE.CylinderGeometry(r[3]*0.9,r[3]*1.3,0.05*H+0.01,6),new THREE.MeshLambertMaterial({color:d.fox||d.hare?lowC:hoof}));hf.position.set(-kx,-ky+0.025*H,0);
    if(sp.hare&&hind){hf.scale.set(3.2,0.6,1);hf.position.x+=0.04}
    lo.add(lm,hf);p.add(up,lo);g.add(p);legs.push(p);lows.push(lo)}
  // how far the neck has to bend so the muzzle reaches the grass
  const nr=Math.hypot(tx*L,ty*H),a0=Math.atan2(ty*H,tx*L),graze=clamp(-Math.asin(clamp((ny-0.04)/Math.max(nr,0.01),-1,1))-a0,-1.9,-0.3);
  scene.add(g);return{g,legs,lows,neck,kind:a.kind,graze}}
function updateAnimals(){const AL=IH.alpen;if(!AL)return;const f=camFocus(),sc=R3.scope&&R3.scope.on?R3.scope:null;const seen=new Set();
  for(const a of AL.animals){const dx=a.x-(sc?sc.x:f.x),dy=a.y-(sc?sc.y:f.y);if(Math.abs(dx)>(sc?460:300)||Math.abs(dy)>(sc?460:300))continue;seen.add(a.id);
    let o=animalObjs.get(a.id);if(!o){o=animalModel(a);animalObjs.set(a.id,o)}
    o.g.visible=true;o.g.position.set(a.x,a.z,a.y);
    if(a.dead){o.g.rotation.set(Math.PI/2*0.96,-(a.fall||a.a),0,'YXZ');o.g.position.y=a.z+a.d.h*0.18;o.neck.rotation.z=-0.3;for(const l of o.legs)l.rotation.z=0.2;for(const l of o.lows)l.rotation.z=-0.3;continue}
    o.g.rotation.set(0,-a.a,0);
    const run=a.spd>2,amp=a.spd>0?(run?0.7:0.3):0,ph=a.anim;for(let i=0;i<4;i++){const q=ph+(i===1||i===2?Math.PI:0)+(run&&i>1?0.6:0);o.legs[i].rotation.z=Math.sin(q)*amp;o.lows[i].rotation.z=-Math.max(0,Math.cos(q))*amp*1.4*(i>1?0.8:1)}
    if(a.d.hare&&run){const hop=Math.abs(Math.sin(ph*0.5));o.g.position.y+=hop*0.25}
    const want=a.state==='graze'?o.graze:a.state==='alert'?0.25:run?-0.15:-0.2;o.neck.rotation.z+=(want-o.neck.rotation.z)*0.08;
    if(a.state==='alert'&&a.look!==undefined)o.neck.rotation.y+=(clamp(wrapA(a.look-a.a),-0.9,0.9)*-1-o.neck.rotation.y)*0.1;else o.neck.rotation.y*=0.9}
  for(const[id,o]of animalObjs)if(!seen.has(id)){if(!AL.animals.some(a=>a.id===id)){scene.remove(o.g);animalObjs.delete(id)}else o.g.visible=false}}
// BOB railcar: white with the blue and yellow bands, a sloping cab at the outer end, dark window band, doors, roof gear, bogies
let bobGeo=null;const bobObjs=[];
function bobCarGeo(){if(bobGeo)return bobGeo;const P=[],L=20.4,Wd=2.9;const B=(x,y,z,lx,ly,lz,c,grp,rz)=>P.push({g:new THREE.BoxGeometry(lx,ly,lz),color:c,m:tm(x,y,z,0,1,1,1,rz||0),grp:grp||0});
  B(-0.6,2.25,0,L-1.4,2.5,Wd,'#f3f4f2');B(-0.6,1.05,0,L-1.4,0.5,Wd+0.02,'#1f4f9c');B(-0.6,1.36,0,L-1.4,0.12,Wd+0.03,'#f2c230');
  B(-0.6,2.55,0,L-3,0.9,Wd+0.03,'#1b2733',1);B(-0.6,3.55,0,L-1.6,0.15,Wd-0.2,'#d9dcde');B(-3,3.85,0,3,0.5,1.6,'#8e959c');B(4,3.75,0,2.5,0.35,1.4,'#8e959c');
  // the cab: sloping nose with the big windscreen
  P.push({g:taperBox(2.2,2.7,Wd,1.0,0,0.25),color:'#f3f4f2',m:tm(L/2-1.1,1.0,0)});P.push({g:new THREE.BoxGeometry(0.06,1.0,Wd-0.6),color:'#1b2733',m:tm(L/2-0.55,2.85,0,0,1,1,1,0.38),grp:1});
  B(L/2-0.2,1.05,0,0.6,0.5,Wd,'#1f4f9c');for(const sd of[1,-1]){B(L/2-0.15,1.55,sd*0.95,0.08,0.18,0.35,'#fff8dc',3);B(L/2-0.15,1.32,sd*0.95,0.08,0.1,0.25,'#c0302a',3)}
  for(const x of[-6,3])for(const sd of[1,-1])B(x,1.9,sd*(Wd/2+0.01),1.3,1.9,0.04,'#c9cdd0');
  for(const x of[-7,5]){B(x,0.55,0,2.6,0.5,2.3,'#2a2c30',2);for(const sd of[1,-1])for(const dx of[-0.9,0.9]){const wg=new THREE.CylinderGeometry(0.42,0.42,0.12,12);wg.rotateX(Math.PI/2);P.push({g:wg,color:'#3a3c40',m:tm(x+dx,0.42,sd*0.75),grp:2})}}
  B(-L/2+0.25,2.2,0,0.5,2.6,1.8,'#2f3135',2);
  bobGeo=mergeGeos(P);return bobGeo}
function updateTrain(){const AL=IH.alpen;if(!AL)return;const cs=AL.trainCars();while(bobObjs.length<2){const m=new THREE.Mesh(bobCarGeo(),carMats);m.castShadow=true;m.receiveShadow=true;m.visible=false;scene.add(m);
    const lb=labelSprite('BOB','rgba(31,79,156,.9)','#fff',0.7);lb.visible=false;scene.add(lb);bobObjs.push({m,lb})}
  for(let i=0;i<2;i++){const o=bobObjs[i],c=cs[i];if(!c){o.m.visible=false;o.lb.visible=false;continue}o.m.visible=true;
    // the cab of each car faces outwards
    const out=cs.length===2?(i===0?(c.dir>0?0:Math.PI):(c.dir>0?Math.PI:0)):0;o.m.position.set(c.x,0.05,c.y);o.m.rotation.set(0,-c.a+out,0);o.lb.visible=i===0&&!(IH.alpen&&IH.alpen.riding());o.lb.position.set(c.x,7,c.y)}}
// fishing: the float on the water, the line up to the rod tip, the rod in your hands
let floatM=null,lineM=null,rodM=null;
function updateFishing(){const F=IH.alpen&&IH.alpen.fish;const on=!!(F&&F.on);
  if(!floatM){floatM=new THREE.Group();const a=new THREE.Mesh(new THREE.SphereGeometry(0.09,10,8),new THREE.MeshLambertMaterial({color:'#e3262e'}));a.position.y=0.05;const b=new THREE.Mesh(new THREE.SphereGeometry(0.085,10,8,0,Math.PI*2,Math.PI/2,Math.PI/2),new THREE.MeshLambertMaterial({color:'#f4f4f0'}));floatM.add(a,b);scene.add(floatM);
    lineM=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:'#e8e8e0',transparent:true,opacity:0.7}));lineM.frustumCulled=false;scene.add(lineM);
    rodM=new THREE.Mesh(rodGeo([0,0,0],[2.6,0,0],0.025,0.008,5),new THREE.MeshLambertMaterial({color:'#2a2b2e'}));scene.add(rodM)}
  const P=S.player,src=P.inCar||P;floatM.visible=lineM.visible=rodM.visible=on;if(!on)return;
  const a=P.inCar?P.inCar.a+Math.PI/2:P.a,hx=src.x+Math.cos(a)*0.35,hz=src.y+Math.sin(a)*0.35,hy=W.hillAt(src.x,src.y)+(P.inCar?1.2:1.25);
  rodM.position.set(hx,hy,hz);rodM.rotation.set(0,-a,0.55);const tip=new THREE.Vector3(2.6,0,0).applyEuler(rodM.rotation).add(rodM.position);
  if(F.bob){floatM.visible=true;floatM.position.set(F.bob.x,-0.02-(F.bob.dip||0),F.bob.y);const pa=lineM.geometry.attributes.position;pa.setXYZ(0,tip.x,tip.y,tip.z);pa.setXYZ(1,F.bob.x,0.05-(F.bob.dip||0),F.bob.y);pa.needsUpdate=true;lineM.visible=true}
  else{floatM.visible=false;lineM.visible=false}}
function updateMarkers(dt){
  const G=S.G,m=S.mission,P=S.player;const t=G.time;
  for(const{ph,g}of phoneMeshes){const ready=(ph.cd||0)<=0&&!m.active&&G.state==='play';g.userData.beam.visible=ready;if(ready)g.userData.beam.material.opacity=0.22+0.15*Math.sin(t*4)}
  for(const{p,m:mesh}of pickupMeshes){mesh.visible=(p.cd||0)<=0;mesh.rotation.y=t*1.6;mesh.position.y=0.9+Math.sin(t*3+p.x)*0.15}
  const at=!m.active&&((IH.act&&IH.act.target?IH.act.target():null)||(IH.story&&IH.story.target?IH.story.target():null));
  const hasT=(m.active&&m.tx!==null&&m.tx!==undefined||!!at)&&G.state==='play'&&!(IH.story&&IH.story.active);const mtx=at?at.x:m.tx,mty=at?at.y:m.ty;
  beacon.visible=beaconRing.visible=hasT;
  if(hasT){const tz=!at&&m.tz?m.tz:0;beacon.position.set(mtx,20+tz,mty);beaconRing.position.set(mtx,tz?tz:0.15,mty);const s=(tz?4.2:1)*(1+0.15*Math.sin(t*5));beaconRing.scale.set(s,s,1)}   // air rings for flight missions
  const nxt=(m.active&&m.type==='rennen'&&m.cps&&m.cps[m.cpi+1])||(at&&at.next);beacon2.visible=!!nxt&&G.state==='play';if(nxt)beacon2.position.set(nxt.x,12,nxt.y);
  const src=P.inCar||P;
  arrow3d.visible=hasT&&hypot(mtx-src.x,mty-src.y)>25;   // points at the shown target (story/act targets too, not a stale mission target)
  if(arrow3d.visible){const a=Math.atan2(mty-src.y,mtx-src.x);arrow3d.position.set(src.x,(P.inCar?P.inCar.t.ht:1.8)+2.2+Math.sin(t*4)*0.2,src.y);arrow3d.rotation.set(0,-a,0)}
  const wp=IH.waypoint;wpBeacon.visible=!!wp&&G.state==='play';if(wp)wpBeacon.position.set(wp.x,15,wp.y);
  {let hidden=false;if(G.state==='play'&&IH.settings.cam!=='chase'){const dx=camPos.x-src.x,dz=camPos.z-src.y,l=hypot(dx,dz)||1;for(let d=1.5;d<=11;d+=1.5)if(W.at(src.x+dx/l*d,src.y+dz/l*d)===W.TY.BUILD){hidden=true;break}}
   playerMark.visible=hidden;if(hidden)playerMark.position.set(src.x,(P.inCar?P.inCar.t.ht:1.8)+1.6+Math.sin(t*5)*0.15,src.y)}
  playerRing.visible=G.state==='play'&&!P.inCar&&!P.ride;playerRing.position.set(P.x,0.12+W.hillAt(P.x,P.y)+(W.platAt?W.platAt(P.x,P.y):0),P.y);
  for(const pm of pkgMeshes){const got=S.G.pkgs&&S.G.pkgs.has(pm.p.i);pm.m.visible=!got;pm.beam.visible=!got&&hypot(pm.p.x-src.x,pm.p.y-src.y)<40;if(!got){pm.m.rotation.y=t*1.2+pm.p.i;pm.m.position.y=0.15+Math.sin(t*2.5+pm.p.i)*0.1}}
  updateHeli(dt,t);updatePigeons(dt,src);
  for(const im of runwayLights)im.visible=ENV.night>0.08||ENV.rain>0.4;
  if(gateBoom){const want=W.airport.gateOpen?-1.35:0;gateAng+=(want-gateAng)*Math.min(1,dt*4);gateBoom.rotation.x=gateAng}
  if(gateBoom2&&W.base){const want=W.base.broken?0.25:W.base.gateOpen?1.35:0;gateAng2+=(want-gateAng2)*Math.min(1,dt*4);gateBoom2.rotation.z=gateAng2}
  syncTrains();
  for(const sh of sheds){const inside=src.x>sh.x0-1&&src.x<sh.x1+1&&src.y>sh.z0-1&&src.y<sh.z1+0.5&&(src.z||0)<6;sh.roof.visible=!inside}
  {const J=S.jets||[];while(jetObjs.length<J.length){const o=planeObject('fighter','luftwaffe');scene.add(o);jetObjs.push(o)}jetObjs.forEach((o,i)=>{const j=J[i];o.visible=!!j;if(j){o.position.set(j.x,j.z,j.y);o.rotation.set(j.roll||0,-j.a,j.pitch||0,'YZX')}})}
  {const PL=S.planes||[];while(planeObjs.length<PL.length)planeObjs.push(null);PL.forEach((p,i)=>{let o=planeObjs[i];if(!o||o.userData.key!==p.type+p.liv){if(o)scene.remove(o);o=planeObject(p.type,p.liv);o.userData.key=p.type+p.liv;scene.add(o);planeObjs[i]=o}
    o.visible=p.vis;if(p.vis){o.position.set(p.x,p.z,p.y);o.rotation.set(p.roll||0,-p.a,p.pitch||0,'YZX')}});for(let i=PL.length;i<planeObjs.length;i++)if(planeObjs[i])planeObjs[i].visible=false}
  flashAirLights(t);
  if(xmasGlow){const on=ENV.night>0.15||ENV.rain>0.4;xmasGlow.material.opacity=on?0.9:0.25;const m=M4(),q=camera.quaternion,v=new THREE.Vector3(),sc=new THREE.Vector3(1,1,1);xmasGlow.userData.pts.forEach((b,i)=>{const tw=0.75+0.25*Math.sin(t*3+i*1.7);sc.set(tw,tw,tw);m.compose(v.set(b[0],b[1],b[2]),q,sc);xmasGlow.setMatrixAt(i,m)});xmasGlow.instanceMatrix.needsUpdate=true}
  for(const im of wheelLights)im.visible=ENV.night>0.12||ENV.rain>0.5;
  if(wheel){riesT+=dt*0.08;wheel.rotation.z=riesT;for(const ch of wheel.children)if(ch.userData.gondola)ch.rotation.z=-riesT}
  const f=camFocus();for(const s of R3.treeSecs){const tr=(s.y>RY0+100?270:330)+camAlt*2.2;const vis=Math.abs(s.x-f.x)<tr&&Math.abs(s.y-f.y)<tr;for(const mm of s.meshes)mm.visible=vis&&mm.count>0}
}
function updateHeli(dt,t){
  const h=S.heli;const on=h&&h.on;heliG.visible=on;heliCone.visible=heliPool.visible=on&&!h.down;if(!on){return}
  heliG.position.set(h.x,h.z,h.y);heliG.rotation.set(clamp(-(h.vy*Math.cos(h.a)-h.vx*Math.sin(h.a))*0.01,-0.2,0.2),-h.a,clamp(-hypot(h.vx,h.vy)*0.006,-0.22,0));
  heliRotor.rotation.y+=dt*42;heliTail.rotation.z+=dt*60;heliBlink.visible=Math.floor(t*2)%2===0;
  // the searchlight locks onto you only while the crew sees you, otherwise it sweeps the streets below
  const P=S.player,tg=P.inCar||P;const wx=h.sees?tg.x:h.x+Math.cos(t*0.9)*22+h.vx*1.2,wy=h.sees?tg.y:h.y+Math.sin(t*1.27)*22+h.vy*1.2;
  if(h.lx===undefined){h.lx=wx;h.ly=wy}const kk=1-Math.exp(-(h.sees?8:2.5)*dt);h.lx+=(wx-h.lx)*kk;h.ly+=(wy-h.ly)*kk;const px=lerp(h.x,h.lx,0.92),py=lerp(h.y,h.ly,0.92);
  const dx=px-h.x,dz=py-h.y,hh=h.z-0.6,len=Math.hypot(dx,dz,hh);heliCone.scale.set(1,len,1);heliCone.position.set((h.x+px)/2,(h.z-0.6)/2,(h.y+py)/2);
  heliCone.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(-dx,hh,-dz).normalize());
  const nt=ENV.night;heliCone.material.opacity=0.12+0.5*nt;heliPool.material.opacity=0.25+0.75*nt;heliPool.position.set(px,0.16,py)}
function updatePigeons(dt,src){
  if(!pigeonMesh)return;const m=M4(),q=new THREE.Quaternion(),e=new THREE.Euler(),v=new THREE.Vector3(),sc=new THREE.Vector3(1,1,1);const P=S.player;
  const scare=[];scare.push({x:src.x,y:src.y,r:P.inCar?9:4.5});for(const c of S.cars)if(!c.dead&&Math.abs(c.vf||0)>3&&Math.abs(c.x-src.x)<90&&Math.abs(c.y-src.y)<90)scare.push({x:c.x,y:c.y,r:7});for(const p of S.parts)if(p.k==='boom'){scare.push({x:p.x,y:p.y,r:30});break}
  const T=S.G.time;
  pigeons.forEach((b,i)=>{
    if(b.fly<=0){for(const s of scare)if(Math.abs(s.x-b.x)<s.r&&Math.abs(s.y-b.y)<s.r&&hypot(s.x-b.x,s.y-b.y)<s.r){const a=Math.atan2(b.y-s.y,b.x-s.x)+(Math.random()-0.5);b.fly=6+Math.random()*4;b.vx=Math.cos(a)*8;b.vy=Math.sin(a)*8;b.a=a;break}}
    if(b.fly>0){b.fly-=dt;const up=b.fly>3?1:-1;b.z=clamp(b.z+up*dt*(up>0?5:2.2),0,9);if(b.fly<=3){const dx=b.hx-b.x,dy=b.hy-b.y,d=hypot(dx,dy)||1;b.vx+=(dx/d*6-b.vx)*dt*1.5;b.vy+=(dy/d*6-b.vy)*dt*1.5;b.a=Math.atan2(b.vy,b.vx)}
      b.x+=b.vx*dt;b.y+=b.vy*dt;if(b.fly<=0||(b.fly<3&&b.z<=0.01&&hypot(b.hx-b.x,b.hy-b.y)<1.5)){b.fly=0;b.z=0}}
    else{const k=Math.sin(T*0.7+b.ph);if(k>0.97){b.a+=dt*3}b.x+=Math.cos(b.a)*dt*0.25*(k>0.3?1:0);b.y+=Math.sin(b.a)*dt*0.25*(k>0.3?1:0);if(hypot(b.x-b.hx,b.y-b.hy)>3){b.a=Math.atan2(b.hy-b.y,b.hx-b.x)}}
    const flap=b.fly>0?Math.sin(T*30+i)*0.5:0;const peck=b.fly>0?0:Math.max(0,Math.sin(T*3+b.ph*3))*0.35;
    e.set(flap,-b.a,-peck);q.setFromEuler(e);m.compose(v.set(b.x,b.z,b.y),q,sc);pigeonMesh.setMatrixAt(i,m)});
  pigeonMesh.instanceMatrix.needsUpdate=true;
  // fountain spray
  if(S.G.state!=='menu')for(const f of fountains){if(Math.abs(f.x-src.x)>90||Math.abs(f.y-src.y)>90)continue;for(let k=0;k<2;k++){const a=Math.random()*6.28,sp=1.2+Math.random()*0.6;S.parts.push({k:'drop',x:f.x+Math.cos(a)*0.4,y:f.y+Math.sin(a)*0.4,z:f.top,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,vz:2.6,life:0.75,max:0.75,size:0.12,grav:1})}}
}
/* ---------- resolution adaptation ---------- */
let pr=1,frameAcc=0,frameN=0;
// changes are rare and only ever applied before a frame is drawn: resizing the canvas wipes it, and doing that after drawing showed
// the bare canvas background for one frame (the regular white-blue flash). Measured only while playing (menus run at a lower frame rate).
let prPending=0,prT=0,prLast=-99,prDown=0;
function adapt(dt){if(dt<=0||!R3.measure)return;prT+=dt;frameAcc+=dt;frameN++;if(frameAcc<4)return;const avg=frameAcc/frameN;frameAcc=0;frameN=0;if(prT-prLast<15)return;
  if(avg>0.026&&pr>0.8){prPending=Math.max(0.8,pr-0.15);prLast=prT;prDown++}else if(avg<0.0185&&pr<R3.maxPR&&!prDown&&prT<90){prPending=Math.min(R3.maxPR,pr+0.1);prLast=prT}}

THREE.ShaderChunk.tonemapping_pars_fragment=THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) { vec3 c=ACESFilmicToneMapping( color ); float l=dot(c,vec3(0.2126,0.7152,0.0722)); c=mix(vec3(l),c,1.1); c*=vec3(1.03,1.0,0.955); return clamp(c,0.0,1.0); }');
R3.init=function(canvas){
  Q=QUAL[(IH.settings&&IH.settings.quality)||'hoch']||QUAL.hoch;
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});renderer.localClippingEnabled=true;
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.CustomToneMapping;renderer.toneMappingExposure=1.0;
  maxAniso=Math.min(16,renderer.capabilities.getMaxAnisotropy());
  R3.maxPR=Math.min(window.devicePixelRatio||1,Q.prMax);pr=Math.min(R3.maxPR,Q.prStart);renderer.setPixelRatio(pr);
  renderer.shadowMap.enabled=Q.shadow>0;renderer.shadowMap.type=THREE.PCFShadowMap;
  scene=new THREE.Scene();scene.background=new THREE.Color('#b2cde0');scene.fog=new THREE.Fog('#b2cde0',230,600);
  camera=new THREE.PerspectiveCamera(38,1,0.5,2600);
  hemi=new THREE.HemisphereLight('#e8f2ff','#77745f',0.66);scene.add(hemi);
  sun=new THREE.DirectionalLight('#fff0d6',0.8);sun.castShadow=Q.shadow>0;if(sun.castShadow){sun.shadow.mapSize.set(Q.shadow,Q.shadow);const sc=sun.shadow.camera;sc.near=10;sc.far=480;sun.shadow.bias=-0.0006;sun.shadow.normalBias=0.04}
  scene.add(sun,sun.target);
  buildPatterns();envUpdate(0);buildSky();buildEnvCube();buildCarMaterials();buildWheels();
  buildGround();buildBuildings();buildLandmarks();motorwayBuild();buildProps();buildLights();buildMarkers();buildSkids();buildRain();R3.refreshProps();
  ptsN=makePoints(false);ptsA=makePoints(true);
  envUpdate(0);R3.resize();
};
R3.sceneRef=()=>scene;
R3.resize=function(){const w=window.innerWidth,h=window.innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.fov=w/h<1?58:w/h<1.4?44:38;camera.updateProjectionMatrix();const s=h*renderer.getPixelRatio()/2/Math.tan(camera.fov*Math.PI/360);ptsN.material.uniforms.scale.value=s;ptsA.material.uniforms.scale.value=s};
let envT=0;
let frameNo=0;const fogBase=[230,600];
R3.frame=function(dt){
  U.time.value+=dt>0?dt:0.0;U.cloudOff.value.set((U.time.value*0.012)%62.83,(U.time.value*0.005)%62.83);frameDt=dt>0?Math.min(dt,0.1):0;envT-=dt;if(envT<=0||dt===0){envUpdate(Math.max(dt,0.25));envT=0.25}
  updateCamera(dt);updateChunks();gcUpdate();syncCars();syncPeds();updateAnimals();updateTrain();updateFishing();syncParticles();syncSkids();syncDecals();syncGrenades();updateLights(dt);updateMarkers(dt);updateRain();
  frameNo++;if(renderer.shadowMap.enabled){renderer.shadowMap.autoUpdate=true}
  if(scene.fog){const rk=1+0.9*smooth(RY0+150,RY0+600,camFocus().y);scene.fog.near=(fogBase[0]+camAlt*1.4)*rk;scene.fog.far=(fogBase[1]+camAlt*2.6)*rk}   // clearer mountain air down in the valley
  if(prPending){pr=prPending;prPending=0;renderer.setPixelRatio(pr);R3.resize()}
  renderer.render(scene,camera);adapt(dt);
};
R3.prewarm=function(){updateCamera(0);updateChunks(true)};
R3.project=function(x,y,z){const v=new THREE.Vector3(x,z||0,y).project(camera);return{x:(v.x+1)/2*window.innerWidth,y:(1-v.y)/2*window.innerHeight,behind:v.z>1}};
R3.info=()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles,pr,tod:ENV.tod,rain:ENV.rain});
})(window));
