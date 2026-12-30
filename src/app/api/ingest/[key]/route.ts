import { after } from "next/server";
import { scheduleAnalysis } from "@/lib/analyse";
import { prisma } from "@/lib/db";
import { ingestFiles, ingestText, type Origin } from "@/lib/ingest";

// An analysis takes 2 to 3 minutes and runs after the response is sent.
export const maxDuration = 300;

// Ingestion endpoint for connected sources: a recorder's export, an email or Drive
// automation (Zapier, Make, n8n), or any script. Authenticated by the workspace's
// secret ingest key, which the consultant can rotate in the workspace.
//
// multipart/form-data: files (one or more), title?, role?, origin?, addedBy?
// application/json:    { title, text, role?, origin?, addedBy? }

const origins: Origin[] = ["recorder", "email", "drive", "api"];

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const client = key ? await prisma.client.findUnique({ where: { ingestKey: key } }) : null;
  if (!client) return Response.json({ error: "Unknown ingest key." }, { status: 404 });

  const contentType = request.headers.get("content-type") ?? "";
  const pick = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const asOrigin = (value: string): Origin => (origins.includes(value as Origin) ? (value as Origin) : "api");

  try {
    let savedIds: string[] = [];
    let failed: { name: string; error: string }[] = [];
    let addedBy = "Connected source";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const origin = asOrigin(pick(form.get("origin")));
      addedBy = pick(form.get("addedBy")) || originLabel(origin);
      const files = form.getAll("files").concat(form.getAll("file")).filter((f): f is File => f instanceof File && f.size > 0);
      if (!files.length) return Response.json({ error: "No files in the request. Send them as 'files'." }, { status: 400 });
      const result = await ingestFiles({
        clientId: client.id,
        files,
        title: pick(form.get("title")) || null,
        speakerRole: pick(form.get("role")) || null,
        origin,
        addedBy,
      });
      savedIds = result.saved.map((s) => s.id);
      failed = result.failed;
    } else {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const text = pick(body?.text);
      if (!text) return Response.json({ error: "Send JSON with a 'text' field, or multipart files." }, { status: 400 });
      const origin = asOrigin(pick(body?.origin));
      addedBy = pick(body?.addedBy) || originLabel(origin);
      const source = await ingestText({
        clientId: client.id,
        title: pick(body?.title) || `${originLabel(origin)} ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
        text,
        speakerRole: pick(body?.role) || null,
        origin,
        addedBy,
      });
      savedIds = [source.id];
    }

    if (savedIds.length) {
      after(() => scheduleAnalysis(client.id, { sourceId: savedIds[savedIds.length - 1], by: addedBy }));
    }
    return Response.json({ saved: savedIds.length, sourceIds: savedIds, failed, analysis: savedIds.length ? "started" : "skipped" }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not ingest." }, { status: 400 });
  }
}

function originLabel(origin: Origin): string {
  return { recorder: "Recorder", email: "Email", drive: "Google Drive", api: "API", upload: "Upload", paste: "Paste", client_qa: "Client self-service", client_note: "Client note" }[origin];
}
