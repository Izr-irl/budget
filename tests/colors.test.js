import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../app.css', import.meta.url), 'utf8');
const tokens = selector => {
  const declarations = css.split(`${selector} {`)[1].split('}')[0];
  return Object.fromEntries([...declarations.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
};
const light = { ...tokens(':root'), ...tokens(':root, .swatch-light') };
const dark = { ...light, ...tokens(':root[data-theme="dark"], .swatch-dark') };

function linearRgb(lightness, chroma, hue) {
  const a = chroma * Math.cos(hue * Math.PI / 180);
  const b = chroma * Math.sin(hue * Math.PI / 180);
  const l = (lightness + .3963377774 * a + .2158037573 * b) ** 3;
  const m = (lightness - .1055613458 * a - .0638541728 * b) ** 3;
  const s = (lightness - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621*l - 3.3077115913*m + .2309699292*s,
    -1.2684380046*l + 2.6097574011*m - .3413193965*s,
    -.0041960863*l - .7034186147*m + 1.707614701*s];
}

function rowChannels(palette, strength) {
  const empty = Number(palette['--day-lightness-empty']);
  const full = Number(palette['--day-lightness-full']);
  const upperStrength = Math.max(0, 2 * strength - 1);
  return [
    empty + (full - empty) * strength,
    Number(palette['--day-chroma-base']) * strength + Number(palette['--day-chroma-boost']) * upperStrength ** 2,
    Number(palette['--theme-hue'])
  ];
}

function textRgb(palette, token) {
  const value = palette[token];
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  if (alias) return textRgb(palette, alias[1]);
  const [, l, c, hue, sign, offset] = value.match(/^oklch\(([\d.]+) ([\d.]+) (?:calc\()?var\((--[\w-]+)\)(?: ([+-]) (\d+)\))?\)$/);
  return linearRgb(Number(l), Number(c), Number(palette[hue]) + (sign === '-' ? -1 : 1) * Number(offset ?? 0));
}

const toP3 = ([r, g, b]) => [
  .822592867*r + .177533953*g,
  .033199514*r + .966783498*g,
  .017085348*r + .072395724*g + .910301475*b
];
const insideGamut = rgb => rgb.every(value => value >= 0 && value <= 1);
const luminance = ([r, g, b]) => .2126*r + .7152*g + .0722*b;
const contrast = (background, text) => {
  const a = luminance(background);
  const b = luminance(text);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
};

test('the stylesheet builds row colours from a shared hue and balance-driven chroma', () => {
  assert.match(css, /--day-bg: oklch\(var\(--day-lightness\) var\(--day-chroma\) var\(--theme-hue\)\)/);
  assert.match(css, /--day-strength: var\(--balance-strength, 0\)/);
  assert.match(css, /background: var\(--day-bg\)/);
});

test('the full fade stays inside Display P3 and preserves readable row text', () => {
  for (const palette of [light, dark]) {
    const textColors = ['--ink', '--secondary', '--today-ink'].map(token => textRgb(palette, token));
    for (let i = 0; i <= 100; i++) {
      const rgb = linearRgb(...rowChannels(palette, i / 100));
      assert.ok(insideGamut(toP3(rgb)));
      const clipped = rgb.map(value => Math.max(0, Math.min(1, value)));
      for (const text of textColors) {
        assert.ok(contrast(rgb, text) >= 4.5);
        assert.ok(contrast(clipped, text) >= 4.5);
      }
    }
  }
});

test('less remaining money consistently removes chroma without reversing lightness', () => {
  for (const palette of [light, dark]) {
    let [previousLightness, previousChroma] = rowChannels(palette, 0);
    assert.equal(previousChroma, 0);
    for (let i = 1; i <= 100; i++) {
      const [lightness, chroma] = rowChannels(palette, i / 100);
      assert.ok(chroma > previousChroma);
      assert.ok(palette === light ? lightness < previousLightness : lightness > previousLightness);
      previousLightness = lightness;
      previousChroma = chroma;
    }
  }
});

test('full funds use colours beyond sRGB in both appearances', () => {
  for (const palette of [light, dark]) {
    assert.ok(!insideGamut(linearRgb(...rowChannels(palette, 1))));
    assert.ok(insideGamut(linearRgb(...rowChannels(palette, .5))));
  }
});

test('row text stays readable across all accents and the red deficit scale', () => {
  for (const palette of [light, dark]) {
    for (const hue of [189, 245, 295, 85, 150]) {
      const theme = { ...palette, '--theme-hue': String(hue) };
      for (let i = 0; i <= 100; i++) {
        const rgb = linearRgb(...rowChannels(theme, i / 100));
        const red = linearRgb(Number(theme['--day-lightness-empty']), .024 + .062 * i / 100, Number(theme['--deficit-hue']));
        const clip = values => values.map(v => Math.max(0, Math.min(1, v)));
        for (const token of ['--ink', '--secondary']) {
          const text = clip(textRgb(theme, token));
          assert.ok(contrast(clip(rgb), text) >= 4.5, token + ' at hue ' + hue);
          assert.ok(contrast(clip(red), text) >= 4.5);
        }
        assert.ok(contrast(clip(red), clip(textRgb(theme, '--danger'))) >= 4.5);
      }
    }
    const neutral = linearRgb(...rowChannels(palette, 0));
    assert.ok(contrast(neutral, textRgb(palette, '--danger')) >= 4.5);
  }
});
