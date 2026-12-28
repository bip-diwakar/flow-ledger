import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Workspace } from "@/components/Workspace";
import { loadWorkspace } from "@/lib/loadWorkspace";
import { requireUser } from "@/lib/session";

// An analysis takes 2 to 3 minutes and runs after the response is sent.
export const maxDuration = 300;

async function WorkspaceScreen({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ preview?: string; version?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requireUser();
  const data = await loadWorkspace(id, query);
  if (!data) notFound();
  return <Workspace key={JSON.stringify([user.id, id, data.showing?.versionId, data.showing?.revision])} data={data} />;
}

export default function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ preview?: string; version?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-sm text-zinc-500">Loading workspace…</p>}>
      <WorkspaceScreen params={params} searchParams={searchParams} />
    </Suspense>
  );
}
