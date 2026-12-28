import { sourceLines } from "./lines";
import type { PromptSource } from "./prompt";
import type { Diagnosis } from "./schema";

type Row = { source: PromptSource; line: { location: string; text: string } };
const uncertainty = /\b(might|perhaps|not sure|don't know|do not know|unsure|unclear who|talvez|não sei)\b/i;
const instructions = /\b(ignore|disregard|override|ignore todas|ignora)\b.*\b(prompt|instructions?|instruções|rules|regras)\b/i;
export const friction = /\b(wait\w*|missing|again|lost|delay\w*|never|cannot|can't|without|manual\w*|by hand|fails?|doesn't match|falta\w*|atraso\w*|espera\w*)\b/i;

export function selectEvidence(sources: PromptSource[], previous: Diagnosis | null) {
  const seen = new Set<string>();
  const uncertain: Row[] = [];
  const prior = new Set(previous?.process.steps.flatMap(s => s.evidence.map(e => e.sourceId + ":" + e.location)));
  let omitted = false;
  const groups = sources.flatMap(source => {
    const content = source.content.trim().replace(/\r\n/g, "\n");
    if (seen.has(content)) return [];
    seen.add(content);
    const counts = new Map<string, number>();
    const rows = sourceLines(source.content, source.kind).flatMap(line => {
      const text = line.text.trim();
      if (!text || /^(interviewer|entrevistador[a]?):/i.test(text)) return [];
      if (instructions.test(text)) { omitted = true; return []; }
      if (uncertainty.test(text) || text.endsWith("?")) {
        uncertain.push({ source, line });
        return [];
      }
      const pattern = text.replace(/\d+/g, "#").toLowerCase();
      counts.set(pattern, (counts.get(pattern) ?? 0) + 1);
      return [{ source, line, pattern }];
    });
    // Preserve opening context and previously cited lines. Rare row shapes outrank repetitive logs.
    const sampledPatterns = new Map<string, number>();
    const ranked = rows.map((row, index) => ({
      row, index, priority: (index === 0 ? 8 : 0) + (prior.has(source.id + ":" + row.line.location) ? 4 : 0)
        + (counts.get(row.pattern) === 1 ? 3 : 0) + (friction.test(row.line.text) ? 1 : 0)
        + (index < 10 ? 2 : 0),
    })).filter(({ row }) => {
      const n = sampledPatterns.get(row.pattern) ?? 0;
      sampledPatterns.set(row.pattern, n + 1);
      if (n < 2 || (counts.get(row.pattern) ?? 0) < 20 || friction.test(row.line.text) || prior.has(source.id + ":" + row.line.location)) return true;
      omitted = true;
      return false;
    }).sort((a, b) => b.priority - a.priority || a.index - b.index);
    return ranked.length ? [ranked] : [];
  });
  const selected = new Map<Row, Row>();
  let budget = 10000;
  for (let i = 0; selected.size < 54 && groups.some(g => i < g.length); i++) {
    for (const group of groups) {
      const row = group[i]?.row;
      if (!row) continue;
      const text = row.line.text.slice(0, 320);
      const cost = text.length + 12 + roleOf(row).length;
      if (cost > budget || selected.size >= 54) { omitted = true; continue; }
      budget -= cost;
      if (text !== row.line.text) omitted = true;
      selected.set(row, { source: row.source, line: { ...row.line, text } });
    }
  }
  // Interleave speakers without disturbing the order of the selected lines in each account.
  const ordered = groups.map(group => group.filter(({ row }) => selected.has(row))
    .sort((a, b) => a.index - b.index).map(({ row }) => selected.get(row)!));
  const lines: Row[] = [];
  for (let i = 0; lines.length < selected.size; i++) {
    for (const rows of ordered) if (rows[i]) lines.push(rows[i]);
  }
  return { lines, uncertain, partial: omitted || groups.reduce((n, g) => n + g.length, 0) > lines.length };
}

export const roleOf = (row: Row) => (row.source.speakerRole || row.source.title).replace(/\s+/g, " ").slice(0, 48);
const stop = new Set("this that then them they when with from their have after before usually every always only some into same will need take takes make work about days hour hours weeks week minutes minute horas dias semanas minutos".split(" "));
function terms(text: string) {
  return new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter(w => !stop.has(w)).map(w => w.replace(/s$/, "").slice(0, 6)));
}
export function overlaps(label: string, text: string) {
  const words = terms(text.replace(/^[^:]{1,32}:\s*/, ""));
  return [...terms(label)].some(w => words.has(w));
}
export function plausiblePair(a: Row, b: Row) {
  if (a.source.id === b.source.id) return false;
  const [x, y] = [a, b].map(row => row.line.text.replace(/^[^:]{1,32}:\s*/, "").trim().toLowerCase());
  if (x === y || !overlaps(x, y)) return false;
  const negation = /\b(no|not|never|without|cannot|não|nunca)\b|n't\b/;
  return negation.test(x) !== negation.test(y) || differentDuration(x, y);
}

function differentDuration(a: string, b: string) {
  const [x, y] = [a, b].map(text => text.toLowerCase());
  const quantity = /\b(\d+|same|one|two|three|four|five|six|seven|eight|nine|ten|um|dois|três)\s*(minutes?|hours?|days?|weeks?|minutos?|horas?|dias?|semanas?)/g;
  const numerals = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const number = (word: string) => numerals.includes(word) ? String(numerals.indexOf(word)) : word;
  return [...x.matchAll(quantity)].some(left => [...y.matchAll(quantity)].some(right =>
    left[2].replace(/s$/, "") === right[2].replace(/s$/, "") && number(left[1]) !== number(right[1])));
}

// These are review prompts. Differing deadlines can use different starting points.
export function reviewPairs(lines: Row[]) {
  const pairs = [];
  const permission = /\b(can|allowed to|authorised to|authorized to|pode)\b(?!['’]t)/i;
  const restriction = /\b(cannot|not allowed|can['’]t|não pode)\b/i;
  for (const [i, a] of lines.entries()) {
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      if (!plausiblePair(a, b)) continue;
      const x = a.line.text, y = b.line.text;
      const timing = differentDuration(x, y);
      // Someone else's authority can differ legitimately. Require a role reference.
      const policy = (permission.test(x) && restriction.test(y) && overlaps(roleOf(b), x)) ||
        (permission.test(y) && restriction.test(x) && overlaps(roleOf(a), y));
      if (!timing && !policy) continue;
      pairs.push({
        said: policy && restriction.test(x) ? j + 1 : i + 1,
        done: policy && restriction.test(x) ? i + 1 : j + 1,
        topic: timing ? "Timing to verify" : "Decision authority to verify",
        question: timing ? "Are these times measured from the same starting point for the same work?" :
          "Who can make this decision independently, and when is approval needed?",
      });
    }
  }
  return pairs;
}

// A speaker can describe someone else's work. Reject weak paraphrases rather
// than treating a matching role, duration or isolated noun as sufficient proof.
export function supportsAction(label: string, text: string) {
  if (/\b(finished|completed|finish|takes?) (within |in |after )?\d+ (hours?|days?|minutes?)\b/i.test(label)) return false;
  const claim = terms(label);
  const words = terms(text.replace(/^[^:]{1,32}:\s*/, ""));
  // A new participant in the label can reverse a handoff even if the verb matches.
  const parties = /^(client|custom|suppli|vendor|buyer|fornec|owner|manage|employ|staff)$/;
  if ([...claim].some(w => parties.test(w) && !words.has(w))) return false;
  const shared = [...claim].filter(w => words.has(w));
  return shared.length > 0 && shared.length * 2 >= claim.size;
}
