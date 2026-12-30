import JSZip from "jszip";
import { agentsMd, buildBrief, loadHandoff, mermaid } from "@/lib/handoff";
import { readSession } from "@/lib/session";

// Build kit: unzip into the project folder. Cursor, Codex and Claude Code read AGENTS.md
// automatically; it points them to the brief, the diagram, the data and the sources.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session.userId) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const requested = new URL(request.url).searchParams.get("version");
  const version = requested === null ? null : Number(requested);
  if (version !== null && (!Number.isSafeInteger(version) || version < 1 || version > 2147483647)) {
    return new Response("Invalid version.", { status: 400 });
  }
  const handoff = await loadHandoff(id, version);
  if (!handoff) return new Response("No approved diagnosis for this selection.", { status: 404 });

  const zip = new JSZip();
  zip.file("AGENTS.md", agentsMd(handoff.client.name));
  const dir = zip.folder("flow-ledger")!;
  dir.file("BUILD_BRIEF.md", buildBrief(handoff));
  dir.file("process.mmd", mermaid(handoff.diagnosis));
  dir.file("diagnosis.json", JSON.stringify(handoff.diagnosis, null, 2));
  const sources = dir.folder("sources")!;
  for (const [index, s] of handoff.client.sources.entries()) sources.file(`${index + 1}-${s.title.replace(/[^\w\- ]+/g, "").trim() || s.id}.txt`, s.content);

  const body = await zip.generateAsync({ type: "uint8array" });
  const name = `${handoff.client.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-build-kit-v${handoff.version.number}.zip`;
  return new Response(body as unknown as BodyInit, { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"` } });
}
