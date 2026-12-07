import type L from 'leaflet';
import type { LayerMask } from '@atlas/shared';
import { estimateWaterColor, parseWaterColor, shorelineAlpha } from './layerMaskMath';

// Limit mask resolution, not the original bitmap.
const MAX_SIDE=2048;
const CACHE_LIMIT=12;
const cache=new Map<string,Promise<Blob|null>>();
function loadImage(url:string):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(Error('Cannot load map for mask'));
    image.src=url;
  });
}
async function generate(url:string,mask:LayerMask):Promise<Blob|null>{
  const image=await loadImage(url);
  const scale=Math.min(1,MAX_SIDE/Math.max(image.naturalWidth,image.naturalHeight));
  const w=Math.max(1,Math.round(image.naturalWidth*scale));
  const h=Math.max(1,Math.round(image.naturalHeight*scale));
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)return null;
  ctx.drawImage(image,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h);
  const water=mask.waterColor?parseWaterColor(mask.waterColor):estimateWaterColor(pixels.data,w,h);
  if(!water)return null;
  const alpha=shorelineAlpha(pixels.data,w,h,water,mask.tolerance,mask.feather);
  if(!alpha)return null;
  for(let p=0;p<alpha.length;p++){
    const i=p*4;pixels.data[i]=255;pixels.data[i+1]=255;pixels.data[i+2]=255;pixels.data[i+3]=alpha[p]!;
  }
  ctx.putImageData(pixels,0,0);
  return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
}
function cachedMask(url:string,mask:LayerMask){
  const key=JSON.stringify([url,mask.waterColor,mask.tolerance,mask.feather]);
  const existing=cache.get(key);
  if(existing){cache.delete(key);cache.set(key,existing);return existing;}
  const result=generate(url,mask).catch(error=>{
    console.warn('Atlas shoreline mask:',error);return null;
  });
  cache.set(key,result);
  while(cache.size>CACHE_LIMIT){
    const oldest=cache.keys().next().value;
    if(oldest===undefined)break;
    cache.delete(oldest);
  }
  return result;
}
// Apply once on first visible add; each overlay owns its own object URL.
export function bindLayerMask(overlay:L.ImageOverlay,url:string,mask?:LayerMask,delay=0):()=>void{
  if(!mask?.enabled)return ()=>{};
  let disposed=false,objectUrl:string|undefined,timer:number|undefined,bitmap:HTMLImageElement|null=null;
  const start=()=>{
    timer=window.setTimeout(()=>{
      if(disposed)return;
      void cachedMask(url,mask).then(blob=>{
        if(disposed||!blob)return;
        bitmap=overlay.getElement()?.querySelector('img')??null;
        if(!bitmap)return;
        objectUrl=URL.createObjectURL(blob);
        for(const prefix of ['','-webkit-']){
          bitmap.style.setProperty(prefix+'mask-image','url("'+objectUrl+'")');
          bitmap.style.setProperty(prefix+'mask-size','100% 100%');
          bitmap.style.setProperty(prefix+'mask-repeat','no-repeat');
        }
        bitmap.style.setProperty('mask-mode','alpha');
      });
    },delay);
  };
  overlay.once('add',start);
  return ()=>{
    disposed=true;overlay.off('add',start);
    if(timer!==undefined)window.clearTimeout(timer);
    if(bitmap){
      for(const prefix of ['','-webkit-'])for(const prop of ['mask-image','mask-size','mask-repeat'])
        bitmap.style.removeProperty(prefix+prop);
      bitmap.style.removeProperty('mask-mode');
    }
    if(objectUrl)URL.revokeObjectURL(objectUrl);
  };
}
