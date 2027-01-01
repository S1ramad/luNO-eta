import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("shipped ZIP paths, manifest, assets and runtime", () => {
  execFileSync("python", ["-B", fileURLToPath(new URL("./inspeccionar.py", import.meta.url)),
    "zip", fileURLToPath(new URL("../salida/luNO-eta-roku.zip", import.meta.url))], { stdio: "pipe" });
});
