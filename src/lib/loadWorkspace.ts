import { revision } from "./review";
import { publishedDiagnosis, scopeDiagnosis, snapshotSources, snapshotIds } from "@/lib/snapshot";
import { analysisExpired, clientFacingAnalysisError } from "@/lib/analysisError";
import { Brief, type Brief as BriefType } from "@/lib/brief";
import { prisma } from "@/lib/db";
import { makeInterviewToken } from "@/lib/interviewToken";
import { countRedactions } from "@/lib/privacy";
import {
  ChangeSummary,
  EnrichedDiagnosis,
  type ChangeSummary as ChangeSummaryType,
  type EnrichedDiagnosis as Diagnosis,
} from "@/lib/schema";

export type SourceSummary = {
  retained?: boolean;
  id: string;
  kind: string;
  title: string;
  speakerRole: string | null;
  addedBy: string;
  createdAt: string;
  origin: string;
  lineCount: number;
  redactedCount: number;
};

export type HistoryEntry = {
  number: number;
  status: string;
  createdAt: string;
  triggeredBy: string;
  triggerTitle: string | null;
  lines: string[];
  href: string;
  current: boolean;
  preview: boolean;
  approvedBy?: string | null;
  stats?: { steps: number; contradictions: number; problems: number; manual: number; conflictTopics?: string[] };
  delta?: { steps: number; contradictions: number; problems: number; rankChanges: number };
};

export type TeamMember = { name: string; role: string; added: number; approved: number; created: number };

export type WorkspaceData = {
  client: {
    id: string;
    name: string;
    industry: string | null;
    focus: string | null;
    website: string | null;
  };
  brief: BriefType | null;
  briefStatus: string;
  analysing: boolean;
  analysisError: string | null;
  ingestKey: string | null;
  interviewToken: string | null;
  team: TeamMember[];
  sources: SourceSummary[];
  shareToken: string | null;
  approved: boolean;
  archived: boolean;
  showing: {
    sourceIds: string[];
    versionId: string;
    revision?: string;
    number: number;
    status: string;
    createdAt: string;
    model: string;
    durationMs: number;
    triggeredBy: string;
    approvedAt?: string | null;
    approvedBy: string | null;
    triggerTitle: string | null;
    diagnosis: Diagnosis;
    changes: ChangeSummaryType;
    preview: boolean;
  } | null;
  history: HistoryEntry[];
};

function mapSource(source: {
  id: string;
  kind: string;
  title: string;
  speakerRole: string | null;
  addedBy: string;
  createdAt: Date;
  origin: string;
  content: string;
}): SourceSummary {
  return {
    id: source.id,
    kind: source.kind,
    title: source.title,
    speakerRole: source.speakerRole,
    addedBy: source.addedBy,
    createdAt: source.createdAt.toISOString(),
    origin: source.origin,
    lineCount: source.content.split("\n").length,
    redactedCount: countRedactions(source.content),
  };
}

function versionStats(diagnosisJson: string, changesJson: string) {
  const d = EnrichedDiagnosis.safeParse(JSON.parse(diagnosisJson));
  const c = ChangeSummary.safeParse(JSON.parse(changesJson));
  if (!d.success) return {};
  const work = d.data.process.steps.filter((s) => s.type === "task" || s.type === "decision");
  return {
    stats: {
      steps: work.length,
      contradictions: d.data.contradictions.length,
      problems: d.data.problems.length,
      manual: work.filter((s) => s.isManual).length,
      conflictTopics: d.data.contradictions.map((item) => item.topic),
    },
    delta: c.success
      ? {
          steps: c.data.stepsAdded.length - c.data.stepsRemoved.length,
          contradictions: c.data.contradictionsAdded.length - c.data.contradictionsRemoved.length,
          problems: c.data.problemsAdded.length - c.data.problemsRemoved.length,
          rankChanges: c.data.rankChanges.length,
        }
      : undefined,
  };
}

async function teamFor(
  sources: { addedBy: string }[],
  versions: { triggeredBy: string; approvedBy: string | null }[],
): Promise<TeamMember[]> {
  const users = await prisma.user.findMany({ select: { name: true, role: true } });
  const roleOf = new Map(users.map((u) => [u.name, u.role]));
  const names = new Set([...sources.map((s) => s.addedBy), ...versions.map((v) => v.triggeredBy), ...versions.map((v) => v.approvedBy ?? "")]);
  return [...names]
    .filter((n) => roleOf.has(n))
    .map((name) => ({
      name,
      role: roleOf.get(name) ?? "",
      added: sources.filter((s) => s.addedBy === name).length,
      created: versions.filter((v) => v.triggeredBy === name).length,
      approved: versions.filter((v) => v.approvedBy === name).length,
    }))
    .sort((a, b) => b.added + b.approved - (a.added + a.approved));
}

