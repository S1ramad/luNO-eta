import test from "node:test";
import assert from "node:assert/strict";
import { addonURLs, catalogProvider, CINEMETA, manifestURL, catalogLanguage, catalogPlatform, catalogShelfKind } from "../src/catalogs.js";
import { Title, Version, zip, lun } from "../src/nucleo.js";

test("addon imports preserve configured URLs, reject unsafe schemes and deduplicate", () => {
  const url = "https://example.org/private-token/manifest.json";
  assert.deepEqual(addonURLs([{ transportUrl: url }, { transportUrl: url }, { transportUrl: "file:///tmp/x" }]), [url]);
  assert.equal(manifestURL("stremio://example.org"), "https://example.org/manifest.json");
  assert.equal(manifestURL("https://user:pass@example.org/manifest.json"), null);
});

test("catalogs, platform matches, metadata and streams use their providers", async () => {
  class Fake {
    constructor(base) { this.base = base; }
    async get(path) {
      if (path.startsWith("/stream/")) return { streams: [{ url: "https://example.org/video", name: "Test" }] };
      if (path === "/manifest.json") return this.base.includes("torrentio") ?
        { name: "Torrentio", resources: ["stream"], idPrefixes: ["tt"] } :
        { name: "Cinemeta", resources: ["catalog", "meta"], idPrefixes: ["tt"], catalogs: [
          { type: "movie", id: "top", name: "Popular" },
          { type: "series", id: "netflix", name: "Netflix" }
        ] };
      return { metas: [{ id: "tt1", type: "movie", name: "Example" }] };
    }
    async titles() { return [Title.of({ id: "tt1", type: "movie", name: "Example" })]; }
    async details() { return Title.of({ id: "tt1", type: "movie", name: "Example" }); }
    async versions() { return [{ url: "https://example.org/video", name: "Test" }]; }
  }
  const hub = catalogProvider(Fake, Title, Version, zip, lun);
  hub.configure(["https://torrentio.example/private/manifest.json", CINEMETA]);
  const m = await hub.manifest();
  assert.equal(m.hasStreams, true);
  assert.equal(m.shelves.find(s => s.name === "Netflix").available, true);
  assert.equal(m.shelves.find(s => s.name === "ViX").available, false);
  assert.ok(!JSON.stringify(m).includes("private"));
  assert.equal((await hub.details("movie", "tt1")).name, "Example");
  assert.equal((await hub.versions("movie", "tt1")).length, 1);
  assert.equal((await hub.titles(lun("movie", "top")))[0].id, "tt1");
});

test("catalog language is sent only when the provider advertises it", () => {
  assert.equal(catalogLanguage([], "en"), "");
  assert.equal(catalogLanguage([{ name:"language", options:["es","en"] }], "en"), "/language=en");
  assert.equal(catalogLanguage([{ name:"lang", options:["fr"] }], "es"), "");
  assert.equal(catalogLanguage([{ name:"lang" }], "es"), "/lang=es");
});

test("mixed and streaming-catalog manifests fetch distinct platform shelves using their declared types", async () => {
  const rows = [
    ["Netflix", "Netflix · Popular", "mix.nf.popular", "Todo"],
    ["Disney+", "Disney+ · Top", "mix.dis.top", "todo"],
    ["HBO Max", "Max · Nuevo", "hbm", "movie"],
    ["Prime Video", "Amazon Prime · Popular", "amp", "series"],
    ["Paramount+", "Paramount+ · Popular - Todo", "mix.par.pop", "Todo"],
    ["ViX", "ViX · Nuevo - Todo", "mix.vix.new", "todo"],
    ["Crunchyroll", "Crunchyroll · Top", "mix.cr.top", "Todo"],
    ["Apple TV+", "Apple TV · Popular", "atp", "series"]
  ];
  const calls = [];
  class Fake {
    constructor(base) { this.base = base; }
    async get(path) {
      if (path === "/manifest.json") return this.base.includes("mix.example") ?
        { name: "TMDB Mix", resources: ["catalog"], catalogs: rows.map(([,name,id,type], i) =>
          ({ name,id,type,extra: i === 4 ? [{ name:"genre", isRequired:true, options:["Todo","Drama"] }] : [] })) } :
        { name:"Cinemeta", resources:["catalog"], catalogs:[{type:"movie",id:"top",name:"Home"}] };
      calls.push(path);
      const id = decodeURIComponent(path.split("/")[3].split(/[./]/).slice(0, 3).join("."));
      const row = rows.find(([, , key]) => path.includes(key));
      return { metas: [{ id: "tt" + rows.indexOf(row), type: row?.[3] === "series" ? "series" : "movie", name: row?.[0] || id }] };
    }
  }
  const hub = catalogProvider(Fake, Title, Version, zip, lun);
  hub.configure(["https://mix.example/manifest.json"]);
  const manifest = await hub.manifest();
  for (const [name, , id, type] of rows) {
    const shelf = manifest.shelves.find(s => s.name === name);
    assert.ok(shelf.available, name); assert.equal(shelf.lists.length, 1, name);
    const titles = await hub.titles(shelf.lists[0][1]);
    assert.equal(titles[0].name, name);
    assert.ok(calls.some(p => p.startsWith("/catalog/" + type + "/" + id)), name);
  }
  assert.ok(calls.some(p => p.includes("mix.par.pop/genre=Todo")));
  assert.equal(catalogShelfKind({name:"ViX · Nuevo"}), "new");
  assert.equal(catalogPlatform({name:"Unrelated",id:"nfx"}), "netflix");
  assert.equal(catalogPlatform({name:"Unrelated",id:"dnp"}), "disney");
  assert.equal(catalogPlatform({name:"Unrelated",id:"pmp"}), "paramount");
  assert.equal(catalogPlatform({name:"Unrelated",id:"atp"}), "apple");
  assert.equal(manifest.catalogDiagnostics.addons[0].name, "TMDB Mix");
});

test("missing platform never uses a generic home catalog or the addon name as a match", async () => {
  class Fake {
    constructor(base) { this.base = base; }
    async get() { return { name:"Netflix", resources:["catalog"], catalogs:[{ id:"top", type:"movie", name:"Popular" }] }; }
  }
  const hub = catalogProvider(Fake, Title, Version, zip, lun);
  const shelf = (await hub.manifest()).shelves.find(s => s.name === "Netflix");
  assert.equal(shelf.available, false); assert.deepEqual(shelf.lists, []);
});
