import { deflateSync } from 'node:zlib';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const directory = new URL('../icons/', import.meta.url);
await mkdir(directory, { recursive: true });
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}
const start = -68 * Math.PI / 180;
const sweep = 320 * Math.PI / 180;
const radius = 148;
const halfWidth = 17;
const color = progress => [50, 201, 168].map((value, index) => Math.round(value + ([211, 224, 218][index] - value) * progress));
function sample(x, y, scale) {
  const dx = x - 256;
  const dy = y - 256;
  const phase = ((Math.atan2(dy, dx) - start) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  let progress = phase / sweep;
  let distance = Math.abs(Math.hypot(dx, dy) - radius);
  if (phase > sweep) {
    const fromStart = Math.hypot(dx - radius * Math.cos(start), dy - radius * Math.sin(start));
    const fromEnd = Math.hypot(dx - radius * Math.cos(start + sweep), dy - radius * Math.sin(start + sweep));
    distance = Math.min(fromStart, fromEnd);
    progress = fromStart < fromEnd ? 0 : 1;
  }
  const coverage = Math.max(0, Math.min(1, .5 + (halfWidth - distance) / scale));
  const shade = Math.max(0, Math.min(1, (x + y) / 1024));
  const background = [26, 49, 40].map((value, index) => value + ([15, 25, 22][index] - value) * shade);
  return background.map((value, index) => Math.round(value + (color(progress)[index] - value) * coverage));
}
const segments = [];
for (let index = 0; index < 120; index++) {
  const a = start + sweep * index / 120;
  const b = start + sweep * (index + 1) / 120;
  const rgb = color(index / 119);
  segments.push('<path d="M' + (256 + radius * Math.cos(a)).toFixed(2) + ' ' + (256 + radius * Math.sin(a)).toFixed(2) + 'L' + (256 + radius * Math.cos(b)).toFixed(2) + ' ' + (256 + radius * Math.sin(b)).toFixed(2) + '" stroke="rgb(' + rgb.join(',') + ')"/>');
}
await writeFile(new URL('icon.svg', directory), '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#1a3128"/><stop offset="1" stop-color="#0f1916"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#bg)"/><g fill="none" stroke-width="34" stroke-linecap="round">' + segments.join('') + '</g></svg>');
for (const [size, name] of [[192, 'icon-192x192.png'], [512, 'icon-512x512.png'], [180, 'apple-touch-icon.png']]) {
  const pixels = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = (x + .5) * 512 / size;
      const sy = (y + .5) * 512 / size;
      const pixel = sample(sx, sy, 512 / size);
      const offset = y * (size * 4 + 1) + 1 + x * 4;
      pixels.set([...pixel, 255], offset);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  await writeFile(new URL(name, directory), Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));
  console.log(`Generated ${fileURLToPath(new URL(name, directory))}`);
}
