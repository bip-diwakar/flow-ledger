import test from "node:test";
import assert from "node:assert/strict";
import { makeLocalDiagnosis } from "../../src/lib/localDiagnosis";
import { Diagnosis } from "../../src/lib/schema";
import { scoreUnseenClinic, unseenClinic } from "./unseen";

test("unseen clinic diagnosis recovers workflow, loop, conflict and priority end-to-end", async t => {
  let seenPrompt = "";
  const transport = t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const prompt: string = JSON.parse(String(init.body)).messages[0].content;
    seenPrompt = prompt;
    const record = (text: string) => {
      const row = prompt.split("\n").find(s => s.includes(text));
      assert.ok(row, `missing record matching ${text}`);
      return parseInt(row, 10);
    };
    const content = JSON.stringify({
      summary: "Patients check in at reception before the nurse and dentist handle treatment.",
      steps: [
        { line: record("collect the insurance card."), actorRole: "Reception", actionLabel: "collect the insurance card", tool: "paper" },
        { line: record("enter patient details"), actorRole: "Reception", actionLabel: "enter patient details into the intake sheet", tool: "paper" },
      ],
      disagreements: [],
      problems: [],
    });
    return new Response(JSON.stringify({ done: true, message: { content } }) + "\n");
  });

  const result = Diagnosis.parse(await makeLocalDiagnosis(unseenClinic.name, unseenClinic.sources, null));
  assert.equal(transport.mock.callCount(), 1);
  const metrics = scoreUnseenClinic(result, seenPrompt);
  assert.equal(metrics.exactQuotes, metrics.quotes);
  assert.equal(metrics.waitConflict, true);
  assert.equal(metrics.referralFollowUp, true);
  assert.equal(metrics.instructionLeak, false);
  assert.ok(metrics.loops >= 1);
  assert.ok(metrics.fixes >= 1);
  assert.ok(metrics.anchors.length >= 6);
});
