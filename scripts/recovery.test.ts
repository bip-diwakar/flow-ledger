import test from "node:test";
import assert from "node:assert/strict";
import { selectEvidence } from "../src/lib/localEvidence";
import { statements, directActions, triggers } from "../src/lib/actionRecovery";

function rows(content:string) {
  return selectEvidence([{id:"dispatch",title:"Interview",speakerRole:"Dispatcher",kind:"transcript",content}],null).lines;
}

test("recovery requires attributed, affirmative transcript statements",()=>{
  const [row]=rows("Dispatcher: I scan each box. I never send refunds. If asked, I call the driver.");
  assert.deepEqual(statements(row),["I scan each box."]);
  assert.deepEqual(statements(rows("Driver: I call the depot.")[0]),[]);
  assert.deepEqual(statements({...row,source:{...row.source,kind:"spreadsheet"}}),[]);
});

test("direct actions preserve alternatives, speaker and record number",()=>{
  const [row]=rows("Then we call the driver or send a courier. I approve it.");
  assert.deepEqual(directActions(row,4),[{label:"call the driver or send a courier",role:"Dispatcher",line:4,tool:"unknown"}]);
});

test("incoming requests belong to the named caller, not the interviewer",()=>{
  const [row]=rows("When a supplier calls, I open the register.");
  assert.equal(triggers(row,1)[0].role,"Supplier");
  assert.deepEqual(triggers(rows("When they call, I answer.")[0],1),[]);
});
