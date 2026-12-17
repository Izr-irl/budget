// Project a rotating cylinder onto a small, high-DPI canvas. In screen space
// +y points down, +z points towards the viewer. Units are 1/100 of a radius.
const tau = 2 * Math.PI;
const radians = Math.PI / 180;
const friction = 1.98;
const airDrag = .09;
const light = [-.57, -.51, .644]; // upper left
const halfVector = [-.314, -.281, .907]; // halfway between light and viewer

// https://commons.wikimedia.org/wiki/File:Euro_Construction.svg
// Ten units per division. Both arcs centre on the origin. The inner tips
// sit at +/-40 degrees; the upper cut follows the crossbars' sloping ends.
export const euro = 'M42.5231 -42.3295 A60 60 0 0 0 -58.0948 -15 H-70.8579 L-75 -5 H-59.7913 A60 60 0 0 0 -59.7913 5 H-70.8579 L-75 15 H-58.0948 A60 60 0 0 0 38.3022 46.1838 V32.1394 A50 50 0 0 1 -47.697 15 H18.7765 L22.9186 5 H-49.7494 A50 50 0 0 1 -49.7494 -5 H27.0607 L31.2029 -15 H-47.697 A50 50 0 0 1 38.3022 -32.1394 Z';

// Western coastline in face coordinates. Leave the continental strokes
// open where the land continues to the east, with islands drawn separately.
const europe = `
 M13 -21 L8 -19 3 -20 -1 -17 -6 -19 -7 -23 -11 -23 -11 -18
 -17 -18 -19 -14 -24 -10 -29 -9 -31 -12 -32 -8 -39 -9
 Q-41 -7 -36 -5 L-31 -2 Q-27 2 -31 12
 L-39 11 -48 10 -53 12 -52 17 -54 26 -51 26 -50 32
 L-43 33 -39 38 -34 35 -28 34 -27 29 -23 25 -24 22 -17 17
 -16 13 Q-13 9 -9 12 L-5 12 Q0 7 4 12
 L6 18 13 24 19 28 20 33 23 32 24 28 22 26 28 28 25 24
 L18 21 14 15 11 10 16 7 18 11 21 12 23 17 30 22
 M34 30 L36 34 33 36 38 41 41 40 38 35 43 36 39 30 43 28 49 27
 M37 46 L44 46 M10 34 L19 34 17 39 Z
 M-3 20 L0 18 0 22 M-4 26 L0 25 -1 31 -4 32 Z
 M-48 -29 L-44 -29 -43 -34 -38 -33 -37 -28 -39 -23 -46 -21 -49 -23 -46 -26 Z
 M21 -23 L25 -25 26 -31 29 -32 31 -29 34 -30 33 -34 43 -37
 M40 -42 L31 -39 24 -38 21 -42 23 -47 29 -52 26 -56 19 -58 17 -61
 M10 -16 L15 -12 21 -13 26 -9 33 -10
 M55 15 L50 17 51 21 47 23`;

export function flickVelocity(dx, dy, ms, x, y) {
  const distance = Math.hypot(dx, dy);
  if (distance < 14) return [0, 0, 0];
  const scale = 17 * Math.min(2.6, distance / Math.max(1, ms)) / distance;
  return [-dy * scale, dx * scale, (x * dy - y * dx) * scale];
}

// Integrate dv/dt = -friction*v - airDrag*v^2 exactly. Hard flicks shed
// speed quickly while gentle flicks have a longer tail at any refresh rate.
// Compose in screen coordinates so the next flick can redirect a moving coin.
export function advanceSpin(velocity, seconds) {
  const speed = Math.hypot(...velocity);
  if (!speed) return 0;
  const linear = Math.exp(-friction * seconds);
  const divisor = 1 + airDrag * speed * (1 - linear) / friction;
  const decay = linear / divisor;
  const angle = Math.log(divisor) / airDrag;
  for (let i = 0; i < 3; i++) velocity[i] *= speed * decay < .001 ? 0 : decay;
  return angle / radians;
}

function engravings() {
  const rings = new Path2D();
  for (const r of [96, 73, 69]) {
    rings.moveTo(r, 0);
    rings.arc(0, 0, r, 0, tau);
  }
  const stars = new Path2D();
  for (let i = 0; i < 12; i++) {
    const x = 84 * Math.sin(i * tau / 12);
    const y = -84 * Math.cos(i * tau / 12);
    for (let j = 0; j < 10; j++) {
      const r = j % 2 ? 3 : 7;
      const a = j * tau / 10;
      stars[j ? 'lineTo' : 'moveTo'](x + r * Math.sin(a), y - r * Math.cos(a));
    }
    stars.closePath();
  }
  return { rings, stars, front: new Path2D(euro), back: new Path2D(europe) };
}

