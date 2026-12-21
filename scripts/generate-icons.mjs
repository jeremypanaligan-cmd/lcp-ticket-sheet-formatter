// Generates the PWA PNG icons with no external dependencies.
// Run: npm run icons
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([len, name, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(raw, y * stride + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shapes are drawn on a supersampled canvas in normalized 0..1 coordinates, then downsampled.
function drawIcon(size, { maskable = false, fullBleed = false } = {}) {
  const SS = 4;
  const S = size * SS;
  const buf = new Float32Array(S * S * 4);

  const blend = (x, y, r, g, b, a) => {
    const i = (y * S + x) * 4;
    const sa = a / 255;
    const da = buf[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    buf[i] = (r * sa + buf[i] * da * (1 - sa)) / oa;
    buf[i + 1] = (g * sa + buf[i + 1] * da * (1 - sa)) / oa;
    buf[i + 2] = (b * sa + buf[i + 2] * da * (1 - sa)) / oa;
    buf[i + 3] = oa * 255;
  };

  const rect = (x0, y0, x1, y1, radius, color) => {
    const [r, g, b, a = 255] = color;
    const px0 = Math.max(0, Math.floor(x0 * S) - 1);
    const px1 = Math.min(S, Math.ceil(x1 * S) + 1);
    const py0 = Math.max(0, Math.floor(y0 * S) - 1);
    const py1 = Math.min(S, Math.ceil(y1 * S) + 1);
    for (let y = py0; y < py1; y++) {
      const v = (y + 0.5) / S;
      for (let x = px0; x < px1; x++) {
        const u = (x + 0.5) / S;
        const cx = Math.min(Math.max(u, x0 + radius), x1 - radius);
        const cy = Math.min(Math.max(v, y0 + radius), y1 - radius);
        const dx = u - cx;
        const dy = v - cy;
        if (dx * dx + dy * dy <= radius * radius) blend(x, y, r, g, b, a);
      }
    }
  };

  const NAVY = [15, 23, 42];
  const AMBER = [251, 191, 36];
  const LIGHT = [226, 232, 240];
  const BRIGHT = [248, 250, 252];
  const MUTED = [148, 163, 184];
  const GREEN = [34, 197, 94];

  if (maskable) rect(0, 0, 1, 1, 0, NAVY);
  else if (fullBleed) rect(0, 0, 1, 1, 0, NAVY);
  else rect(0, 0, 1, 1, 0.2, NAVY);

  const box = maskable
    ? { x0: 0.24, x1: 0.76, y0: 0.26, y1: 0.74 }
    : { x0: 0.14, x1: 0.86, y0: 0.2, y1: 0.8 };
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const headH = h * 0.15;
  const gap = h * 0.05;
  const top = box.y0 + headH + gap;
  const gridH = box.y1 - top;
  const cellW = (w - 2 * gap) / 3;
  const cellH = (gridH - 2 * gap) / 3;
  const radius = maskable ? 0.022 : 0.018;

  rect(box.x0, box.y0, box.x1, box.y0 + headH, radius, AMBER);

  const rows = [
    [LIGHT, LIGHT, LIGHT],
    [BRIGHT, BRIGHT, GREEN],
    [MUTED, MUTED, MUTED],
  ];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x = box.x0 + col * (cellW + gap);
      const y = top + row * (cellH + gap);
      rect(x, y, x + cellW, y + cellH, radius, rows[row][col]);
    }
  }

  // Box-filter downsample with premultiplied alpha.
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * S + (x * SS + sx)) * 4;
          const sa = buf[i + 3];
          r += buf[i] * sa;
          g += buf[i + 1] * sa;
          b += buf[i + 2] * sa;
          a += sa;
        }
      }
      const o = (y * size + x) * 4;
      const n = SS * SS;
      out[o] = a > 0 ? r / a : 0;
      out[o + 1] = a > 0 ? g / a : 0;
      out[o + 2] = a > 0 ? b / a : 0;
      out[o + 3] = a / n;
    }
  }
  return out;
}

mkdirSync(OUT, { recursive: true });
const outputs = [
  { file: 'icon-192.png', size: 192, opts: {} },
  { file: 'icon-512.png', size: 512, opts: {} },
  { file: 'icon-maskable-192.png', size: 192, opts: { maskable: true } },
  { file: 'icon-maskable-512.png', size: 512, opts: { maskable: true } },
  { file: 'apple-touch-icon.png', size: 180, opts: { fullBleed: true } },
  { file: 'favicon-32.png', size: 32, opts: {} },
];
for (const { file, size, opts } of outputs) {
  const rgba = drawIcon(size, opts);
  writeFileSync(join(OUT, file), encodePng(size, rgba));
  console.log('wrote', file, size + 'x' + size);
}
