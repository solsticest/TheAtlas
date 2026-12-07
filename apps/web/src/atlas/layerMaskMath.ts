// Pure pixel operations, independent of Leaflet and Canvas.
type RGB=readonly [number,number,number];
const distance2=(a:RGB,b:RGB)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]!;

export function parseWaterColor(hex:string):RGB{
  return [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)];
}
export function estimateWaterColor(data:Uint8ClampedArray,w:number,h:number):RGB|null{
  const side=Math.max(1,Math.min(12,Math.floor(Math.min(w,h)/8)));
  const corners:RGB[]=[];
  for(const [x0,y0] of [[0,0],[w-side,0],[0,h-side],[w-side,h-side]] as const){
    const r:number[]=[],g:number[]=[],b:number[]=[];
    for(let y=y0;y<y0+side;y++)for(let x=x0;x<x0+side;x++){
      const i=(y*w+x)*4;if(data[i+3]!<128)continue;
      r.push(data[i]!);g.push(data[i+1]!);b.push(data[i+2]!);
    }
    if(r.length>=side*side/2)corners.push([median(r),median(g),median(b)]);
  }
  let best:RGB[]=[];
  for(const candidate of corners){
    const cluster=corners.filter(color=>distance2(candidate,color)<=40**2);
    if(cluster.length>best.length)best=cluster;
  }
  if(best.length<3)return null;
  return [median(best.map(c=>c[0])),median(best.map(c=>c[1])),median(best.map(c=>c[2]))];
}
// Flood only border-connected matching pixels; inland lakes remain visible.
// Feather extends inward, never into removed water.
export function shorelineAlpha(
  data:Uint8ClampedArray,w:number,h:number,water:RGB,tolerance:number,feather:number,
):Uint8ClampedArray|null{
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||data.length!==n*4)
    throw Error('Invalid mask image dimensions');
  const background=new Uint8Array(n),queue=new Int32Array(n);
  let head=0,tail=0,removed=0,opaque=0;
  const threshold=tolerance*tolerance;
  function visit(p:number){
    if(background[p])return;
    const i=p*4;
    const match=data[i+3]!===0||
      (data[i]!-water[0])**2+(data[i+1]!-water[1])**2+(data[i+2]!-water[2])**2<=threshold;
    if(!match)return;
    background[p]=1;queue[tail++]=p;
    if(data[i+3]!>0)removed++;
  }
  for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x);}
  for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1);}
  while(head<tail){
    const p=queue[head++]!,x=p%w;
    if(x>0)visit(p-1);if(x<w-1)visit(p+1);
    if(p>=w)visit(p-w);if(p<n-w)visit(p+w);
  }
  for(let p=0;p<n;p++)if(data[p*4+3]!>0)opaque++;
  if(!opaque||removed/opaque>=.995)return null;
  const alpha=new Uint8ClampedArray(n);
  if(feather<=0){
    for(let p=0;p<n;p++)alpha[p]=background[p]?0:255;
    return alpha;
  }
  // Two-pass chamfer distance transform; blend the frame where land crosses it.
  const cap=Math.ceil(feather*3),dist=new Uint16Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=y*w+x;
    dist[p]=background[p]?0:Math.min(cap,3*Math.min(x,y,w-1-x,h-1-y));
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=y*w+x;let d=dist[p]!;
    if(x>0)d=Math.min(d,dist[p-1]!+3);
    if(y>0){
      d=Math.min(d,dist[p-w]!+3);
      if(x>0)d=Math.min(d,dist[p-w-1]!+4);
      if(x<w-1)d=Math.min(d,dist[p-w+1]!+4);
    }
    dist[p]=d;
  }
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
    const p=y*w+x;let d=dist[p]!;
    if(x<w-1)d=Math.min(d,dist[p+1]!+3);
    if(y<h-1){
      d=Math.min(d,dist[p+w]!+3);
      if(x>0)d=Math.min(d,dist[p+w-1]!+4);
      if(x<w-1)d=Math.min(d,dist[p+w+1]!+4);
    }
    dist[p]=d;
    alpha[p]=Math.round(255*Math.min(1,d/cap));
  }
  return alpha;
}
