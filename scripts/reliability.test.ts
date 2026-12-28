import test from "node:test";
import assert from "node:assert/strict";
import fixture from "../demo/fixtures/diagnosis.v2.json";
import { EnrichedDiagnosis } from "../src/lib/schema";
import { reportPassages } from "../src/lib/reportAnswer";
import { canAddInterviewPair, interviewLimits } from "../src/lib/conversation";
import { revision } from "../src/lib/review";

test("revision binds an editor to its version, approval state, evidence and content", () => {
  const draft = { id: "v1", status: "draft", diagnosisJson: "{}", sourceIdsJson: "[]" };
  for (const change of [{ id: "v2" }, { status: "approved" }, { diagnosisJson: '{"edited":true}' }, { sourceIdsJson: '["a"]' }]) {
    assert.notEqual(revision(draft), revision({ ...draft, ...change }));
  }
  assert.equal(revision(draft), revision({ ...draft }));
});

test("interview always has room for a complete answer and response", () => {
  let messages = 1;
  while (canAddInterviewPair(messages)) messages += 2;
  assert.equal(messages, 59);
  assert.ok(messages <= interviewLimits.messages);
  assert.equal(canAddInterviewPair(60), false);
});

test("portal fallback distinguishes a focused step from a relevant answer", () => {
  const diagnosis = EnrichedDiagnosis.parse(fixture);
  const focus = diagnosis.process.steps[0].id;
  const unrelated = reportPassages(diagnosis, "How long is the flight to Mars?", focus);
  assert.equal(unrelated[0].matches, 0);
  assert.ok(reportPassages(diagnosis, "Missing measurements", "")[0].matches > 0);
});
