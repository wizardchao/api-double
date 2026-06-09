// scripts/gen-icons.js
// 用 Node 原生 zlib 生成三个尺寸的 PNG 图标（紫色渐变 + 闪电）。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = (table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8)) >>> 0;
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function makePng(size) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;     // bit depth
  ihdr[9] = 6;     // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // 构造像素：紫蓝渐变 + 中央闪电
  const raw = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const t = x / size;
      const r = Math.round(79 + (122 - 79) * t);    // 4f -> 7a
      const g = Math.round(108 + (92 - 108) * t);   // 6c -> 5c
      const b = Math.round(255 + (255 - 255) * t);  // ff
      // 简单闪电形状（在中央偏右）
      const cx = size * 0.5, cy = size * 0.5;
      const dx = (x - cx) / size, dy = (y - cy) / size;
      const bolt = Math.abs(dx + dy * 0.4) < 0.06 && dy > -0.3 && dy < 0.4
        || Math.abs(dx - dy * 0.4) < 0.06 && dy > -0.4 && dy < 0.3;
      if (bolt) {
        raw[i] = 255; raw[i+1] = 255; raw[i+2] = 255; raw[i+3] = 255;
      } else {
        // 圆角遮罩
        const rad = 0.45;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > rad) {
          raw[i] = 0; raw[i+1] = 0; raw[i+2] = 0; raw[i+3] = 0;
        } else {
          raw[i] = r; raw[i+1] = g; raw[i+2] = b; raw[i+3] = 255;
        }
      }
    }
  }
  // 加上 scanline filter 0
  const filtered = Buffer.alloc(raw.length + size);
  for (let y = 0; y < size; y++) {
    filtered[y * (size * 4 + 1)] = 0;
    raw.copy(filtered, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(filtered);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const s of [16, 48, 128]) {
  const buf = makePng(s);
  const fp = path.join(outDir, `icon${s}.png`);
  fs.writeFileSync(fp, buf);
  console.log('wrote', fp, buf.length, 'bytes');
}
