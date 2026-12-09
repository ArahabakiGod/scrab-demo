import { createRng } from '@scrab/shared/rng';
import { type TerrainInput, type TerrainProp, paintHubTerrain, distanceTo, HUB_UNIT } from './hubTerrain';
import { drawFlatProp, flatImage } from './flatArt';
import type { Coast } from './surf';

export function flatPropSize(kind: string): { w: number; h: number } {
  return { w: kind === 'palm' ? 48 : kind === 'bush' ? 43 : 36, h: kind === 'palm' ? 60 : kind === 'boat' ? 42 : 32 };
}
export { drawFlatProp };

export const FLAT_TERRAIN = {
  maskRadius: 1.5,
  maskSimplify: .8,
  textureZoom: 1.05,
  textureVariation: .2,
};
const COAST_ROOM_MAX=12;
const SHALLOWS=[{rgba:'rgba(214,250,236,.34)',width:9,blur:10},{rgba:'rgba(236,252,236,.5)',width:3.5,blur:4}];
type Ctx=CanvasRenderingContext2D;
type Pt={x:number;y:number};

function simplify(points:Pt[], tolerance:number):Pt[] {
  if(points.length<3)return points;
  const a=points[0]!,b=points[points.length-1]!,dx=b.x-a.x,dy=b.y-a.y;
  let best=tolerance,index=-1;
  for(let i=1;i<points.length-1;i++){
    const p=points[i]!,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    const distance=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
    if(distance>best){best=distance;index=i;}
  }
  return index<0?[a,b]:[...simplify(points.slice(0,index+1),tolerance).slice(0,-1),...simplify(points.slice(index),tolerance)];
}

function maskLoops(mask:ArrayLike<number>,w:number,h:number,value=1):Pt[][] {
  const stride=w+1, edges=new Map<number,number[]>();
  const on=(x:number,y:number)=>x>=0&&x<w&&y>=0&&y<h&&mask[y*w+x]===value;
  const edge=(ax:number,ay:number,bx:number,by:number)=>{const a=ay*stride+ax,b=by*stride+bx;const list=edges.get(a);if(list)list.push(b);else edges.set(a,[b]);};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(on(x,y)){
    if(!on(x,y-1))edge(x,y,x+1,y);if(!on(x+1,y))edge(x+1,y,x+1,y+1);
    if(!on(x,y+1))edge(x+1,y+1,x,y+1);if(!on(x-1,y))edge(x,y+1,x,y);
  }
  const loops:Pt[][]=[];
  while(edges.size){
    const first=edges.keys().next().value!;let next=first;const pts:Pt[]=[];
    do {pts.push({x:next%stride,y:Math.floor(next/stride)});const list=edges.get(next);if(!list)break;const end=list.pop()!;if(!list.length)edges.delete(next);next=end;}while(next!==first);
    const corners=simplify([...pts,pts[0]!],FLAT_TERRAIN.maskSimplify).slice(0,-1);
    if(corners.length>=3)loops.push(corners);
  }
  return loops;
}

function roundCorner(a:Pt,p:Pt,b:Pt):[Pt,Pt] {
  const da=Math.hypot(p.x-a.x,p.y-a.y),db=Math.hypot(b.x-p.x,b.y-p.y);
  const radius=Math.min(FLAT_TERRAIN.maskRadius,da/2,db/2);
  return [{x:p.x+(a.x-p.x)*radius/da,y:p.y+(a.y-p.y)*radius/da},{x:p.x+(b.x-p.x)*radius/db,y:p.y+(b.y-p.y)*radius/db}];
}

export function maskPath(mask:ArrayLike<number>,w:number,h:number,value=1):Path2D {
  const result=new Path2D();
  for(const corners of maskLoops(mask,w,h,value)){
    corners.forEach((p,i)=>{
      const a=corners[(i+corners.length-1)%corners.length]!,b=corners[(i+1)%corners.length]!;
      const [start,end]=roundCorner(a,p,b);
      if(i===0)result.moveTo(start.x,start.y);else result.lineTo(start.x,start.y);
      result.quadraticCurveTo(p.x,p.y,end.x,end.y);
    });result.closePath();
  }
  return result;
}

