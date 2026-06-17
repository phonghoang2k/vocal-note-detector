import { deflateSync } from "zlib";
import { writeFileSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function crc32(buf) {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput));
  return Buffer.concat([len, typeBytes, data, crc]);
}

function createPNG(size, [r, g, b]) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB

  // Raw scanlines: filter byte (0) + RGB per pixel
  const raw = Buffer.alloc(size * (3 * size + 1));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // None filter
    for (let x = 0; x < size; x++) {
      // Dark bg with music note-like gradient feel
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      const t = edge / (size * 0.12);
      const blend = Math.min(1, t);
      raw[o++] = Math.round(r * blend + 10 * (1 - blend));
      raw[o++] = Math.round(g * blend + 10 * (1 - blend));
      raw[o++] = Math.round(b * blend + 20 * (1 - blend));
    }
  }

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = join(__dirname, "../public/icons");
mkdirSync(dir, { recursive: true });

for (const size of [16, 48, 128]) {
  writeFileSync(join(dir, `icon${size}.png`), createPNG(size, [74, 222, 128]));
  console.log(`Generated icon${size}.png`);
}
