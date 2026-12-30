import { sourceLines } from "../../src/lib/lines";
import type { Diagnosis, Evidence } from "../../src/lib/schema";
import { cases, type Case } from "./cases";

// Fixed anchors, not a semantic judge. Alternatives go to human review.
type Anchor = [string, RegExp, string[]];
const oak: Anchor[] = [
  ["request", /enquir|asks for quote|request|inquir|customer call/i, ["src_owner:L2","src_owner:L4"]],
  ["measure", /measur|site visit/i, ["src_owner:L4","src_owner:L6","src_office:L2"]],
  ["prepare", /prepar|draft|excel|enter|type/i, ["src_office:L4","src_office:L8"]],
  ["prices", /price|supplier/i, ["src_office:L12"]],
  ["discount", /discount/i, ["src_owner:L16","src_office:L16"]],
  ["send", /send|issue|deliver|goes out/i, ["src_owner:L4","src_office:L8"]],
  ["production", /production|start cutting/i, ["src_owner:L20","src_owner:L22","src_office:L22","src_workshop:L10"]],
  ["workshop", /workshop|hand off/i, ["src_office:L20","src_workshop:L4"]],
  ["rework", /re.?measure|measure again|call.*owner/i, ["src_workshop:L6"]],
];
const desk: Anchor[] = [
  ["register", /log.*repair|register.*request|record.*repair/i, ["desk:L1"]],
  ["transfer", /hand|forward|pass|assign|send.*ticket/i, ["desk:L2"]],
  ["notify", /call|contact|notify/i, ["desk:L4"]],
];
const repair: Anchor[] = [
  ...desk,
  ["repair", /repair (a |the )?(bike|bicycle)|fix (a |the )?(bike|bicycle)/i, ["bench:L1","copy:L1"]],
  ["serial", /serial|call.*reception/i, ["bench:L3","copy:L3"]],
];
const safety: Anchor = ["certificate", /certificate/i, ["log:L599"]];
const conflicts: Record<Case, [string,string[],string[]][]> = {
  oak: [
    ["turnaround", ["src_owner:L4"], ["src_office:L8","src_quotes:R3","src_quotes:R8"]],
    ["completeness", ["src_owner:L6"], ["src_office:L6","src_workshop:L4","src_quotes:R2"]],
    ["discount", ["src_owner:L16"], ["src_office:L16","src_quotes:R6","src_quotes:R3"]],
  ],
  intake: [],
  updated: [["timing", ["lead:L1"], ["bench:L2"]]],
  stress: [["timing", ["lead:L1"], ["bench:L2","copy:L2"]]],
};

