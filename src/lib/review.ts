import { diff } from "./versionDiff";
import { EnrichedDiagnosis } from "./schema";
import { createHash, randomBytes } from "node:crypto";
import type { Version } from "@prisma/client";
import { prisma } from "./db";

export function revision(v: Pick<Version, "id" | "status" | "diagnosisJson" | "sourceIdsJson">) {
  return createHash("sha256").update(JSON.stringify([v.id, v.status, v.diagnosisJson, v.sourceIdsJson])).digest("hex");
}

export async function saveDraft(v: Version, diagnosisJson: string, approver?: string) {
  const previous = await prisma.version.findFirst({
    where: { clientId: v.clientId, number: { lt: v.number } },
    orderBy: { number: "desc" }, select: { diagnosisJson: true },
  });
  const changesJson = JSON.stringify(diff(
    previous ? EnrichedDiagnosis.parse(JSON.parse(previous.diagnosisJson)) : null,
    EnrichedDiagnosis.parse(JSON.parse(diagnosisJson)),
  ));
  const where = { id: v.id, status: "draft", diagnosisJson: v.diagnosisJson, sourceIdsJson: v.sourceIdsJson };
  if (approver === undefined) {
    return (await prisma.version.updateMany({ where, data: { diagnosisJson, changesJson } })).count === 1;
  }
  return prisma.$transaction(async tx => {
    const saved = await tx.version.updateMany({
      where, data: { diagnosisJson, changesJson, status: "approved", approvedBy: approver, approvedAt: new Date() },
    });
    if (!saved.count) return false;
    await tx.client.updateMany({
      where: { id: v.clientId, shareToken: null },
      data: { shareToken: randomBytes(9).toString("base64url") },
    });
    return true;
  });
}

export async function removeUnusedSource(clientId: string, sourceId: string) {
  return prisma.$transaction(async tx => {
    // Serialize with the analysis start flag before checking historical snapshots.
    const [client] = await tx.$queryRaw<{ analysing: boolean }[]>`SELECT analysing FROM "Client" WHERE id = ${clientId} FOR UPDATE`;
    if (!client || client.analysing) return false;
    const versions = await tx.version.findMany({ where: { clientId }, select: { sourceIdsJson: true } });
    for (const v of versions) {
      let ids: unknown;
      try { ids = JSON.parse(v.sourceIdsJson); } catch { return false; }
      if (!Array.isArray(ids) || ids.includes(sourceId)) return false;
    }
    return (await tx.source.deleteMany({ where: { id: sourceId, clientId } })).count === 1;
  });
}