function parseBrief(json: string | null): BriefType | null {
  if (!json) return null;
  const parsed = Brief.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

export async function loadSharedWorkspace(token: string): Promise<WorkspaceData | null> {
  const client = await prisma.client.findUnique({
    where: { shareToken: token },
    include: {
      sources: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, speakerRole: true } },
      versions: { where: { status: "approved" }, orderBy: { number: "desc" }, take: 1 },
    },
  });
  if (!client || client.versions.length === 0) return null;

  const selected = client.versions[0];
  client.sources = snapshotSources(client.sources, selected.sourceIdsJson);
  // Prior versions may be private drafts. Never serialize their comparison data.
  const changes: ChangeSummaryType = {
    lines: [], stepsAdded: [], stepsRemoved: [], stepsRelabelled: [],
    contradictionsAdded: [], contradictionsRemoved: [], problemsAdded: [], problemsRemoved: [],
    rankChanges: [], assumptionsAdded: [], assumptionsRemoved: [],
  };
  return {
    client: {
      id: client.id,
      name: client.name,
      industry: client.industry,
      focus: client.focus,
      website: client.website,
    },
    brief: null,
    briefStatus: "none",
    analysing: false,
    analysisError: null,
    ingestKey: null,
    interviewToken: null,
    team: [],
    sources: client.sources.map((source, i) => ({
      ...source, title: `Source ${i+1}`, addedBy: "", createdAt: "", origin: "", lineCount: 0, redactedCount: 0,
    })),
    shareToken: client.shareToken,
    approved: true,
    archived: false,
    showing: {
      sourceIds: snapshotIds(selected.sourceIdsJson),
      versionId: selected.id,
      number: selected.number,
      status: selected.status,
      createdAt: selected.createdAt.toISOString(),
      model: "",
      durationMs: 0,
      triggeredBy: "",
      approvedAt: selected.approvedAt?.toISOString() ?? null, approvedBy: selected.approvedBy,
      triggerTitle: null,
      diagnosis: publishedDiagnosis(EnrichedDiagnosis.parse(JSON.parse(selected.diagnosisJson)), selected.sourceIdsJson),
      changes,
      preview: false,
    },
    history: [
      {
        number: selected.number,
        status: selected.status,
        createdAt: selected.createdAt.toISOString(),
        triggeredBy: "",
        triggerTitle: null,
        lines: [],
        href: `/share/${token}`,
        current: true,
        preview: false,
      },
    ],
  };
}

export async function loadWorkspace(
  id: string,
  query: { version?: string },
): Promise<WorkspaceData | null> {
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      sources: { orderBy: { createdAt: "asc" } },
      versions: { orderBy: { number: "asc" } },
    },
  });
  if (!client) return null;
  if (client.analysing && analysisExpired(client.analysisStartedAt)) {
    const analysisError = "Analysis timed out. Run it again.";
    // A newer job or successful completion wins over a stale page read.
    const expired = await prisma.client.updateMany({
      where: { id, analysing: true, analysisStartedAt: client.analysisStartedAt },
      data: { analysing: false, analysisError },
    });
    if (expired.count) {
      client.analysing = false;
      client.analysisError = analysisError;
    }
  }
  if (!client.ingestKey) {
    // Older workspaces get their ingestion key the first time they are opened.
    const { newIngestKey } = await import("@/lib/ingest");
    client.ingestKey = (await prisma.client.update({ where: { id }, data: { ingestKey: newIngestKey() } })).ingestKey;
  }

  const sourceTitle = new Map(client.sources.map((source) => [source.id, source.title]));
  const requested = Number(query.version);
  const stored = client.versions.find((version) => version.number === requested);
  const latest = client.versions[client.versions.length - 1];
  const selected = stored ?? latest;

  const retained = new Set(client.versions.flatMap(v => snapshotIds(v.sourceIdsJson)));
  const showing = selected
    ? {
        sourceIds: snapshotIds(selected.sourceIdsJson),
        versionId: selected.id,
        revision: revision(selected),
        number: selected.number,
        status: selected.status,
        createdAt: selected.createdAt.toISOString(),
        model: selected.model,
        durationMs: selected.durationMs,
        triggeredBy: selected.triggeredBy,
        approvedAt: selected.approvedAt?.toISOString() ?? null, approvedBy: selected.approvedBy,
        triggerTitle: selected.triggerSourceId
          ? (sourceTitle.get(selected.triggerSourceId) ?? null)
          : null,
        diagnosis: scopeDiagnosis(EnrichedDiagnosis.parse(JSON.parse(selected.diagnosisJson)), selected.sourceIdsJson),
        changes: ChangeSummary.parse(JSON.parse(selected.changesJson)),
        preview: false,
      }
    : null;

  return {
    client: {
      id: client.id,
      name: client.name,
      industry: client.industry,
      focus: client.focus,
      website: client.website,
    },
    brief: parseBrief(client.briefJson),
    briefStatus: client.briefStatus,
    analysing: client.analysing,
    analysisError: clientFacingAnalysisError(client.analysisError),
    ingestKey: client.ingestKey,
    interviewToken: client.ingestKey ? makeInterviewToken(client.id, client.ingestKey) : null,
    team: await teamFor(client.sources, client.versions),
    sources: client.sources.map(s => ({ ...mapSource(s), retained: retained.has(s.id) })),
    shareToken: client.shareToken,
    approved: client.versions.some((version) => version.status === "approved"),
    archived: !!client.archivedAt,
    showing,
    history: client.versions.map((version) => ({
      number: version.number,
      status: version.status,
      createdAt: version.createdAt.toISOString(),
      triggeredBy: version.triggeredBy,
      triggerTitle: version.triggerSourceId
        ? (sourceTitle.get(version.triggerSourceId) ?? null)
        : null,
      lines: ChangeSummary.parse(JSON.parse(version.changesJson)).lines,
      href: `/clients/${client.id}?version=${version.number}`,
      current: showing?.number === version.number,
      preview: false,
      approvedBy: version.approvedBy,
      ...versionStats(version.diagnosisJson, version.changesJson),
    })),
  };
}
