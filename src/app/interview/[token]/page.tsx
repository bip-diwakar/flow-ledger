import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ClientInterview } from "@/components/ClientInterview";
import { Brief } from "@/lib/brief";
import { resolveInterviewClient } from "@/lib/interviewToken";
import { EnrichedDiagnosis } from "@/lib/schema";

async function InterviewScreen({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await resolveInterviewClient(token);
  if (!client) notFound();

  let firstQuestion = `Walk me through the last customer request or job you handled at ${client.name} — how did it start, and where did it slow down?`;

  // Pick a high-value opening question from open assumptions/contradictions or the public website brief.
  const latest = client.versions[0];
  if (latest) {
    try {
      const d = EnrichedDiagnosis.parse(JSON.parse(latest.diagnosisJson));
      if (d.assumptions[0]?.questionForNextInterview) {
        firstQuestion = d.assumptions[0].questionForNextInterview;
      } else if (d.contradictions[0]?.questionToResolve) {
        firstQuestion = d.contradictions[0].questionToResolve;
      }
    } catch {
      // ignore
    }
  } else if (client.briefJson) {
    try {
      const b = Brief.parse(JSON.parse(client.briefJson));
      if (b.questionsForFirstInterview[0]) firstQuestion = b.questionsForFirstInterview[0];
    } catch {
      // ignore
    }
  }

  return (
    <ClientInterview
      token={token}
      clientName={client.name}
      industry={client.industry}
      firstQuestion={firstQuestion}
    />
  );
}

export default function InterviewPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-[15px] text-muted">Opening discovery Q&amp;A…</p>}>
      <InterviewScreen params={params} />
    </Suspense>
  );
}
