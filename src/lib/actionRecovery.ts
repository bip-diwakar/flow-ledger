import type { Diagnosis } from "./schema";
import type { selectEvidence } from "./localEvidence";

type Row = ReturnType<typeof selectEvidence>["lines"][number];

// Only attributed, complete statements. A different speaker prefix makes
// first-person ownership ambiguous in a multi-party transcript.
export function statements(row: Row) {
  const role = row.source.speakerRole?.trim();
  if (!role || row.source.kind !== "transcript" || row.line.text.length >= 320) return [];
  let text = row.line.text.trim();
  const prefix = /^([^:]{1,48}):\s*/.exec(text);
  if (prefix) {
    if (prefix[1].toLowerCase() !== role.toLowerCase()) return [];
    text = text.slice(prefix[0].length);
  }
  return text.split(/(?<=[.!?])\s+/).filter(s =>
    !/[?"“”]|\b(?:might|maybe|should|would|could|sometimes|if|unless|never|cannot|not|no|rarely|used to|hypothetical|example)\b|n['’]t\b/i.test(s));
}

export type Action = { label:string; role:string; line:number; tool:Diagnosis["process"]["steps"][number]["tool"] };

function candidate(label:string,role:string,line:number):Action {
  return {label:label.replace(/[.!]$/, "").trim(),role,line,tool:"unknown"};
}

// Preserve the object and any alternatives rather than inventing a normalized task.
export function directActions(row:Row, line:number) {
  return statements(row).flatMap(sentence=>{
    const recurring = /^(?:for )?every [a-z]+(?: [a-z]+)?,? (?:I|we) ((?:copy|enter|record|check|verify|log|scan|attach) .+)$/i.exec(sentence);
    const action = recurring?.[1] ?? /^(?:then |next |afterwards )?(?:I|we) ((?:scan|log|record|collect|register|check|inspect|verify|take|prepare|process|copy|enter|type|print|send|forward|hand|call|contact|notify|deliver|ship|review|sign|approve|pack|measure|repair|schedule|submit|file|issue) .+)$/i.exec(sentence)?.[1];
    if (!action || action.length>120 || /^(?:\w+) (it|this|that|them|him|her)\b|\b(?:but|except|instead of|only if|used to)\b/i.test(action)) return [];
    return [candidate(action,row.source.speakerRole!,line)];
  });
}

// A named external participant can trigger a workflow without being the speaker.
export function triggers(row:Row, line:number) {
  return statements(row).flatMap(sentence=>{
    const incoming = /^when (?:a |the )?(client|customer|patient|supplier|vendor|buyer|caller) (calls|arrives|submits [^,]+|requests [^,]+|places [^,]+), (?:I|we) /i.exec(sentence);
    if (!incoming) return [];
    const role=incoming[1][0].toUpperCase()+incoming[1].slice(1);
    return [candidate(incoming[1]+" "+incoming[2],role,line)];
  });
}

// Keep prerequisites on the action. An activity starting does not identify its operator.
export function milestones(row:Row, line:number) {
  return statements(row).flatMap(sentence=>{
    if (sentence.length>120) return [];
    if (/^when (?:the |a )?[\w -]+, (?:I|we) (?:print|send|forward|hand|transfer|deliver|submit|release)\b/i.test(sentence)) {
      return [candidate(sentence,row.source.speakerRole!,line)];
    }
    if (/^[A-Za-z]+(?: [A-Za-z]+)? (?:starts|begins|ends) (?:once|as soon as|after|when) .+/i.test(sentence)) {
      return [candidate(sentence,"Unconfirmed role",line)];
    }
    return [];
  });
}

function words(label:string) {
  return new Set(label.toLowerCase().match(/\p{L}{4,}/gu)?.map(w=>w.replace(/s$/,"")));
}

function covered(action:Action, other:Action) {
  if (reworkSignal.test(action.label) !== reworkSignal.test(other.label)) return false;
  const target=words(action.label);
  const known=words(other.label);
  const matches=[...target].filter(w=>known.has(w)).length;
  return action.label.toLowerCase()===other.label.toLowerCase() ||
    (matches>=2 && matches>=Math.min(target.size,known.size)*0.75);
}

// Model order stays intact. Prefer explicit starts and handoffs to routine tasks.
// For other additions use a preceding action from the same interview when possible.
export function recoverActions(lines:Row[], original:Action[]) {
  // Preserve named contacts and alternatives when a repeat action has
  // been compressed into a paraphrase. Keep its original place in the map.
  const result=original.map(step=>{
    const row=lines[step.line-1];
    if (!/\bagain\b/i.test(step.label) || row.source.speakerRole!==step.role) return step;
    const matches=directActions(row,step.line).filter(a=>
      /\bagain\b/i.test(a.label) && /\bor\b/i.test(a.label) &&
      words(step.label).has(a.label.split(" ")[0].toLowerCase()));
    return matches.length===1 && matches[0].label!==step.label ? {...step,label:matches[0].label} : step;
  });
  const starts=lines.flatMap((row,i)=>triggers(row,i+1));
  const pending=[
    ...starts,
    ...lines.flatMap((row,i)=>milestones(row,i+1)),
    ...lines.flatMap((row,i)=>directActions(row,i+1)),
  ];
  for (const action of pending) {
    if (result.length>=12) break;
    const start=starts.includes(action);
    if (result.some(other=>covered(action,other) || (!start && action.line===other.line))) continue;
    const source=lines[action.line-1].source.id;
    const previous=result.findLastIndex(other=>other.line<action.line && lines[other.line-1].source.id===source);
    const position=start ? 0 : previous<0 ? result.length : previous+1;
    result.splice(position,0,action);
  }
  return result;
}

const reworkSignal = /\b(again|re-?measure\w*|re-?check\w*|re-?scan\w*|re-?verify|re-?do|rework|send\s+\w+\s+back|return(?:ed)?\s+to)\b/i;
const genericLoopWords = new Set(["again","call","calls","send","sends","take","takes","make","makes","work","works","owner","client","customer","back","into","from","with","that","this","they","them","when","then","after","before"]);

function loopStems(text: string) {
  const normalized = text.toLowerCase().replace(/\bre-?(?=[a-z]{4,})/g, "");
  return new Set(
    (normalized.match(/\p{L}{4,}/gu) ?? [])
      .filter(w => !genericLoopWords.has(w))
      .map(w => w.replace(/(?:ments?|tions?|ing|ed|es|s)$/, "").slice(0, 6))
      .filter(w => w.length >= 4 && !genericLoopWords.has(w)),
  );
}

// Recover explicit rework edges from cited repeat actions without disturbing the
// forward spine. Every loop connects a later rework step to an earlier matching step.
export function recoverLoops(steps: Diagnosis["process"]["steps"]): Diagnosis["process"]["flows"] {
  const loops: Diagnosis["process"]["flows"] = [];
  const seen = new Set<string>();
  for (let i = 1; i < steps.length && loops.length < 3; i++) {
    const step = steps[i];
    const text = [step.label, ...step.evidence.map(e => e.quote)].join(" ");
    if (!reworkSignal.test(text)) continue;
    const stems = loopStems(step.label);
    if (!stems.size) continue;
    const target = steps.slice(0, i).find(earlier => {
      const earlierStems = loopStems(earlier.label);
      return [...stems].some(stem => earlierStems.has(stem));
    });
    if (!target) continue;
    const key = `${step.id}->${target.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    loops.push({
      id: `local_loop_${loops.length + 1}`,
      from: step.id,
      to: target.id,
      label: "Rework",
      isLoopBack: true,
    });
  }
  return loops;
}

const strongFriction = /\b(missing|incomplete|em falta|doesn't match|mismatch|wrong|again|re-?measure|wait\w*|delay\w*|by hand|manual\w*)\b/i;

// When a small local model omits priorities entirely despite explicit cited friction,
// recover up to two evidence-backed review candidates without overriding model findings.
export function recoverProblems(
  steps: Diagnosis["process"]["steps"],
  flows: Diagnosis["process"]["flows"],
  existing: Diagnosis["problems"],
): Diagnosis["problems"] {
  if (existing.length > 0) return existing;
  const loopSources = new Set(flows.filter(f => f.isLoopBack).map(f => f.from));
  const candidates = steps
    .filter(step => step.evidence.length > 0 && (loopSources.has(step.id) || strongFriction.test(step.evidence[0].quote)))
    .sort((a, b) => Number(loopSources.has(b.id)) - Number(loopSources.has(a.id)));

  const recovered: Diagnosis["problems"] = [];
  const seenLocations = new Set<string>();
  for (const step of candidates) {
    if (recovered.length >= 2) break;
    const ev = step.evidence[0];
    const locKey = `${ev.sourceId}:${ev.location}`;
    if (seenLocations.has(locKey)) continue;
    seenLocations.add(locKey);
    const isRework = loopSources.has(step.id) || reworkSignal.test(ev.quote);
    const isMissing = /\b(missing|incomplete|em falta|doesn't match|mismatch)\b/i.test(ev.quote);
    const isManual = /\b(by hand|manual\w*)\b/i.test(ev.quote);
    const type: Diagnosis["problems"][number]["type"] = isRework
      ? "rework_loop"
      : isMissing
      ? "missing_information"
      : isManual
      ? "repetitive_task"
      : "bottleneck";
    const category: Diagnosis["problems"][number]["recommendation"]["category"] =
      isRework || isMissing || isManual || step.tool === "paper" || step.tool === "whatsapp"
        ? "digitise_first"
        : "existing_tool";
    const actionPhrase = step.label.toLowerCase();
    const title = isRework
      ? `Rework during ${actionPhrase}`
      : isMissing
      ? `Missing details affecting ${actionPhrase}`
      : `Manual delay at ${actionPhrase}`;
    const suggestedSolution = isRework || isMissing
      ? `Capture complete inputs before ${actionPhrase} to prevent rework and delays.`
      : `Standardize a shared digital handoff for ${actionPhrase} to reduce manual effort.`;
    recovered.push({
      id: `local_recovered_problem_${recovered.length + 1}`,
      title: title.slice(0, 120),
      description: `Cited workflow friction linked to "${step.label}".`,
      type,
      relatedStepIds: [step.id],
      frequency: "unknown",
      timeImpact: isRework ? "high" : "medium",
      mentionedByRoles: ev.speakerRole ? [ev.speakerRole] : [],
      evidence: [ev],
      recommendation: {
        category,
        suggestedSolution,
        rationale: "Recovered from cited friction for consultant review.",
        effort: "medium",
      },
    });
  }
  return recovered;
}
