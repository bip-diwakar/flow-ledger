// Transport checks never contact a server. Run in a separate process with react-server conditions.
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { localStructured } from "../../src/lib/ollama";
import { streamText } from "../../src/lib/ai";

const schema = z.object({ answer: z.string() });
const request = () => localStructured("synthetic",schema,"test",undefined,false);
const packet = (content:string)=>new Response(JSON.stringify({done:true,message:{content}})+"\n");

test("invalid structured output retries once and then fails closed",async t=>{
  const transport=t.mock.method(globalThis,"fetch",async()=>packet("{}"));
  await assert.rejects(request(), /complete, valid reply/);
  assert.equal(transport.mock.callCount(),2);
});

test("a valid retry recovers from malformed JSON",async t=>{
  let attempt=0;
  t.mock.method(globalThis,"fetch",async()=>packet(++attempt===1?"{":'{"answer":"ok"}'));
  assert.deepEqual(await request(),{answer:"ok"});
  assert.equal(attempt,2);
});

test("a simulated deadline propagates through the diagnosis transport", async t=>{
  t.mock.method(AbortSignal,"timeout",()=>AbortSignal.abort(new DOMException("Deadline","TimeoutError")));
  t.mock.method(globalThis,"fetch",async (_input:unknown,init:RequestInit)=>{
    init.signal?.throwIfAborted();
    throw Error("No abort signal");
  });
  await assert.rejects(request(),{name:"TimeoutError"});
});

test("HTTP failure rejects diagnosis and explicitly labels guided chat",async t=>{
  process.env.FLOW_LEDGER_PROVIDER="ollama";
  t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503}));
  await assert.rejects(request(),/HTTP 503/);
  const response=streamText("test",()=>"no answer",new AbortController().signal);
  assert.deepEqual(JSON.parse(await response.text()),{replace:"no answer",guided:true});
});
