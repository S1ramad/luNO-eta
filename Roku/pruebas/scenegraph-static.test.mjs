import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("shipped SceneGraph scopes, callbacks and render startup", () => {
  execFileSync("python", ["-B", fileURLToPath(new URL("./inspeccionar.py", import.meta.url)),
    "scene", fileURLToPath(new URL("../salida/luNO-eta-roku.zip", import.meta.url))], { stdio: "pipe" });
});
