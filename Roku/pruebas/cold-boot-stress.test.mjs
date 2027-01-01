import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runBrightScript } from "./runtime.mjs";

test("cold data and QR bounds recover from malformed inputs", () => {
  assert.deepEqual(runBrightScript(`sub Main()
    for each value in ["", "{", "[", "null", "false", "123", """text"""]
      if aa(leer(value)) <> invalid then throw "Unexpected object"
    end for
    if qr(invalid).count() <> 0 or qr("").count() <> 0 then throw "Empty QR"
    if qr(String(107, "x")).count() <> 0 or qr("abc" + chr(10)).count() <> 0 then throw "Invalid QR"
    for i = 1 to 4
      rows = qr(String(i * 26, "x"))
      if rows.count() = 0 then throw "Valid QR"
      for each row in rows
        if row[0] < 0 or row[1] < 0 or row[0] + row[2] > 41 or row[1] >= 41 then throw "QR bounds"
      end for
    end for
    print "TEST:ok"
  end sub`, ["qr"]), ["ok"]);
});

function runScenario(scenario) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL("./cold-boot-runner.mjs", import.meta.url)), scenario],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "", errors = "", complete = false;
    const timer = setTimeout(() => { child.kill(); reject(new Error("SceneGraph timeout: " + errors)); }, 90000);
    child.stderr.on("data", data => { errors += data; });
    child.stdout.on("data", data => {
      output += data;
      const line = output.split("\n").find(x => x.startsWith("RESULT:") && x.endsWith("\r")) ??
        output.split("\n").slice(0, -1).find(x => x.startsWith("RESULT:"));
      if (!line || complete) return;
      complete = true;
      clearTimeout(timer);
      // brs-node owns a native worker. Stop the isolated host after its report
      // instead of invoking its unreliable Windows process teardown.
      child.kill();
      try { resolve(JSON.parse(line.slice(7).trimEnd())); } catch (e) { reject(e); }
    });
    child.once("error", e => { clearTimeout(timer); reject(e); });
    child.once("exit", code => {
      clearTimeout(timer);
      if (!complete) reject(new Error("SceneGraph exited " + code + ": " + errors + output));
    });
  });
}

test("compiled SceneGraph cold boot survives offline and corrupt registry scenarios", { timeout: 210000 }, async () => {
  for (const scenario of ["offline", "corrupt", "qr", "linked"]) {
      const output = (await runScenario(scenario)).join("\n");
      assert.match(output, /escena:init-done/);
      assert.match(output, /cuenta:start/);
      assert.match(output, /entrar:init/);
      assert.match(output, /entrar:request/);
      assert.doesNotMatch(output, /(?:^error,|MURIÓ|runtime error|compile error|Dot.*invalid|FIN (?!Finished))/im);
      if (scenario === "qr") assert.match(output, /qr:ready/);
      if (scenario === "linked") {
        assert.match(output, /st:linked/);
        assert.match(output, /screen:Filas/);
        for (const step of ["settings", "preferences", "detail", "versions", "play", "exit", "signout", "done"])
          assert.match(output, new RegExp("TEST-CYCLE:" + step), step);
        assert.match(output, /LUNETA estado playing/);
      }
  }
});
