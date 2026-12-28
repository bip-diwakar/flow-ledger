import { prisma } from "@/lib/db";
import { metrics } from "@/lib/metrics";
import { EnrichedDiagnosis } from "@/lib/schema";

export type Stage = "collecting" | "draft" | "approved";

export type SidebarClient = { id: string; name: string; stage: Stage; version: number | null; analysing: boolean; archived: boolean };

function stageOf(latest: { status: string } | undefined): Stage {
  if (!latest) return "collecting";
  return latest.status === "approved" ? "approved" : "draft";
}

export async function loadSidebar(): Promise<SidebarClient[]> {
  const clients = await prisma.client.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, analysing: true, archivedAt: true, versions: { orderBy: { number: "desc" }, take: 1, select: { status: true, number: true } } },
  });
  return clients.map((c) => ({ id: c.id, name: c.name, analysing: c.analysing, stage: stageOf(c.versions[0]), version: c.versions[0]?.number ?? null, archived: !!c.archivedAt }));
}

export type Activity = { id: string; who: string; what: string; client: string; clientId: string; at: string; kind: "source" | "version" | "approval" };

export async function loadTeam() {
  const [users, clients] = await Promise.all([
    prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, role: true } }),
    prisma.client.findMany({
      where: { archivedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, industry: true, analysing: true, createdAt: true,
        owner: { select: { name: true } },
        sources: { select: { id: true, title: true, addedBy: true, createdAt: true } },
        versions: { orderBy: { number: "desc" }, select: { id: true, number: true, status: true, createdAt: true, triggeredBy: true, approvedBy: true, approvedAt: true } },
      },
    }),
  ]);

  // Activity uses every version's metadata, but the board only needs the latest report.
  const latestIds = clients.flatMap(c => c.versions.length ? [c.versions[0].id] : []);
  const reports = latestIds.length ? await prisma.version.findMany({
    where: { id: { in: latestIds } }, select: { id: true, diagnosisJson: true },
  }) : [];
  const byVersion = new Map(reports.map(v => [v.id, v.diagnosisJson]));
  const teamNames = new Set(users.map(u => u.name));
  const activity: Activity[] = [];
  const typeCount = new Map<string, Set<string>>();
  const categoryCount = new Map<string, number>();
  let contradictions = 0;
  let manualSum = 0;
  let diagnosed = 0;

  const board = clients.map((c) => {
    for (const s of c.sources) {
      activity.push({ id: `s${s.id}`, who: s.addedBy, what: `added ${s.title}`, client: c.name, clientId: c.id, at: s.createdAt.toISOString(), kind: "source" });
    }
    for (const v of c.versions) {
      activity.push({ id: `v${v.id}`, who: v.triggeredBy, what: `created diagnosis v${v.number}`, client: c.name, clientId: c.id, at: v.createdAt.toISOString(), kind: "version" });
      if (v.approvedAt && v.approvedBy) {
        activity.push({ id: `a${v.id}`, who: v.approvedBy, what: `approved v${v.number}`, client: c.name, clientId: c.id, at: v.approvedAt.toISOString(), kind: "approval" });
      }
    }

    const latest = c.versions[0];
    let summary: { problems: number; contradictions: number; manualShare: number; top: string | null } | null = null;
    const report = latest && byVersion.get(latest.id);
    if (report) {
      const parsed = EnrichedDiagnosis.safeParse(JSON.parse(report));
      if (parsed.success) {
        const d = parsed.data;
        const m = metrics(d);
        diagnosed++;
        manualSum += m.manualShare;
        contradictions += d.contradictions.length;
        for (const p of d.problems) {
          categoryCount.set(p.recommendation.category, (categoryCount.get(p.recommendation.category) ?? 0) + 1);
          if (!typeCount.has(p.type)) typeCount.set(p.type, new Set());
          typeCount.get(p.type)!.add(c.id);
        }
        const top = [...d.problems].sort((a, b) => a.rank - b.rank)[0];
        summary = { problems: d.problems.length, contradictions: d.contradictions.length, manualShare: m.manualShare, top: top?.title ?? null };
      }
    }

    const people = [...new Set([c.owner?.name, ...c.sources.map((s) => s.addedBy), ...c.versions.map((v) => v.approvedBy)].filter((n): n is string => !!n && teamNames.has(n)))];
    return {
      id: c.id,
      name: c.name,
      industry: c.industry,
      stage: stageOf(latest),
      analysing: c.analysing,
      sources: c.sources.length,
      version: latest?.number ?? null,
      updatedAt: [c.createdAt, ...c.sources.map((s) => s.createdAt), ...c.versions.map((v) => v.createdAt)].sort((a, b) => b.getTime() - a.getTime())[0].toISOString(),
      people,
      summary,
    };
  });

  activity.sort((a, b) => b.at.localeCompare(a.at));

  const team = users.map((u) => ({
    id: u.id,
    name: u.name,
    role: u.role,
    sources: activity.filter((a) => a.kind === "source" && a.who === u.name).length,
    approvals: activity.filter((a) => a.kind === "approval" && a.who === u.name).length,
    clients: board.filter((b) => b.people.includes(u.name)).length,
  }));

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  return {
    board,
    activity: activity.slice(0, 14),
    team,
    stats: {
      clients: clients.length,
      sourcesThisWeek: activity.filter((a) => a.kind === "source" && Date.parse(a.at) > weekAgo).length,
      drafts: board.filter((b) => b.stage === "draft").length,
      contradictions,
      manualShare: diagnosed ? manualSum / diagnosed : 0,
    },
    categories: [...categoryCount.entries()].map(([key, n]) => ({ key, n })),
    recurring: [...typeCount.entries()].map(([type, set]) => ({ type, clients: set.size })).sort((a, b) => b.clients - a.clients),
  };
}
