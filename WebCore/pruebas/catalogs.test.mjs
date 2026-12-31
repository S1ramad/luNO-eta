import test from "node:test";
import assert from "node:assert/strict";
import { addonURLs, catalogProvider, CINEMETA, manifestURL, catalogLanguage } from "../src/catalogs.js";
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
