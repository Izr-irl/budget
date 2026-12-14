import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceColors, linearRgbFromOklch } from '../colors.js';
const parse = value => value.match(/[\d.]+/g).map(Number);
const linearHex = value => value.match(/../g).map(v => { const s = parseInt(v,16)/255; return s <= .04045 ? s/12.92 : ((s+.055)/1.055)**2.4; });
const luminance = rgb => rgb.reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
test('empty and overdrawn balances end at neutral grey in both appearances',()=>{
  for(const strength of [0,-1,NaN]) for(const key of ['lightRgb','darkRgb']) {
    const [r,g,b] = parse(balanceColors(strength)[key]);
    assert.equal(r,g); assert.equal(g,b);
  }
  assert.deepEqual(balanceColors(2),balanceColors(1));
});
const toP3 = rgb => [
  .822592867*rgb[0]+.177533953*rgb[1],
  .033199514*rgb[0]+.966783498*rgb[1],
  .017085348*rgb[0]+.072395724*rgb[1]+.910301475*rgb[2]
];
test('the full fade stays inside Display P3 and preserves readable row text',()=>{
  const text = {light:['17372f','36594e','085b49'],dark:['e7f5ee','b3d2c2','8bdfc4']};
  for(let i=0;i<=100;i++) for(const mode of ['light','dark']) {
    const [l,c,h] = parse(balanceColors(i/100)[mode]);
    const rgb = linearRgbFromOklch(l/100,c,h);
    assert.ok(toP3(rgb).every(v=>v>=0&&v<=1),mode+' clips outside Display P3');
    for(const ink of text[mode]) {
      for(const background of [rgb,rgb.map(v=>Math.max(0,Math.min(1,v)))]) {
        const a=luminance(background), b=luminance(linearHex(ink));
        assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,mode+' text '+ink+' loses contrast');
      }
    }
  }
});
test('less remaining money consistently removes chroma without reversing lightness',()=>{
  for(const mode of ['light','dark']) {
    let previous=parse(balanceColors(0)[mode]);
    for(let i=1;i<=100;i++) {
      const current=parse(balanceColors(i/100)[mode]);
      assert.ok(current[1]>previous[1]);
      assert.ok(mode==='light'?current[0]<previous[0]:current[0]>previous[0]);
      previous=current;
    }
  }
});

test('full funds use colours beyond sRGB in both appearances',()=>{
  for(const mode of ['light','dark']) {
    const [l,c,h]=parse(balanceColors(1)[mode]);
    assert.ok(linearRgbFromOklch(l/100,c,h).some(v=>v<0||v>1));
    const [lowL,lowC,lowH]=parse(balanceColors(.5)[mode]);
    assert.ok(linearRgbFromOklch(lowL/100,lowC,lowH).every(v=>v>=0&&v<=1));
  }
});

test('negative balance text stays readable on the neutral endpoint',()=>{
  for(const [mode,ink] of [['light','a12e48'],['dark','ffb3c1']]) {
    const [l,c,h]=parse(balanceColors(0)[mode]);
    const a=luminance(linearRgbFromOklch(l/100,c,h)),b=luminance(linearHex(ink));
    assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);
  }
});
