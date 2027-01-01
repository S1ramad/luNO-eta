import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { allFixtures } from "./aspect-harness.mjs";

const out = fileURLToPath(new URL("../salida/aspect-preview/", import.meta.url));
const glyphs = {
  A:"0e11111f111111", B:"1e11111e11111e", C:"0f10101010100f", D:"1e11111111111e",
  E:"1f10101e10101f", F:"1f10101e101010", G:"0f10101311110f", H:"1111111f111111",
  I:"1f04040404041f", J:"0702020212120c", K:"11121418141211", L:"1010101010101f",
  M:"111b1515111111", N:"11191513111111", O:"0e11111111110e", P:"1e11111e101010",
  Q:"0e11111115120d", R:"1e11111e141211", S:"0f10100e01011e", T:"1f040404040404",
  U:"1111111111110e", V:"11111111110a04", W:"11111115151b11", X:"11110a040a1111",
  Y:"11110a04040404", Z:"1f01020408101f",
  0:"0e11131519110e", 1:"040c040404040e", 2:"0e11010204081f", 3:"1e01010601011e",
  4:"02060a121f0202", 5:"1f10101e01011e", 6:"0e10101e11110e", 7:"1f010204080808",
  8:"0e11110e11110e", 9:"0e11110f01010e", ":":"00040400040400",
  ".":"00000000000c0c", "-":"0000001f000000", " ":"00000000000000"
};
const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function chunk(tag, data) {
  const body = Buffer.concat([Buffer.from(tag), data]);
  let crc = 0xffffffff;
  for (const b of body) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  const head = Buffer.alloc(4), end = Buffer.alloc(4);
  head.writeUInt32BE(data.length); end.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, end]);
}
function png(w, h, rgb) {
  const header = Buffer.alloc(13); header.writeUInt32BE(w); header.writeUInt32BE(h, 4);
  header[8] = 8; header[9] = 2;
  const scan = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(scan, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(scan, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
function readPng(path) {
  const file = readFileSync(path), parts = []; let w, h;
  for (let p = 8; p < file.length;) {
    const size = file.readUInt32BE(p), tag = file.toString("ascii", p + 4, p + 8), data = file.subarray(p + 8, p + 8 + size);
    if (tag === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); assert.equal(data[9], 2); }
    if (tag === "IDAT") parts.push(data);
    p += size + 12;
  }
  const scan = inflateSync(Buffer.concat(parts)), rgb = Buffer.alloc(w * h * 3);
  assert.equal(scan.length, (w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const at = y * (w * 3 + 1); assert.equal(scan[at], 0);
    scan.copy(rgb, y * w * 3, at + 1, at + 1 + w * 3);
  }
  return { w, h, rgb };
}
function draw(w, h, rect, dar, name) {
  const rgb = Buffer.alloc(w * h * 3), [x, y, bw, bh] = rect;
  const put = (px, py, c) => {
    assert.ok(px >= x && px < x + bw && py >= y && py < y + bh, "overlay outside video");
    const i = (py * w + px) * 3; rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2];
  };
  const vw = dar * 1000;
  for (let py = 0; py < bh; py++) for (let px = 0; px < bw; px++) {
    const u = px * vw / bw, v = py * 1000 / bh;
    const distance = Math.hypot(u - vw / 2, v - 500);
    const grid = u % 100 < 2 || v % 100 < 2;
    const color = Math.abs(distance - 380) < 8 ? [255, 0, 210] : grid ? [85, 125, 155] : [24, 48, 70];
    put(x + px, y + py, color);
  }
  const scale = Math.max(1, Math.floor(w / 640)), margin = Math.round(bh * 0.05);
  function fill(l, t, rw, rh, color) {
    for (let yy = t; yy < t + rh; yy++) for (let xx = l; xx < l + rw; xx++) put(xx, yy, color);
  }
  function label(str, l, t) {
    for (const char of str.toUpperCase()) {
      const rows = glyphs[char] || glyphs[" "];
      for (let r = 0; r < 7; r++) {
        const bits = parseInt(rows.slice(r * 2, r * 2 + 2), 16);
        for (let c = 0; c < 5; c++) if (bits & (1 << (4 - c))) fill(l + c * scale, t + r * scale, scale, scale, [235, 245, 255]);
      }
      l += 6 * scale;
    }
  }
  const hud = `HUD ${dar.toFixed(2)}:1 ${bw}X${bh}`;
  fill(x + margin, y + margin, (hud.length * 6 + 2) * scale, 10 * scale, [12, 18, 28]);
  label(hud, x + margin + scale, y + margin + scale);
  const sub = "SUBTITLE SAFE ZONE", sw = (sub.length * 6 + 2) * scale;
  fill(x + Math.floor((bw - sw) / 2), y + bh - margin - 10 * scale, sw, 10 * scale, [12, 18, 28]);
  label(sub, x + Math.floor((bw - sw) / 2) + scale, y + bh - margin - 9 * scale);
  return rgb;
}
function verify(path, rect, dar) {
  const { w, h, rgb } = readPng(path), [x, y, bw, bh] = rect;
  let minX = w, minY = h, maxX = -1, maxY = -1, blackOutside = 0;
  let imageMinX = w, imageMinY = h, imageMaxX = -1, imageMaxY = -1;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const i = (py * w + px) * 3, r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    if (px < x || px >= x + bw || py < y || py >= y + bh) {
      assert.equal(r | g | b, 0, "nonblack pixel in bar"); blackOutside++;
    }
    if (r | g | b) {
      imageMinX = Math.min(imageMinX, px); imageMaxX = Math.max(imageMaxX, px);
      imageMinY = Math.min(imageMinY, py); imageMaxY = Math.max(imageMaxY, py);
    }
    if (r === 255 && g === 0 && b === 210) {
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
  }
  const circleW = maxX - minX + 1, circleH = maxY - minY + 1;
  const error = Math.abs(circleW / circleH - 1);
  assert.ok(error < 0.005, `circle error ${error} at DAR ${dar}`);
  assert.ok(minX >= x && maxX < x + bw && minY >= y && maxY < y + bh);
  assert.equal(blackOutside, w * h - bw * bh);
  assert.deepEqual([imageMinX, imageMinY, imageMaxX, imageMaxY], [x, y, x + bw - 1, y + bh - 1]);
  return { canvas: `${w}x${h}`, rect, bars: [x, y, w - x - bw, h - y - bh],
    circle: [circleW, circleH], circleErrorPercent: +(error * 100).toFixed(3), blackOutside,
    measuredBounds: [imageMinX, imageMinY, imageMaxX, imageMaxY] };
}
export async function renderAll() {
  mkdirSync(out, { recursive: true });
  const report = [];
  for (const { row, result, boxes } of await allFixtures()) {
    assert.ok(result, row[0]);
    for (const [i, [w, h]] of [[1920, 1080], [1280, 720]].entries()) {
      const rect = boxes[i], name = row[0].replace(".", "-") + "-" + w + ".png";
      assert.deepEqual(rect, row[i + 4]);
      const path = join(out, name);
      writeFileSync(path, png(w, h, draw(w, h, rect, result.dar, name)));
      report.push({ file: name, ...verify(path, rect, result.dar) });
    }
  }
  writeFileSync(join(out, "verification.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`Verified ${report.length} PNGs in ${out}`);
  return report;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL("file:" + process.argv[1].replaceAll("\\", "/")))) {
  await renderAll();
}
