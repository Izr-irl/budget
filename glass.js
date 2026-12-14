// A small DOM-backed lens, rather than SVG backdrop-filter (unsupported in Safari).
// The only copied scene is the budget list. It remains inert and inaccessible.
// Technique references: github.com/cocolayuan/liquid-glass and
// github.com/nordify/css-liquid-glass. No third-party runtime or source is bundled.
export function lensMap(width, height, radius, padding = 16) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const halfX = width / 2 - padding;
  const halfY = height / 2 - padding;
  const r = Math.min(radius, halfX, halfY);
  const bevel = Math.min(18, halfY * .55);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x + .5 - width / 2, dy = y + .5 - height / 2;
    const qx = Math.abs(dx) - halfX + r, qy = Math.abs(dy) - halfY + r;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    const length = Math.hypot(ox, oy);
    const distance = length + Math.min(Math.max(qx, qy), 0) - r;
    const nx = length ? Math.sign(dx) * ox / length : qx > qy ? Math.sign(dx) : 0;
    const ny = length ? Math.sign(dy) * oy / length : qy >= qx ? Math.sign(dy) : 0;
    const t = Math.max(0, Math.min(1, -distance / bevel));
    const bend = 9 * (1 - t * t * (3 - 2 * t));
    const index = (y * width + x) * 4;
    pixels[index] = 128 - nx * bend * 255 / 24;
    pixels[index + 1] = 128 - ny * bend * 255 / 24;
    pixels[index + 2] = 128;
    pixels[index + 3] = 255;
  }
  return pixels;
}

export function initializeFooterGlass(footer, source) {
  const document = footer?.ownerDocument;
  const view = document?.defaultView;
  const lens = footer?.querySelector('.glass-lens');
  if (!view?.ResizeObserver || !view.MutationObserver || !source?.cloneNode || !lens) return () => {};
  const reduced = view.matchMedia('(prefers-reduced-transparency: reduce)');
  const contrast = view.matchMedia('(prefers-contrast: more)');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'glass-definitions');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  const defs = document.createElementNS(ns, 'defs');
  const filter = document.createElementNS(ns, 'filter');
  filter.setAttribute('filterUnits', 'userSpaceOnUse');
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  filter.setAttribute('x', '0'); filter.setAttribute('y', '0');
  const image = document.createElementNS(ns, 'feImage');
  image.setAttribute('result', 'lens-map');
  image.setAttribute('preserveAspectRatio', 'none');
  const displacement = document.createElementNS(ns, 'feDisplacementMap');
  displacement.setAttribute('in', 'SourceGraphic'); displacement.setAttribute('in2', 'lens-map');
  displacement.setAttribute('scale', '24');
  displacement.setAttribute('xChannelSelector', 'R'); displacement.setAttribute('yChannelSelector', 'G');
  filter.append(image, displacement); defs.append(filter); svg.append(defs);
  document.body.append(svg);
  const stage = document.createElement('div'); stage.className = 'glass-refraction';
  lens.append(stage);
  let sample, pending = 0, dirty = true, size = '', revision = 0, failed = false;
  const pad = 16;
  function sync() {
    pending = 0;
    if (failed || reduced.matches || contrast.matches) {
      delete footer.dataset.glass; stage.replaceChildren(); sample = null; dirty = true; return;
    }
    if (document.visibilityState === 'hidden') return;
    try {
      const target = lens.getBoundingClientRect(), scene = source.getBoundingClientRect();
      if (!target.width || !target.height || !scene.width) return;
      if (dirty || !sample) {
        sample = source.cloneNode(true);
        for (const node of [sample, ...sample.querySelectorAll('*')]) {
          node.removeAttribute('id'); node.removeAttribute('aria-label'); node.removeAttribute('aria-current');
          if (node.tagName === 'BUTTON') node.setAttribute('tabindex', '-1');
        }
        sample.classList.add('glass-sample');
        sample.setAttribute('aria-hidden', 'true'); sample.setAttribute('inert', '');
        stage.replaceChildren(sample); dirty = false;
      }
      const width = Math.ceil(target.width) + pad * 2, height = Math.ceil(target.height) + pad * 2;
      const nextSize = width + 'x' + height;
      if (nextSize !== size) {
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('No lens map canvas');
        const data = context.createImageData(width, height);
        data.data.set(lensMap(width, height, target.height / 2, pad));
        context.putImageData(data, 0, 0);
        image.setAttribute('href', canvas.toDataURL());
        image.setAttribute('width', width); image.setAttribute('height', height);
        filter.setAttribute('width', width); filter.setAttribute('height', height);
        size = nextSize;
      }
      sample.style.width = scene.width + 'px';
      sample.style.transform = 'translate3d(' + (scene.left - target.left + pad) + 'px,' + (scene.top - target.top + pad) + 'px,0)';
      // A fresh reference invalidates WebKit's cached filtered surface on scroll.
      // Reuse the same filter node and map; no accumulating SVGs or animation loop.
      const id = 'budget-footer-lens-' + (++revision);
      filter.setAttribute('id', id);
      stage.style.filter = 'url(#' + id + ') blur(1.4px)';
      footer.dataset.glass = 'refractive';
    } catch {
      failed = true; delete footer.dataset.glass; stage.replaceChildren();
    }
  }
  function schedule() { if (!pending) pending = view.requestAnimationFrame(sync); }
  const resize = new view.ResizeObserver(schedule);
  resize.observe(footer); resize.observe(source);
  const mutations = new view.MutationObserver(() => { dirty = true; schedule(); });
  mutations.observe(source, { childList: true });
  view.addEventListener('scroll', schedule, { passive: true });
  view.addEventListener('resize', schedule, { passive: true });
  view.addEventListener('pageshow', schedule);
  view.visualViewport?.addEventListener('resize', schedule, { passive: true });
  view.visualViewport?.addEventListener('scroll', schedule, { passive: true });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', schedule); contrast.addEventListener('change', schedule);
  document.fonts?.ready.then(schedule);
  schedule();
  return () => {
    view.cancelAnimationFrame(pending); resize.disconnect(); mutations.disconnect();
    view.removeEventListener('scroll', schedule); view.removeEventListener('resize', schedule);
    view.removeEventListener('pageshow', schedule);
    view.visualViewport?.removeEventListener('resize', schedule);
    view.visualViewport?.removeEventListener('scroll', schedule);
    document.removeEventListener('visibilitychange', schedule);
    reduced.removeEventListener('change', schedule); contrast.removeEventListener('change', schedule);
    stage.remove(); svg.remove(); delete footer.dataset.glass;
  };
}
