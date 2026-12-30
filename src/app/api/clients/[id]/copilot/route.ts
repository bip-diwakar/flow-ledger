import { redactPii } from "@/lib/privacy";
import { snapshotSources } from "@/lib/snapshot";
import { NextResponse } from "next/server";
import { z } from "zod";
import { streamText, runStructured } from "@/lib/ai";
import { buildCopilotPrompt, CopilotReply, wantsDraftEdit, localCopilotFallback, previewEdits } from "@/lib/copilot";
import { prisma } from "@/lib/db";
import { EnrichedDiagnosis } from "@/lib/schema";
import { readSession } from "@/lib/session";

const RequestBody = z.object({
  focus: z.string().max(200).default(""),
  message: z.string().trim().min(1).max(4000),
  versionNumber: z.number().int().positive().nullable().optional(),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) }))
    .max(20)
    .default([]),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session.userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { id } = await params;
  const parsedBody = RequestBody.safeParse(await request.json().catch(() => null));
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Write a question or instruction for the copilot." }, { status: 400 });
  }

  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      sources: { orderBy: { createdAt: "asc" } },
      versions: { orderBy: { number: "desc" } },
    },
  });
  if (!client) return NextResponse.json({ error: "Client not found." }, { status: 404 });

  const { message, versionNumber, history } = parsedBody.data;
  const version =
    (versionNumber ? client.versions.find((v) => v.number === versionNumber) : null) ?? client.versions[0] ?? null;
  const diagnosis = version ? EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson)) : null;

  const sources = version ? snapshotSources(client.sources, version.sourceIdsJson) : client.sources;
  const prompt = buildCopilotPrompt({
    client: { name: client.name, industry: client.industry, website: client.website, focus: client.focus },
    briefJson: client.briefJson,
    sources: sources.map((s) => ({
      id: s.id,
      title: s.title,
      kind: s.kind,
      speakerRole: s.speakerRole,
      content: s.content,
    })),
    diagnosis,
    history,
    focus: parsedBody.data.focus,
    message,
  });

  if (!wantsDraftEdit(message, parsedBody.data.focus)) {
    const fallback = () => {
      const result = localCopilotFallback({clientName: client.name, diagnosis, sourcesCount: sources.length, history, focus: parsedBody.data.focus, message});
      return [result.reply, ...result.followUpQuestions.map((q,i) => `${i+1}. ${q}`)].join("\n");
    };
    return streamText(redactPii(prompt + "\nReply in plain conversational prose. Use [step:ID] and [source:ID] when citing supplied IDs. Never output JSON or propose writes.").text, fallback, request.signal);
  }
  try {
    const reply = await runStructured(CopilotReply, redactPii(prompt).text, { maxSteps: 1, timeoutMs: 20000 });
    return NextResponse.json({ ...previewEdits(diagnosis, message, reply), mode: "ai" });
  } catch {
    return NextResponse.json({
      ...localCopilotFallback({
        clientName: client.name,
        diagnosis,
        sourcesCount: sources.length,
        history, focus: parsedBody.data.focus,
        message,
      }),
      mode: "fallback",
    });
  }
}
