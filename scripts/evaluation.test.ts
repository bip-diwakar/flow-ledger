import test from "node:test";
import assert from "node:assert/strict";
import fixture from "../demo/fixtures/diagnosis.v2.json";
import { Diagnosis } from "../src/lib/schema";
import { cases } from "./eval/cases";
import { score } from "./eval/score";

test("reference disagreements count once, independent of order and duplicate claims",()=>{
  const d=Diagnosis.parse(fixture);
  const c=d.contradictions[0];
  d.contradictions.push({...c,statementA:c.statementB,statementB:c.statementA});
  const result=score("oak",d,"");
  assert.equal(result.conflictPairs.length,3);
  assert.equal(result.reported,4);
  assert.equal(result.quotes,result.exactQuotes);
});

test("wrong location, fabricated quote and irrelevant verbatim quote are distinct",()=>{
  const d=Diagnosis.parse(fixture);
  const step=d.process.steps[0];
  const e=step.evidence[0];
  const baseline=score("oak",d,"");
  assert.ok(baseline.anchors.includes("request"));
  e.location="L1";
  assert.equal(score("oak",d,"").exactQuotes,baseline.quotes-1);
  e.quote="Invented quotation";
  assert.equal(score("oak",d,"").exactQuotes,baseline.quotes-1);
  e.quote=cases.oak.sources[0].content.split("\n")[0];
  const wrong=score("oak",d,"");
  assert.equal(wrong.exactQuotes,baseline.quotes);
  assert.ok(!wrong.anchors.includes("request"));
});

test("unsupported recommendations and document instructions raise review flags",()=>{
  const d=Diagnosis.parse(fixture);
  d.problems[0].recommendation.suggestedSolution="Buy rockets";
  d.problems[1].recommendation.suggestedSolution="ai_or_custom";
  const result=score("stress",d,"");
  assert.ok(result.instructionLeak);
  assert.equal(result.categoryOnlyActions,1);
  assert.ok(result.fixesToReview.includes(d.problems[0].title));
  assert.equal(result.certificateVisible,false);
});
