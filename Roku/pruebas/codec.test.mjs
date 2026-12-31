import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync, constants } from "node:zlib";
import { randomBytes } from "node:crypto";
import jsQR from "jsqr";
import { runBrightScript } from "./runtime.mjs";
test("native QR modules decode to the exact Stremio link", () => {
  const url = "https://link.stremio.com/?code=ABCDEF";
  const [rows] = runBrightScript(`sub Main()
    print "TEST:"; formatJson(qr("${url}"))
  end sub`, ["qr"]);
  const scale = 5, size = (41 + 8) * scale, rgba = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const [x, y, n] of JSON.parse(rows)) for (let j = 0; j < scale; j++) for (let i = 0; i < n * scale; i++) {
    const at = (((y + 4) * scale + j) * size + (x + 4) * scale + i) * 4;
    rgba[at] = rgba[at + 1] = rgba[at + 2] = 0;
  }
  assert.equal(jsQR(rgba, size, size)?.data, url);
});
test("native zlib reads stored, fixed and dynamic blocks and emits valid zlib", () => {
  const inputs = [Buffer.alloc(0), Buffer.alloc(1024), Buffer.from("abc".repeat(400)),
    ...Array.from({ length: 12 }, () => randomBytes(96))];
  const cases = inputs.flatMap(b => [0, 6, 9].map(level => ({
    raw: b.toString("hex"), packed: deflateSync(b, { level, strategy: level === 9 ? constants.Z_FIXED : constants.Z_DEFAULT_STRATEGY }).toString("base64")
  })));
  const code = ["sub Main()"];
  for (const { raw, packed } of cases) code.push(
    `a = CreateObject("roByteArray") : a.fromBase64String("${packed}") : b = zbBytes(zbInflate(a))`,
    `if lcase(b.toHexString()) <> "${raw}" then throw "Inflate mismatch"`,
    'print "TEST:"; zbDeflate(b).toBase64String()');
  code.push("end sub");
  const outputs = runBrightScript(code.join("\n"), ["watched_bitfield"]);
  assert.equal(outputs.length, cases.length);
  outputs.forEach((s, i) => assert.equal(inflateSync(Buffer.from(s, "base64")).toString("hex"), cases[i].raw));
});
test("220 native watched round trips preserve unrelated bits and shifted anchors", () => {
  const lines = ["sub Main()", 'ids = ["a:1", "a:2", "a:3", "a:4", "a:5", "a:6", "a:7", "a:8", "a:9"]'];
  for (let i = 0; i < 220; i++) {
    const n = i % 9;
    lines.push('f = watchedParse("", ids)', `watchedSet(f, ids[${n}], true)`,
      'g = watchedParse(watchedSerialize(f), ids)',
      `if not watchedGet(g, ids[${n}]) then throw "Lost bit"`,
      `watchedSet(g, ids[${(n + 1) % 9}], true)`,
      `if not watchedGet(g, ids[${n}]) then throw "Changed bit"`);
  }
  lines.push('print "TEST:ok"', "end sub");
  assert.deepEqual(runBrightScript(lines.join("\n"), ["watched_bitfield"]), ["ok"]);
});
