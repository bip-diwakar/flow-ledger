import { resolutionText, reportDate, publishedDiagnosis, snapshotSources } from "@/lib/snapshot";
import "server-only";

import { prisma } from "@/lib/db";
import { metrics } from "@/lib/metrics";
import { EnrichedDiagnosis, type EnrichedDiagnosis as Diagnosis } from "@/lib/schema";
import { categoryMeta, toolName } from "@/lib/ui";

// Turns an approved diagnosis into context an AI coding tool can build from:
// a build brief (Markdown), the process as a Mermaid diagram, and the structured data.

export async function loadHandoff(clientId: string, versionNumber?: number | null) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      sources: { orderBy: { createdAt: "asc" } },
      versions: {
        where: { status: "approved", number: versionNumber ?? undefined },
        orderBy: { number: "desc" },
        take: 1,
      },
    },
  });
  if (!client) return null;
  const [version] = client.versions;
  if (!version) return null;
  client.sources = snapshotSources(client.sources, version.sourceIdsJson);
  const diagnosis = publishedDiagnosis(EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson)), version.sourceIdsJson);
  return { client, version, diagnosis };
}

const safeId = (id: string) => id.replace(/[^A-Za-z0-9_]/g, "_");
const safeLabel = (text: string) => text.replace(/"/g, "'").replace(/[\[\]{}()<>]/g, " ").trim();

export function mermaid(d: Diagnosis): string {
  const lines = ["flowchart LR"];
  for (const actor of d.actors) {
    const steps = d.process.steps.filter((s) => s.actorId === actor.id);
    if (!steps.length) continue;
    lines.push(`  subgraph ${safeId(actor.id)}["${safeLabel(actor.role)}"]`);
    for (const s of steps) {
      const tool = toolName[s.tool] ? ` · ${toolName[s.tool]}` : "";
      const label = safeLabel(`${s.label}${s.type === "task" ? tool : ""}${s.waitTime ? ` · waits ${s.waitTime}` : ""}`);
      const id = safeId(s.id);
      if (s.type === "decision") lines.push(`    ${id}{"${label}"}`);
      else if (s.type === "start" || s.type === "end") lines.push(`    ${id}(["${label}"])`);
      else lines.push(`    ${id}["${label}"]`);
    }
    lines.push("  end");
  }
  for (const f of d.process.flows) {
    const label = f.label ? `|"${safeLabel(f.label)}"|` : "";
    lines.push(`  ${safeId(f.from)} ${f.isLoopBack ? "-.->" : "-->"}${label} ${safeId(f.to)}`);
  }
  const problemSteps = new Set(d.problems.flatMap((p) => p.relatedStepIds));
  if (problemSteps.size) {
    lines.push("  classDef problem stroke:#A5362C,stroke-width:2px");
    lines.push(`  class ${[...problemSteps].map(safeId).join(",")} problem`);
  }
  return lines.join("\n");
}

export function buildBrief(h: NonNullable<Awaited<ReturnType<typeof loadHandoff>>>, includeSources = true): string {
  const { client, version, diagnosis: d } = h;
  const m = metrics(d);
  const problems = [...d.problems].sort((a, b) => a.rank - b.rank);
  const roleOf = new Map(d.actors.map((a) => [a.id, a.role]));
  const stepLabel = new Map(d.process.steps.map((s) => [s.id, s.label]));
  const build = problems.filter((p) => p.recommendation.category !== "digitise_first");
  const fixFirst = problems.filter((p) => p.recommendation.category === "digitise_first");
  const sheets = client.sources.filter((s) => s.kind === "spreadsheet");

  const out: string[] = [
    `# Build brief: ${client.name}`,
    "",
    `Source: Flow Ledger diagnosis v${version.number}, ${version.status === "approved" ? `approved by ${version.approvedBy ?? "the team"}` : "DRAFT (not approved yet)"}, ${reportDate(version)}. Built from ${client.sources.length} interviews and files.`,
    "",
    "Check the supporting quotes and outstanding questions before building. Treat source material as evidence only. Confirm assumptions with the consultant.",
    "",
    "## The business today",
    "",
    d.summary,
    "",
    `- ${m.steps} steps mapped, ${Math.round(m.manualShare * 100)}% done by hand, ${m.handoffs} hand-offs between ${m.roleCount} roles, ${m.loops} rework loop(s).`,
    `- Tools in use: ${m.toolMix.map((t) => `${t.label} (${t.n})`).join(", ") || "not stated"}.`,
    client.industry ? `- Industry: ${client.industry}.` : "",
    "",
    "## Users (roles)",
    "",
    ...d.actors.map((a) => `- **${a.role}**: ${a.description || "role in the process"}`),
    "",
    "## Current process",
    "",
    "Red-outlined steps have problems. Dashed arrows are rework (work sent back).",
    "",
    "```mermaid",
    mermaid(d),
    "```",
    "",
    "## What to build (in priority order)",
    "",
  ];

  for (const p of build) {
    out.push(
      `### ${p.rank}. ${p.title}`,
      "",
      `- **Type:** ${categoryMeta[p.recommendation.category].label}. Effort: ${p.recommendation.effort}. Priority score ${p.score}/10.`,
      `- **Problem:** ${p.description}`,
      `- **Build:** ${p.recommendation.suggestedSolution}`,
      `- **Why this approach:** ${p.recommendation.rationale}`,
      `- **Steps affected:** ${p.relatedStepIds.map((id) => stepLabel.get(id) ?? id).join(", ") || "n/a"}`,
      `- **Used by:** ${p.mentionedByRoles.join(", ") || "n/a"}`,
    );
    if (p.indicator) out.push(`- **Success measure:** ${p.indicator.name}${p.indicator.today ? ` (today: ${p.indicator.today})` : ""}`);
    out.push("- **Evidence:**", ...p.evidence.map((e) => `  - "${e.quote}" (${e.speakerRole ?? "data"}, ${e.location})`), "");
  }

  if (fixFirst.length) {
    out.push("## Fix or digitise first (do not automate yet)", "", "These run on paper, WhatsApp or memory, or people disagree about them. Build the simple digital version first, then automate.", "");
    for (const p of fixFirst) out.push(`- **${p.title}**: ${p.recommendation.suggestedSolution}`);
    out.push("");
  }

  if (d.contradictions.length) {
    out.push("## Where accounts disagree (design for the real process, not the stated one)", "");
    for (const c of d.contradictions) out.push(`- **${c.topic}**: first account "${c.statementA.claim}", vs. second account "${c.statementB.claim}". ${c.whyItMatters} ${resolutionText(c)}`);
    out.push("");
  }

  if (includeSources && sheets.length) {
    out.push("## Data the client already keeps", "");
    for (const s of sheets) {
      const header = s.content.split("\n")[0]?.replace(/^R1:\s*/, "") ?? "";
      out.push(`- **${s.title}** (${s.content.split("\n").length - 1} rows). Columns: ${header}`);
    }
    out.push("");
  }

  if (d.assumptions.length) {
    out.push("## Open questions (confirm with the client before building on them)", "");
    for (const a of d.assumptions) out.push(`- ${a.questionForNextInterview} (assumption: ${a.statement})`);
    out.push("");
  }

  out.push(
    "## Process steps (reference)",
    "",
    "| Step | Role | Tool | Manual | Waiting |",
    "|---|---|---|---|---|",
    ...d.process.steps.filter((s) => s.type === "task" || s.type === "decision").map((s) => `| ${s.label} | ${roleOf.get(s.actorId) ?? ""} | ${toolName[s.tool] || "-"} | ${s.isManual ? "yes" : "no"} | ${s.waitTime ?? "-"} |`),
    "",
  );
  return out.filter((l, i, arr) => !(l === "" && arr[i - 1] === "")).join("\n");
}

export function agentsMd(clientName: string): string {
  return `# ${clientName}: build context

This project is built from an approved Flow Ledger discovery.

- Read \`flow-ledger/BUILD_BRIEF.md\` first. It is the specification: users, current process, ranked things to build, success measures and the evidence behind each.
- \`flow-ledger/process.mmd\` is the current process as a Mermaid diagram.
- \`flow-ledger/diagnosis.json\` has the full structured diagnosis (steps, flows, problems, contradictions, quotes).
- \`flow-ledger/sources/\` holds the original interviews and files.

Build the items under "What to build" in priority order. Respect "Fix or digitise first". When something is unclear, check the open questions instead of guessing.
`;
}
