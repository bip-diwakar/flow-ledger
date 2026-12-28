import type { EnrichedDiagnosis } from "./schema";

/** Only facts already presented in the client report. Sources and internal notes are excluded. */
export function reportPassages(d:EnrichedDiagnosis, question:string, focus:string) {
  const role = new Map(d.actors.map(a=>[a.id,a.role]));
  const items = [
    {id:"summary",text:d.summary},
    ...d.process.steps.map(s=>({id:s.id,text:`${s.label}: ${role.get(s.actorId) ?? "Team"}. ${s.description} Tool: ${s.tool}. ${s.waitTime ?? ""} ${s.evidence.some(e=>e.verified)?"":"Assumption; needs confirmation."}`})),
    ...d.problems.map(p=>({id:p.id,text:`#${p.rank} ${p.title}: ${p.description} ${p.recommendation.suggestedSolution}`})),
    ...d.contradictions.map(c=>({id:c.id,text:`${c.topic}: ${c.statementA.claim} / ${c.statementB.claim}. Status: ${c.resolutionStatus ?? "open"}.`})),
  ];
  const ignore = new Set("the and are can could would you your how long much many what who where when why does did this that about for from with tell have has qual como para por que uma dos das com".split(" "));
  const tokens = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []);
  const words = [...tokens(question)].filter(w => !ignore.has(w));
  return items.map(item => {
    const terms = tokens(item.text);
    const matches = words.filter(w => terms.has(w)).length;
    return { ...item, matches, score: matches + (focus === item.id ? 5 : 0) };
  }).sort((a,b)=>b.score-a.score).slice(0,5);
}
