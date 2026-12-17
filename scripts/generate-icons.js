// Development only. The SVG is the source for every install size.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const sharp = createRequire(import.meta.url)('sharp');
const icon = name => fileURLToPath(new URL('../icons/' + name, import.meta.url));
for (const size of [180, 192, 512]) {
  const name = size === 180 ? 'apple-touch-icon.png' : `icon-${size}x${size}.png`;
  await sharp(icon('icon.svg'), { density: 288 }).resize(size).png().toFile(icon(name));
}
