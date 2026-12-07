'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Layer editor drag/resize is parent-relative and preserves valid bounds', async () => {
  const { moveHandle, handlePoint, moveBoundsBy, resizeHandleWithAspect } =
    await import('../apps/web/src/atlas/layerEditorMath.ts');
  const b = { x1: 10, y1: 20, x2: 110, y2: 220 };
  assert.deepEqual(handlePoint(b, 'center'), {x: 60, y: 120});
  assert.deepEqual(moveHandle(b,'center',{x:80,y:180}), {
    x1:30,y1:80,x2:130,y2:280,
  });
  assert.deepEqual(moveHandle(b,'ne',{x:200,y:250}), {
    x1:10,y1:20,x2:200,y2:250,
  });
  assert.deepEqual(moveHandle(b,'sw',{x:-50,y:-30}), {
    x1:-50,y1:-30,x2:110,y2:220,
  });
  assert.deepEqual(moveHandle(b,'nw',{x:200,y:-50}), {
    x1:109,y1:20,x2:110,y2:21,
  });
  const clamped = moveHandle(b,'se',{x:-100,y:1000});
  assert.equal(clamped.x2 - clamped.x1, 1);
  assert.equal(clamped.y1, 219);
  assert.equal(clamped.y2, 220);
  assert.throws(()=>moveHandle({x1:1,x2:0,y1:1,y2:2},'center',{x:0,y:0}),/Некорректные/);
  assert.throws(()=>moveHandle(b,'center',{x:NaN,y:0}),/Некорректная/);

  assert.deepEqual(moveBoundsBy(b,15,-40),{x1:25,y1:-20,x2:125,y2:180});
  const ratio2 = resizeHandleWithAspect(b,'ne',{x:210,y:250},2);
  assert.equal(Number(((ratio2.x2-ratio2.x1)/(ratio2.y2-ratio2.y1)).toFixed(6)),2);
  assert.equal(ratio2.x1,10);
  assert.equal(ratio2.y1,20);
  const ratioHalf = resizeHandleWithAspect(b,'sw',{x:-90,y:-180},.5);
  assert.equal(Number(((ratioHalf.x2-ratioHalf.x1)/(ratioHalf.y2-ratioHalf.y1)).toFixed(6)),.5);
  assert.equal(ratioHalf.x2,110);
  assert.equal(ratioHalf.y2,220);
  assert.throws(()=>resizeHandleWithAspect(b,'se',{x:0,y:0},0),/соотношение/);
});


test('Shoreline mask removes exterior water but preserves inland lakes',async()=>{
  const {estimateWaterColor,shorelineAlpha,parseWaterColor}=await import('../apps/web/src/atlas/layerMaskMath.ts');
  const w=15,h=15,data=new Uint8ClampedArray(w*h*4);
  const water=[40,80,120],land=[170,140,90];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const inland=x===7&&y===7;
    const rgb=x>=3&&x<=11&&y>=3&&y<=11&&!inland?land:water;
    data.set([...rgb,255],(y*w+x)*4);
  }
  assert.deepEqual(estimateWaterColor(data,w,h),water);
  assert.deepEqual(parseWaterColor('#285078'),water);
  const mask=shorelineAlpha(data,w,h,water,0,0);
  assert.equal(mask[0],0);
  assert.equal(mask[7*w+7],255);
  assert.equal(mask[3*w+3],255);
  const feather=shorelineAlpha(data,w,h,water,0,3);
  assert.equal(feather[0],0);
  assert.ok(feather[3*w+3]>0&&feather[3*w+3]<255);
  assert.equal(feather[7*w+7],255);
  assert.equal(shorelineAlpha(data,w,h,water,180,0),null);
  const uniform=new Uint8ClampedArray(w*h*4);
  for(let p=0;p<w*h;p++)uniform.set([...water,255],p*4);
  assert.equal(shorelineAlpha(uniform,w,h,water,0,0),null);
  const ambiguous=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)ambiguous.set([...(x<w/2?water:land),255],(y*w+x)*4);
  assert.equal(estimateWaterColor(ambiguous,w,h),null);
});

test('Ctrl layer drag never mutates Leaflet global pan state',()=>{
  const root=path.resolve(__dirname,'..');
  for(const relative of [
    'apps/web/src/atlas/LeafletAtlas.tsx',
    'apps/web/src/atlas/LayerGeometryDialog.tsx',
  ]){
    const source=fs.readFileSync(path.join(root,relative),'utf8');
    assert.equal(source.includes('map.dragging.disable()'),false,
      relative+' must intercept Ctrl+LMB without disabling Leaflet panning');
  }
});
