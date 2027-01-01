import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, unzipSync, strFromU8 } from "fflate";
const root = fileURLToPath(new URL("./", import.meta.url)), out = join(root, "salida"), stage = join(out, "app");
rmSync(stage, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const build = spawnSync(process.execPath, [join(root, "node_modules/brighterscript/dist/cli.js"), "--project", "bsconfig.json", "--diagnostic-level", "warn"],
  { cwd: root, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status || 1);
cpSync(join(root, "app"), stage, { recursive: true });
writeFileSync(join(stage, "manifest"), readFileSync(join(root, "manifest"), "utf8").replace(/\r\n?/g, "\n"));
// Verify geometry from the freshly compiled scripts before creating the archive.
const visual = spawnSync(process.execPath, [join(root, "pruebas/aspect-screenshots.mjs")], { cwd: root, stdio: "inherit" });
if (visual.status !== 0) process.exit(visual.status || 1);
const files = {};
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (!/\.d\.bs$|\.map$|\.bs$/i.test(entry.name)) files[relative(stage, p).replaceAll("\\", "/")] = new Uint8Array(readFileSync(p));
  }
}
walk(stage);
const zip = zipSync(files, { level: 9 }), archive = join(out, "luNO-eta-roku.zip");
writeFileSync(archive, zip);
const contents = unzipSync(zip), manifest = strFromU8(contents.manifest || new Uint8Array());
for (const line of ["title=luNO-eta", "major_version=0", "minor_version=1", "build_version=3"])
  if (!manifest.split(/\r?\n/).includes(line)) throw new Error("Invalid manifest: " + line);
for (const name of ["imagenes/icono_fhd.png", "imagenes/icono_hd.png", "imagenes/inicio.png", "source/main.brs", "components/Escena.xml"])
  if (!contents[name]?.length) throw new Error("Missing package file: " + name);
for (const name of Object.keys(contents)) if (/(^|\/)(node_modules|pruebas|herramientas|salida)(\/|$)|\.(bs|map|mjs)$/i.test(name))
  throw new Error("Unexpected package file: " + name);
if (zip.length > 20 * 1024 * 1024) throw new Error("Unexpected channel size");
console.log("Verified", archive, zip.length, "bytes,", Object.keys(contents).length, "files");
