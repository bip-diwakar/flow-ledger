import type { EnrichedDiagnosis } from "./schema";

export function snapshotIds(json: string): string[] {
  try {
    const ids: unknown = JSON.parse(json);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function snapshotSources<T extends { id: string }>(sources: T[], json: string): T[] {
  const ids = new Set(snapshotIds(json));
  return sources.filter(source => ids.has(source.id));
}

export function assertConnected(process: {
  steps: { id: string; type: string }[];
  flows: { from: string; to: string }[];
}) {
  const { steps, flows } = process;
  const ids = new Set(steps.map(step => step.id));
  function reachable(reverse: boolean) {
    const queue = steps.filter(s => s.type === (reverse ? "end" : "start")).map(s => s.id);
    const visited = new Set(queue);
    for (const id of queue) {
      for (const edge of flows) {
        const [from, to] = reverse ? [edge.to, edge.from] : [edge.from, edge.to];
        if (from === id && !visited.has(to)) {
          visited.add(to);
          queue.push(to);
        }
      }
    }
    return visited.size === ids.size;
  }
  if (!ids.size || ids.size !== steps.length || flows.some(f => !ids.has(f.from) || !ids.has(f.to)) || !reachable(false) || !reachable(true)) {
    throw new Error("This change would disconnect the process. Every step needs a path from a start to an end.");
  }
}

export function markStepAssumptions(d: EnrichedDiagnosis) {
  const prefix = "review_step:";
  d.assumptions = d.assumptions.filter(a => !a.id.startsWith(prefix));
  for (const step of d.process.steps.filter(s => !s.evidence.some(e => e.verified))) {
    d.assumptions.push({
      id: prefix + step.id, statement: step.label, basis: "Step needs a verified source.",
      questionForNextInterview: `Can you walk me through “${step.label}” and show a record or example?`,
      editedBy: null,
    });
  }
  return d;
}

export function scopeDiagnosis(d: EnrichedDiagnosis, json: string) {
  return filterEvidence(d, json, false);
}

export function publishedDiagnosis(d: EnrichedDiagnosis, json: string) {
  return filterEvidence(d, json, true);
}

function filterEvidence(d: EnrichedDiagnosis, json: string, publishing: boolean) {
  const ids = new Set(snapshotIds(json));
  for (const item of [...d.process.steps, ...d.problems,
    ...d.contradictions.flatMap(c => [c.statementA, c.statementB])]) {
    const original = item.evidence;
    item.evidence = original.filter(e => ids.has(e.sourceId) && (!publishing || (e.verified && e.quote.trim()))).map(e => ({
      ...e, location: publishing ? e.matchedLocation || e.location : e.location,
    }));
    if (publishing && "scoreBreakdown" in item && !item.evidence.length) item.scoreBreakdown.evidenceBonus = 0;
    // Local diagnoses can repeat the verbatim quote as the claim.
    if ("claim" in item && original.some(e => e.quote.trim() === item.claim.trim()) &&
        !item.evidence.some(e => e.quote.trim() === item.claim.trim())) {
      item.claim = "Account awaiting verification";
    }
  }
  return markStepAssumptions(d);
}

export function resolutionText(c: EnrichedDiagnosis["contradictions"][number]) {
  const status = c.resolutionStatus ?? "open";
  const label = { open: "Open", both_true: "Both accounts apply", confirmed_by_data: "Confirmed by data", resolved: "Resolved" }[status];
  return [label, c.resolutionNote, status === "open" ? c.questionToResolve : null].filter(Boolean).join(" · ");
}

export function accountLabels(c: {
  statementA: { evidence: { speakerRole: string | null }[] };
  statementB: { evidence: { speakerRole: string | null }[] };
}): [string, string] {
  const label = (items: { speakerRole: string | null }[], fallback: string) => {
    const roles = [...new Set(items.map(e => e.speakerRole?.trim() || "Data"))];
    return roles.length ? roles.join(" · ") : fallback;
  };
  return [label(c.statementA.evidence, "First account"), label(c.statementB.evidence, "Second account")];
}

export function exportSlug(name: string, fallback = "diagnosis"): string {
  const clean = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return clean || fallback;
}

export function reportDate(v: { status: string; createdAt: Date; approvedAt?: Date | null }) {
  const date = v.status === "approved" ? v.approvedAt : v.createdAt;
  return date?.toISOString().slice(0, 10) ?? "Approval date unavailable";
}
