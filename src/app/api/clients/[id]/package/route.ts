import { accountLabels, resolutionText, reportDate, publishedDiagnosis, snapshotSources } from "@/lib/snapshot";
import JSZip from "jszip";
import { prisma } from "@/lib/db";
import { buildDiagnosisPdf } from "@/lib/pdfReport";
import { renderBpmnXml, renderProcessMapSvg } from "@/lib/processExport";
import { EnrichedDiagnosis } from "@/lib/schema";
import { readSession } from "@/lib/session";
import { categoryMeta } from "@/lib/ui";

// Downloadable client package (.zip):
// - report-vN.pdf (ready-to-share executive PDF report)
// - process-map-vN.svg + process-map-vN.bpmn (visual diagram + standards-compliant BPMN 2.0 XML)
// - report.md + diagnosis.json (Markdown + structured JSON for engineering handoff)
// - sources/ (either all sources with sources=1, or consultant-selected sources via sourceIds=id1,id2)
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session.userId) return new Response("Sign in first.", { status: 401 });

  const { id } = await params;
  const url = new URL(request.url);
  const versionNumber = url.searchParams.has("version") ? Number(url.searchParams.get("version")) : null;
  if (versionNumber !== null && (!Number.isSafeInteger(versionNumber) || versionNumber < 1)) {
    return new Response("Invalid version.", { status: 400 });
  }
  const includePdf = url.searchParams.get("pdf") !== "0";
  const includeDiagram = url.searchParams.get("diagram") !== "0";
  const includeAllSources = url.searchParams.get("sources") === "1";
  const selectedIds = (url.searchParams.get("sourceIds") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const client = await prisma.client.findUnique({
    where: { id },
    include: { sources: { orderBy: { createdAt: "asc" } }, versions: { orderBy: { number: "desc" } } },
  });
  if (!client) return new Response("Not found.", { status: 404 });
  const version = versionNumber ? client.versions.find((v) => v.number === versionNumber) : client.versions[0];
  if (!version) return new Response("No diagnosis yet.", { status: 404 });
  client.sources = snapshotSources(client.sources, version.sourceIdsJson);
  const d = publishedDiagnosis(EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson)), version.sourceIdsJson);

  const md: string[] = [
    `# ${client.name}: diagnosis v${version.number}`,
    "",
    `${version.status === "approved" ? `Approved by ${version.approvedBy}` : "Draft"} · ${reportDate(version)} · ${client.sources.length} sources`,
    "",
    "## Summary",
    "",
    d.summary,
    "",
    "## What to automate",
    "",
  ];
  for (const p of [...d.problems].sort((a, b) => a.rank - b.rank)) {
    md.push(
      `### ${p.rank}. ${p.title}`,
      "",
      `${categoryMeta[p.recommendation.category].label} · effort ${p.recommendation.effort} · score ${p.score}/10`,
      "",
      p.description,
      "",
      `**Recommendation:** ${p.recommendation.suggestedSolution}`,
      "",
    );
    if (p.indicator) md.push(`**Measure:** ${p.indicator.name}${p.indicator.today ? ` (today: ${p.indicator.today})` : ""}`, "");
    for (const e of p.evidence) md.push(`> "${e.quote}" (${e.speakerRole ?? "data"}, ${e.location})`, "");
  }
  md.push("## Conflicting accounts", "");
  for (const c of d.contradictions) {
    const [labelA, labelB] = accountLabels(c);
    md.push(`### ${c.topic}`, "", `- **${labelA}:** ${c.statementA.claim}`, `- **${labelB}:** ${c.statementB.claim}`, "", c.whyItMatters, "", resolutionText(c), "");
  }
  md.push("## Process steps", "");
  const roleOf = new Map(d.actors.map((a) => [a.id, a.role]));
  for (const s of d.process.steps) {
    md.push(`- **${s.label}** (${roleOf.get(s.actorId) ?? ""}${s.tool !== "none" ? `, ${s.tool}` : ""}${s.waitTime ? `, waits ${s.waitTime}` : ""})`);
  }

  const zip = new JSZip();
  if (includePdf) {
    const pdfBytes = buildDiagnosisPdf({
      clientName: client.name,
      industry: client.industry,
      versionNumber: version.number,
      status: version.status,
      approvedBy: version.approvedBy,
      createdAt: version.createdAt, approvedAt: version.approvedAt,
      sourceCount: client.sources.length,
      diagnosis: d,
    });
    zip.file(`report-v${version.number}.pdf`, pdfBytes);
  }
  if (includeDiagram) {
    zip.file(`process-map-v${version.number}.svg`, renderProcessMapSvg(d));
    zip.file(`process-map-v${version.number}.bpmn`, renderBpmnXml(d));
  }
  zip.file("report.md", md.join("\n"));
  zip.file("diagnosis.json", JSON.stringify(d, null, 2));

  const chosenSources = includeAllSources
    ? client.sources
    : selectedIds.length
    ? client.sources.filter((s) => selectedIds.includes(s.id))
    : [];

  if (chosenSources.length) {
    const folder = zip.folder("sources")!;
    const usedNames = new Set<string>();
    for (const s of chosenSources) {
      let base = s.title.replace(/[^\w\- ]+/g, "").trim() || s.id;
      while (usedNames.has(base)) base = `${base}-${s.id.slice(0, 4)}`;
      usedNames.add(base);
      folder.file(`${base}.txt`, s.content);
    }
  }

  const body = await zip.generateAsync({ type: "uint8array" });
  const name = `${client.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-diagnosis-v${version.number}.zip`;
  return new Response(body as unknown as BodyInit, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"` },
  });
}
