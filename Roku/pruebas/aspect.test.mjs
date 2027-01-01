import test from "node:test";
import assert from "node:assert/strict";
import { allFixtures, fixtureServer, rangeProbe } from "./aspect-harness.mjs";
import { runBrightScript } from "./runtime.mjs";

test("compiled container parsers, HTTP ranges and both design canvases", { timeout: 120000 }, async () => {
  for (const { row, result, requests, boxes } of await allFixtures()) {
    const [name, w, h, dar, fhd, hd] = row;
    assert.ok(result, name + " must parse");
    assert.equal(result.w, w, name); assert.equal(result.h, h, name);
    assert.ok(Math.abs(result.dar - dar) < 0.00001, name + " DAR");
    assert.deepEqual(boxes, [fhd, hd], name + " geometry");
    assert.equal(requests.length, name === "tail.mp4" ? 2 : 1, name + " requests");
    for (const [x, y, bw, bh] of boxes) {
      assert.ok([bw, bh].every(n => n > 0 && n % 2 === 0), name);
      assert.ok(x >= 0 && y >= 0, name);
    }
  }
});

test("invalid, non-range, HTTP errors, timeout and HLS fall back", async () => {
  const server = await fixtureServer();
  try {
    for (const name of ["corrupt", "no-range", "404", "500", "timeout"]) {
      const probe = await rangeProbe(server.base + name, "mkv", 150);
      assert.equal(probe.result, null, name);
    }
    const hls = await rangeProbe(server.base + "stream.m3u8", "hls");
    assert.deepEqual(hls, { result: null, requests: [] });
    const response = await fetch(server.base + "wide.mkv", { headers: { Range: "bytes=99999999-" } });
    assert.equal(response.status, 416);
  } finally { server.close(); }
  const lines = runBrightScript(`sub main()
    print "TEST:"; formatJson(arFit(1920, 1080, 0))
    print "TEST:"; arRangeLength("bytes 1-10/99", 0, 10, 11)
    print "TEST:"; arRangeLength("bytes 0-10/*", 0, 10, 11)
    print "TEST:"; arRangeLength("bytes 0-10/99", 0, 10, 10)
    print "TEST:"; arNumberText(12345678901#)
  end sub`, ["aspect"], { staging: true });
  assert.deepEqual(JSON.parse(lines[0]), [0, 0, 1920, 1080]);
  assert.deepEqual(lines.slice(1, 4).map(Number), [0, 0, 0]);
  assert.equal(lines[4], "12345678901");
});

test("manual modes cycle and reset to Auto", () => {
  const lines = runBrightScript(`sub main()
    for each idx in [0, 4, 3, 1, 5, 0, 2]
      dar = arOverride(idx)
      if dar = 0 then dar = 2.4
      print "TEST:"; formatJson(arFit(1920, 1080, dar))
    end for
    print "TEST:"; arOverride(99)
  end sub`, ["aspect"], { staging: true }).map(JSON.parse);
  assert.deepEqual(lines, [
    [0, 140, 1920, 800], [0, 138, 1920, 804], [0, 60, 1920, 960],
    [0, 0, 1920, 1080], [240, 0, 1440, 1080], [0, 140, 1920, 800],
    [0, 21, 1920, 1038], 0
  ]);
});

test("compiled probe orchestration uses the front, then the tail only when needed", async () => {
  const server = await fixtureServer();
  try {
    const front = async name => Buffer.from(await (await fetch(server.base + name,
      { headers: { Range: "bytes=0-131071" } })).arrayBuffer());
    const scope = await front("scope4k.mkv"), tailFront = await front("tail.mp4");
    const response = await fetch(server.base + "tail.mp4", { headers: { Range: "bytes=34640-165711" } });
    const tail = Buffer.from(await response.arrayBuffer());
    const stub = `function arFetch(url as string, first as double, last as double) as dynamic
      print "TEST:FETCH "; url; " "; arNumberText(first)
      if url = "http://bad" then return invalid
      data = CreateObject("roByteArray")
      if url = "http://scope" then
        data.fromHexString("${scope.toString("hex")}")
        return { bytes: data, total: ${scope.length}# }
      end if
      if first = 0 then
        data.fromHexString("${tailFront.toString("hex")}")
      else
        data.fromHexString("${tail.toString("hex")}")
      end if
      return { bytes: data, total: 165712# }
    end function`;
    const lines = runBrightScript(`sub main()
      for each item in [["scope", "mkv"], ["tail", "mp4"], ["bad", "mkv"], ["skip", "hls"]]
        result = arProbe("http://" + item[0], item[1])
        if result = invalid then
          print "TEST:NULL"
        else
          print "TEST:"; formatJson(result)
        end if
      end for
    end sub`, ["aspect", "sondeo_aspecto"], { staging: true, transforms: {
      sondeo_aspecto: source => source.replace(/^function arFetch\([\s\S]*?^end function/im, stub)
    } });
    assert.deepEqual(lines.filter(x => x.startsWith("FETCH")), [
      "FETCH http://scope 0", "FETCH http://tail 0", "FETCH http://tail 34640", "FETCH http://bad 0"
    ]);
    const values = lines.filter(x => !x.startsWith("FETCH"));
    assert.equal(JSON.parse(values[0]).w, 3840);
    assert.equal(JSON.parse(values[1]).h, 804);
    assert.deepEqual(values.slice(2), ["NULL", "NULL"]);
  } finally { server.close(); }
});
