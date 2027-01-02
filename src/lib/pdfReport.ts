import { accountLabels, reportDate, resolutionText } from "./snapshot";
import type { EnrichedDiagnosis } from "@/lib/schema";
import { categoryMeta, toolName } from "@/lib/ui";

// Zero-dependency PDF 1.4 report builder (A4 portrait, Helvetica / Helvetica-Bold).
// Produces a clean, multi-page executive PDF for the client .zip package without external binaries.

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 50;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOP_Y = 785;
const BOTTOM_Y = 62;

function toAscii(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/·/g, " | ")
    .replace(/≠/g, "!=")
    .replace(/→/g, "->")
    .replace(/↺/g, "(rework)")
    .replace(/€/g, "EUR ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfEscape(text: string): string {
  return toAscii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapLines(text: string, fontSize: number, maxWidth = CONTENT_W): string[] {
  const clean = toAscii(text);
  if (!clean) return [];
  const avgChar = fontSize * 0.51;
  const maxChars = Math.max(18, Math.floor(maxWidth / avgChar));
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildDiagnosisPdf(input: {
  clientName: string;
  industry?: string | null;
  versionNumber: number;
  status: string;
  approvedBy?: string | null;
  createdAt: Date;
  approvedAt?: Date | null;
  sourceCount: number;
  diagnosis: EnrichedDiagnosis;
}): Uint8Array {
  const { clientName, industry, versionNumber, status, approvedBy, sourceCount, diagnosis } = input;
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = TOP_Y;

  function startPage() {
    ops = [];
    pages.push(ops);
    y = TOP_Y;
    // Top running header
    ops.push(`0.60 0.247 0.137 rg`);
    ops.push(`BT /F2 9 Tf ${MARGIN_X} 812 Td (Flow Ledger) Tj ET`);
    ops.push(`0.322 0.376 0.427 rg`);
    const tag = pdfEscape(`Discovery Diagnosis  |  v${versionNumber} (${status === "approved" ? "Approved" : "Draft"})`);
    ops.push(`BT /F1 8.5 Tf ${PAGE_W - MARGIN_X - tag.length * 4.3} 812 Td (${tag}) Tj ET`);
    ops.push(`0.88 0.85 0.82 RG 0.6 w ${MARGIN_X} 804 m ${PAGE_W - MARGIN_X} 804 l S`);
  }

  function ensureSpace(height: number) {
    if (y - height < BOTTOM_Y) startPage();
  }

  function writeParagraph(
    text: string,
    opts: { size?: number; bold?: boolean; rgb?: [number, number, number]; indent?: number; gapAfter?: number } = {},
  ) {
    const size = opts.size ?? 10;
    const font = opts.bold ? "F2" : "F1";
    const [r, g, b] = opts.rgb ?? [0.122, 0.161, 0.2];
    const indent = opts.indent ?? 0;
    const lineHeight = size * 1.42;
    const lines = wrapLines(text, size, CONTENT_W - indent);
    if (!lines.length) return;
    for (const line of lines) {
      ensureSpace(lineHeight + 2);
      ops.push(`${r} ${g} ${b} rg`);
      ops.push(`BT /${font} ${size} Tf ${MARGIN_X + indent} ${y.toFixed(1)} Td (${pdfEscape(line)}) Tj ET`);
      y -= lineHeight;
    }
    y -= opts.gapAfter ?? 5;
  }

  function writeHeading(title: string) {
    ensureSpace(34);
    y -= 6;
    ops.push(`0.88 0.85 0.82 RG 0.5 w ${MARGIN_X} ${(y + 12).toFixed(1)} m ${PAGE_W - MARGIN_X} ${(y + 12).toFixed(1)} l S`);
    writeParagraph(title, { size: 13.5, bold: true, rgb: [0.60, 0.247, 0.137], gapAfter: 6 });
  }

  startPage();

  // Title block
  writeParagraph(clientName, { size: 22, bold: true, gapAfter: 3 });
  if (industry) writeParagraph(industry, { size: 11, rgb: [0.322, 0.376, 0.427], gapAfter: 4 });
  const statusLine =
    status === "approved"
      ? `Version ${versionNumber}  |  Approved by ${approvedBy ?? "Consultant"}  |  ${reportDate(input)}  |  ${sourceCount} sources`
      : `Version ${versionNumber} (Draft - internal review)  |  ${reportDate(input)}  |  ${sourceCount} sources`;
  writeParagraph(statusLine, {
    size: 9.5,
    bold: true,
    rgb: status === "approved" ? [0.118, 0.42, 0.294] : [0.604, 0.357, 0.075],
    gapAfter: 10,
  });

  // 1. Summary
  writeHeading("1. Executive Summary");
  writeParagraph(diagnosis.summary, { size: 10.5, gapAfter: 8 });
  writeParagraph(
    `Scope mapped: ${diagnosis.process.steps.length} process steps across ${diagnosis.actors.length} roles  |  ${diagnosis.contradictions.length} conflicting accounts  |  ${diagnosis.problems.length} ranked opportunities`,
    { size: 9, rgb: [0.322, 0.376, 0.427], gapAfter: 8 },
  );

  // 2. Ranked Automation Opportunities
  writeHeading("2. What to Automate (Ranked Opportunities)");
  const ranked = [...diagnosis.problems].sort((a, b) => a.rank - b.rank);
  for (const p of ranked) {
    ensureSpace(64);
    writeParagraph(`#${p.rank}  ${p.title}`, { size: 11.5, bold: true, gapAfter: 2 });
    writeParagraph(
      `${categoryMeta[p.recommendation.category].label}  |  Effort: ${p.recommendation.effort}  |  Priority score: ${p.score}/10`,
      { size: 9, bold: true, rgb: [0.60, 0.247, 0.137], gapAfter: 3 },
    );
    writeParagraph(p.description, { size: 9.8, gapAfter: 3 });
    writeParagraph(`Recommendation: ${p.recommendation.suggestedSolution}`, { size: 9.8, bold: true, gapAfter: 2 });
    if (p.recommendation.rationale) {
      writeParagraph(`Rationale: ${p.recommendation.rationale}`, { size: 9.2, rgb: [0.322, 0.376, 0.427], gapAfter: 3 });
    }
    if (p.indicator) {
      writeParagraph(
        `Indicator: ${p.indicator.name}${p.indicator.today ? ` (today: ${p.indicator.today})` : ""}`,
        { size: 9.2, rgb: [0.118, 0.42, 0.294], gapAfter: 3 },
      );
    }
    for (const e of p.evidence.filter(e => e.verified).slice(0, 3)) {
      writeParagraph(`"${e.quote}" - ${e.speakerRole ?? "Data"} (${e.location})`, {
        size: 8.8,
        rgb: [0.322, 0.376, 0.427],
        indent: 12,
        gapAfter: 2,
      });
    }
    y -= 6;
  }

  // 3. Conflicting Accounts
  writeHeading("3. Conflicting Accounts");
  if (!diagnosis.contradictions.length) {
    writeParagraph("No conflicting accounts identified in this version.", { size: 10, rgb: [0.322, 0.376, 0.427] });
  } else {
    for (const c of diagnosis.contradictions) {
      ensureSpace(64);
      const [labelA, labelB] = accountLabels(c);
      writeParagraph(`${c.topic} [${c.severity.toUpperCase()} IMPACT]`, { size: 11, bold: true, gapAfter: 3 });
      writeParagraph(`${labelA}: ${c.statementA.claim}`, { size: 9.6, indent: 8, gapAfter: 2 });
      for (const e of c.statementA.evidence.filter(e => e.verified).slice(0, 2)) {
        writeParagraph(`"${e.quote}" - ${e.speakerRole ?? "Data"} (${e.location})`, {
          size: 8.6,
          rgb: [0.322, 0.376, 0.427],
          indent: 16,
          gapAfter: 2,
        });
      }
      writeParagraph(`${labelB}: ${c.statementB.claim}`, { size: 9.6, indent: 8, gapAfter: 2 });
      for (const e of c.statementB.evidence.filter(e => e.verified).slice(0, 2)) {
        writeParagraph(`"${e.quote}" - ${e.speakerRole ?? "Data"} (${e.location})`, {
          size: 8.6,
          rgb: [0.322, 0.376, 0.427],
          indent: 16,
          gapAfter: 2,
        });
      }
      writeParagraph(`Why it matters: ${c.whyItMatters}`, { size: 9.2, rgb: [0.322, 0.376, 0.427], gapAfter: 2 });
      writeParagraph(resolutionText(c), { size: 9.2, rgb: [0.60, 0.247, 0.137], gapAfter: 8 });
    }
  }

  // 4. Process Map Overview
  writeHeading(`4. Process Map: ${diagnosis.process.name}`);
  writeParagraph(
    "The full swimlane diagram is included alongside this PDF in process-map.svg and standards-compliant process-map.bpmn.",
    { size: 9.2, rgb: [0.322, 0.376, 0.427], gapAfter: 6 },
  );
  const roleOf = new Map(diagnosis.actors.map((a) => [a.id, a.role]));
  diagnosis.process.steps.forEach((s, index) => {
    const details = [
      roleOf.get(s.actorId) ?? s.actorId,
      s.tool !== "none" ? toolName[s.tool] || s.tool : null,
      s.isManual ? "Manual" : "Digital",
      s.waitTime ? `Wait: ${s.waitTime}` : null,
    ]
      .filter(Boolean)
      .join(" | ");
    writeParagraph(`${index + 1}. ${s.label} (${details})`, { size: 9.5, gapAfter: 2 });
  });

  // 5. Open Questions / Assumptions
  if (diagnosis.assumptions.length) {
    writeHeading("5. Open Questions & Assumptions");
    for (const a of diagnosis.assumptions) {
      writeParagraph(`Assumption: ${a.statement}`, { size: 9.6, bold: true, gapAfter: 1 });
      writeParagraph(`Next question: ${a.questionForNextInterview}`, { size: 9.2, rgb: [0.322, 0.376, 0.427], indent: 10, gapAfter: 5 });
    }
  }

  // Footers with page numbers
  const totalPages = pages.length;
  pages.forEach((pageOps, idx) => {
    pageOps.push(`0.88 0.85 0.82 RG 0.5 w ${MARGIN_X} 44 m ${PAGE_W - MARGIN_X} 44 l S`);
    pageOps.push(`0.45 0.48 0.52 rg`);
    pageOps.push(`BT /F1 8 Tf ${MARGIN_X} 31 Td (${pdfEscape(clientName)}  |  Evidence-backed discovery report) Tj ET`);
    const pageTag = `Page ${idx + 1} of ${totalPages}`;
    pageOps.push(`BT /F1 8 Tf ${PAGE_W - MARGIN_X - pageTag.length * 4.1} 31 Td (${pageTag}) Tj ET`);
  });

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const pagesIdPlaceholder = addObj("");
  const pageIds: number[] = [];

  for (const pageOps of pages) {
    const stream = pageOps.join("\n");
    const streamLen = Buffer.byteLength(stream, "utf8");
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesIdPlaceholder} 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesIdPlaceholder - 1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesIdPlaceholder} 0 R >>`);

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary")];
  const offsets: number[] = [0];
  let byteOffset = chunks[0].length;

  objects.forEach((body, idx) => {
    offsets.push(byteOffset);
    const entry = Buffer.from(`${idx + 1} 0 obj\n${body}\nendobj\n`, "utf8");
    chunks.push(entry);
    byteOffset += entry.length;
  });

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  chunks.push(Buffer.from(xrefLines.join(""), "utf8"));

  return new Uint8Array(Buffer.concat(chunks));
}