export function coastLines(land:Uint8Array,toLand:Float32Array,cols:number,rows:number,unit:number,minLength=60):Coast[] {
  const out:Coast[]=[];
  const isLand=(x:number,y:number)=>{const i=Math.floor(y),j=Math.floor(x);return i>=0&&i<rows&&j>=0&&j<cols&&land[i*cols+j]===1;};
  const sea=(x:number,y:number)=>{const i=Math.floor(y),j=Math.floor(x);return i<0||i>=rows||j<0||j>=cols?1e6:land[i*cols+j]?0:toLand[i*cols+j]!;};
  const roomAt=(p:Pt,n:Pt)=>{let d=1;for(;d<COAST_ROOM_MAX;d+=0.5)if(sea(p.x+n.x*d,p.y+n.y*d)<d*0.85)break;return d;};
  const atEdge=(p:Pt)=>p.x<=0||p.y<=0||p.x>=cols||p.y>=rows;
  for(const corners of maskLoops(land,cols,rows)){
    const pts:(Pt&{edge:boolean})[]=[];
    corners.forEach((p,i)=>{
      const a=corners[(i+corners.length-1)%corners.length]!,b=corners[(i+1)%corners.length]!;
      const [s0,s1]=roundCorner(a,p,b);
      const edge=atEdge(p);
      const mid={x:(s0.x+2*p.x+s1.x)/4,y:(s0.y+2*p.y+s1.y)/4};
      pts.push({...s0,edge:edge||atEdge(s0)},{...mid,edge},{...s1,edge:edge||atEdge(s1)});
    });
    const n=pts.length;
    const normals=pts.map((_,i)=>{const a=pts[(i+n-1)%n]!,b=pts[(i+1)%n]!;const tx=b.x-a.x,ty=b.y-a.y,l=Math.hypot(tx,ty)||1;return {x:ty/l,y:-tx/l};});
    let vote=0;
    pts.forEach((p,i)=>{const q=normals[i]!;vote+=isLand(p.x+q.x*0.8,p.y+q.y*0.8)?-1:isLand(p.x-q.x*0.8,p.y-q.y*0.8)?1:0;});
    const sign=vote<0?-1:1;
    const coast=pts.map((p,i)=>{const nx=normals[i]!.x*sign,ny=normals[i]!.y*sign;return {x:p.x*unit,y:p.y*unit,nx,ny,room:roomAt(p,{x:nx,y:ny})*unit,edge:p.edge};});
    const start=coast.findIndex((p)=>p.edge);
    if(start<0){
      const q=pts[0]!,probe={x:q.x+normals[0]!.x*sign*0.5,y:q.y+normals[0]!.y*sign*0.5};
      let inside=false;
      for(let k=0,m=n-1;k<n;m=k++){const a=pts[k]!,b=pts[m]!;if((a.y>probe.y)!==(b.y>probe.y)&&probe.x<((b.x-a.x)*(probe.y-a.y))/(b.y-a.y)+a.x)inside=!inside;}
      if(n*unit>=minLength)out.push({pts:coast,closed:true,lake:inside});
      continue;
    }
    let run:typeof coast=[];
    const flush=()=>{if(run.length>=2){let len=0;for(let k=1;k<run.length;k++)len+=Math.hypot(run[k]!.x-run[k-1]!.x,run[k]!.y-run[k-1]!.y);if(len>=minLength)out.push({pts:run,closed:false});}run=[];};
    for(let k=1;k<=n;k++){const p=coast[(start+k)%n]!;if(p.edge)flush();else run.push(p);}
    flush();
  }
  return out;
}

