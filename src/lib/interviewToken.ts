import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";

function secret(): string {
  const value = process.env.SESSION_PASSWORD;
  if (!value || value.length < 32) throw new Error("Missing session secret.");
  return value;
}

function sign(clientId: string, ingestKey: string): string {
  return createHmac("sha256", secret())
    .update(`interview:${clientId}:${ingestKey}`)
    .digest("base64url")
    .slice(0, 22);
}

/**
 * Produces an unguessable, revocable self-service interview token for a client
 * without requiring an extra database column. Rotating the client's ingestKey
 * automatically invalidates previously issued interview links.
 */
export function makeInterviewToken(clientId: string, ingestKey: string): string {
  return `${clientId}.${sign(clientId, ingestKey)}`;
}

export async function resolveInterviewClient(token: string) {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const clientId = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!clientId || !providedSig) return null;

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      versions: { orderBy: { number: "desc" }, take: 1 },
      _count: { select: { sources: true } },
    },
  });
  if (!client || !client.ingestKey) return null;

  const expected = Buffer.from(sign(client.id, client.ingestKey));
  const actual = Buffer.from(providedSig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }
  return client;
}
