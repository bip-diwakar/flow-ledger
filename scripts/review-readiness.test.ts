import test from "node:test";
import assert from "node:assert/strict";
import fixture from "../demo/fixtures/diagnosis.v2.json";
import { EnrichedDiagnosis } from "../src/lib/schema";
import { approvalReadiness } from "../src/lib/reviewCheck";

test("approval readiness reports ready when steps are cited and conflicts are resolved", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const sampleQuote = d.process.steps.find(s => s.evidence.some(e => e.verified))!.evidence[0];
  for (const step of d.process.steps) {
    if (!step.evidence.some(e => e.verified)) step.evidence = [{ ...sampleQuote, verified: true }];
  }
  for (const c of d.contradictions) c.resolutionStatus = "resolved";
  d.assumptions = d.assumptions.filter(a => a.id.startsWith("review_step:"));
  const check = approvalReadiness(d, null);
  assert.equal(check.ready, true);
  assert.deepEqual(check.unverifiedSteps, []);
  assert.deepEqual(check.openConflicts, []);
  assert.equal(check.openAssumptions, 0);
  assert.ok(check.items.every(i => i.status === "ok"));
});

test("approval readiness flags unverified steps, open conflicts and prior regressions", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const baseline = approvalReadiness(d, null).unverifiedSteps.length;
  const citedStep = d.process.steps.find(s => s.evidence.some(e => e.verified))!;
  for (const e of citedStep.evidence) e.verified = false;
  d.contradictions[0].resolutionStatus = "open";
  const check = approvalReadiness(d, { version: 1, replaced: true, droppedTopics: ["Discount approval"] });
  assert.equal(check.ready, false);
  assert.equal(check.unverifiedSteps.length, baseline + 1);
  assert.ok(check.unverifiedSteps.includes(citedStep.label));
  assert.ok(check.openConflicts.includes(d.contradictions[0].topic));
  assert.equal(check.hasConflictRegression, true);
  assert.ok(check.items.some(i => i.key === "evidence" && i.status === "review"));
  assert.ok(check.items.some(i => i.key === "conflicts" && i.status === "review"));
  assert.ok(check.items.some(i => i.key === "prior_conflicts" && /changed from v1/.test(i.label)));
});
