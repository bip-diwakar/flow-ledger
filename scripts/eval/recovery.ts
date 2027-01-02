import test from "node:test";
import assert from "node:assert/strict";
import { makeLocalDiagnosis } from "../../src/lib/localDiagnosis";
import { Diagnosis } from "../../src/lib/schema";
import { cases } from "./cases";
import { score } from "./score";

test("a sparse carpentry outline recovers cited activities in one call and survives revision",async t=>{
  const {name,sources}=cases.oak;
  // Simulate an incomplete answer. Locate records by content so changing sample
  // order does not accidentally point the model fixture at unrelated quotes.
  const transport=t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    const prompt:string=JSON.parse(String(init.body)).messages[0].content;
    function record(text:string) {
      const row=prompt.split("\n").find(s=>s.includes(text));
      assert.ok(row);
      return parseInt(row,10);
    }
    const content=JSON.stringify({
      summary:"The office prepares quotes from site measurements.",
      steps:[
        {line:record("I take the measurements"),actorRole:"Owner",actionLabel:"take the measurements",tool:"paper"},
        {line:record("I type everything"),actorRole:"Office worker",actionLabel:"type everything into the Excel template",tool:"excel"},
      ],
      disagreements:[],problems:[],
    });
    return new Response(JSON.stringify({done:true,message:{content}})+"\n");
  });
  const result=Diagnosis.parse(await makeLocalDiagnosis(name,sources,null));
  assert.equal(transport.mock.callCount(),1);
  const metrics=score("oak",result,"");
  for (const id of ["measure","prepare","prices","production","workshop","rework"]) {
    assert.ok(metrics.anchors.includes(id),id);
  }
  // The frozen benchmark recognizes "customer call" but the interview says "client calls".
  const intake=result.process.steps[0];
  assert.equal(intake.label,"client calls");
  assert.equal(intake.evidence[0].sourceId,"src_owner");
  assert.equal(intake.evidence[0].location,"L4");
  assert.equal(metrics.exactQuotes,metrics.quotes);
  assert.ok(result.assumptions.some(a=>a.id==="local_recovered"));
  const {steps,flows}=result.process;
  assert.equal(steps[0].type,"start");
  assert.equal(steps.at(-1)?.type,"end");
  const forward=flows.filter(f=>!f.isLoopBack);
  assert.deepEqual(forward.map(f=>[f.from,f.to]),steps.slice(1).map((s,i)=>[steps[i].id,s.id]));
  assert.ok(metrics.loops>=1,"expected recovered rework loop");
  const loop=flows.find(f=>f.isLoopBack)!;
  assert.match(steps.find(s=>s.id===loop.from)!.label,/measure again/i);
  assert.match(steps.find(s=>s.id===loop.to)!.label,/measure/i);
  assert.ok(metrics.fixes>=1,"expected grounded bottleneck recovery");
  assert.deepEqual(metrics.fixesToReview,[]);
  const next=await makeLocalDiagnosis(name,sources,result);
  assert.deepEqual(next.process.steps.map(s=>s.id),steps.map(s=>s.id));
  const reduced=await makeLocalDiagnosis(name,sources.filter(s=>s.speakerRole!=="Workshop worker"),result);
  assert.ok(!score("oak",reduced,"").anchors.includes("rework"));
});
