// Arma la app de Samsung: node armar.mjs → salida/app (la carpeta) y salida/Luneta.wgt (el paquete, sin firmar: lo firma el instalador para cada tele).
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const out = "salida/app"; rmSync("salida", { recursive: true, force: true }); mkdirSync(out, { recursive: true }); cpSync("app", out, { recursive: true });
await build({ entryPoints: ["src/luneta.jsx"], bundle: true, minify: true, target: ["chrome85"], format: "iife", outfile: out + "/luneta.js", jsx: "automatic", jsxImportSource: "preact", legalComments: "none", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning" });
// En el diseño todo se mide en "u": media milésima de la pantalla de 1920
writeFileSync(out + "/luneta.css", readFileSync("src/luneta.css", "utf8").replace(/(-?\d*\.?\d+)u\b/g, (_, n) => +(n * 2).toFixed(2) + "px"));
// El que saca las imágenes de la vista previa corre aparte, en un solo archivo
writeFileSync(out + "/cuadros.js", readFileSync("herramientas/cuadro.js", "utf8") + "\n" + readFileSync("src/cuadros.js", "utf8"));
execFileSync("zip", ["-qrX", "../Luneta.wgt", "."], { cwd: out }); console.log("listo", readFileSync("salida/Luneta.wgt").length);
