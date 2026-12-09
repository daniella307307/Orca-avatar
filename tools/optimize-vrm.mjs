#!/usr/bin/env node
/**
 * Shrinks a VRM (GLB) for the web by downscaling its embedded textures.
 * Keeps every extension intact (generic glTF optimizers drop VRMC_* / VRM).
 *
 *   node tools/optimize-vrm.mjs <in.vrm> <out.vrm> [--max 1024] [--thumb 256]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(args[i + 1]);
};
const [input, output] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!input || !output) {
  console.error('usage: optimize-vrm.mjs <in.vrm> <out.vrm> [--max 1024] [--thumb 256]');
  process.exit(1);
}
const MAX = flag('max', 1024);
const THUMB = flag('thumb', 256);

const glb = readFileSync(input);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB file');
const jsonLength = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
const binStart = 20 + jsonLength + 8;
const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLength));

const view = (i) => {
  const v = json.bufferViews[i];
  return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
};

const thumbnailImage = json.textures?.[json.extensions?.VRM?.meta?.texture]?.source
  ?? json.extensions?.VRMC_vrm?.meta?.thumbnailImage;

const replaced = new Map();
for (const [index, image] of (json.images ?? []).entries()) {
  if (image.bufferView === undefined) continue;
  const limit = index === thumbnailImage ? THUMB : MAX;
  const source = sharp(view(image.bufferView));
  const { width = 0, height = 0 } = await source.metadata();
  if (Math.max(width, height) <= limit) continue;
  const data = await source
    .resize({ width: Math.min(width, limit), height: Math.min(height, limit), fit: 'inside' })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
  replaced.set(image.bufferView, data);
  console.log(`${image.name ?? index}: ${width}x${height} -> max ${limit} (${(data.length / 1024).toFixed(0)} KB)`);
}

// Repack every bufferView into a fresh, 4-byte-aligned binary chunk.
const chunks = [];
let offset = 0;
json.bufferViews = json.bufferViews.map((v, i) => {
  const data = replaced.get(i) ?? view(i);
  const pad = (4 - (offset % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  offset += pad;
  const next = { ...v, byteOffset: offset, byteLength: data.length };
  chunks.push(data);
  offset += data.length;
  return next;
});
const newBin = Buffer.concat([...chunks, Buffer.alloc((4 - (offset % 4)) % 4)]);
json.buffers = [{ byteLength: newBin.length }];

let jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc((4 - (jsonBuffer.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + newBin.length, 8);
const chunkHeader = (length, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(length, 0);
  b.writeUInt32LE(type, 4);
  return b;
};
const out = Buffer.concat([header, chunkHeader(jsonBuffer.length, 0x4e4f534a), jsonBuffer, chunkHeader(newBin.length, 0x004e4942), newBin]);
writeFileSync(output, out);
console.log(`${(glb.length / 1e6).toFixed(1)} MB -> ${(out.length / 1e6).toFixed(1)} MB`);