export function paintFlatMaterial(ctx:Ctx,w:number,h:number,ground:string,seed:string) {
  const image=flatImage('ambient_'+ground);
  if(!image)return;
  const rng=createRng('flat-raster|'+ground+'|'+seed);
  const zoom=FLAT_TERRAIN.textureZoom+rng.next()*FLAT_TERRAIN.textureVariation;
  const scale=Math.max(w/image.width,h/image.height)*zoom;
  const dw=image.width*scale,dh=image.height*scale;
  const x=-rng.next()*(dw-w),y=-rng.next()*(dh-h);
  ctx.save();ctx.imageSmoothingEnabled=true;
  if(rng.next()<.5){ctx.translate(w,0);ctx.scale(-1,1);}
  ctx.drawImage(image,x,y,dw,dh);ctx.restore();
}

export function paintFlatHub(ctx:Ctx,input:TerrainInput):{props:TerrainProp[];coast:Coast[];seaDepth:(x:number,y:number)=>number} {
  const {width:w,height:h}=input;
  const geometry=paintHubTerrain(input),mw=geometry.cols,mh=geometry.rows;
  const layer=document.createElement('canvas');layer.width=w;layer.height=h;const out=layer.getContext('2d')!;
  const paint=(material:string,pick:(i:number)=>boolean,blur=2)=>{
    const mask=new Uint8Array(mw*mh);
    for(let i=0;i<mw*mh;i++)if(pick(i))mask[i]=1;
    out.clearRect(0,0,w,h);out.save();out.imageSmoothingEnabled=true;
    out.filter=`blur(${blur}px)`;out.scale(HUB_UNIT,HUB_UNIT);out.fillStyle='#fff';out.fill(maskPath(mask,mw,mh));
    out.restore();out.save();out.globalCompositeOperation='source-in';
    paintFlatMaterial(out,w,h,material,'hub');out.restore();ctx.drawImage(layer,0,0);
  };
  paintFlatMaterial(ctx,w,h,'water','hub');
  const coastPath=maskPath(geometry.land,mw,mh);
  for(const s of SHALLOWS){ctx.save();ctx.filter='blur('+s.blur+'px)';ctx.scale(HUB_UNIT,HUB_UNIT);ctx.strokeStyle=s.rgba;ctx.lineWidth=s.width;ctx.stroke(coastPath);ctx.restore();}
  paint('sand',i=>geometry.land[i]===1);
  paint('grass',i=>geometry.land[i]===1&&geometry.biomeAt[i]==='grass'&&geometry.toSea[i]!>3,5);
  paint('limestone',i=>geometry.land[i]===1&&geometry.biomeAt[i]==='rock'&&geometry.toSea[i]!>2,5);
  paint('sand',i=>geometry.land[i]===1&&geometry.pathDist[i]!<1.4,1);
  const seaDepth=(x:number,y:number)=>{const i=Math.floor(y/HUB_UNIT),j=Math.floor(x/HUB_UNIT);if(i<0||j<0||i>=mh||j>=mw)return 0;const k=i*mw+j;return geometry.land[k]?0:geometry.toLand[k]!*HUB_UNIT;};
  return {props:geometry.props,coast:coastLines(geometry.land,geometry.toLand,mw,mh,HUB_UNIT),seaDepth};
}

export const IMAGE_HUB={unit:4,alphaCut:128,minIslet:40,shallowsRes:0.5};

function dropIslets(mask:Uint8Array,cols:number,rows:number,min:number){
  const seen=new Uint8Array(mask.length),stack:number[]=[];
  for(let s=0;s<mask.length;s++){
    if(!mask[s]||seen[s])continue;
    const part:number[]=[];stack.push(s);seen[s]=1;
    while(stack.length){
      const i=stack.pop()!;part.push(i);const x=i%cols,y=(i-x)/cols;
      for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]] as const){
        if(nx<0||ny<0||nx>=cols||ny>=rows)continue;const j=ny*cols+nx;
        if(mask[j]&&!seen[j]){seen[j]=1;stack.push(j);}
      }
    }
    if(part.length<min)for(const i of part)mask[i]=0;
  }
}

export interface ImageHub{coast:Coast[];seaDepth:(x:number,y:number)=>number}

export const BACK_COAST={min:0.25,smooth:9,minLength:50};

