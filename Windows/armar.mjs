// Arma las pantallas de Luneta para Windows: node armar.mjs → salida/app. El programa que las abre se arma con programa/armar.sh
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), tv = resolve(here, "../Samsung"), { build } = createRequire(tv + "/package.json")("esbuild"), out = here + "/salida/app";
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true }); cpSync(here + "/app", out, { recursive: true });
// Lo compartido con Samsung le pide a tele.js lo propio de cada aparato; aquí lo contesta puente.js
const bridge = { name: "puente", setup(b) { b.onResolve({ filter: /^\.\/tele\.js$/ }, () => ({ path: here + "/ui/puente.js" })); } };
await build({ entryPoints: [here + "/ui/luneta.jsx"], bundle: true, minify: true, target: ["chrome111"], format: "iife", outfile: out + "/luneta.js", jsx: "automatic", jsxImportSource: "preact", nodePaths: [tv + "/node_modules"], plugins: [bridge], legalComments: "none", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning" });
await build({ entryPoints: [here + "/ui/luneta.css"], bundle: true, minify: true, external: ["*.ttf"], outfile: out + "/luneta.css", logLevel: "warning" });
cpSync(here + "/ui/index.html", out + "/index.html");
// El que saca las imágenes de la vista previa corre aparte, en un solo archivo
writeFileSync(out + "/cuadros.js", readFileSync(tv + "/herramientas/cuadro.js", "utf8") + "\n" + readFileSync(tv + "/src/cuadros.js", "utf8"));
console.log("listo", readFileSync(out + "/luneta.js").length);
