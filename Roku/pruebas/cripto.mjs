// Compara la llave y la caja de Roku con las de Node.
import crypto from "node:crypto"; import { execFileSync } from "node:child_process"; import { writeFileSync } from "node:fs"; import assert from "node:assert/strict";
const cli = process.env.BRS || "node_modules/brs-node/bin/brs.cli.js", run = main => { writeFileSync("/tmp/rk/p.brs", main); return execFileSync("node", [cli, "salida/app/source/curva.brs", "salida/app/source/cripto.brs", "/tmp/rk/p.brs"], { encoding: "utf8" }); };
const spki = p => crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), p]), format: "der", type: "spki" });
let ms = 0;
for (let i = 0; i < 4; i++) {
  const priv = crypto.randomBytes(32), k = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), priv]), format: "der", type: "pkcs8" }), pub = crypto.createPublicKey(k).export({ format: "der", type: "spki" }).subarray(-32);
  const o = crypto.generateKeyPairSync("x25519"), raw = o.publicKey.export({ format: "der", type: "spki" }).subarray(-32), code = crypto.randomBytes(33).toString("base64url").slice(0, 43), text = "https://ejemplo.invalid/" + "c".repeat(i * 70) + "ñ";
  const lock = Buffer.from(crypto.hkdfSync("sha256", crypto.diffieHellman({ privateKey: o.privateKey, publicKey: spki(pub) }), Buffer.from(code), Buffer.from("luneta-link"), 32)), iv = crypto.randomBytes(12), c = crypto.createCipheriv("chacha20-poly1305", lock, iv, { authTagLength: 16 }), box = Buffer.concat([raw, iv, c.update(text), c.final(), c.getAuthTag()]), bad = Buffer.from(box); bad[46] ^= 1;
  const out = run(`sub main()\n t = CreateObject("roTimespan") : base = CreateObject("roByteArray") : base.fromHexString("09" + String(62, "0")) : k = hexa("${priv.toString("hex")}")\n p = curva(k, base) : print p.toHexString() : print t.totalMilliseconds()\n b = { codigo: "${code}", llave: k }\n print abrirCaja(b, "${box.toString("base64")}") : print "[" + abrirCaja(b, "${bad.toString("base64")}") + "]" : print len(clave())\nend sub\n`).trim().split("\n").filter(l => l.trim() && !l.includes("------"));
  const l = out.slice(-5).map(s => s.trim()); assert.equal(l[0].toLowerCase(), pub.toString("hex")); ms = l[1]; assert.equal(l[2], text); assert.equal(l[3], "[]"); assert.equal(l[4], "43");
}
console.log("cripto bien;", ms, "ms por llave en el simulador");
