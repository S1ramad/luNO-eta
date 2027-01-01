import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

test("archive auditors reject known hardware failure patterns", () => {
  const dir = mkdtempSync(join(tmpdir(), "luneta-audit-"));
  const archive = fileURLToPath(new URL("../salida/luNO-eta-roku.zip", import.meta.url));
  const audit = fileURLToPath(new URL("./inspeccionar.py", import.meta.url));
  const original = unzipSync(readFileSync(archive));
  const cases = [
    ["scene", "source/catalogs.brs", s => s.replace(/for each meta_ in/i, "for each m in"), /special m/],
    ["scene", "source/main.brs", s => s + "\nsub Main()\nend sub\n", /duplicate Main/i],
    ["scene", "components/Entrar.xml", s => s.replace('type="assocarray"', 'type="roArray"'), /invalid field type/],
    ["scene", "components/Entrar.xml", s => s.replace('onChange="empieza"', 'onChange="missing"'), /missing onChange/],
    ["scene", "components/Escena.brs", s => s.replace(/sub init\(\)/i, 'sub init()\n x = CreateObject("roUrlTransfer")'), /unsafe object/],
    ["zip", "manifest", s => s.replace("pkg:/imagenes/icono_fhd.png", "pkg:/imagenes/ICONO_FHD.png"), /missing exact path/]
  ];
  try {
    for (const [mode, name, change, expected] of cases) {
      const files = { ...original };
      const before = strFromU8(files[name]), after = change(before);
      assert.notEqual(after, before, name);
      files[name] = strToU8(after);
      const path = join(dir, "mutated.zip");
      writeFileSync(path, zipSync(files));
      const result = spawnSync("python", ["-B", audit, mode, path], { encoding: "utf8" });
      assert.notEqual(result.status, 0, name);
      assert.match(result.stderr, expected, name);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
