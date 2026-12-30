// Run with the server-only conditions in check.sh. No database or external requests.
import test from "node:test";
import assert from "node:assert/strict";
import fixture from "../../demo/fixtures/diagnosis.v2.json";
import { EnrichedDiagnosis } from "../../src/lib/schema";
import JSZip from "jszip";
import type { Version } from "@prisma/client";

type Selection = { where: {id?:string; clientId?:string; number?:unknown; status?:string} };
type ClientQuery = Selection & {include: {versions:{where:{number?:number;status:string}; take:number}}};

const unavailable = () => { throw Error("Unexpected database call"); };
const prisma = {
  apiToken: { create: unavailable, updateMany: unavailable },
  version: { findFirst: unavailable, updateMany: unavailable },
  client: { findUnique: unavailable },
};
// db.ts reuses this process-local instance. Install it before loading server modules.
Object.assign(globalThis, { prisma });

const d = EnrichedDiagnosis.parse(fixture);
d.contradictions[0].resolutionStatus = "resolved";
d.contradictions[0].resolutionNote = "Checked manually";
const version = { id:"v-2",number:2,clientId:"clientA",status:"approved",sourceIdsJson:'["a"]',
  createdAt:new Date("2025-11-29"),approvedAt:new Date("2026-02-11"),approvedBy:"Reviewer",
  diagnosisJson:JSON.stringify(d) };
const client = {id:"clientA",name:"Synthetic",versions:[version],sources:[
  {id:"a",title:"A",kind:"spreadsheet",content:"PRIVATE_COLUMN"},
  {id:"b",title:"B",kind:"transcript",content:"DRAFT_CONTENT"},
]};

test("keys are pinned to one approval and raw sources need explicit opt-in",async t=>{
  const {createToken} = await import("../../src/lib/apiTokens");
  const {POST} = await import("../../src/app/api/mcp/route");
  const hashes = new Set<string>();
  t.mock.method(prisma.apiToken,"create",async ({data}:{data:{tokenHash:string}})=>hashes.add(data.tokenHash));
  t.mock.method(prisma.apiToken,"updateMany",async ({where}:{where:{tokenHash:string}})=>({count:Number(hashes.has(where.tokenHash))}));
  t.mock.method(prisma.version,"findFirst",async ({where}:Selection)=>
    where.status==="approved" && (where.id===version.id || (where.clientId===client.id && where.number===2)) ? version : null);
  t.mock.method(prisma.client,"findUnique",async ({where,include}:ClientQuery)=>{
    assert.equal(where.id,client.id);
    assert.deepEqual(include.versions.where,{number:2,status:"approved"});
    return structuredClone(client);
  });
  const call = async (key:string,name:string,args:Record<string,unknown>={},method="tools/call")=>{
    const response=await POST(new Request("http://localhost/api/mcp",{method:"POST",
      headers:{authorization:"Bearer "+key},body:JSON.stringify({id:1,method,params:{name,arguments:args}})}));
    return {status:response.status,...await response.json()};
  };
  await assert.rejects(createToken("user","test","clientA",3,true),/approved/);
  const key=await createToken("user","test","clientA",2,false);
  assert.equal((await call("sd_legacy","list_clients")).status,401);
  assert.equal((await call(key.replace(".brief.",".full."),"list_clients")).status,401);
  assert.ok((await call(key,"get_source",{source_id:"a"})).result.isError);
  assert.ok((await call(key,"get_diagnosis",{client:"clientB"})).result.isError);
  assert.ok((await call(key,"get_diagnosis",{version:3})).result.isError);
  assert.ok((await call(key,"start_building",{client:"clientB"},"prompts/get")).error);
  const brief=(await call(key,"get_build_brief",{client:"Synthetic"})).result.content[0].text;
  assert.match(brief,/Checked manually/);
  assert.doesNotMatch(brief,/PRIVATE_COLUMN|DRAFT_CONTENT/);
  const full=await createToken("user","test","clientA",2,true);
  assert.match((await call(full,"get_source",{source_id:"a"})).result.content[0].text,/PRIVATE_COLUMN/);
  assert.ok((await call(full,"get_source",{source_id:"b"})).result.isError);
  hashes.clear();
  assert.equal((await call(full,"list_clients")).status,401);
});

