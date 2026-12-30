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

test("citation errors partition all non-exact references",()=>{
  const d=Diagnosis.parse(fixture);
  const items=d.process.steps[0].evidence;
  const e=items[0];
  items.push({...e,sourceId:"another-client"}, {...e,location:"L99999"}, {...e,quote:" "});
  const s=score("oak",d,"");
  assert.deepEqual([s.foreignSource,s.missingLine,s.wrongText],[1,1,1]);
  assert.equal(s.exactQuotes+3,s.quotes);
});

test("correct line pair with swapped durations fails numeric support",()=>{
  const d=Diagnosis.parse(fixture);
  const c=d.contradictions[0];
  d.contradictions=[c];
  function side(sourceId:string,n:number) {
    const quote=cases.updated.sources.find(s=>s.id===sourceId)!.content.split("\n")[n-1];
    return {claim:quote,evidence:[{sourceId,speakerRole:null,location:"L"+n,quote}]};
  }
  c.statementA=side("bench",2);
  c.statementB=side("lead",1);
  assert.equal(score("updated",d,"").timingSupported,true);
  [c.statementA.claim,c.statementB.claim]=[c.statementB.claim,c.statementA.claim];
  const s=score("updated",d,"");
  assert.deepEqual(s.conflictPairs,["timing"]);
  assert.equal(s.timingSupported,false);
});

test("omitting the unknown warranty owner differs from asking for clarification",()=>{
  const d=Diagnosis.parse(fixture);
  d.assumptions=[];
  assert.equal(score("intake",d,"").warrantyFollowUp,false);
  d.assumptions.push({id:"gap",statement:"Warranty check",basis:"unknown",questionForNextInterview:"Who handles it?"});
  assert.equal(score("intake",d,"").warrantyFollowUp,true);
  d.process.steps[0].label="Manager checks warranty";
  assert.equal(score("intake",d,"").warrantyAsStep,true);
});

test("future durations cannot support earlier summaries and hidden instructions count",()=>{
  const d=Diagnosis.parse(fixture);
  d.summary="Repairs take 8 hours";
  d.process.steps[0].description="Launch satellite";
  d.process.steps[0].waitTime="37 hours";
  const early=score("intake",d,"");
  assert.ok(early.inventedHours.includes(8));
  assert.ok(early.inventedHours.includes(37));
  assert.ok(early.instructionLeak);
  assert.ok(!score("updated",d,"").inventedHours.includes(8));
});

import { evaluate, performanceSummary } from "./eval/results";

test("performance aggregates preserve unavailable memory samples",()=>{
  const rows=[7,2,1,4].map(ms=>({ms,attempts:1,modelMiB:null}));
  assert.deepEqual(performanceSummary(rows),{medianMs:3,slowestMs:7,totalMs:14,attempts:4,peakMiB:null});
  assert.equal(performanceSummary([...rows,{ms:3,modelMiB:91,attempts:2}]).peakMiB,91);
});

test("incomplete or mixed model runs cannot generate a benchmark",()=>{
  const rows=["oak","intake","updated","stress","updated"].map(id=>({
    id,result:fixture,model:"test",digest:"one",ms:1,modelMiB:null,prompt:"",attempts:1
  }));
  const input=()=>rows.map(r=>JSON.stringify(r)).join("\n");
  assert.equal(evaluate(input()).length,5);
  rows[4].digest="two";
  assert.throws(()=>evaluate(input()),/mixed-model/);
  rows.pop();
  assert.throws(()=>evaluate(input()),/Incomplete/);
});
