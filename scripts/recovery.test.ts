import test from "node:test";
import assert from "node:assert/strict";
import { selectEvidence } from "../src/lib/localEvidence";
import { statements, directActions, triggers, milestones, recoverActions, recoverLoops, recoverProblems } from "../src/lib/actionRecovery";
import { assertConnected } from "../src/lib/snapshot";
import type { Diagnosis } from "../src/lib/schema";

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

test("rework loop recovery links repeated tasks to earlier matching steps while keeping the graph connected", () => {
  const step = (id: string, type: Diagnosis["process"]["steps"][number]["type"], label: string, quote = label): Diagnosis["process"]["steps"][number] => ({
    id, type, label, description: label, actorId: "a1", tool: "paper", isManual: true, waitTime: null,
    evidence: [{ sourceId: "s1", location: "L1", quote, speakerRole: "Worker" }],
  });
  const steps = [
    step("s1", "start", "receive order"),
    step("s2", "task", "take site measurements"),
    step("s3", "task", "prepare quote"),
    step("s4", "task", "go measure again"),
    step("s5", "end", "deliver order"),
  ];
  const loops = recoverLoops(steps);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].from, "s4");
  assert.equal(loops[0].to, "s2");
  assert.equal(loops[0].isLoopBack, true);
  const flows = [
    ...steps.slice(1).map((s, i) => ({ id: `f${i + 1}`, from: steps[i].id, to: s.id, label: null, isLoopBack: false })),
    ...loops,
  ];
  assert.doesNotThrow(() => assertConnected({ steps, flows }));
  // Unmatched repeat statements without a prior matching step produce no bogus loop.
  assert.deepEqual(recoverLoops([step("x1", "start", "receive order"), step("x2", "end", "re-check inventory")]), []);
});

test("grounded bottleneck recovery fills empty priorities without overriding model findings", () => {
  const step = (id: string, label: string, quote: string): Diagnosis["process"]["steps"][number] => ({
    id, type: "task", label, description: label, actorId: "a1", tool: "paper", isManual: true, waitTime: null,
    evidence: [{ sourceId: "s1", location: "L4", quote, speakerRole: "Worker" }],
  });
  const calm = [step("s1", "log order", "I log the order in the system.")];
  assert.deepEqual(recoverProblems(calm, [], []), []);

  const rework = [
    step("s1", "take measurements", "I take the measurements on paper."),
    step("s2", "go measure again", "When dimensions are missing I go measure again."),
  ];
  const loops = recoverLoops(rework);
  const recovered = recoverProblems(rework, loops, []);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].type, "rework_loop");
  assert.equal(recovered[0].recommendation.category, "digitise_first");
  assert.equal(recovered[0].evidence[0].quote, "When dimensions are missing I go measure again.");
  assert.match(recovered[0].recommendation.rationale, /consultant review/i);

  // Never override existing model-returned problems.
  const kept = recoverProblems(rework, loops, recovered);
  assert.deepEqual(kept, recovered);
});
