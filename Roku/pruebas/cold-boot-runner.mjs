import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { correr } from "./correr.mjs";

const scenario = process.argv[2];
const root = fileURLToPath(new URL("../", import.meta.url));
const prefix = "34c6fceca75e456f25e7e99531e2425c6c1de443.luneta.";
const response = value => '"' + JSON.stringify({ result: value }).replaceAll('"', '""') + '"';
const dir = mkdtempSync(join(tmpdir(), "luneta-cold-"));
let report;
try {
  const archive = unzipSync(readFileSync(join(root, "salida/luNO-eta-roku.zip")));
  for (const [name, bytes] of Object.entries(archive)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  // Replace only the network transport in the temporary simulator copy.
  const transport = `function red(url as string, o = {} as object) as object
    if ("${scenario}" = "qr" or "${scenario}" = "linked") and instr(1, url, "/create?") > 0 then
      return { codigo: 200, texto: "{""result"":{""link"":""https://link.stremio.com/?code=TEST"",""code"":""TEST""}}" }
    end if
    if "${scenario}" = "linked" then
      if instr(1, url, "/read?") > 0 then return { codigo: 200, texto: "{""result"":{""authKey"":""test-key""}}" }
      if instr(1, url, "/getUser") > 0 then return { codigo: 200, texto: "{""result"":{""_id"":""test-user"",""email"":""test@example.invalid""}}" }
      if instr(1, url, "/addonCollectionGet") > 0 then return { codigo: 200, texto: ${response({ addons: [{ transportUrl: "https://catalog.invalid/manifest.json" }] })} }
      if instr(1, url, "/datastoreMeta") > 0 then return { codigo: 200, texto: "{""result"":[]}" }
      if instr(1, url, "catalog.invalid/manifest.json") > 0 then return { codigo: 200, texto: ${response({ id: "test", name: "Test", resources: ["catalog", "meta", "stream"], types: ["movie"], catalogs: [{ id: "test", type: "movie", name: "Test" }] })} }
      if instr(1, url, "catalog.invalid/catalog/") > 0 then return { codigo: 200, texto: "{""metas"":[{""id"":""tt123"",""type"":""movie"",""name"":""Test Movie""}]}" }
      if instr(1, url, "catalog.invalid/meta/") > 0 then return { codigo: 200, texto: "{""meta"":{""id"":""tt123"",""type"":""movie"",""name"":""Test Movie""}}" }
      if instr(1, url, "catalog.invalid/stream/") > 0 then return { codigo: 200, texto: "{""streams"":[{""url"":""https://video.invalid/test.mp4"",""name"":""Test""}]}" }
    end if
    if "${scenario}" = "corrupt" then return { codigo: 500, texto: "{" }
    return { codigo: 0, texto: "" }
  end function`;
  const path = join(dir, "source/nucleo.brs");
  const original = readFileSync(path, "utf8");
  const replaced = original.replace(/^function red\(url as string, o = \{\} as object\) as object[\s\S]*?^end function/gim, () => transport);
  if (replaced === original) throw new Error("Cannot replace network transport");
  writeFileSync(path, replaced);
  const registry = scenario === "corrupt" ? new Map([
    [prefix + "sesion", "{"], [prefix + "perfil", "["], [prefix + "stUser", '"bad"'],
    [prefix + "stKey", ""], [prefix + "biblioteca", "{broken"]
  ]) : new Map();
  const log = await correr(async ({ espera, tecla }) => {
    await espera(scenario === "linked" ? 12000 : 4500);
    if (scenario === "corrupt") {
      await tecla("down", 3, 100);
      await tecla("up", 3, 100);
    }
    if (scenario === "linked") {
      await tecla("left"); await espera(700);
      await tecla("down", 4); await tecla("ok"); await espera(1500);
      await tecla("back"); await espera(700);
      await tecla("right"); await tecla("ok"); await espera(1500);
      await tecla("back"); await tecla("back");
    }
  }, { app: dir, registry });
  report = log;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("RESULT:" + JSON.stringify(report));
// The parent terminates this isolated native simulator after receiving RESULT.
setInterval(() => {}, 1000);
