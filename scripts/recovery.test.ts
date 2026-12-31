import test from "node:test";
import assert from "node:assert/strict";
import { selectEvidence } from "../src/lib/localEvidence";
import { statements, directActions, triggers, milestones, recoverActions } from "../src/lib/actionRecovery";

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

test("handoffs retain their condition and milestones do not inherit the speaker",()=>{
  const [a,b]=rows("When the manager signs, I release the order.\nAssembly starts after payment clears.");
  assert.equal(milestones(a,1)[0].label,"When the manager signs, I release the order");
  assert.equal(milestones(b,2)[0].role,"Unconfirmed role");
});

test("per-item clerical work uses the action, not the frequency as a task",()=>{
  const [row]=rows("Every parcel I copy the tracking code by hand.");
  assert.equal(directActions(row,9)[0].label,"copy the tracking code by hand");
});

test("bounded recovery retains model order and avoids duplicated tasks",()=>{
  const input=rows("I scan each parcel.\nI log the shipment.\nI scan each parcel.\nI deliver the shipment.");
  const first=directActions(input[0],1)[0], last=directActions(input[3],4)[0];
  const merged=recoverActions(input,[first,last]);
  assert.deepEqual(merged.map(s=>s.line),[1,2,4]);
  assert.deepEqual(recoverActions(input,merged),merged);
  assert.equal(recoverActions(input,Array(12).fill(first)).length,12);
});

test("repeat work keeps the stated contact and alternative without adding a second task",()=>{
  const input=rows("Then we call the driver or scan the package again.");
  const old=directActions(input[0],1)[0];
  const compressed={...old,label:"calls or scans again"};
  assert.deepEqual(recoverActions(input,[compressed]),[old]);
  const different={...compressed,role:"Courier"};
  assert.deepEqual(recoverActions(input,[different]),[different]);
});
