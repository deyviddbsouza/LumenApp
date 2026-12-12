/**
 * Generates the PWA / touch icons (public/*.png) from the same light
 * minimalist mark used in public/icon.svg: off-white background, amber
 * ring and slate center dot. Runs as part of `npm run build` so the PNGs
 * always match the SVG without extra image dependencies.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

const BG = [247, 247, 244, 255]; // #F7F7F4
const BORDER = [226, 232, 240, 255]; // slate-200
const RING = [245, 158, 11, 255]; // amber-500
const DOT = [15, 23, 42, 255]; // slate-900
const TRANSPARENT = [0, 0, 0, 0];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(x, y, inset, radius) {
  const min = inset;
  const max = 512 - inset;
  if (x < min || x > max || y < min || y > max) return false;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

/** Color at a point in 512x512 design space. mode: rounded | apple | maskable */
function sample(x, y, mode) {
  let base;
  if (mode === 'rounded') {
    if (!insideRoundedRect(x, y, 0, 112)) return TRANSPARENT;
    base = insideRoundedRect(x, y, 12, 100) ? BG : BORDER;
  } else {
    base = BG;
  }

  const scale = mode === 'maskable' ? 0.78 : 1;
  const dx = x - 256;
  const dy = y - 256;
  const dist = Math.hypot(dx, dy);

  if (dist <= 66 * scale) return DOT;

  const ringRadius = 148 * scale;
  const ringHalfWidth = 13 * scale;
  if (Math.abs(dist - ringRadius) <= ringHalfWidth) {
    const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    if (angle >= 32 && angle <= 302) return RING;
  }
  // Round caps at both ends of the ring gap.
  for (const capAngle of [32, 302]) {
    const rad = (capAngle * Math.PI) / 180;
    const capX = 256 + ringRadius * Math.cos(rad);
    const capY = 256 + ringRadius * Math.sin(rad);
    if (Math.hypot(x - capX, y - capY) <= ringHalfWidth) return RING;
  }
  return base;
}

function renderIcon(size, mode) {
  const SS = 3; // supersampling for smooth edges
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 512;
          const y = ((py + (sy + 0.5) / SS) / size) * 512;
          const [sr, sg, sb, sa] = sample(x, y, mode);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
      }
      rgba[i + 3] = Math.round(a / (SS * SS));
    }
  }
  return encodePng(size, rgba);
}

const icons = [
  ['pwa-512x512.png', 512, 'rounded'],
  ['pwa-192x192.png', 192, 'rounded'],
  ['apple-touch-icon.png', 180, 'apple'],
  ['pwa-maskable-512x512.png', 512, 'maskable'],
];

for (const [name, size, mode] of icons) {
  writeFileSync(join(publicDir, name), renderIcon(size, mode));
  console.log(`generated public/${name} (${size}x${size})`);
}