test("shared ZIP includes approval and resolution but excludes raw material",async t=>{
  t.mock.method(prisma.client,"findUnique",async ({include}:ClientQuery)=>{
    assert.equal(include.versions.where.status,"approved");
    assert.equal(include.versions.take,1);
    return client;
  });
  const {GET} = await import("../../src/app/api/share/[token]/report/route");
  const response=await GET(new Request("http://localhost/report?format=zip"),{params:Promise.resolve({token:"test"})});
  const zip=await JSZip.loadAsync(await response.arrayBuffer());
  assert.deepEqual(Object.keys(zip.files).sort(),["process-map-v2.bpmn","process-map-v2.svg","report-v2.pdf","report.md"]);
  for(const name of ["report-v2.pdf","report.md"]) {
    const content=await zip.file(name)!.async("string");
    assert.match(content,/2026-02-11/);
    assert.match(content,/Checked manually/);
    assert.doesNotMatch(content,/PRIVATE_COLUMN|DRAFT_CONTENT/);
  }
});

test("draft edits persist the change summary against the preceding version",async t=>{
  const {saveDraft} = await import("../../src/lib/review");
  const prior = structuredClone(d);
  prior.contradictions[0].topic="Before";
  t.mock.method(prisma.version,"findFirst", async ({where}:Selection)=>{
    assert.deepEqual(where,{clientId:client.id,number:{lt:2}});
    return {diagnosisJson:JSON.stringify(prior)};
  });
  t.mock.method(prisma.version,"updateMany",async ({data,where}:Selection & {data:{changesJson:string}})=>{
    assert.equal(where.status,"draft");
    assert.ok(JSON.parse(data.changesJson).lines.join(" ").includes(d.contradictions[0].topic));
    return {count:1};
  });
  assert.ok(await saveDraft({...version,status:"draft"} as Version,version.diagnosisJson));
});

test("client Q&A selects only the token's latest approval and excludes consultant context",async t=>{
  const {POST}=await import("../../src/app/api/share/[token]/ask/route");
  const {buildCopilotPrompt}=await import("../../src/lib/copilot");
  const internal=structuredClone(d);
  internal.summary="Approved bicycle intake";
  internal.contradictions[0].resolutionNote="INTERNAL_NOTE";
  internal.process.steps[0].evidence[0].quote="RAW_TRANSCRIPT";
  const consultant=buildCopilotPrompt({
    client:{name:"Bike demo",industry:null,website:null,focus:null},
    briefJson:null,diagnosis:internal,focus:internal.process.steps[0].id,
    sources:[],history:[{role:"user",text:"PRIVATE_CHAT"}],message:"What is intake?"
  });
  assert.match(consultant,/PRIVATE_CHAT/);
  assert.match(consultant,/RAW_TRANSCRIPT/);
  const prompts:string[]=[];
  t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    prompts.push(String(init.body));
    return new Response(null,{status:503});
  });
  const queries:unknown[]=[];
  t.mock.method(prisma.version,"findFirst",async (query:{where:{client:{shareToken:string}}})=>{
    queries.push(query);
    const token=query.where.client.shareToken;
    if(token==="invalid") return null;
    const summary=token==="bike"?internal.summary:"Approved bakery intake";
    return {...version,diagnosisJson:JSON.stringify({...internal,summary})};
  });
  for (const token of ["bike","bakery","invalid"]) {
    const response=await POST(new Request("http://localhost",{method:"POST",
      body:JSON.stringify({question:"What is intake?",focus:"summary"})}),{params:Promise.resolve({token})});
    const body=await response.text();
    assert.deepEqual(queries.at(-1),{where:{status:"approved",client:{shareToken:token}},
      orderBy:{number:"desc"},select:{diagnosisJson:true,sourceIdsJson:true}});
    if(token==="invalid"){assert.equal(response.status,404);continue;}
    const expected=token==="bike"?/Approved bicycle/:/Approved bakery/;
    const other=token==="bike"?/Approved bakery/:/Approved bicycle/;
    for(const text of [prompts.at(-1)!,body]){
      assert.match(text,expected);
      assert.doesNotMatch(text,other);
      assert.doesNotMatch(text,/PRIVATE_CHAT|INTERNAL_NOTE|RAW_TRANSCRIPT/);
    }
  }
  assert.equal(prompts.length,2);
});