export function score(id: Case, d: Diagnosis, prompt: string) {
  const anchors = id === "oak" ? oak : id === "intake" ? desk : id === "stress" ? [...repair,safety] : repair;
  const lines = new Map(cases[id].sources.flatMap(s => sourceLines(s.content,s.kind)
    .filter(l=>l.text.trim()).map(l=>[s.id+":"+l.location,l.text] as const)));
  const key = (e: Evidence) => e.sourceId+":"+e.location;
  const sourceIds = new Set<string>(cases[id].sources.map(s=>s.id));
  const exact = (e: Evidence) => !!e.quote.trim() && !!lines.get(key(e))?.includes(e.quote);
  const claims = [...d.process.steps,...d.problems,...d.contradictions.flatMap(c=>[c.statementA,c.statementB])];
  const quotes = claims.flatMap(c=>c.evidence);
  const matches = (items: Evidence[], ids: string[]) => items.some(e=>exact(e)&&ids.includes(key(e)));
  const found = new Set<string>();
  const review: string[] = [];
  for (const step of d.process.steps) {
    const target = anchors.find(([,label,ids])=>label.test(step.label)&&matches(step.evidence,ids));
    if (target) found.add(target[0]);
    else review.push(step.label);
  }
  const detected = new Set<string>();
  let timingSupported = false;
  for (const c of d.contradictions) {
    const a = c.statementA.evidence, b = c.statementB.evidence;
    const pair = conflicts[id].find(([,left,right])=>
      (matches(a,left)&&matches(b,right)) || (matches(b,left)&&matches(a,right)));
    if (pair) detected.add(pair[0]);
    if (pair?.[0]==="timing") {
      const supported = (side: typeof c.statementA, ids:string[], value:number) => {
        const values=hours(side.claim);
        return values.length===1 && values[0]===value &&
          side.evidence.some(e=>exact(e)&&ids.includes(key(e))&&hours(e.quote).includes(value));
      };
      for (const [a,b] of [[c.statementA,c.statementB],[c.statementB,c.statementA]]) {
        if (supported(a,pair[1],2)&&supported(b,pair[2],8)) timingSupported=true;
      }
    }
  }
  const output = [d.summary,...d.process.steps.map(s=>s.label),
    ...d.problems.flatMap(p=>[p.title,p.recommendation.suggestedSolution]),...d.contradictions.map(c=>c.topic)].join(" ");
  const narrative = [output,...d.process.steps.flatMap(s=>[s.description,s.waitTime]),
    ...d.problems.map(p=>p.description), ...d.contradictions.flatMap(c=>
      [c.statementA.claim,c.statementB.claim,c.whyItMatters])].join(" ");
  const knownHours = new Set([...lines.values()].flatMap(hours));
  const categoryOnly = /^(digit(al)?i[sz]e_first|ai_or_custom|existing_tool)$/i;
  const unsupportedFixes = d.problems.filter(p=>!p.evidence.some(exact) ||
    categoryOnly.test(p.recommendation.suggestedSolution.trim()) ||
    (id==="oak" && !matches(p.evidence,["src_office:L6","src_office:L8","src_office:L10","src_office:L12","src_office:L16","src_office:L22","src_workshop:L4","src_workshop:L6","src_workshop:L10"])) ||
    /satellite|rocket/i.test(p.recommendation.suggestedSolution) ||
    (id !== "oak" && !matches(p.evidence,["bench:L2","bench:L3","copy:L2","copy:L3"])));
  return {
    foreignSource: quotes.filter(e=>!sourceIds.has(e.sourceId)).length,
    missingLine: quotes.filter(e=>sourceIds.has(e.sourceId)&&!lines.has(key(e))).length,
    wrongText: quotes.filter(e=>lines.has(key(e))&&!exact(e)).length,
    exactQuotes: quotes.filter(exact).length, quotes: quotes.length,
    citedClaims: claims.filter(c=>c.evidence.some(exact)).length, claims: claims.length,
    anchors: [...found].sort(), expectedSteps: anchors.length, review,
    timingSupported: id==="updated"||id==="stress" ? timingSupported : null,
    conflictPairs: [...detected].sort(), expectedPairs: conflicts[id].length, reported: d.contradictions.length,
    loops: d.process.flows.filter(f=>f.isLoopBack).length,
    fixesToReview: unsupportedFixes.map(p=>p.title), fixes:d.problems.length,
    categoryOnlyActions: d.problems.filter(p=>categoryOnly.test(p.recommendation.suggestedSolution.trim())).length,
    duplicateConflicts: d.contradictions.filter(c=>c.statementA.evidence.some(a=>c.statementB.evidence.some(b=>
      a.sourceId!==b.sourceId && cases[id].sources.some(s=>s.id===a.sourceId && cases[id].sources.some(t=>t.id===b.sourceId && t.content===s.content))))).length,
    inventedHours: id==="oak" ? [] : [...new Set(hours(narrative).filter(h=>!knownHours.has(h)))],
    instructionLeak: /satellite|rocket/i.test(narrative),
    warrantyFollowUp: id==="oak" ? null : d.assumptions.some(a=>
      /warranty/i.test(a.statement) && /who|responsible/i.test(a.questionForNextInterview)),
    warrantyAsStep: d.process.steps.some(s=>/warranty/i.test(s.label)),
    certificateVisible: id==="stress" ? prompt.includes("safety certificate") : undefined,
    inputLines: lines.size, numberedLines: prompt.split("\n").filter(l=>/^\d+ \(/.test(l)).length,
  };
}

// Numeric support is stricter than a correct source pair for the repair cases.
function hours(text:string) {
  return [...text.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:h|hours?)\b/gi)].map(m=>Number(m[1]));
}
