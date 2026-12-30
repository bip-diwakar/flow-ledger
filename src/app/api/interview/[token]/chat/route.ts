import { interviewLimits } from "@/lib/conversation";
import { redactPii } from "@/lib/privacy";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiNotConfiguredError, runStructured } from "@/lib/ai";
import { Brief } from "@/lib/brief";
import { buildInterviewPrompt, InterviewReply, localInterviewFallback } from "@/lib/copilot";
import { resolveInterviewClient } from "@/lib/interviewToken";
import { EnrichedDiagnosis } from "@/lib/schema";

const RequestBody = z.object({
  role: z.string().trim().min(1).max(interviewLimits.role),
  message: z.string().trim().min(1).max(interviewLimits.text),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(interviewLimits.text) }))
    .max(30)
    .default([]),
});

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await resolveInterviewClient(token);
  if (!client) return NextResponse.json({ error: "This interview link is not valid." }, { status: 404 });

  const parsedBody = RequestBody.safeParse(await request.json().catch(() => null));
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Please enter a reply." }, { status: 400 });
  }

  const { role, message, history } = parsedBody.data;
  const openQuestions: string[] = [];

  // Pull only high-level open questions (never raw quotes from other employees).
  const latest = client.versions[0];
  if (latest) {
    try {
      const d = EnrichedDiagnosis.parse(JSON.parse(latest.diagnosisJson));
      for (const a of d.assumptions) openQuestions.push(a.questionForNextInterview);
      for (const c of d.contradictions) {
        if (!c.resolutionStatus || c.resolutionStatus === "open") openQuestions.push(c.questionToResolve);
      }
    } catch {
      // ignore
    }
  }
  if (client.briefJson) {
    try {
      const b = Brief.parse(JSON.parse(client.briefJson));
      for (const q of b.questionsForFirstInterview) openQuestions.push(q);
    } catch {
      // ignore
    }
  }

  const userTurns = history.filter((h) => h.role === "user").length + 1;
  const prompt = buildInterviewPrompt({
    client: { name: client.name, industry: client.industry, focus: client.focus },
    briefJson: client.briefJson,
    openQuestions: [...new Set(openQuestions)].slice(0, 6),
    role,
    history,
    message,
  });

  try {
    const reply = await runStructured(InterviewReply, redactPii(prompt).text, { maxSteps: 2, timeoutMs: 20000 });
    return NextResponse.json({ ...reply, mode: "ai" });
  } catch (error) {
    if (!(error instanceof AiNotConfiguredError)) {
      console.error(`[interview] ${client.id}:`, error);
    }
    return NextResponse.json({
      ...localInterviewFallback({
        clientName: client.name,
        role,
        openQuestions: [...new Set(openQuestions)],
        userTurns, history, message,
      }),
      mode: "fallback",
    });
  }
}
