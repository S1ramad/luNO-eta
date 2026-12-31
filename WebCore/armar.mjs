// Build the shared browser modules. Platform bridges are replaced by each host.
import { readdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url)), src = resolve(root, "src"), out = resolve(root, "salida");
const entries = readdirSync(src).filter(f => f.endsWith(".js") && f !== "cuadros.js").map(f => resolve(src, f));
rmSync(out, { recursive: true, force: true });
await build({ entryPoints: entries, outdir: out, bundle: true, platform: "browser",
  format: "esm", target: ["safari16.4", "chrome111"], logLevel: "warning" });
console.log("Built " + entries.length + " shared modules.");
