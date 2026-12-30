import { z } from "zod";
import { Diagnosis } from "../../src/lib/schema";
import { score } from "./score";

const row = z.object({
  id:z.enum(["oak","intake","updated","stress"]), result:Diagnosis,
  model:z.string(), digest:z.string().min(1), ms:z.number().nonnegative(), modelMiB:z.number().nullable(),
  prompt:z.string(), attempts:z.number(),
});
export function evaluate(input:string) {
const runs = input.trim().split("\n").map(line=>row.parse(JSON.parse(line)));
if (runs.map(r=>r.id).join() !== "oak,intake,updated,stress,updated" ||
    new Set(runs.map(r=>JSON.stringify([r.model,r.digest]))).size !== 1) throw Error("Incomplete or mixed-model run");
return  runs.map(({result,prompt,...info})=>({...info,...score(info.id,result,prompt)}));
}
