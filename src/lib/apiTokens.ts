import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

// Personal API tokens for AI coding tools. The token is shown once; only its hash is stored.

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

// The whole credential, including its scope, is covered by the stored hash.
// Old, unscoped keys are intentionally rejected.
export async function createToken(userId: string, name: string, clientId: string, number: number, sources: boolean) {
  if (typeof clientId !== "string" || !clientId || !Number.isSafeInteger(number) || number < 1 || number > 2147483647)
    throw new Error("Select an approved version.");
  const version = await prisma.version.findFirst({
    where: { clientId, number, status: "approved" }, select: { id: true },
  });
  if (!version) throw new Error("Select an approved version.");
  const token = ["sd2", Buffer.from(version.id).toString("base64url"), sources === true ? "full" : "brief", randomBytes(24).toString("base64url")].join(".");
  await prisma.apiToken.create({ data: { userId, name: name.slice(0, 80), tokenHash: hash(token) } });
  return token;
}

export async function scopeForToken(header: string | null) {
  const match = /^Bearer +(sd2\.([\w-]+)\.(brief|full)\.[\w-]{32})$/i.exec(header?.trim() ?? "");
  if (!match) return null;
  const found = await prisma.apiToken.updateMany({
    where: { tokenHash: hash(match[1]) }, data: { lastUsedAt: new Date() },
  });
  if (found.count !== 1) return null;
  const version = await prisma.version.findFirst({
    where: { id: Buffer.from(match[2], "base64url").toString(), status: "approved" },
    select: { id: true, clientId: true, number: true },
  });
  return version ? { ...version, sources: match[3] === "full" } : null;
}
