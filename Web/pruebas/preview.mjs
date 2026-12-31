// Local browser smoke test. Requires Microsoft Edge on Windows.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = fileURLToPath(new URL("..", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "luno-eta-edge-"));
const delay = n => new Promise(r => setTimeout(r, n));
const poll = async f => {
  for (let i = 0; i < 100; i++) { try { const v = await f(); if (v) return v; } catch {} await delay(200); }
  throw new Error("Timed out waiting for preview");
};
const preview = spawn(process.execPath, [join(here, "preview.mjs")], {
  env: { ...process.env, PORT: "17020", LUNETA_PREVIEW_TEST: "1" }, stdio: ["pipe", "pipe", "inherit"], windowsHide: true,
});
let edge, socket;
try {
  await poll(async () => (await fetch("http://127.0.0.1:17020/__config.js")).ok);
  for (const name of ["sonido.wasm", "cuadro.wasm"]) {
    const r = await fetch("http://127.0.0.1:17020/" + name);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "application/wasm");
    assert.ok(WebAssembly.validate(await r.arrayBuffer()));
  }
  const page = await (await fetch("http://127.0.0.1:17020/")).text();
  assert.match(page, /connect-src 'self'/);
  edge = spawn(process.env.EDGE || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required",
      "--remote-debugging-port=0", "--user-data-dir=" + dir, "about:blank"], { stdio: "ignore", windowsHide: true });
  const port = await poll(async () => (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  socket = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r, no) => { socket.onopen = r; socket.onerror = no; });
  let seq = 0; const waiting = new Map();
  socket.onmessage = e => { const d = JSON.parse(e.data); if (waiting.has(d.id)) { const [ok, no] = waiting.get(d.id); waiting.delete(d.id); d.error ? no(d.error) : ok(d.result); } };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = ++seq; waiting.set(id, [ok, no]); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const click = async label => {
    const expr = "Array.from(document.querySelectorAll('button')).find(e=>e.getAttribute('aria-label')===" + JSON.stringify(label) + "||e.textContent.trim()===" + JSON.stringify(label) + ")";
    try { await poll(() => evaluate("!!(" + expr + ")")); }
    catch { throw new Error("Missing button " + label + ": " + (await evaluate("document.body.innerText")).slice(0, 1500)); }
    await evaluate("(" + expr + ").click()");
  };
  const fill = async (selector, value) => {
    await poll(() => evaluate("!!document.querySelector(" + JSON.stringify(selector) + ")"));
    await evaluate("(()=>{const e=document.querySelector(" + JSON.stringify(selector) + ");" +
      "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e," + JSON.stringify(value) + ");" +
      "e.dispatchEvent(new Event('input',{bubbles:true}));})()");
  };
  await send("Page.navigate", { url: "http://127.0.0.1:17020/" });
  await poll(() => evaluate("document.readyState === 'complete'"));
  const audio = await evaluate(`(async () => {
    if (!window.Sonido) await new Promise((ok, no) => {
      const s = document.createElement("script"); s.src = "sonido.js"; s.onload = ok; s.onerror = no; document.head.append(s);
    });
    const w = await window.Sonido({ locateFile: f => new URL(f, location.href).href });
    const decoders = [0, 1, 2, 3, 4].map(k => { const p = w._abre(k); if (p) w._cierra(p); return !!p; });
    return { decoders, flac: MediaSource.isTypeSupported('audio/mp4; codecs="flac"') };
  })()`);
  assert.ok(audio.decoders.every(Boolean)); assert.ok(audio.flac);
  const workerDecoders = await evaluate(`new Promise((resolve,reject) => {
    const w=new Worker("/__test/decoder-worker.js",{type:"module"});
    w.onmessage=({data})=>{w.terminate();resolve(data.decoders);}; w.onerror=()=>{w.terminate();reject(Error("Decoder worker failed"));};
  })`);
  assert.deepEqual(workerDecoders, [true,true,true,true,true]);
  const worker = await evaluate(`(async () => {
    const url = new URL("/__mock/prueba.mkv", location.href).href;
    const r = await fetch(url, { headers: { Range: "bytes=0-393215" } });
    const head = new Uint8Array(await r.arrayBuffer());
    const w = new Worker("remux-worker.js", { type: "module" });
    let seq = 0; const pending = new Map();
    w.onmessage = ({data}) => { const p = pending.get(data.id); pending.delete(data.id); data.error ? p.reject(Error(data.error)) : p.resolve(data.result); };
    w.onerror = () => { for (const p of pending.values()) p.reject(Error("Worker failed")); };
    const call = (op, data) => new Promise((resolve,reject) => { const id=++seq; pending.set(id,{resolve,reject}); w.postMessage({id,op,...data}); });
    try {
      const film = await call("open", {url, head, supported: ['flac','ac-3','ec-3','opus', ...Array.from({length:64},(_,i)=>"mp4a.40."+(i+1))].map(c=>'audio/mp4; codecs="'+c+'"').filter(m=>MediaSource.isTypeSupported(m))});
      const lane = film.sounds.length ? await call("lane", {number:film.sounds[0].number,index:0}) : null;
      const piece = await call("piece", {index:0,number:lane?.track.number});
      return { video:piece.video.byteLength, audio:piece.audio?.byteLength || 0, wasm:!!lane?.wasm };
    } finally { w.terminate(); }
  })()`);
  assert.ok(worker.video > 0, "worker remux returns a video fragment");
  await fill("input[type=email]", "test@stremio.local"); await fill("input[type=password]", "test-password");
  await click("Entrar con Stremio");
  await poll(() => evaluate("!!document.querySelector('[aria-label=\"Tu perfil y ajustes\"]')"));
  await evaluate("document.querySelector('[aria-label=\"Tu perfil y ajustes\"]').click()");
  await click("Ajustes");
  try { await poll(() => evaluate("document.body.innerText.includes('Cuenta Stremio')")); }
  catch { throw new Error("Login failed: " + (await evaluate("document.body.innerText")).slice(-1800)); }
  assert.equal(await evaluate("document.body.innerText.includes('test@stremio.local')"), true);
  await click("Sincronizar ahora");
  await click("English");
  await poll(() => evaluate("document.body.innerText.includes(\'Default Subtitles\')"));
  const pref = async (label) => { const expr = "Array.from(document.querySelectorAll(\'.pref-line\')).find(e=>e.textContent.includes(\'Default Subtitles\'))"; await evaluate("Array.from((" + expr + ").querySelectorAll(\'button\')).find(b=>b.textContent.trim()===" + JSON.stringify(label) + ").click()"); };
  await pref("Off"); await pref("English");
  assert.ok(await evaluate("Array.from(document.querySelectorAll(\'.pref-line button[aria-pressed=true]\')).some(b=>b.textContent.trim()===\'English\')"));
  await click("Español");
  await poll(() => evaluate("document.body.innerText.includes(\'Subtítulos predeterminados\')"));
  await evaluate("document.querySelector('[role=dialog] button[aria-label=\"Cerrar\"]').click()");
  const poster = "document.querySelector('button.poster[aria-label*=\"Película de prueba\"]')";
  await poll(() => evaluate("!!(" + poster + ") || Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Más información')"));
  await evaluate("if (" + poster + ") (" + poster + ").click(); else Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Más información').click()");
  await click("Marcar como visto"); await click("Marcar como no visto");
  await poll(() => evaluate("!!document.querySelector(\'.stream-row\')"));
  assert.ok(await evaluate("Array.from(document.querySelectorAll(\'.stream-row\')).some(r=>r.textContent.includes(\'4.1 GB\') && r.textContent.includes(\'ES-LAT\') && r.textContent.includes(\'EN\'))"));
  await evaluate("Array.from(document.querySelectorAll(\'.stream-row\')).find(r=>r.textContent.includes(\'1080p\') && r.textContent.includes(\'4.1 GB\')).click()");
  try { await poll(() => evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('Ver en 1080p'))")); }
  catch { throw new Error("Playback setup: " + (await evaluate("document.body.innerText")).slice(-1800)); }
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Ver en 1080p')).click()");
  try { await poll(() => evaluate("Array.from(document.querySelectorAll('video')).some(v=>v.currentTime>0)")); }
  catch { throw new Error("Playback: " + await evaluate("JSON.stringify({text:document.body.innerText.slice(-1200),videos:Array.from(document.querySelectorAll('video')).map(v=>({src:v.currentSrc,error:v.error?.message,ready:v.readyState}))})")); }
  await click("Stats");
  await poll(() => evaluate("!!document.querySelector('.playback-hud')"));
  await poll(() => evaluate("!!document.querySelector('.scrub .buffered')"));
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'D',shiftKey:true,bubbles:true}))");
  assert.equal(await evaluate("!!document.querySelector('.playback-hud')"), false);
  console.log("Direct Stremio login, profile, watched toggle and playback passed.");
} finally {
  socket?.close(); edge?.kill(); preview.stdin.end();
  await Promise.race([new Promise(r => preview.once("exit", r)), delay(3000)]);
  if (preview.exitCode === null) preview.kill();
  await delay(1000);
  if (dirname(resolve(dir)) === resolve(tmpdir()) && basename(dir).startsWith("luno-eta-edge-"))
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}
