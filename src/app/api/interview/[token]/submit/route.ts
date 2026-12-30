import { interviewLimits } from "@/lib/conversation";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { markAnalysisStarting, scheduleAnalysis } from "@/lib/analyse";
import { ingestText } from "@/lib/ingest";
import { resolveInterviewClient } from "@/lib/interviewToken";

const SubmitBody = z.object({
  role: z.string().trim().min(1).max(interviewLimits.role),
  respondentName: z.string().trim().max(80).optional(),
  transcript: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(interviewLimits.text) }))
    .min(2)
    .max(interviewLimits.messages),
});

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await resolveInterviewClient(token);
  if (!client) return NextResponse.json({ error: "This interview link is not valid." }, { status: 404 });

  const parsed = SubmitBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the interview length and role before sending." }, { status: 400 });
  }

  const { role, transcript } = parsed.data;
  const userReplies = transcript.filter((t) => t.role === "user");
  if (userReplies.length === 0) {
    return NextResponse.json({ error: "Answer at least one question before sending." }, { status: 400 });
  }

  const lines = [
    `Self-service discovery Q&A (${role}) — ${client.name}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    "",
    ...transcript.map((t) => `${t.role === "assistant" ? "Interviewer" : role}: ${t.text}`),
  ];

  const source = await ingestText({
    clientId: client.id,
    title: `${role} self-service Q&A`,
    text: lines.join("\n"),
    speakerRole: role,
    origin: "client_qa",
    addedBy: `${role} (self-service)`,
  });

  await markAnalysisStarting(client.id);
  after(() => scheduleAnalysis(client.id, { sourceId: source.id, by: `${role} (self-service)` }));

  return NextResponse.json({ ok: true, sourceId: source.id });
}
