import test from "node:test";
import assert from "node:assert/strict";
import { createVerifier } from "../src/lib/lines";
import { wrapStepLabel } from "../src/lib/processExport";

test("citation matching keeps original locations, priority and source isolation", () => {
  const sources = new Map([
    ["a", {kind:"spreadsheet", content:"R2: north\nR7: dock\nR9: north   dock\nR41: departure"}],
    ["b", {kind:"notes", content:"north\ndock"}],
  ]);
  const verify = createVerifier(sources);
  const check = (sourceId: string, quote: string) => verify({sourceId, quote, location:"L1",speakerRole:null});
  assert.equal(check("a","north dock").matchedLocation,"R9");
  assert.equal(check("a","north\ndock").matchedLocation,"R9");
  assert.equal(check("b","north dock").matchedLocation,"L1");
  assert.equal(check("a","dock departure").matchedLocation,"R9");
  assert.equal(check("b","departure").verified,false);
  assert.equal(check("a","departure").matchedLocation,"R41");
  assert.equal(check("missing","north").verified,false);
  assert.equal(check("a","   ").verified,false);
  assert.equal(check("a","north dock north").verified,false);
  sources.set("a",{kind:"notes",content:"changed"});
  assert.equal(createVerifier(sources)({sourceId:"a",quote:"departure",location:"L1",speakerRole:null}).verified,false);
});

test("map and SVG labels share the same two-line limit",()=>{
  assert.deepEqual(wrapStepLabel("Verify stock",8),["Verify","stock"]);
  assert.deepEqual(wrapStepLabel("Verify stock and send",8),["Verify","stock a…"]);
});
