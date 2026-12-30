import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Workspace } from "@/components/Workspace";
import { loadSharedWorkspace } from "@/lib/loadWorkspace";

async function SharedScreen({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await loadSharedWorkspace(token);
  if (!data) notFound();
  return <Workspace data={data} readOnly />;
}

export default function SharePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-[15px] text-muted">Opening the diagnosis…</p>}>
      <SharedScreen params={params} />
    </Suspense>
  );
}
