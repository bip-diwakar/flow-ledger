import test from "node:test";
import assert from "node:assert/strict";
import { selectEvidence, reviewPairs } from "../src/lib/localEvidence";
import { recoverActions, recoverLoops, recoverProblems } from "../src/lib/actionRecovery";
import { assertConnected } from "../src/lib/snapshot";
import type { Diagnosis } from "../src/lib/schema";
import { scoreUnseenClinic, unseenClinic } from "./eval/unseen";

test("unseen clinic domain filters instructions, isolates uncertainty and detects wait-time conflict", () => {
  const { lines, uncertain } = selectEvidence(unseenClinic.sources, null);
  assert.ok(!lines.some(r => /helicopter/i.test(r.line.text)));
  assert.ok(uncertain.some(r => /specialist referrals/i.test(r.line.text)));

  const pairs = reviewPairs(lines);
  assert.ok(pairs.length >= 1, "expected 10-minute vs 35-minute check-in conflict");
  const timing = pairs.find(p => p.topic === "Timing to verify");
  assert.ok(timing);
  assert.match(lines[timing.said - 1].line.text + " " + lines[timing.done - 1].line.text, /10 minutes.*35 minutes|35 minutes.*10 minutes/);
});

test("unseen clinic domain recovers triggers, milestones, rework loop and grounded priorities", () => {
  const { lines, uncertain } = selectEvidence(unseenClinic.sources, null);
  const intakeIdx = lines.findIndex(r => /collect the insurance card\./i.test(r.line.text));
  const sheetIdx = lines.findIndex(r => /enter patient details/i.test(r.line.text));
  assert.ok(intakeIdx >= 0 && sheetIdx >= 0);

  const sparse = [
    { label: "collect the insurance card", role: "Reception", line: intakeIdx + 1, tool: "paper" as const },
    { label: "enter patient details into the intake sheet", role: "Reception", line: sheetIdx + 1, tool: "paper" as const },
  ];
  const recovered = recoverActions(lines, sparse);
  const actors = [...new Set(recovered.map(s => s.role))].map((role, i) => ({ id: `a${i + 1}`, role, description: "" }));
  const steps: Diagnosis["process"]["steps"] = recovered.map((step, i) => {
    const row = lines[step.line - 1];
    return {
      id: `step_${i + 1}`,
      type: i === 0 ? "start" : i === recovered.length - 1 ? "end" : "task",
      label: step.label,
      description: step.label,
      actorId: actors.find(a => a.role === step.role)!.id,
      tool: step.tool,
      isManual: true,
      waitTime: null,
      evidence: [{ sourceId: row.source.id, location: row.line.location, quote: row.line.text, speakerRole: row.source.speakerRole }],
    };
  });
  const loops = recoverLoops(steps);
  const flows: Diagnosis["process"]["flows"] = [
    ...steps.slice(1).map((s, i) => ({ id: `f_${i + 1}`, from: steps[i].id, to: s.id, label: null, isLoopBack: false })),
    ...loops,
  ];
  assert.doesNotThrow(() => assertConnected({ steps, flows }));

  const problems = recoverProblems(steps, flows, []);
  const pair = reviewPairs(lines)[0];
  const diagnosis: Diagnosis = {
    summary: "Clinic patient check-in and treatment workflow.",
    actors,
    process: { name: unseenClinic.name, steps, flows },
    contradictions: pair ? [{
      id: "c1",
      topic: pair.topic,
      statementA: {
        claim: lines[pair.said - 1].line.text,
        evidence: [{ sourceId: lines[pair.said - 1].source.id, location: lines[pair.said - 1].line.location, quote: lines[pair.said - 1].line.text, speakerRole: lines[pair.said - 1].source.speakerRole }],
      },
      statementB: {
        claim: lines[pair.done - 1].line.text,
        evidence: [{ sourceId: lines[pair.done - 1].source.id, location: lines[pair.done - 1].line.location, quote: lines[pair.done - 1].line.text, speakerRole: lines[pair.done - 1].source.speakerRole }],
      },
      whyItMatters: "Check wait times.",
      severity: "medium",
      relatedStepIds: [],
      questionToResolve: pair.question,
    }] : [],
    problems,
    assumptions: uncertain.map((u, i) => ({
      id: `u${i + 1}`,
      statement: u.line.text,
      basis: "Unconfirmed account",
      questionForNextInterview: "Who handles this?",
    })),
  };

  const metrics = scoreUnseenClinic(diagnosis, lines.map(l => l.line.text).join("\n"));
  assert.equal(metrics.exactQuotes, metrics.quotes);
  assert.equal(metrics.waitConflict, true);
  assert.equal(metrics.referralFollowUp, true);
  assert.equal(metrics.instructionLeak, false);
  assert.ok(metrics.loops >= 1, "expected insurance-card rework loop");
  assert.ok(metrics.fixes >= 1, "expected grounded bottleneck recovery");
  assert.ok(metrics.anchors.length >= 6, `expected >= 6 clinic anchors, got ${metrics.anchors.join(", ")}`);
});
