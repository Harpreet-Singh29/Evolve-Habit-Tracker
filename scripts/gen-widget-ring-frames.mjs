/**
 * Generates the widget's semicircle progress frames as PNG drawables.
 *
 * Why PNGs: some OEM launchers (HyperOS/POCO) fail to inflate vector
 * drawables inside RemoteViews ("Can't load widget"), while bitmaps are
 * universally supported. Light/dark variants live in drawable-nodpi /
 * drawable-night-nodpi under the SAME resource names, so the launcher
 * resolves the variant matching the current system appearance at
 * inflation time — the arc flips theme instantly, like the text does.
 *
 * Outputs:
 *   android/app/src/main/res/drawable-nodpi/widget_semicircle_000.png … _100.png  (light)
 *   android/app/src/main/res/drawable-night-nodpi/widget_semicircle_000.png … _100.png  (dark)
 *     One frame per percent: track semicircle plus a progress arc sweeping
 *     1.8° per percent from the left point clockwise over the top.
 *   android/app/src/main/java/com/harpreetsingh29/habittracker/widget/WidgetRingFrames.kt
 *     The ordered R.drawable array the provider picks from.
 *
 * Run: node scripts/gen-widget-ring-frames.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const drawableDir = join(root, 'android/app/src/main/res/drawable');
const lightDir = join(root, 'android/app/src/main/res/drawable-nodpi');
const darkDir = join(root, 'android/app/src/main/res/drawable-night-nodpi');
const kotlinDir = join(
  root,
  'android/app/src/main/java/com/harpreetsingh29/habittracker/widget',
);
mkdirSync(lightDir, { recursive: true });
mkdirSync(darkDir, { recursive: true });
mkdirSync(kotlinDir, { recursive: true });

// Remove the previous vector-based frames (and the old vector preview).
for (const f of readdirSync(drawableDir)) {
  if (f.startsWith('widget_semicircle_') && f.endsWith('.xml')) {
    rmSync(join(drawableDir, f));
  }
}
rmSync(join(drawableDir, 'widget_ring_preview.xml'), { force: true });

// ---- minimal PNG encoder (same pattern as gen-icons.mjs) -------------------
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
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- geometry ---------------------------------------------------------------
// Canvas 320x320. Centerline radius R, stroke 11% of size (matches the old
// bitmap/vector look). Arc = upper semicircle in screen coords: angles
// 180deg (west) -> 270deg (north) -> 360deg (east). Samples outside the
// angular sector can still be on the band via the round end caps, whose
// nearest endpoint determines their progress angle (0 at west, 180 at east).
const S = 320;
const SS = 4; // supersampling per axis (16 samples/pixel)
const CX = S / 2;
const CY = S / 2;
const STROKE = S * 0.11;
const R = S / 2 - STROKE / 2;
const HALF = STROKE / 2;

const sampleAngle = new Float32Array(S * S * SS * SS).fill(-1);
{
  let idx = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          const dx = px - CX;
          const dy = py - CY;
          const r = Math.hypot(dx, dy);
          let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (ang < 0) ang += 360;
          let dist;
          let prog;
          if (ang >= 180) {
            dist = Math.abs(r - R);
            prog = ang - 180;
          } else {
            const dWest = Math.hypot(px - (CX - R), py - CY);
            const dEast = Math.hypot(px - (CX + R), py - CY);
            if (dWest <= dEast) {
              dist = dWest;
              prog = 0;
            } else {
              dist = dEast;
              prog = 180;
            }
          }
          sampleAngle[idx++] = dist <= HALF ? prog : -1;
        }
      }
    }
  }
}

const LIGHT = { progress: [20, 19, 16, 255], track: [20, 19, 16, 38] };
const DARK = { progress: [244, 243, 239, 255], track: [244, 243, 239, 89] };

function renderFrame(percent, palette) {
  const sweep = 1.8 * percent;
  const rgba = Buffer.alloc(S * S * 4);
  const [pr, pg, pb, pa] = palette.progress;
  const [tr, tg, tb, ta] = palette.track;
  const paN = pa / 255;
  const taN = ta / 255;
  let p = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let sr = 0,
        sg = 0,
        sb = 0,
        sa = 0;
      for (let s = 0; s < SS * SS; s++) {
        const ang = sampleAngle[p++];
        if (ang < 0) continue;
        const isProgress = percent > 0 && ang <= sweep;
        const [cr, cg, cb, ca] = isProgress ? [pr, pg, pb, paN] : [tr, tg, tb, taN];
        sr += cr * ca;
        sg += cg * ca;
        sb += cb * ca;
        sa += ca;
      }
      const n = SS * SS;
      const o = (y * S + x) * 4;
      if (sa <= 0) continue;
      const avgA = sa / n;
      rgba[o] = Math.round(sr / sa);
      rgba[o + 1] = Math.round(sg / sa);
      rgba[o + 2] = Math.round(sb / sa);
      rgba[o + 3] = Math.round(avgA * 255);
    }
  }
  return png(S, S, rgba);
}

const names = [];
for (let percent = 0; percent <= 100; percent++) {
  const name = `widget_semicircle_${String(percent).padStart(3, '0')}`;
  names.push(name);
  writeFileSync(join(lightDir, `${name}.png`), renderFrame(percent, LIGHT));
  writeFileSync(join(darkDir, `${name}.png`), renderFrame(percent, DARK));
}

const lines = [];
for (let i = 0; i < names.length; i += 8) {
  lines.push(`        ${names.slice(i, i + 8).map((n) => `R.drawable.${n}`).join(', ')},`);
}
const kotlin = `package com.harpreetsingh29.habittracker.widget

import com.harpreetsingh29.habittracker.R

/**
 * GENERATED by scripts/gen-widget-ring-frames.mjs — do not edit by hand.
 *
 * One PNG frame per percent of semicircle progress (light + night variants
 * under the same resource names). The provider selects a frame with
 * [setImageViewResource][android.widget.RemoteViews.setImageViewResource];
 * the launcher resolves the variant matching the current system appearance.
 */
object WidgetRingFrames {
    val byPercent: IntArray = intArrayOf(
${lines.join('\n')}
    )

    fun resourceFor(progress: Float): Int =
        byPercent[WidgetDataNormalizer.frameIndex(progress).coerceIn(0, 100)]
}
`;
writeFileSync(join(kotlinDir, 'WidgetRingFrames.kt'), kotlin);
console.log(`generated ${names.length} PNG semicircle frames (light+dark) + WidgetRingFrames.kt`);
