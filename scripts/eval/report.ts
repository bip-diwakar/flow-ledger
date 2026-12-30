import { readFileSync } from "node:fs";
import { z } from "zod";
import { Diagnosis } from "../../src/lib/schema";
import { score } from "./score";

const row = z.object({
  id:z.enum(["oak","intake","updated","stress"]), result:Diagnosis,
  model:z.string(), digest:z.string(), ms:z.number(), modelMiB:z.number().nullable(),
  prompt:z.string(), attempts:z.number(),
});
const runs = readFileSync(0,"utf8").trim().split("\n").map(line=>row.parse(JSON.parse(line)));
if (runs.map(r=>r.id).join() !== "oak,intake,updated,stress,updated" ||
    new Set(runs.map(r=>r.digest)).size !== 1) throw Error("Incomplete or mixed-model run");
const scores = runs.map(({result,prompt,...info})=>({...info,...score(info.id,result,prompt)}));
for (const s of scores) console.log(JSON.stringify(s));
const [first,second] = [scores[2],scores[4]];
const union = new Set([...first.anchors,...second.anchors]);
console.log(JSON.stringify({
  retainedFromIntake:scores[1].anchors.filter(a=>first.anchors.includes(a)),
  lostFromIntake:scores[1].anchors.filter(a=>!first.anchors.includes(a)),
  repeatAnchorJaccard:union.size ? first.anchors.filter(a=>second.anchors.includes(a)).length/union.size : null,
  repeatConflictAgreement:first.conflictPairs.join()===second.conflictPairs.join(),
  duplicateStressLost:first.anchors.filter(a=>!scores[3].anchors.includes(a)),
}));
