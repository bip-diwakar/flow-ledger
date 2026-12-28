import { assertConnected, markStepAssumptions } from "@/lib/snapshot";
import "server-only";
import { diff } from "./versionDiff";
export { diff } from "./versionDiff";

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clientFacingAnalysisError } from "@/lib/analysisError";
import { AI_MODEL, AiNotConfiguredError, runStructured } from "@/lib/ai";
import { prisma } from "@/lib/db";
import { applyFixFirst, priorityScore } from "@/lib/fixFirst";
import { createVerifier, sourceLines } from "@/lib/lines";
import { makeLocalDiagnosis } from "@/lib/localDiagnosis";
import { localModel } from "@/lib/ollama";
import { buildPrompt, type PromptSource } from "@/lib/prompt";
import {
  Diagnosis,
  EnrichedDiagnosis,
  type Diagnosis as DiagnosisType,
  type EnrichedDiagnosis as EnrichedType,
  type Evidence,
} from "@/lib/schema";

// ---------- ranking ----------

const frequencyPoints = { daily: 3, weekly: 2, monthly: 1, rare: 0, unknown: 1 } as const;
const impactPoints = { high: 3, medium: 2, low: 1, unknown: 1 } as const;
const severityOrder = { high: 0, medium: 1, low: 2 } as const;

function enrich(raw: DiagnosisType, sources: Map<string, PromptSource>): EnrichedType {
  const stepIds = new Set(raw.process.steps.map((s) => s.id));
  const actorIds = new Set(raw.actors.map((a) => a.id));
  const actors = [...raw.actors];
  for (const step of raw.process.steps) {
    if (!actorIds.has(step.actorId)) {
      actors.push({ id: step.actorId, role: step.actorId.replace(/^actor_/, "").replace(/_/g, " "), description: "" });
      actorIds.add(step.actorId);
    }
  }
  const keep = (ids: string[]) => ids.filter((id) => stepIds.has(id));
  const verify = createVerifier(sources);
  const v = (list: Evidence[]) => list.map(verify);

  const contradictions = raw.contradictions.map((c) => ({
    ...c,
    statementA: { ...c.statementA, evidence: v(c.statementA.evidence) },
    statementB: { ...c.statementB, evidence: v(c.statementB.evidence) },
    relatedStepIds: keep(c.relatedStepIds),
    editedBy: null,
  }));

  const scored = raw.problems.map((p) => {
    const relatedStepIds = keep(p.relatedStepIds);
    const evidence = v(p.evidence);
    const breakdown = {
      frequency: frequencyPoints[p.frequency],
      timeImpact: impactPoints[p.timeImpact],
      mentions: Math.min(3, new Set(p.mentionedByRoles.map((r) => r.toLowerCase())).size),
      evidenceBonus: evidence.some((e) => e.verified) ? 1 : 0,
    };
    const linked = contradictions.filter((c) => c.relatedStepIds.some((id) => relatedStepIds.includes(id)));
    const severity = Math.min(...linked.map((c) => severityOrder[c.severity]), 3);

    const recommendation = applyFixFirst({
      recommendation: p.recommendation,
      linkedSteps: raw.process.steps.filter((s) => relatedStepIds.includes(s.id)),
      linkedContradictions: linked,
      text: [p.description, ...evidence.map((e) => e.quote)].join(" "),
    });

    return {
      ...p,
      relatedStepIds,
      recommendation,
      evidence,
      score: priorityScore(breakdown),
      scoreBreakdown: breakdown,
      severity,
      editedBy: null,
    };
  });
  scored.sort((a, b) => b.score - a.score || b.scoreBreakdown.evidenceBonus - a.scoreBreakdown.evidenceBonus || a.severity - b.severity || a.title.localeCompare(b.title));
  const problems = scored.map((p, index) => ({ ...p, rank: index + 1 }));

  const flows = raw.process.flows.filter((f) => stepIds.has(f.from) && stepIds.has(f.to));

  return EnrichedDiagnosis.parse({
    ...raw,
    actors,
    process: {
      ...raw.process,
      steps: raw.process.steps.map((s) => ({ ...s, evidence: v(s.evidence), editedBy: null })),
      flows,
    },
    contradictions,
    problems,
    assumptions: raw.assumptions.map((a) => ({ ...a, editedBy: null })),
  });
}


