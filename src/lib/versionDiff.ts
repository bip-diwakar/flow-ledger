import { ChangeSummary, type EnrichedDiagnosis as EnrichedType, type ChangeSummary as ChangeSummaryType } from "./schema";

function modified<T extends {id:string}>(before:T[], after:T[]) {
  const prior = new Map(before.map(item=>[item.id,JSON.stringify(item)]));
  return after.filter(item=>prior.has(item.id) && prior.get(item.id)!==JSON.stringify(item));
}

export function diff(previous: EnrichedType | null, next: EnrichedType): ChangeSummaryType {
  const prevSteps = new Map(previous?.process.steps.map((s) => [s.id, s]) ?? []);
  const nextSteps = new Map(next.process.steps.map((s) => [s.id, s]));
  const prevC = new Set(previous?.contradictions.map((c) => c.id) ?? []);
  const nextC = new Set(next.contradictions.map((c) => c.id));
  const prevP = new Map(previous?.problems.map((p) => [p.id, p]) ?? []);
  const nextP = new Set(next.problems.map((p) => p.id));
  const prevA = new Set(previous?.assumptions.map((a) => a.id) ?? []);
  const nextA = new Set(next.assumptions.map((a) => a.id));

  const stepsAdded = [...nextSteps.keys()].filter((id) => !prevSteps.has(id));
  const stepsRemoved = [...prevSteps.keys()].filter((id) => !nextSteps.has(id));
  const stepsRelabelled = [...nextSteps.values()]
    .filter((s) => prevSteps.has(s.id) && prevSteps.get(s.id)!.label !== s.label)
    .map((s) => ({ id: s.id, from: prevSteps.get(s.id)!.label, to: s.label }));
  const contradictionsAdded = next.contradictions.filter((c) => !prevC.has(c.id)).map((c) => c.id);
  const contradictionsRemoved = [...prevC].filter((id) => !nextC.has(id));
  const problemsAdded = next.problems.filter((p) => !prevP.has(p.id)).map((p) => p.id);
  const problemsRemoved = [...prevP.keys()].filter((id) => !nextP.has(id));
  const rankChanges = next.problems
    .filter((p) => prevP.has(p.id) && prevP.get(p.id)!.rank !== p.rank)
    .map((p) => ({ id: p.id, title: p.title, from: prevP.get(p.id)!.rank, to: p.rank }));
  const assumptionsAdded = [...nextA].filter((id) => !prevA.has(id));
  const assumptionsRemoved = [...prevA].filter((id) => !nextA.has(id));

  const lines: string[] = [];
  if (!previous) {
    lines.push(`First diagnosis: ${next.process.steps.length} steps, ${next.contradictions.length} contradictions, ${next.problems.length} problems`);
  } else {
    const routes = (d:EnrichedType) => d.process.flows.map(f=>JSON.stringify([f.from,f.to,f.label,f.isLoopBack])).sort();
    if (JSON.stringify(routes(previous)) !== JSON.stringify(routes(next))) lines.push("Process connections changed");
    if (JSON.stringify(previous.actors)!==JSON.stringify(next.actors)) lines.push("Roles changed");
    if (previous.process.name!==next.process.name) lines.push("Process renamed");
    for (const change of stepsRelabelled) lines.push(`Renamed “${change.from}” to “${change.to}”`);
    const changed = modified(previous.process.steps,next.process.steps).filter(s=>prevSteps.get(s.id)?.label===s.label);
    if (changed.length) lines.push("Updated steps · "+changed.map(s=>s.label).join(", "));
    for (const c of modified(previous.contradictions,next.contradictions)) lines.push("Updated disagreement · "+c.topic);
    for (const p of modified(previous.problems,next.problems)) lines.push("Updated priority · "+p.title);
    if (modified(previous.assumptions,next.assumptions).length) lines.push("Open questions revised");
    if (contradictionsRemoved.length) {
      const names = previous.contradictions.filter((c) => contradictionsRemoved.includes(c.id)).map((c) => c.topic);
      lines.push(`−${names.length} disagreement${names.length > 1 ? "s" : ""}: ${names.join(", ")}`);
    }
    if (problemsRemoved.length) lines.push(`−${problemsRemoved.length} problems`);
    if (assumptionsRemoved.length) lines.push(`−${assumptionsRemoved.length} open questions`);
    if (stepsAdded.length) lines.push(`+${stepsAdded.length} step${stepsAdded.length > 1 ? "s" : ""}`);
    if (stepsRemoved.length) lines.push(`−${stepsRemoved.length} step${stepsRemoved.length > 1 ? "s" : ""}`);
    if (contradictionsAdded.length) {
      const names = next.contradictions.filter((c) => contradictionsAdded.includes(c.id)).map((c) => c.topic);
      lines.push(`+${names.length} contradiction${names.length > 1 ? "s" : ""}: ${names.join(", ")}`);
    }
    if (problemsAdded.length) lines.push(`+${problemsAdded.length} problem${problemsAdded.length > 1 ? "s" : ""} to automate`);
    const top = next.problems[0];
    if (top && (!prevP.has(top.id) || prevP.get(top.id)!.rank !== 1)) lines.push(`"${top.title}" is now #1`);
    if (assumptionsAdded.length) lines.push(`+${assumptionsAdded.length} open question${assumptionsAdded.length > 1 ? "s" : ""}`);
    if (!lines.length) lines.push(previous.summary===next.summary ? "No diagnosis changes" : "Summary updated");
  }

  return ChangeSummary.parse({
    lines,
    stepsAdded,
    stepsRemoved,
    stepsRelabelled,
    contradictionsAdded,
    contradictionsRemoved,
    problemsAdded,
    problemsRemoved,
    rankChanges,
    assumptionsAdded,
    assumptionsRemoved,
  });
}

