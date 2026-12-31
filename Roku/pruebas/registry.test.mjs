import test from "node:test";
import assert from "node:assert/strict";
import { runBrightScript } from "./runtime.mjs";

test("registry banks survive rereads, compact and isolate profiles", () => {
  const out = runBrightScript(`sub Main()
    stClearSection("testA") : stClearSection("testB")
    long = "" : for i = 1 to 4800 : long = long + "x" : end for
    if not stStoreWrite("testA", [{id:"one",data:long}]) then throw "Initial write"
    if not stStoreWrite("testB", [{id:"two"}]) then throw "Other profile"
    a = stStoreRead("testA") : b = stStoreRead("testB")
    if len(a[0].data) <> 4800 or b[0].id <> "two" then throw "Read"
    if not stStoreWrite("testA", [{id:"one"}]) then throw "Compact"
    if stStoreWrite("testA", [{data:long + long}]) then throw "Overflow"
    a = stStoreRead("testA") : b = stStoreRead("testB")
    if a[0].id <> "one" or b[0].id <> "two" then throw "Isolation"
    stClearSection("testA") : stClearSection("testB")
    print "TEST:ok"
  end sub`, ["stremio"]);
  assert.deepEqual(out, ["ok"]);
});