// ---------- demo cache (DEMO_CACHE=1 replays saved model output for the same sources) ----------

function cacheKey(sources: PromptSource[]): string {
  const h = createHash("sha256");
  for (const s of [...sources].sort((a, b) => a.title.localeCompare(b.title))) h.update(`${s.title}\n${s.content}\n---\n`);
  return h.digest("hex").slice(0, 24);
}
const cacheDir = () => (process.env.VERCEL ? join(tmpdir(), "demo-cache") : join(process.cwd(), "demo", "cache"));

// ---------- local heuristic fallback when CURSOR_API_KEY is not configured ----------

function localFallbackDiagnosis(
  clientName: string,
  sources: PromptSource[],
  because: "config" | "runtime" = "config",
): DiagnosisType {
  const liveNote =
    because === "config"
      ? "Check your AI connection before running a full analysis."
      : "The live model could not be started, so this version was built from the uploaded material.";
  const assumption =
    because === "config"
      ? "This provisional map was extracted locally because live AI is unavailable."
      : "This provisional map was extracted locally because the live model could not be started.";
  const rationale =
    because === "config"
      ? "Local fallback mode: verify exact handoff times and contradictions with live AI when available."
      : "Local fallback mode: the live model did not start. Verify handoff times and contradictions when analysis can reach the model.";
  const actorMap = new Map<string, { id: string; role: string; description: string }>();
  const ensureActor = (roleName: string) => {
    const clean = roleName.trim() || "Consultant";
    const id = "actor_" + clean.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!actorMap.has(id)) {
      actorMap.set(id, { id, role: clean, description: `${clean} participating in the workflow.` });
    }
    return id;
  };

  const detectTool = (text: string): DiagnosisType["process"]["steps"][number]["tool"] => {
    if (/\bwhatsapp\b/i.test(text)) return "whatsapp";
    if (/\b(paper|papel|handwritten|printed)\b/i.test(text)) return "paper";
    if (/\b(excel|spreadsheet|sheet|csv)\b/i.test(text)) return "excel";
    if (/\b(email|e-mail|gmail|outlook)\b/i.test(text)) return "email";
    if (/\b(phone|call|ligar)\b/i.test(text)) return "phone";
    if (/\b(drive|miro|clickup|software|crm|erp|tool|platform)\b/i.test(text)) return "software";
    return "in_person";
  };

  const steps: DiagnosisType["process"]["steps"] = [];
  const allQuotes: Array<{ sourceId: string; location: string; quote: string; speakerRole: string | null }> = [];

  for (const src of sources) {
    const role = src.speakerRole || (src.kind === "spreadsheet" ? "Data records" : "Operations");
    const actorId = ensureActor(role);
    const lines = sourceLines(src.content, src.kind).filter((l) => l.text.trim().length > 20);
    const picks = [lines[0], lines[Math.floor(lines.length / 3)], lines[Math.floor((lines.length * 2) / 3)]].filter(
      (x, idx, arr): x is (typeof lines)[number] => Boolean(x) && arr.findIndex((y) => y?.location === x?.location) === idx,
    );
    picks.slice(0, 2).forEach((line, idx) => {
      const snippet = line.text.slice(0, 220).trim();
      const ev = { sourceId: src.id, quote: snippet, location: line.location, speakerRole: src.speakerRole };
      allQuotes.push(ev);
      const tool = detectTool(snippet);
      steps.push({
        id: `step_${steps.length + 1}`,
        type: "task",
        label: idx === 0 ? `Capture ${src.title.slice(0, 24)}` : `Review & handoff (${role})`,
        description: snippet,
        actorId,
        tool,
        isManual: tool !== "software",
        waitTime: /\b(\d+\s*(?:to|-|–)\s*\d+\s*(?:days?|weeks?|hours?))\b/i.exec(snippet)?.[1] ?? null,
        evidence: [ev],
      });
    });
  }

  const firstActor = [...actorMap.values()][0]?.id ?? ensureActor("Operations");
  const lastActor = [...actorMap.values()].at(-1)?.id ?? firstActor;
  const firstEv = allQuotes[0] ? [allQuotes[0]] : [];
  const lastEv = allQuotes.at(-1) ? [allQuotes.at(-1)!] : firstEv;

  const fullSteps: DiagnosisType["process"]["steps"] = [
    {
      id: "step_start",
      type: "start",
      label: "Request received",
      description: `Initial trigger identified across ${clientName} sources.`,
      actorId: firstActor,
      tool: "in_person",
      isManual: true,
      waitTime: null,
      evidence: firstEv,
    },
    ...steps,
    {
      id: "step_end",
      type: "end",
      label: "Outcome delivered",
      description: `Completed workflow output for ${clientName}.`,
      actorId: lastActor,
      tool: "none",
      isManual: false,
      waitTime: null,
      evidence: lastEv,
    },
  ];

  const flows: DiagnosisType["process"]["flows"] = fullSteps.slice(1).map((s, idx) => ({
    id: `flow_${idx + 1}`,
    from: fullSteps[idx].id,
    to: s.id,
    label: null,
    isLoopBack: false,
  }));

  const taskSteps = fullSteps.filter((s) => s.type === "task");
  const manualStep = taskSteps.find((s) => s.isManual) ?? taskSteps[0];

  return Diagnosis.parse({
    summary: `Local provisional diagnosis for ${clientName} built from ${sources.length} source${sources.length === 1 ? "" : "s"}. ${liveNote}`,
    actors: [...actorMap.values()],
    process: {
      name: `${clientName} discovery workflow`,
      steps: fullSteps,
      flows,
    },
    contradictions: [],
    problems: manualStep
      ? [
          {
            id: "prob_manual_handoff",
            title: "Standardise manual handoff & information capture",
            type: "missing_information",
            description: `Uploaded sources indicate manual steps (${manualStep.tool.replace("_", " ")}) that should be verified and structured before automating.`,
            relatedStepIds: [manualStep.id],
            frequency: "weekly",
            timeImpact: "medium",
            mentionedByRoles: [...actorMap.values()].map((a) => a.role),
            evidence: manualStep.evidence,
            recommendation: {
              category: "digitise_first",
              suggestedSolution: "Map required fields into one shared intake checklist before introducing AI automation.",
              rationale,
              effort: "low",
            },
            indicator: { name: "End-to-end turnaround time", today: manualStep.waitTime },
          },
        ]
      : [],
    assumptions: [
      {
        id: "assump_local_mode",
        statement: assumption,
        basis: "Local offline heuristic extraction",
        questionForNextInterview: "Walk through each step in sequence and confirm where delays or conflicting accounts occur.",
      },
    ],
  });
}

