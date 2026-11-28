import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';

// All arithmetic and search limits are fixed; output never depends on time.
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let v = i;
  for (let j = 0; j < 8; j++) v = (v >>> 1) ^ ((v & 1) ? 0xedb88320 : 0);
  crcTable[i] = v;
}
function chunk(name, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(name, 4, 4, 'ascii');
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < out.length - 4; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ out[i]) & 255];
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4);
  return out;
}
function paeth(a, b, c) {
  const x = Math.abs(b - c), y = Math.abs(a - c), z = Math.abs(a + b - 2 * c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}
function readImage(file) {
  const png = readFileSync(file);
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0) throw new Error('Expected 8-bit RGBA input');
  const parts = [];
  for (let p = 8; p < png.length;) {
    const n = png.readUInt32BE(p);
    if (png.toString('ascii', p + 4, p + 8) === 'IDAT') parts.push(png.subarray(p + 8, p + 8 + n));
    p += n + 12;
  }
  const stride = width * 4;
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: height * (stride + 1) });
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1), dest = y * stride, f = raw[start];
    if (f > 4) throw new Error('Invalid filter');
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? pixels[dest + x - 4] : 0;
      const b = y ? pixels[dest + x - stride] : 0;
      const c = y && x >= 4 ? pixels[dest + x - stride - 4] : 0;
      const prediction = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >>> 1 : paeth(a, b, c);
      pixels[dest + x] = raw[start + 1 + x] + prediction;
    }
  }
  return { width, height, pixels };
}

function reduce(pixels) {
  let opaque = true, grey = true, palettePossible = true;
  const colours = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    opaque &&= pixels[i + 3] === 255;
    grey &&= pixels[i] === pixels[i + 1] && pixels[i] === pixels[i + 2];
    if (palettePossible) {
      const key = pixels.readUInt32BE(i);
      if (!colours.has(key)) {
        colours.set(key, colours.size);
        if (colours.size > 256) palettePossible = false;
      }
    }
  }
  // A grey sample already uses one byte and needs no palette overhead.
  const palette = palettePossible && !(grey && opaque);
  const type = palette ? 3 : grey ? (opaque ? 0 : 4) : opaque ? 2 : 6;
  const bpp = [1, 0, 3, 1, 2, 0, 4][type];
  const samples = Buffer.alloc(pixels.length / 4 * bpp);
  let p = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (palette) samples[p++] = colours.get(pixels.readUInt32BE(i));
    else {
      samples[p++] = pixels[i];
      if (!grey) { samples[p++] = pixels[i + 1]; samples[p++] = pixels[i + 2]; }
      if (!opaque) samples[p++] = pixels[i + 3];
    }
  }
  const extra = [];
  if (palette) {
    const rgb = Buffer.alloc(colours.size * 3), alpha = Buffer.alloc(colours.size, 255);
    let last = 0;
    for (const [key, index] of colours) {
      rgb[index * 3] = key >>> 24; rgb[index * 3 + 1] = key >>> 16; rgb[index * 3 + 2] = key >>> 8;
      alpha[index] = key & 255;
      if (alpha[index] !== 255) last = index + 1;
    }
    extra.push(chunk('PLTE', rgb));
    if (last) extra.push(chunk('tRNS', alpha.subarray(0, last)));
  }
  return { samples, type, bpp, extra };
}

function filtered(samples, width, height, bpp, adaptive) {
  const stride = width * bpp;
  const out = Buffer.alloc((stride + 1) * height);
  const rows = Array.from({ length: 5 }, () => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const base = y * stride;
    const costs = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x++) {
      const v = samples[base + x];
      const a = x >= bpp ? samples[base + x - bpp] : 0;
      const b = y ? samples[base + x - stride] : 0;
      const c = y && x >= bpp ? samples[base + x - stride - bpp] : 0;
      rows[0][x] = v;
      if (adaptive) {
        rows[1][x] = v - a;
        rows[2][x] = v - b;
        rows[3][x] = v - ((a + b) >>> 1);
        rows[4][x] = v - paeth(a, b, c);
        for (let t = 0; t < 5; t++) {
          const r = rows[t][x];
          costs[t] += r < 128 ? r : 256 - r;
        }
      }
    }
    let best = 0;
    if (adaptive) for (let t = 1; t < 5; t++) if (costs[t] < costs[best]) best = t;
    const dest = y * (stride + 1);
    out[dest] = best;
    out.set(rows[best], dest + 1);
  }
  return out;
}

function encode(image) {
  const { width, height, pixels } = image;
  const { samples, type, bpp, extra } = reduce(pixels);
  let compressed = deflateSync(filtered(samples, width, height, bpp, true), { level: 9 });
  // Palette indices are categorical: unfiltered runs can beat numeric prediction.
  if (type === 3) {
    const alternative = deflateSync(filtered(samples, width, height, bpp, false), { level: 9 });
    if (alternative.length < compressed.length) compressed = alternative;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = type;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), ...extra, chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(input).sort()) {
  const png = encode(readImage(join(input, id, 'image.png')));
  mkdirSync(join(output, id), { recursive: true });
  writeFileSync(join(output, id, 'image.png'), png);
}
