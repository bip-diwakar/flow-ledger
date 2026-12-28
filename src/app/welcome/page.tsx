import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Onboarding } from "@/components/Onboarding";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

async function Welcome() {
  const user = await requireUser();
  if (user.onboardedAt) redirect("/");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const hasDemo = !!(await prisma.client.findUnique({ where: { id: "client_oak" }, select: { id: true } }));
  return <Onboarding name={user.name} hasDemo={hasDemo} appUrl={`${proto}://${host}`} needsCode={!!process.env.SIGNUP_CODE} />;
}

export default function WelcomePage() {
  return (
    <Suspense fallback={<p className="p-10 text-[15px] text-muted">Loading…</p>}>
      <Welcome />
    </Suspense>
  );
}
