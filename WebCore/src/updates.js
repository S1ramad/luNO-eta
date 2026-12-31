/** Semantic Versioning precedence, including prerelease identifiers. */
export function parseVersion(value) {
  const m = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value || "");
  if (!m) return null;
  const pre = m[4]?.split(".") || [];
  if (pre.some(x => /^\d+$/.test(x) && x.length > 1 && x[0] === "0")) return null;
  return { core: m.slice(1, 4).map(BigInt), pre };
}
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) throw new Error("Invalid semantic version");
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  for (let i = 0; i < 3; i++) { const c = cmp(x.core[i], y.core[i]); if (c) return c; }
  if (!x.pre.length || !y.pre.length) return cmp(!x.pre.length, !y.pre.length);
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const a = x.pre[i], b = y.pre[i], an = /^\d+$/.test(a), bn = /^\d+$/.test(b);
    const c = an && bn ? cmp(BigInt(a), BigInt(b)) : an !== bn ? (an ? -1 : 1) : cmp(a, b);
    if (c) return c;
  }
  return cmp(x.pre.length, y.pre.length);
}
export const RELEASES = "https://api.github.com/repos/S1ramad/luNO-eta/releases";
export function selectRelease(releases, current) {
  if (!Array.isArray(releases) || !parseVersion(current)) return null;
  const allowPre = parseVersion(current).pre.length > 0;
  return releases.filter(r => !r.draft && parseVersion(r.tag_name) &&
    (allowPre || !r.prerelease && !parseVersion(r.tag_name).pre.length) &&
    compareVersions(r.tag_name, current) > 0)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))[0] || null;
}
export function selectInstaller(assets = []) {
  return assets.find(a => /^lu(?:neta|no-eta).*\.exe$/i.test(a.name || "")) ||
    assets.find(a => /(?:setup|installer|windows).*\.exe$/i.test(a.name || "")) || null;
}
export async function checkUpdate(current, fetcher = globalThis.fetch) {
  const url = parseVersion(current)?.pre.length ? RELEASES + "?per_page=30" : RELEASES + "/latest";
  const response = await fetcher(url, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) return null;
  const data = await response.json();
  return selectRelease(Array.isArray(data) ? data : [data], current);
}
