import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, parseVersion, selectRelease, selectInstaller, checkUpdate } from "../src/updates.js";

test("semantic versions and prereleases follow SemVer precedence", () => {
  assert.equal(compareVersions("0.1.0-alpha", "0.1.0"), -1);
  assert.equal(compareVersions("0.1.0", "0.2.0"), -1);
  assert.equal(compareVersions("v1.0.0-alpha.9", "1.0.0-alpha.10"), -1);
  assert.equal(compareVersions("1.0.0-1", "1.0.0-alpha"), -1);
  assert.equal(compareVersions("1.0.0+abc", "1.0.0+def"), 0);
  assert.equal(parseVersion("1.0.0-alpha.01"), null);
});

test("release selection excludes drafts and selects Windows installers", async () => {
  const releases = [{ tag_name: "v0.1.0" }, { tag_name: "v0.2.0-alpha", prerelease: true },
    { tag_name: "v9.0.0", draft: true }, { tag_name: "not-a-version" }];
  assert.equal(selectRelease(releases, "0.1.0-alpha").tag_name, "v0.2.0-alpha");
  assert.equal(selectRelease(releases, "0.0.1").tag_name, "v0.1.0");
  assert.equal(selectInstaller([{ name: "checksums.sha256" }, { name: "luNO-eta-Windows.exe" }]).name, "luNO-eta-Windows.exe");
  let url;
  const r = await checkUpdate("0.1.0-alpha", async u => { url = u; return { ok: true, json: async () => releases }; });
  assert.match(url, /releases\?per_page=30$/); assert.equal(r.tag_name, "v0.2.0-alpha");
});
