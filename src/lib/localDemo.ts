import "server-only";

import { headers } from "next/headers";
import { prisma } from "@/lib/db";

export async function localDemoDestination(launch: boolean) {
  if (!launch) return "/";
  const demo = await prisma.client.findFirst({ where: { id: "client_oak", archivedAt: null }, select: { id: true } });
  return demo ? `/clients/${demo.id}` : "/";
}

export async function localDemoEnabled() {
  if (process.env.NODE_ENV !== "development" || process.env.LOCAL_DEMO_ENTRY !== "1" || process.env.VERCEL) {
    return false;
  }
  const request = await headers();
  const host = request.get("host") ?? "";
  const forwardedHost = request.get("x-forwarded-host") ?? host;
  const loopback = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
  if (!loopback.test(host) || !loopback.test(forwardedHost)) return false;

  try {
    const database = new URL(process.env.DATABASE_URL ?? "");
    return ["postgresql:", "postgres:"].includes(database.protocol) && loopback.test(database.hostname);
  } catch {
    return false;
  }
}
