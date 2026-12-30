import { sealData } from "iron-session";
import { GOOGLE_SCOPES, googleConfigured, redirectUri } from "@/lib/google";
import { readSession } from "@/lib/session";

// Starts the Google consent screen. `next` is where the consultant returns afterwards.
export async function GET(request: Request) {
  const session = await readSession();
  if (!session.userId) return Response.redirect(new URL("/login", request.url));
  if (!googleConfigured()) return new Response("Google is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.", { status: 500 });

  const url = new URL(request.url);
  const next = url.searchParams.get("next") ?? "/";
  const state = await sealData(
    { userId: session.userId, next: next.startsWith("/") && !next.startsWith("//") ? next : "/" },
    { password: process.env.SESSION_PASSWORD!, ttl: 600 },
  );

  const consent = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  consent.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(url.origin),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return Response.redirect(consent.toString());
}
