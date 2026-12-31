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
