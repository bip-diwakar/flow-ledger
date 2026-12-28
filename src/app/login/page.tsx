import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { LocalDemoForm } from "@/components/LocalDemoForm";
import { LogoMark } from "@/components/Logo";
import { prisma } from "@/lib/db";
import { readSession } from "@/lib/session";
import { localDemoDestination, localDemoEnabled } from "@/lib/localDemo";

type LoginSearch = Promise<{ demo?: string | string[] }>;

async function LoginGate({ searchParams }: { searchParams: LoginSearch }) {
  const session = await readSession();
  const showDemo = await localDemoEnabled();
  const launch = showDemo && (await searchParams).demo === "1";
  if (session.userId) redirect(await localDemoDestination(launch));
  // A fresh install has no accounts yet, so open on "Create account".
  const hasUsers = showDemo || (await prisma.user.count()) > 0;
  return (
    <>
      {showDemo && <LocalDemoForm launch={launch} />}
      <LoginForm initialMode={hasUsers ? "signin" : "signup"} needsCode={!!process.env.SIGNUP_CODE} />
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: LoginSearch }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-16">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <LogoMark size={56} />
          <h1 className="mt-4 text-[28px] font-bold tracking-tight">Flow Ledger</h1>
          <p className="mt-1 text-[15px] text-muted">Discovery workspace for your team</p>
        </div>
        <div className="mt-8">
          <Suspense fallback={<p className="text-center text-[15px] text-muted">Loading…</p>}>
            <LoginGate searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