function draw(ctx, pose, art, ink, shine, glint, shadow, ridge) {
  const { m11:a, m12:b, m13:c, m21:d, m22:e, m23:f, m31:x, m32:y, m33:z } = pose;
  const side = z >= 0 ? 1 : -1;
  const depth = side * 8;
  const size = ctx.canvas.width;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(size / 224, size / 224);
  // Project the shadow away from the key light. Foreshortening narrows
  // its footprint as the coin turns edge-on.
  ctx.save();
  ctx.translate(5, 7);
  ctx.rotate(Math.atan2(y, x));
  ctx.scale(.14 + .86 * Math.abs(z), 1);
  const shade = ctx.createRadialGradient(0,0,66,0,0,104);
  shade.addColorStop(0, shadow);
  shade.addColorStop(1, shadow.replace(/\s*\/[^)]+\)$/, ' / 0)'));
  ctx.fillStyle = shade;
  ctx.fillRect(-104,-104,208,208);
  ctx.restore();
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineJoin = ctx.lineCap = 'round';

  // Only draw reeds whose outward normals face the viewer.
  const edge = Math.atan2(f, c);
  const pitch = tau / 112;
  for (let i = 0; i < 56; i++) {
    const angle = (Math.ceil((edge - Math.PI / 2) / pitch) + i) * pitch;
    const u = Math.cos(angle), v = Math.sin(angle);
    const nx = a*u + d*v, ny = b*u + e*v, nz = c*u + f*v;
    const illumination = nx*light[0] + ny*light[1] + nz*light[2];
    ctx.globalAlpha = .45 + .48 * Math.max(0, illumination);
    ctx.lineWidth = i % 4 === 0 ? 1.65 : .9;
    ctx.strokeStyle = illumination > .85 ? ridge : ink;
    ctx.beginPath();
    ctx.moveTo(100*nx - 8*x, 100*ny - 8*y);
    ctx.lineTo(100*nx + 8*x, 100*ny + 8*y);
    ctx.stroke();
    // On a pale background, catch the light beside the groove so it
    // retains a dark edge even at the brightest point of the reflection.
    if (illumination > .85 && ridge !== glint) {
      ctx.globalAlpha = Math.min(1, (illumination - .85) / .12);
      ctx.strokeStyle = glint;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(100*nx - 8*x - .95, 100*ny - 8*y - .85);
      ctx.lineTo(100*nx + 8*x - .95, 100*ny + 8*y - .85);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = ink;
  ctx.save();
  ctx.transform(a,b,d,e,-depth*x,-depth*y);
  ctx.beginPath();
  ctx.arc(0,0,100,edge - Math.PI/2,edge + Math.PI/2);
  ctx.globalAlpha = .95;
  ctx.lineWidth = 1.65;
  ctx.stroke();
  ctx.restore();

  // Flip the local x axis on the reverse, keeping the map readable.
  ctx.transform(side*a, side*b, d, e, depth*x, depth*y);
  // Project the upper-left light onto the coin. The broad reflection in the
  // recessed field trails the sharper highlights on the raised metal.
  const [hx,hy,hz] = halfVector;
  const alignment = Math.min(1, Math.abs(x*hx + y*hy + z*hz));
  const strength = alignment ** 32;
  const diffuse = Math.max(0, side * (x*light[0] + y*light[1] + z*light[2]));
  const gx = side * (.78*a + .626*b), gy = .78*d + .626*e;
  const shift = 315 * ((side*x - hx)*.78 + (side*y - hy)*.626);
  function reflection(offset, width, colour) {
    const start = shift + offset - width;
    const end = shift + offset + width;
    const band = ctx.createLinearGradient(gx*start, gy*start, gx*end, gy*end);
    const clear = colour.replace(/\s*\/[^)]+\)$/, ' / 0)');
    band.addColorStop(0, clear);
    band.addColorStop(.5, colour);
    band.addColorStop(1, clear);
    return band;
  }
  if (strength > .005) {
    ctx.globalAlpha = strength;
    ctx.fillStyle = reflection(-22, 65, shine);
    ctx.beginPath();
    ctx.arc(0,0,69,0,tau);
    ctx.fill();
  }
  function raisedDetail() {
    ctx.beginPath();
    ctx.arc(0,0,100,0,tau);
    ctx.lineWidth = 2.45;
    ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.stroke(art.rings);
    ctx.fill(art.stars);
    ctx.save();
    if (side > 0) {
      // The arcs share the rim's origin. Scale only to clear the longest bar.
      const scale = .66;
      ctx.scale(scale, scale);
      ctx.lineWidth = 2 / scale;
      ctx.lineJoin = 'miter';
      ctx.stroke(art.front);
    } else {
      ctx.lineWidth = 1.5;
      ctx.stroke(art.back);
    }
    ctx.restore();
  }
  // Light catches the raised lip even outside the face's specular peak.
  const bevel = ctx.createLinearGradient(-90*gx,-90*gy,90*gx,90*gy);
  bevel.addColorStop(0, ink);
  bevel.addColorStop(.52, shine);
  bevel.addColorStop(1, ink);
  ctx.globalAlpha = .5 + .35 * diffuse;
  ctx.beginPath();
  ctx.arc(0,0,98,0,tau);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = bevel;
  ctx.stroke();
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.globalAlpha = .55 + .45 * diffuse;
  raisedDetail();
  if (strength > .005) {
    ctx.globalAlpha = strength;
    ctx.strokeStyle = ctx.fillStyle = reflection(12, 26, glint);
    raisedDetail();
  }
  ctx.restore();
}

