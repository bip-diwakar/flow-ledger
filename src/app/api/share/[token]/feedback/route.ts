import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ingestText } from "@/lib/ingest";

const FeedbackBody = z.object({
  role: z.string().trim().max(60).optional(),
  note: z.string().trim().min(2).max(2000),
});

// Allows a client viewing an approved shared diagnosis (/share/[token]) to leave a
// clarification or correction note for the consultant. Saved as a redacted Source
// without altering the approved diagnosis snapshot.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await prisma.client.findUnique({
    where: { shareToken: token },
    include: { versions: { where: { status: "approved" }, take: 1 } },
  });
  if (!client || client.versions.length === 0) {
    return NextResponse.json({ error: "Shared diagnosis not found." }, { status: 404 });
  }

  const parsed = FeedbackBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Write a short note or question first." }, { status: 400 });
  }

  const role = parsed.data.role?.trim() || "Client";
  const text = [
    `Client clarification note (${role}) — ${client.name}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    "",
    `${role}: ${parsed.data.note}`,
  ].join("\n");

  const source = await ingestText({
    clientId: client.id,
    title: `Client note (${role})`,
    text,
    speakerRole: role,
    origin: "client_note",
    addedBy: "Client (shared link)",
    redact: true,
  });

  return NextResponse.json({ ok: true, sourceId: source.id });
}
