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