function frontCoasts(coasts:Coast[]):Coast[]{
  const out:Coast[]=[];
  for(const c of coasts){if(c.lake)out.push(c);else frontRuns(c,out);}
  return out;
}

function frontRuns(main:Coast,out:Coast[]){
  const len=(c:Coast)=>c.pts.reduce((s,p,i)=>i?s+Math.hypot(p.x-c.pts[i-1]!.x,p.y-c.pts[i-1]!.y):0,0);
  const n=main.pts.length,k=Math.floor(BACK_COAST.smooth/2);
  const at=(i:number)=>main.closed?main.pts[((i%n)+n)%n]!:main.pts[Math.max(0,Math.min(n-1,i))]!;
  const front=main.pts.map((_,i)=>{let s=0;for(let d=-k;d<=k;d++)s+=at(i+d).ny;return s/(2*k+1)>=BACK_COAST.min;});
  if(front.every(Boolean)){out.push(main);return;}
  const start=main.closed?Math.max(0,front.indexOf(false)):0;
  let run:Coast['pts']=[];
  const flush=()=>{const c={pts:run,closed:false};if(run.length>=2&&len(c)>=BACK_COAST.minLength)out.push(c);run=[];};
  for(let j=0;j<n;j++){const i=(start+j)%n;if(front[i])run.push(main.pts[i]!);else flush();}
  flush();
}

export function paintImageHub(ctx:Ctx,w:number,h:number,image:CanvasImageSource,rect:{x:number;y:number;w:number;h:number},tilted=false):ImageHub{
  const u=IMAGE_HUB.unit,cols=Math.ceil(w/u),rows=Math.ceil(h/u);
  const probe=document.createElement('canvas');probe.width=cols;probe.height=rows;
  const pc=probe.getContext('2d',{willReadFrequently:true})!;pc.imageSmoothingEnabled=true;
  pc.drawImage(image,rect.x/u,rect.y/u,rect.w/u,rect.h/u);
  const alpha=pc.getImageData(0,0,cols,rows).data,land=new Uint8Array(cols*rows);
  for(let i=0;i<land.length;i++)land[i]=alpha[i*4+3]!>=IMAGE_HUB.alphaCut?1:0;
  dropIslets(land,cols,rows,IMAGE_HUB.minIslet);
  const toLand=distanceTo(land,cols,rows);
  paintFlatMaterial(ctx,w,h,'water','hub');
  const all=coastLines(land,toLand,cols,rows,u);
  const coast=tilted?frontCoasts(all):all;
  let coastPath:Path2D;
  if(tilted){
    coastPath=new Path2D();
    for(const c of coast){c.pts.forEach((p,i)=>i?coastPath.lineTo(p.x/u,p.y/u):coastPath.moveTo(p.x/u,p.y/u));if(c.closed)coastPath.closePath();}
  }else coastPath=maskPath(land,cols,rows);
  const sr=IMAGE_HUB.shallowsRes,soft=document.createElement('canvas');soft.width=Math.ceil(w*sr);soft.height=Math.ceil(h*sr);
  const sc=soft.getContext('2d',{willReadFrequently:true})!;
  for(const s of SHALLOWS){sc.save();sc.filter='blur('+s.blur*sr+'px)';sc.scale(u*sr,u*sr);sc.lineCap='round';sc.lineJoin='round';sc.strokeStyle=s.rgba;sc.lineWidth=s.width*HUB_UNIT/u;sc.stroke(coastPath);sc.restore();}
  ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='low';ctx.drawImage(soft,0,0,soft.width/sr,soft.height/sr);ctx.imageSmoothingQuality='high';ctx.drawImage(image,rect.x,rect.y,rect.w,rect.h);ctx.restore();
  const seaDepth=(x:number,y:number)=>{const i=Math.floor(y/u),j=Math.floor(x/u);if(i<0||j<0||i>=rows||j>=cols)return 0;const k=i*cols+j;return land[k]?0:toLand[k]!*u;};
  return {coast,seaDepth};
}
