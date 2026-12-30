import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/ReportView";
import { loadWorkspace } from "@/lib/loadWorkspace";
import { requireUser } from "@/lib/session";

async function Report({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  await requireUser();
  const { id } = await params;
  const data = await loadWorkspace(id, await searchParams);
  if (!data) notFound();
  return <ReportView data={data} />;
}

export default function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  return (
    <Suspense fallback={<p className="p-10 text-[15px] text-muted">Preparing the report…</p>}>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}
