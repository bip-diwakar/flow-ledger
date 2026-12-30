import { unsealData } from "iron-session";
import { prisma } from "@/lib/db";
import { encrypt, exchangeCode } from "@/lib/google";
import { readSession } from "@/lib/session";

// Google sends the consultant back here after they allow read-only Gmail and Drive access.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const session = await readSession();
  if (!session.userId) return Response.redirect(new URL("/login", url));

  let state: { userId?: string; next?: string } = {};
  try {
    state = await unsealData(url.searchParams.get("state") ?? "", { password: process.env.SESSION_PASSWORD!, ttl: 600 });
  } catch {
    // handled below
  }
  const next = state.next ?? "/";
  const back = (status: string) => Response.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}google=${status}`, url));

  if (url.searchParams.get("error") || state.userId !== session.userId) return back("cancelled");
  const code = url.searchParams.get("code");
  if (!code) return back("cancelled");

  try {
    const tokens = await exchangeCode(code, url.origin);
    const existing = await prisma.googleAccount.findUnique({ where: { userId: session.userId } });
    const refresh = tokens.refresh_token ? encrypt(tokens.refresh_token) : existing?.refreshToken;
    if (!refresh) return back("error");
    const data = {
      email: tokens.email,
      refreshToken: refresh,
      accessToken: encrypt(tokens.access_token!),
      expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000),
      scope: tokens.scope ?? "",
    };
    await prisma.googleAccount.upsert({ where: { userId: session.userId }, create: { userId: session.userId, ...data }, update: data });
    return back("connected");
  } catch {
    return back("error");
  }
}
