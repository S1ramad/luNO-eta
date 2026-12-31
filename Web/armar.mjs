// Arma Luneta para el navegador: node armar.mjs → salida/
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), tv = resolve(here, "../WebCore"), { build } = createRequire(tv + "/package.json")("esbuild"), out = here + "/salida";
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true }); cpSync(here + "/app", out, { recursive: true });
// Fail the build if either standalone WASM decoder is missing or invalid.
for (const name of ["sonido.wasm", "cuadro.wasm"]) {
  const bytes = readFileSync(out + "/" + name);
  if (!WebAssembly.validate(bytes)) throw new Error("Invalid WASM asset: " + name);
}
// Las pantallas son las de Windows y WebCore; lo propio de cada aparato lo contestan puente.js y motor.js de aquí
const bridge = { name: "puente", setup(b) { b.onResolve({ filter: /^\.\/(platform|puente)\.js$/ }, () => ({ path: here + "/ui/puente.js" })); b.onResolve({ filter: /^\.\/motor\.js$/ }, () => ({ path: here + "/ui/motor.js" })); } };
writeFileSync(out + "/sonido-module.js", readFileSync(here + "/app/sonido.js", "utf8") + "\nexport default Sonido;\n");
await build({ entryPoints: [here + "/ui/remux-worker.js"], bundle: true, format: "esm", target: ["safari16.4", "chrome111"], outfile: out + "/remux-worker.js", legalComments: "none", logLevel: "warning" });
await build({ entryPoints: [here + "/ui/luneta.jsx"], bundle: true, minify: true, target: ["safari16.4", "chrome111"], format: "iife", outfile: out + "/luneta.js", jsx: "automatic", jsxImportSource: "preact", nodePaths: [tv + "/node_modules"], plugins: [bridge], legalComments: "none", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning" });
await build({ stdin: { contents: readFileSync(here + "/../Windows/ui/luneta.css", "utf8") + "\n" + readFileSync(here + "/ui/web.css", "utf8"), loader: "css", resolveDir: here }, bundle: true, minify: true, target: ["safari16.4"], external: ["*.ttf"], outfile: out + "/luneta.css", logLevel: "warning" });
// El lector de QR, para los navegadores que no traen uno (Safari). Solo se baja al abrir la cámara
await build({ stdin: { contents: 'import read from "jsqr"; window.LectorQR = read;', resolveDir: tv }, bundle: true, minify: true, target: ["safari16.4"], format: "iife", outfile: out + "/lector.js", nodePaths: [tv + "/node_modules"], legalComments: "none", banner: { js: "/* jsQR 1.4.0, Apache-2.0, github.com/cozmo/jsQR */" }, logLevel: "warning" });
cpSync(tv + "/node_modules/hls.js/dist/hls.light.min.js", out + "/hls.js"); // Apache-2.0, github.com/video-dev/hls.js
writeFileSync(out + "/cuadros.js", readFileSync(tv + "/herramientas/cuadro.js", "utf8") + "\n" + readFileSync(tv + "/src/cuadros.js", "utf8"));
// Con la huella en el nombre, al publicar una versión nueva nadie se queda con la vieja
const mark = f => createHash("sha256").update(readFileSync(out + "/" + f)).digest("hex").slice(0, 10);
cpSync(tv + "/config.js", out + "/config.js");
writeFileSync(out + "/index.html", readFileSync(here + "/ui/index.html", "utf8").replace("luneta.css", "luneta.css?" + mark("luneta.css")).replace("luneta.js", "luneta.js?" + mark("luneta.js")).replace('<script src="luneta.js', '<script src="config.js"></script><script src="luneta.js'));
console.log("listo", readFileSync(out + "/luneta.js").length);
