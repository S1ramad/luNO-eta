import test from "node:test"; import assert from "node:assert/strict";
import crypto from "node:crypto";
import { Addon, Library, Manifest, Ticket, Title, Times, categories, clock } from "../src/nucleo.js";
import { Pick, Subs, matchTracks, mkvTracks } from "../src/pistas.js";

test("abre la caja que manda el teléfono, y no una alterada", () => {
  const t = new Ticket(), url = new URL(t.url.replace("luneta://tv", "http://x")), pub = Buffer.from(url.searchParams.get("k"), "base64url"); assert.equal(pub.length, 32);
  const me = crypto.generateKeyPairSync("x25519"), raw = me.publicKey.export({ type: "spki", format: "der" }).subarray(-32), other = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), pub]), format: "der", type: "spki" });
  const lock = Buffer.from(crypto.hkdfSync("sha256", crypto.diffieHellman({ privateKey: me.privateKey, publicKey: other }), Buffer.from(t.code), Buffer.from("luneta-link"), 32)), iv = crypto.randomBytes(12), c = crypto.createCipheriv("chacha20-poly1305", lock, iv, { authTagLength: 16 });
  const box = Buffer.concat([raw, iv, c.update("https://ejemplo.invalid/clave-ñ"), c.final(), c.getAuthTag()]); assert.equal(t.open(box.toString("base64")), "https://ejemplo.invalid/clave-ñ"); box[50] ^= 1; assert.equal(t.open(box.toString("base64")), null);
});
const T = (id, kind = "movie") => Title.of({ id, type: kind, name: id });
test("la biblioteca guarda, junta y confirma como en los otros aparatos", () => {
  let l = new Library().toggleLike(T("tt1")); assert.equal(l.isLiked("tt1"), true); assert.equal(l.pending.likes.length, 1);
  const c = l.pending; l = l.confirm(c); assert.equal(l.hasPending, false); l = l.save({ videoID: "tt2", title: T("tt2"), episode: null, position: 500, duration: 5000, updated: 1000, deleted: false });
  assert.equal(l.continueWatching.length, 1); l = l.merge({ likes: [], progress: [{ videoID: "tt2", title: T("tt2"), episode: null, position: 4900, duration: 5000, updated: 2000, deleted: false }], cursor: 5 }); assert.equal(l.continueWatching.length, 0); assert.equal(l.hasPending, false);
  l = l.merge({ likes: [], progress: [{ videoID: "tt2", title: T("tt2"), episode: null, position: 100, duration: 5000, updated: 1500, deleted: false }], cursor: null }); assert.equal(l.progress[0].position, 4900); assert.equal(l.cursor, 5);
  const again = Library.of(l.json()); assert.equal(again.json(), l.json()); assert.equal(l.forget("tt2").pending.progress[0].deleted, true); assert.ok(l.signals([]).length === 2);
});
test("lee fechas del servidor", () => { assert.equal(Times.read("2026-12-27T21:39:32.123456+00:00"), Date.UTC(2026, 11, 27, 21, 39, 32, 123)); assert.equal(Times.read("2026-12-27 21:39:32+00"), Date.UTC(2026, 11, 27, 21, 39, 32)); assert.equal(Times.read("nada"), null); assert.equal(clock(3661), "1:01:01"); });
test("links y plataformas", () => {
  assert.equal(Addon.of("stremio://a.com/x/manifest.json").base, "https://a.com/x"); assert.equal(Addon.of("nada"), null);
  const m = Manifest.of({ name: "x", resources: ["catalog", { name: "stream" }], catalogs: [{ id: "mix.nfx.recent", type: "Todo", name: "Netflix · Nuevo" }, { id: "n", type: "Todo", name: "Lo Más Nuevo · Estrenos" }] }); assert.deepEqual(m.shelves.map(s => [s.name, s.code]), [["Lo Más Nuevo", null], ["Netflix", "nfx"]]); assert.equal(m.hasStreams, true); assert.equal(categories(["terror"], 0)[0].name, "Terror para no dormir");
});
test("siempre gana el audio latino que sí suena", () => {
  const l = [{ id: 1, name: "", code: "eng" }, { id: 2, name: "Castellano", code: "spa" }, { id: 3, name: "Latino", code: "spa", mute: true }, { id: 4, name: "Español Latino", code: "spa" }];
  assert.equal(Pick.audio(l, "latino", null), 4); assert.equal(Pick.audio(l.slice(0, 2), "latino", null), 2); assert.equal(Pick.audio(l, "ingles", null), 1); assert.equal(Pick.audio(l.slice(0, 3), "latino", null), 2); assert.deepEqual(Pick.tidy(l).map(x => x.name), ["Inglés", "Español de España", "Español latino", "Español latino 2"]); assert.equal(Pick.audio([], "latino", null), null);
});
test("la versión que se abre sola", () => {
  const best = (p, ...n) => { const v = Pick.best(n.map(name => ({ name })), p); return v && v.name; };
  assert.equal(best("latino", "4K Inglés", "1080p Latino"), "1080p Latino"); assert.equal(best("latino", "1080p Latino", "4K Inglés", "4K Latino"), "4K Latino"); assert.equal(best("latino", "1080p Inglés", "4K Varios", "4K Inglés"), "4K Inglés"); assert.equal(best("ingles", "4K Latino", "1080p Inglés"), "1080p Inglés"); assert.equal(best("latino"), null);
});
test("subtítulos", () => { const c = Subs.parse("1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>Hola</i>\r\nmundo\r\n\r\n2\r\n00:00:02,500 --> 00:00:04,000\r\nwww.anuncio.com\r\n\r\n3\r\n00:01:00,000 --> 00:01:02,000\r\nAdiós\r\n"); assert.deepEqual(c.map(x => x.text), ["Hola\nmundo", "Adiós"]); assert.equal(Subs.line(2, c), "Hola\nmundo"); assert.equal(Subs.line(5, c), null); });
test("nombres de pistas del MKV", () => {
  const size = n => n < 127 ? Buffer.from([0x80 | n]) : Buffer.from([0x40 | (n >> 8), n & 255]);
  const element = (id, data) => Buffer.concat([Buffer.from(id, "hex"), size(data.length), data]);
  const string = (id, value) => element(id, Buffer.from(value));
  const track = (name, code, codec) => element("ae", Buffer.concat([
    element("83", Buffer.from([2])), string("536e", name), string("22b59c", code), string("86", codec)
  ]));
  const tracks = element("1654ae6b", Buffer.concat([
    track("English 5.1", "eng", "A_AAC"), track("Latino DTS", "spa", "A_DTS"),
    track("Castellano", "spa", "A_AAC"), track("Español Latino", "spa", "A_AAC")
  ]));
  const d = Buffer.concat([element("1a45dfa3", Buffer.alloc(0)), Buffer.from("18538067ff", "hex"), tracks]);
  const t = mkvTracks(d);
  assert.deepEqual(t.filter(x => x.type === "AUDIO").map(x => [x.name, x.code]),
    [["English 5.1","eng"],["Latino DTS","spa"],["Castellano","spa"],["Español Latino","spa"]]);
  assert.equal(mkvTracks(d.subarray(0, 30)), null); assert.equal(mkvTracks(new Uint8Array(10)), null);
  const tele = [1,3,4].map(id => ({ id, type:"AUDIO", code:"spa" }));
  assert.deepEqual(matchTracks(tele, t, "AUDIO").map(x => x.name), ["English 5.1","Castellano","Español Latino"]);
});
