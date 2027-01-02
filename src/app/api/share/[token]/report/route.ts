import { accountLabels, resolutionText, reportDate, publishedDiagnosis, snapshotIds } from "@/lib/snapshot";
import JSZip from "jszip";
import { prisma } from "@/lib/db";
import { buildDiagnosisPdf } from "@/lib/pdfReport";
import { renderBpmnXml, renderProcessMapSvg } from "@/lib/processExport";
import { EnrichedDiagnosis } from "@/lib/schema";
import { categoryMeta } from "@/lib/ui";

// Read-only download for the shared client link (/share/[token]).
// Strictly serves ONLY the latest approved version — never drafts or raw interview transcripts.
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await prisma.client.findUnique({
    where: { shareToken: token },
    include: {
      versions: { where: { status: "approved" }, orderBy: { number: "desc" }, take: 1 },
    },
  });
  const version = client?.versions[0];
  if (!client || !version) return new Response("Not found.", { status: 404 });

  const d = publishedDiagnosis(EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson)), version.sourceIdsJson);
  const format = new URL(request.url).searchParams.get("format") === "zip" ? "zip" : "pdf";
  const slug = client.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "diagnosis";

  const pdfBytes = buildDiagnosisPdf({
    clientName: client.name,
    industry: client.industry,
    versionNumber: version.number,
    status: version.status,
    approvedBy: version.approvedBy,
    createdAt: version.createdAt, approvedAt: version.approvedAt,
    sourceCount: snapshotIds(version.sourceIdsJson).length,
    diagnosis: d,
  });

  if (format === "pdf") {
    return new Response(pdfBytes as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}-diagnosis-v${version.number}.pdf"`,
      },
    });
  }

  const md: string[] = [
    `# ${client.name}: diagnosis v${version.number}`,
    "",
    `Approved by ${version.approvedBy ?? "Consultant"} · ${reportDate(version)} · ${snapshotIds(version.sourceIdsJson).length} sources`,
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
  }
  md.push("## Conflicting accounts", "");
  for (const c of d.contradictions) {
    const [labelA, labelB] = accountLabels(c);
    md.push(`### ${c.topic}`, "", `- **${labelA}:** ${c.statementA.claim}`, `- **${labelB}:** ${c.statementB.claim}`, "", c.whyItMatters, "", resolutionText(c), "");
  }

  const zip = new JSZip();
  zip.file(`report-v${version.number}.pdf`, pdfBytes);
  zip.file(`process-map-v${version.number}.svg`, renderProcessMapSvg(d));
  zip.file(`process-map-v${version.number}.bpmn`, renderBpmnXml(d));
  zip.file("report.md", md.join("\n"));

  const body = await zip.generateAsync({ type: "uint8array" });
  return new Response(body as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${slug}-approved-v${version.number}.zip"`,
    },
  });
}
