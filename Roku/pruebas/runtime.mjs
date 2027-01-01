import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { unzipSync } from "fflate";
import { hardwareProbe } from "./probe-hardware.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
export function runBrightScript(code, sources = [], options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "luneta-brs-"));
  try {
    const file = join(dir, "test.brs"); writeFileSync(file, code);
    const archive = options.staging ? null : unzipSync(readFileSync(resolve(root, "salida/luNO-eta-roku.zip")));
    const files = ["bslib", "nucleo", ...sources].map(x => {
      const entry = x.includes("/") ? x : "source/" + x + ".brs";
      const bytes = options.staging ? readFileSync(resolve(root, "salida/app", entry)) : archive[entry];
      if (!bytes) throw new Error("Missing compiled script " + entry);
      const path = join(dir, entry.replaceAll("/", "_"));
      writeFileSync(path, bytes);
      return path;
    });
    // The hardware probe shim returns an empty AA for missing Stat paths.
    if (options.hardwareProbe) {
      const index = sources.indexOf("sondeo_aspecto") + 2;
      if (index < 2) throw new Error("Missing probe source");
      writeFileSync(files[index], hardwareProbe(readFileSync(files[index], "utf8"), options.hardwareProbe === "unsafe"));
    }
    for (const [name, transform] of Object.entries(options.transforms || {})) {
      const index = ["bslib", "nucleo", ...sources].indexOf(name);
      if (index < 0) throw new Error("Unknown transform source " + name);
      writeFileSync(files[index], transform(readFileSync(files[index], "utf8")));
    }
    if (options.transport) {
      const original = readFileSync(files[1], "utf8");
      const replaced = original.replace(/^function red\(url as string, o = \{\} as object\) as object[\s\S]*?^end function/gim, () => options.transport);
      if (replaced === original) throw new Error("Cannot replace test transport");
      files[1] = join(dir, "nucleo.brs"); writeFileSync(files[1], replaced);
    }
    const r = spawnSync(process.execPath, [resolve(root, "node_modules/brs-node/bin/brs.cli.js"), ...files, file],
      { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0 || r.error) throw new Error(r.error?.message || r.stderr || r.stdout);
    return r.stdout.split(/\r?\n/).filter(x => x.startsWith("TEST:")).map(x => x.slice(5).trim());
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