// The model sometimes returns a valid but empty object (no steps, no findings). Treat that as
// a failed reply so runStructured asks again instead of saving an empty version.
const CompleteDiagnosis = Diagnosis.refine((d) => d.process.steps.length >= 2 && d.actors.length >= 1, {
  message: "The diagnosis is empty: map the process steps and actors from the material.",
});

// ---------- the run ----------

async function analyseOnce(clientId: string, trigger: { sourceId: string | null; by: string }) {
  const client = await prisma.client.findUniqueOrThrow({
    where: { id: clientId },
    include: { sources: { orderBy: { createdAt: "asc" } }, versions: { orderBy: { number: "desc" }, take: 1 } },
  });
  if (client.sources.length === 0) return null;

  const sources: PromptSource[] = client.sources.map((s) => ({
    id: s.id,
    kind: s.kind,
    title: s.title,
    speakerRole: s.speakerRole,
    content: s.content,
  }));
  const latest = client.versions[0] ?? null;
  const previous = latest ? EnrichedDiagnosis.parse(JSON.parse(latest.diagnosisJson)) : null;
  const started = Date.now();
  const model = localModel();
  let raw: DiagnosisType;
  let fromCache = false;
  let modelLabel = model ? `Ollama · ${model}` : AI_MODEL;

  if (model) {
    raw = await makeLocalDiagnosis(client.name, sources, previous);
  } else {
    const cacheDirectory = cacheDir();
    const cacheFile = join(cacheDirectory, `${cacheKey(sources)}.json`);
    if (process.env.DEMO_CACHE === "1" && existsSync(cacheFile)) {
      raw = Diagnosis.parse(JSON.parse(readFileSync(cacheFile, "utf8")));
      fromCache = true;
      modelLabel = `${modelLabel} (cached)`;
      await new Promise((resolve) => setTimeout(resolve, 1200));
    } else {
      const brief = client.briefJson ? briefAsText(client.briefJson) : null;
      const prompt = buildPrompt({ client, brief, sources, previous: previous ? stripEnrichment(previous) : null });
      try {
        raw = await runStructured(CompleteDiagnosis, prompt, { maxSteps: 1 });
        try {
          if (process.env.DEMO_CACHE === "1") {
            mkdirSync(cacheDirectory, { recursive: true });
            writeFileSync(cacheFile, JSON.stringify(raw, null, 2));
          }
        } catch {
          // The cache is optional; never fail an analysis because it cannot be written.
        }
      } catch (error) {
        if (!(error instanceof AiNotConfiguredError)) throw error;
        raw = localFallbackDiagnosis(client.name, sources, "config");
        modelLabel = "Guided fallback · no live AI";
      }
    }
  }

  const byId = new Map(sources.map((s) => [s.id, s]));
  const diagnosis = markStepAssumptions(enrich(raw, byId));
  if (model) assertConnected(diagnosis.process);
  const changes = diff(previous, diagnosis);

  return prisma.version.create({
    data: {
      clientId,
      number: (latest?.number ?? 0) + 1,
      status: "draft",
      diagnosisJson: JSON.stringify(diagnosis),
      changesJson: JSON.stringify(changes),
      sourceIdsJson: JSON.stringify(sources.map((s) => s.id)),
      triggerSourceId: trigger.sourceId,
      triggeredBy: trigger.by,
      model: modelLabel,
      durationMs: Date.now() - started,
      fromCache,
    },
  });
}

