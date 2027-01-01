import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cases } from "./aspect-cases.mjs";
import { runBrightScript } from "./runtime.mjs";

const serverFile = fileURLToPath(new URL("../../Pruebas/servidor.py", import.meta.url));
export async function fixtureServer() {
  const child = spawn("python", ["-B", serverFile, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Fixture server startup timeout")), 10000);
    child.stdout.on("data", data => {
      output += data;
      const match = output.match(/READY (\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error("Fixture server exited " + code)); });
  }).catch(error => { child.kill(); throw error; });
  return { base: "http://127.0.0.1:" + port + "/aspect/", close: () => child.kill() };
}

export async function rangeProbe(url, format, timeout = 4000) {
  if (format === "hls") return { result: null, requests: [] };
  const requests = [];
  async function fetchRange(first, last) {
    requests.push([first, last]);
    try {
      const response = await fetch(url, { headers: { Range: `bytes=${first}-${last}` }, signal: AbortSignal.timeout(timeout) });
      if (response.status !== 206) { await response.body?.cancel(); return null; }
      const header = response.headers.get("content-range") || "";
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header);
      if (!match || +match[1] !== first || +match[2] !== Math.min(last, +match[3] - 1)) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== +match[2] - first + 1 || bytes.length > 131072) return null;
      const valid = runBrightScript(`sub main()
        print "TEST:"; arRangeLength("${header}", ${first}.0, ${last}.0, ${bytes.length}.0)
      end sub`, ["aspect"], { staging: true });
      if (+valid[0] !== +match[3]) throw new Error("Compiled range validation failed");
      return { bytes, total: +match[3] };
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "TypeError" || error.name === "AbortError") return null;
      throw error;
    }
  }
  const front = await fetchRange(0, 131071);
  if (!front) return { result: null, requests };
  function parse(bytes, tail) {
    // Container metadata precedes the encoded frame in front-loaded files.
    const hex = bytes.toString("hex");
    const code = `sub main()
      data = CreateObject("roByteArray")
      data.fromHexString("${hex}")
      result = arParse(data, ${tail ? "true" : "false"})
      if result = invalid then
        print "TEST:null"
      else
        print "TEST:"; formatJson(result)
      end if
    end sub`;
    return JSON.parse(runBrightScript(code, ["aspect"], { staging: true })[0]);
  }
  let result = parse(front.bytes, false);
  if (!result && format === "mp4" && front.total > 131072) {
    const tail = await fetchRange(front.total - 131072, front.total - 1);
    if (tail) result = parse(tail.bytes, true);
  }
  return { result, requests };
}

export function compiledBoxes(dar) {
  const lines = runBrightScript(`sub main()
    print "TEST:"; formatJson(arFit(1920, 1080, ${dar}))
    print "TEST:"; formatJson(arFit(1280, 720, ${dar}))
  end sub`, ["aspect"], { staging: true });
  return lines.map(JSON.parse);
}

export async function allFixtures() {
  const server = await fixtureServer();
  try {
    const results = [];
    for (const row of cases) {
      const [name] = row;
      const probe = await rangeProbe(server.base + name, name.split(".").pop());
      results.push({ row, ...probe, boxes: probe.result ? compiledBoxes(probe.result.dar) : [] });
    }
    return results;
  } finally { server.close(); }
}
