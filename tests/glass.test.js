import test from 'node:test';
import assert from 'node:assert/strict';
import { lensMap, initializeFooterGlass } from '../glass.js';
test('the lens leaves its centre undistorted and bends opposite edges inward',()=>{
  const width=400,height=106,pad=16,map=lensMap(width,height,37,pad);
  const pixel=(x,y)=>Array.from(map.slice((y*width+x)*4,(y*width+x)*4+4));
  assert.deepEqual(pixel(200,53),[128,128,128,255]);
  assert.ok(pixel(200,17)[1]>128);
  assert.ok(pixel(200,88)[1]<128);
  assert.ok(pixel(17,53)[0]>128);
  assert.ok(pixel(382,53)[0]<128);
  for(let i=3;i<map.length;i+=4) assert.equal(map[i],255);
});
test('curved corners bend both axes and every encoded shift stays below twelve pixels',()=>{
  const width=400,height=106,map=lensMap(width,height,37);
  const index=(25*width+27)*4;
  assert.ok(map[index]>128&&map[index+1]>128);
  for(let i=0;i<map.length;i+=4) {
    assert.ok(Math.abs(map[i]-128)<=96);
    assert.ok(Math.abs(map[i+1]-128)<=96);
  }
});
test('glass enhancement leaves basic rendering available when layout APIs are missing',()=>{
  assert.equal(typeof initializeFooterGlass(null,null),'function');
  assert.doesNotThrow(()=>initializeFooterGlass({querySelector:()=>null},null)());
});
