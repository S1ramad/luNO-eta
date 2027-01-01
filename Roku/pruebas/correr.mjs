// Corre Luneta en un Roku simulado: node pruebas/correr.mjs guion.mjs. El guion recibe { tecla, foto, espera, log }.
import { createRequire } from "node:module"; import { writeFileSync, readFileSync } from "node:fs"; import http from "node:http"; import path from "node:path";
const require = createRequire(import.meta.url), brs = require("brs-node"), root = path.resolve(import.meta.dirname, "../salida/app"), log = []; let frame = null, frames = 0, registro = null;
const base = path.join(path.dirname(require.resolve("brs-node")), "../assets");
export async function correr(guion, { registry = new Map(), app = root } = {}) {
  log.length = 0; frames = 0; frame = null; registro = null;
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const shared = new SharedArrayBuffer(8192);
  // Un video de mentira: contesta lo que contestaría el Roku al darle play, pausa o saltar
  const cine = { dura: 0, pos: 0, anda: false, ordenes: [], lista: null, pistas: { audio: [], text: [] }, falla: false };
  const evento = (n, i = 0) => { Atomics.store(a, D.VDX, i); Atomics.store(a, D.VDO, n); }, E = { Paused: 3, Resumed: 4, Finished: 5, Failed: 6, StartStream: 8 };
  const video = async d => { cine.ordenes.push(d); const [, o, x] = d.split(","); if (o === "play") { await espera(400); if (cine.falla) return evento(E.Failed, -3); Atomics.store(a, D.VDR, cine.dura); cine.pos = Math.round((cine.lista?.[0]?.playStart ?? 0)); evento(E.StartStream); cine.anda = true; await espera(300); const t = JSON.stringify(cine.pistas); for (let i = 0; i <= t.length; i++) a[brs.DataBufferIndex + i] = i < t.length ? t.charCodeAt(i) : 0; Atomics.store(a, D.BUF, 1); } else if (o === "pause") { cine.anda = false; evento(E.Paused); } else if (o === "resume") { cine.anda = true; evento(E.Resumed); } else if (o === "seek") { cine.pos = cine.seekMalo ? 0 : Math.round(+x / 1000); Atomics.store(a, D.VPS, cine.pos); } else if (o === "stop") cine.anda = false; };
  const late = setInterval(() => { if (cine.anda) { Atomics.store(a, D.VPS, Math.min(++cine.pos, cine.dura)); if (cine.pos >= cine.dura) { cine.anda = false; evento(E.Finished); } } }, 1000); late.unref();
  brs.subscribeHost("p", (e, d) => { if (process.env.TODO && typeof d !== "string" && e !== "frame") console.log("ev", e, JSON.stringify(d)?.slice(0, 300)); { const l = d?.videoPlaylist ?? (/video/i.test(e) && Array.isArray(d) ? d : null); if (l) cine.lista = l; } if (e === "message" && typeof d === "string" && d.startsWith("video,")) video(d); if (e === "frame") { frame = d; frames++; } else if (e === "registry") registro = d; else if (e === "message" && typeof d === "string") { if (!/^(syncEvents|video|component)/.test(d)) { log.push(d.trimEnd()); if (process.env.VER) console.log("  >", d.trimEnd().slice(0, 300)); } } else if (["error", "warning", "stderr"].includes(e)) { log.push(e + " " + String(d).trimEnd()); if (process.env.VER) console.log("  !", String(d).slice(0, 400)); } });
  const dev = { ...brs.DefaultDeviceInfo, assets: new Uint8Array(readFileSync(path.join(base, "common.zip"))).buffer, startTime: Date.now(), displayMode: "1080p", registry, locale: "es_MX", timeZone: "America/Mexico_City" };
  // Las teclas viajan por memoria compartida, cinco lugares de tres números
  const a = new Int32Array(shared); a.fill(-1); const D = brs.DataType, K = { back: 0, up: 2, down: 3, left: 4, right: 5, ok: 6, replay: 7, rev: 8, fwd: 9, info: 10, play: 13 };
  const manda = async (c, mod) => { for (let i = 0; i < 100; i++) { for (let j = 0; j < 5; j++) if (Atomics.load(a, D.KEY + j * 3) < 0) { Atomics.store(a, D.RID + j * 3, 10); Atomics.store(a, D.MOD + j * 3, mod); Atomics.store(a, D.KEY + j * 3, c + mod); return; } await espera(20); } };
  const tecla = async (n, veces = 1, ms = 350) => { for (let i = 0; i < veces; i++) { await manda(K[n], 0); await espera(60); await manda(K[n], 100); await espera(ms); } };
  const pay = await brs.createPayloadFromFiles([], dev, undefined, app); pay.extensions = [brs.SupportedExtension.SceneGraph]; pay.device.extensions = new Map([[brs.SupportedExtension.SceneGraph, "brs-sg.node.js"]]);
  brs.executeApp(pay, { sharedBuffer: shared }).then(r => { log.push("FIN " + r.exitReason); }, e => log.push("MURIÓ " + e));
  await guion({ cine, tecla, manda, K, a, D, log, espera, shared, brs, registro: () => registro, cuadros: () => frames, foto: async n => { const { createCanvas } = require("canvas"); if (!frame) return console.log("sin cuadro"); const c = createCanvas(frame.width, frame.height); c.getContext("2d").putImageData(frame, 0, 0); writeFileSync(n, c.toBuffer("image/png")); } });
  await Promise.race([brs.terminateApp(), espera(3000)]); return log;
}
