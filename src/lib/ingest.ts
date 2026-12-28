import "server-only";

import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { extractFile, normaliseText, type Extracted } from "@/lib/extract";
import { redactPii } from "@/lib/privacy";

// Every way material enters a workspace (upload, paste, recorder, email, API) goes through here.

export type Origin = "upload" | "paste" | "recorder" | "email" | "drive" | "api" | "client_qa" | "client_note";

export const newIngestKey = () => randomBytes(18).toString("base64url");

function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Untitled";
}

export async function saveSource(input: {
  clientId: string;
  title: string;
  speakerRole?: string | null;
  extracted: Extracted;
  origin: Origin;
  addedBy: string;
  originalFilename?: string | null;
  redact?: boolean;
}) {
  const mask = (value: string) => input.redact === false ? value : redactPii(value).text;
  const content = mask(input.extracted.text);
  if (!content.trim() || content.includes("\0")) throw new Error("No readable text found.");
  return prisma.source.create({
    data: {
      clientId: input.clientId,
      kind: input.speakerRole && input.extracted.kind === "notes" ? "transcript" : input.extracted.kind,
      title: mask(input.title).slice(0, 200),
      speakerRole: input.speakerRole ? mask(input.speakerRole.trim()) || null : null,
      content,
      originalFilename: input.originalFilename ? mask(input.originalFilename) : null,
      mimeType: input.extracted.mimeType,
      origin: input.origin,
      addedBy: mask(input.addedBy),
    },
  });
}

export async function ingestFiles(input: {
  clientId: string;
  files: File[];
  speakerRole?: string | null;
  title?: string | null;
  origin: Origin;
  addedBy: string;
  redact?: boolean;
}): Promise<{ saved: { id: string; title: string }[]; failed: { name: string; error: string }[] }> {
  const saved: { id: string; title: string }[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const file of input.files) {
    if (!file?.name) continue;
    try {
      const extracted = await extractFile(file);
      const title = input.files.length === 1 && input.title?.trim() ? input.title.trim() : titleFromFilename(file.name);
      const source = await saveSource({
        clientId: input.clientId,
        title,
        speakerRole: input.speakerRole,
        extracted,
        origin: input.origin,
        addedBy: input.addedBy,
        originalFilename: file.name,
        redact: input.redact,
      });
      saved.push({ id: source.id, title });
    } catch (error) {
      failed.push({ name: file.name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { saved, failed };
}

export async function ingestText(input: {
  clientId: string;
  title: string;
  text: string;
  speakerRole?: string | null;
  origin: Origin;
  addedBy: string;
  redact?: boolean;
}) {
  const text = normaliseText(input.text);
  if (!text) throw new Error("The text is empty.");
  const looksLikeTranscript = text.split("\n").filter((l) => /^[A-Z][\w .'-]{1,30}:\s/.test(l)).length >= 3;
  return saveSource({
    clientId: input.clientId,
    title: input.title,
    speakerRole: input.speakerRole,
    extracted: { kind: looksLikeTranscript || input.speakerRole ? "transcript" : "notes", text, mimeType: "text/plain" },
    origin: input.origin,
    addedBy: input.addedBy,
    redact: input.redact,
  });
}