const cruiseSpeed = 360 / 27;

// Keep the slow rotation in screen coordinates. Off-centre roll belongs
// to the flick and fades out with its momentum.
export function cruiseAxis([x, y], previous) {
  const length = Math.hypot(x, y);
  return length ? [x / length, y / length] : previous;
}

export function mountCoin(coin, reduced) {
  const ctx = coin.getContext?.('2d');
  if (!ctx) return;
  const art = engravings();
  const velocity = [0,0,0];
  let axis = null;
  let visible = true, elapsed = 0, last = null, frame = null, swipe = null;
  let ink, shine, glint, shadow, ridge;
  function initialPose() {
    const phase = elapsed * tau / 27;
    return new DOMMatrix()
      .rotateAxisAngleSelf(1,0,0, 16 + 9*Math.sin(phase*.5))
      .rotateAxisAngleSelf(0,1,0, phase / radians - 32)
      .rotateAxisAngleSelf(0,0,1, -9 + 12*Math.sin(phase*.65));
  }
  let pose = initialPose();
  function paint() {
    draw(ctx, pose, art, ink, shine, glint, shadow, ridge);
  }
  function tick(now) {
    const dt = last === null ? 0 : Math.min(.1, (now-last)/1000);
    last = now;
    elapsed += dt;
    if (axis) {
      const [vx, vy, vz] = velocity;
      const degrees = advanceSpin(velocity, dt);
      const turn = new DOMMatrix().rotateAxisAngleSelf(axis[0], axis[1], 0, cruiseSpeed * dt);
      if (degrees) turn.rotateAxisAngleSelf(vx, vy, vz, degrees);
      pose = turn.multiply(pose);
    } else pose = initialPose();
    paint();
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    const style = getComputedStyle(coin);
    ink = style.color;
    ridge = style.getPropertyValue('--coin-ridge').trim();
    shadow = style.getPropertyValue('--coin-shadow').trim();
    shine = style.getPropertyValue('--coin-shine').trim();
    glint = style.getPropertyValue('--coin-glint').trim();
    const size = Math.round(coin.clientWidth * Math.max(2, window.devicePixelRatio || 1));
    if (size && coin.width !== size) coin.width = coin.height = size;
    paint();
  }
  function sync() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = last = swipe = null;
    if (reduced.matches) velocity.fill(0);
    if (visible && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
    else paint();
  }
  coin.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || reduced.matches) return;
    swipe = event;
    coin.setPointerCapture(event.pointerId);
  });
  coin.addEventListener('pointerup', event => {
    if (swipe?.pointerId !== event.pointerId || reduced.matches) return;
    const rect = coin.getBoundingClientRect();
    const impulse = flickVelocity(event.clientX - swipe.clientX, event.clientY - swipe.clientY,
      event.timeStamp - swipe.timeStamp, 2*(swipe.clientX-rect.left)/rect.width - 1,
      2*(swipe.clientY-rect.top)/rect.height - 1);
    swipe = null;
    axis = cruiseAxis(impulse, axis);
    for (let i = 0; i < 3; i++) velocity[i] += impulse[i];
  });
  coin.addEventListener('lostpointercapture', () => { swipe = null; });
  coin.addEventListener('pointercancel', () => { swipe = null; });
  if (window.IntersectionObserver) new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(coin);
  if (window.ResizeObserver) new ResizeObserver(refresh).observe(coin);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener?.('change', sync);
  refresh();
  sync();
  return { refresh };
}
