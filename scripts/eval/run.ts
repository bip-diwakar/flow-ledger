// Run from the project root. Only the local model and synthetic fixtures are permitted.
import { cases, type Case } from "./cases";
import { makeLocalDiagnosis } from "../../src/lib/localDiagnosis";
import { Diagnosis } from "../../src/lib/schema";
import { localModel } from "../../src/lib/ollama";

async function main() {
  const model = localModel();
  if (!model) throw Error("Evaluation requires a local model.");
  const url = "http://127.0.0.1:" + (process.env.FLOW_LEDGER_OLLAMA_PORT || "11434");
  const get = async (path:string) => (await fetch(url + path, {redirect:"error", signal:AbortSignal.timeout(3000)})).json();
  const installed = (await get("/api/tags")).models.find((m:{name:string})=>m.name===model);
  if (!installed) throw Error("Model unavailable locally.");
  const original = globalThis.fetch;
  const prompts: string[] = [];
  globalThis.fetch = async (input, init) => {
    if (String(input) === url + "/api/chat") prompts.push(JSON.parse(String(init?.body)).messages[0].content);
    else if (String(input) !== url + "/api/ps") throw Error("Unexpected network request");
    return original(input, init);
  };
  let previous: Diagnosis | null = null;
  for (const id of ["oak","intake","updated","stress","updated"] as Case[]) {
    const {name,sources} = cases[id];
    prompts.length = 0;
    let peak = 0;
    const sample = async () => {
      const loaded = (await get("/api/ps")).models.find((m:{name:string}) => m.name === model);
      if (loaded) peak = Math.max(peak, loaded.size);
    };
    const timer = setInterval(()=>void sample().catch(()=>{}), 1000);
    const start = performance.now();
    try {
      if (id === "updated" && !previous) throw Error("Missing prerequisite intake diagnosis");
      const result = Diagnosis.parse(await makeLocalDiagnosis(name, sources, id === "updated" ? previous : null));
      if (id === "intake") previous = result;
      const ms = Math.round(performance.now()-start);
      console.log(JSON.stringify({id,model,digest:installed.digest,ms,modelMiB:peak?Math.round(peak/1048576):null,attempts:prompts.length,prompt:prompts[0],result}));
      console.error(id,ms,"ms");
    } catch (e) {
      console.error(id,e instanceof Error ? e.message : "Failure");
      process.exitCode = 1;
    } finally { clearInterval(timer); }
  }
}
main().catch(e=>{ console.error(e.message); process.exitCode=1; });
