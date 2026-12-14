// OKLCH teal expands into Display P3 near full funds; old browsers get clipped sRGB.
const clamp = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
export function linearRgbFromOklch(lightness, chroma, hue) {
  const a = chroma * Math.cos(hue * Math.PI / 180);
  const b = chroma * Math.sin(hue * Math.PI / 180);
  const l = (lightness + .3963377774 * a + .2158037573 * b) ** 3;
  const m = (lightness - .1055613458 * a - .0638541728 * b) ** 3;
  const s = (lightness - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621*l - 3.3077115913*m + .2309699292*s,
    -1.2684380046*l + 2.6097574011*m - .3413193965*s,
    -.0041960863*l - .7034186147*m + 1.707614701*s];
}
function rgb(lightness, chroma, hue) {
  const channels = linearRgbFromOklch(lightness, chroma, hue).map(value => {
    const linear = clamp(value);
    return Math.round(255 * (linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055));
  });
  return 'rgb(' + channels.join(',') + ')';
}
export function balanceColors(strength) {
  const ratio = clamp(strength);
  const lightL = .91 - .06 * ratio;
  // Concentrate the extra chroma at the upper end so low balances stay quiet.
  const boost = Math.max(0, (ratio - .5) * 2) ** 2;
  const lightC = .12 * ratio + .07 * boost;
  const darkL = .28 + .15 * ratio;
  const darkC = .075 * ratio + .025 * boost;
  return {
    light: 'oklch(' + (lightL * 100).toFixed(3) + '% ' + lightC.toFixed(5) + ' 180)',
    dark: 'oklch(' + (darkL * 100).toFixed(3) + '% ' + darkC.toFixed(5) + ' 180)',
    lightRgb: rgb(lightL, lightC, 180), darkRgb: rgb(darkL, darkC, 180)
  };
}
