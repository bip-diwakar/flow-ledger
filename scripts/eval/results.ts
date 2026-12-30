import { z } from "zod";
import { Diagnosis } from "../../src/lib/schema";
import { score } from "./score";

const row = z.object({
  id:z.enum(["oak","intake","updated","stress"]), result:Diagnosis,
  model:z.string(), digest:z.string().min(1), ms:z.number().nonnegative(), modelMiB:z.number().positive().nullable(),
  prompt:z.string(), attempts:z.number().int().positive(),
});
export function evaluate(input:string) {
  const runs = input.trim().split("\n").map(line=>row.parse(JSON.parse(line)));
  if (runs.map(r=>r.id).join() !== "oak,intake,updated,stress,updated" ||
    new Set(runs.map(r=>JSON.stringify([r.model,r.digest]))).size !== 1) throw Error("Incomplete or mixed-model run");
  return runs.map(({result,prompt,...info})=>({...info,...score(info.id,result,prompt)}));
}

export function performanceSummary(rows: {ms:number;modelMiB:number|null;attempts:number}[]) {
  if (!rows.length) throw Error("No measurements");
  const times=rows.map(r=>r.ms).sort((a,b)=>a-b);
  const mid=Math.floor(times.length/2);
  const samples=rows.flatMap(r=>r.modelMiB===null?[]:[r.modelMiB]);
  return {
    medianMs:(times[mid]+times[Math.floor((times.length-1)/2)])/2,
    slowestMs:times.at(-1)!,
    totalMs:times.reduce((a,b)=>a+b,0),
    peakMiB:samples.length?Math.max(...samples):null,
    attempts:rows.reduce((n,r)=>n+r.attempts,0),
  };
}
