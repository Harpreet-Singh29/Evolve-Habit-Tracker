/**
 * Generates Evolve's Android notification assets without external libraries:
 *
 *   android/app/src/main/res/drawable-<density>/ic_stat_evolve.png
 *     Status-bar small icon: white "E" silhouette on transparency (Android
 *     tints status-bar icons from the alpha channel, so ink must be white
 *     and shape-only). Referenced by capacitor.config.ts (`smallIcon`) —
 *     previously missing, which made every notification show the generic
 *     Android info icon.
 *
 *   android/app/src/main/res/raw/beep.wav
 *     Short synthesized notification chime played by the `evolve-reminders`
 *     channel created in src/lib/notifications.ts.
 *
 * Run: npm run icons:notification
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const resDir = join(root, 'android', 'app', 'src', 'main', 'res');

// ---- minimal PNG encoder (same approach as scripts/gen-icons.mjs) ----------
function crc32(buf) {
  let c,
    crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = c ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // no filter
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- white "E" silhouette (mirrors the E block in gen-icons.mjs) -----------
function isE(x, y, s) {
  const u = x / s;
  const v = y / s;
  const stemL = 0.29,
    stemR = 0.43,
    top = 0.26,
    bottom = 0.74;
  const barThickness = 0.075;
  const bars = [
    [top, top + barThickness],
    [0.465, 0.535],
    [bottom - barThickness, bottom],
  ];
  const stem = u >= stemL && u <= stemR && v >= top && v <= bottom;
  const bar =
    u >= stemL &&
    u <= 0.71 &&
    bars.some(([a, b]) => v >= a && v <= b) &&
    v >= top &&
    v <= bottom;
  return stem || bar;
}

function drawStatIcon(size) {
  const buf = Buffer.alloc(size * size * 4); // transparent black by default
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isE(x, y, size)) continue;
      const i = (y * size + x) * 4;
      buf[i] = 255;
      buf[i + 1] = 255;
      buf[i + 2] = 255;
      buf[i + 3] = 255;
    }
  }
  return png(size, size, buf);
}

const densities = [
  ['drawable-mdpi', 24],
  ['drawable-hdpi', 36],
  ['drawable-xhdpi', 48],
  ['drawable-xxhdpi', 72],
  ['drawable-xxxhdpi', 96],
];
for (const [dir, size] of densities) {
  const outDir = join(resDir, dir);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'ic_stat_evolve.png'), drawStatIcon(size));
  console.log('wrote', `${dir}/ic_stat_evolve.png`, `${size}x${size}`);
}

// ---- beep.wav: 0.4 s 880 Hz sine with a short fade in/out, 16-bit PCM ------
function beepWav() {
  const sampleRate = 44100;
  const duration = 0.4;
  const freq = 880;
  const frames = Math.floor(sampleRate * duration);
  const dataSize = frames * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  const body = Buffer.alloc(dataSize);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const envelope = Math.min(1, t / 0.02, (duration - t) / 0.08);
    const sample = Math.sin(2 * Math.PI * freq * t) * 0.5 * Math.max(0, envelope);
    body.writeInt16LE(Math.round(sample * 32767), i * 2);
  }
  return Buffer.concat([header, body]);
}

const rawDir = join(resDir, 'raw');
mkdirSync(rawDir, { recursive: true });
writeFileSync(join(rawDir, 'beep.wav'), beepWav());
console.log('wrote raw/beep.wav');
