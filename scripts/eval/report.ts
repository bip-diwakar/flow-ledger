import { markdown } from "./markdown";
import { readFileSync } from "node:fs";
import { evaluate } from "./results";
const scores = evaluate(readFileSync(0,"utf8"));
if (process.argv.includes("--markdown")) {
  console.log(markdown(scores));
} else {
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
}
