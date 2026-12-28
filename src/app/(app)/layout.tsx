import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { loadSidebar } from "@/lib/loadTeam";
import { requireUser } from "@/lib/session";

async function SignedIn({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const clients = await loadSidebar();
  if (!user.onboardedAt) redirect("/welcome");
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }} clients={clients}>
      {children}
    </Shell>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-[15px] text-muted">Loading…</p>}>
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}