function stripEnrichment(d: EnrichedType): DiagnosisType {
  return Diagnosis.parse(JSON.parse(JSON.stringify(d)));
}

function briefAsText(json: string): string | null {
  try {
    const b = JSON.parse(json) as Record<string, unknown>;
    return Object.entries(b)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("; ") : String(v)}`)
      .join("\n");
  } catch {
    return null;
  }
}

// Shared across module copies in the same server process.
type AnalysisTrigger = { sourceId: string | null; by: string };
const g = globalThis as unknown as {
  __sdRunning?: Map<string, Promise<void>>;
  __sdPending?: Map<string, AnalysisTrigger>;
};
const running = (g.__sdRunning ??= new Map<string, Promise<void>>());
const pending = (g.__sdPending ??= new Map<string, AnalysisTrigger>());

export async function markAnalysisStarting(clientId: string) {
  await prisma.client.update({
    where: { id: clientId },
    data: { analysing: true, analysisError: null, analysisStartedAt: new Date() },
  });
}

/**
 * Runs the analysis for a client strictly sequentially. If one or more new sources
 * arrive while a run is active, they coalesce into a single follow-up run inside the
 * same lock so parallel runs can never collide on version numbers.
 */
export function scheduleAnalysis(clientId: string, trigger: AnalysisTrigger): Promise<void> {
  const existing = running.get(clientId);
  if (existing) {
    pending.set(clientId, trigger);
    return existing;
  }
  const job = (async () => {
    let currentTrigger: AnalysisTrigger | undefined = trigger;
    try {
      while (currentTrigger) {
        let analysisError: string | null = null;
        try {
          await markAnalysisStarting(clientId);
          await analyseOnce(clientId, currentTrigger);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[analysis] ${clientId}:`, message);
          analysisError = clientFacingAnalysisError(message);
        }
        // An upload can arrive while the final status write is in flight.
        if (!pending.has(clientId)) {
          try {
            await prisma.client.update({ where: { id: clientId }, data: { analysing: false, analysisError } });
          } catch (error) {
            if (!pending.has(clientId)) throw error;
          }
        }
        currentTrigger = pending.get(clientId);
        pending.delete(clientId);
      }
    } finally {
      running.delete(clientId);
    }
  })();
  running.set(clientId, job);
  return job;
}
