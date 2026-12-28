"use server";

import { revision, saveDraft, removeUnusedSource } from "@/lib/review";
import { assertConnected, markStepAssumptions, scopeDiagnosis } from "@/lib/snapshot";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { diff, markAnalysisStarting, scheduleAnalysis } from "@/lib/analyse";
import { buildBrief, normaliseWebsite } from "@/lib/brief";
import { prisma } from "@/lib/db";
import { ingestFiles, ingestText, newIngestKey, type Origin } from "@/lib/ingest";
import { hashPassword, verifyPassword } from "@/lib/password";
import { localDemoDestination, localDemoEnabled } from "@/lib/localDemo";
import { EnrichedDiagnosis } from "@/lib/schema";
import { readSession, requireUser } from "@/lib/session";
import { TEAM_ROLES } from "@/lib/ui";

export type AuthState = { error: string | null; email?: string; name?: string };

async function startSession(user: { id: string; name: string; email: string }) {
  const session = await readSession();
  session.userId = user.id;
  session.name = user.name;
  session.email = user.email;
  await session.save();
}

// The sidebar and home board live in the shared layout, which a redirect alone does not
// re-render. Call this after anything that changes a client's status or the client list.
function refreshLists() {
  revalidatePath("/", "layout");
}

export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: "That email or username and password don't match an account.", email };
  }
  await startSession(user);
  redirect("/");
}

export async function signup(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const back = { email, name };

  const code = process.env.SIGNUP_CODE?.trim();
  if (code && String(formData.get("code") ?? "").trim() !== code) {
    return { error: "That team code is not right. Ask your team lead for it.", ...back };
  }
  if (name.length < 2) return { error: "Enter your full name.", ...back };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address.", ...back };
  if (password.length < 8) return { error: "Use at least 8 characters for the password.", ...back };
  if (await prisma.user.findUnique({ where: { email } })) {
    return { error: "An account with this email already exists. Sign in instead.", ...back };
  }

  const user = await prisma.user.create({ data: { name, email, passwordHash: hashPassword(password) } });
  await startSession(user);
  redirect("/welcome");
}

export async function logout() {
  const session = await readSession();
  session.destroy();
  await session.save();
  redirect("/login");
}

export async function enterLocalDemo(formData: FormData) {
  if (!(await localDemoEnabled())) redirect("/login");

  // This identifier cannot be registered through the email-only signup form.
  const email = "local-demo";
  const user = await prisma.user.upsert({
    where: { email },
    update: { name: "Local Demo" },
    create: {
      email,
      name: "Local Demo",
      passwordHash: hashPassword(randomBytes(32).toString("hex")),
      onboardedAt: new Date(),
    },
  });
  await startSession(user);
  redirect(await localDemoDestination(formData.get("launch") === "1"));
}

export async function createClient(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  const industry = String(formData.get("industry") ?? "").trim();
  const focus = String(formData.get("focus") ?? "").trim();
  const website = normaliseWebsite(String(formData.get("website") ?? ""));
  const client = await prisma.client.create({
    data: {
      name,
      industry: industry || null,
      focus: focus || null,
      website,
      briefStatus: website ? "running" : "none",
      ingestKey: newIngestKey(),
      ownerId: user.id,
    },
  });

  // Optional files dropped in while creating the workspace.
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && !!f.name);
  const { saved, failed } = await ingestFiles({ clientId: client.id, files, origin: "upload", addedBy: user.name });
  if (saved.length) await markAnalysisStarting(client.id);
  after(async () => {
    try {
      if (website) await buildBrief(client.id);
    } finally {
      if (saved.length) await scheduleAnalysis(client.id, { sourceId: null, by: user.name });
    }
  });
  const params = new URLSearchParams();
  if (failed.length) params.set("failed", failed.map(f => f.name + ": " + f.error).join("\n").slice(0, 600));
  if (formData.get("connect") === "1") params.set("import", "1");

  // "Search Gmail and Drive" opens the import sheet for this client straight away.
  refreshLists();
  redirect(`/clients/${client.id}${params.size ? "?" + params : ""}`);
}

export async function addSource(formData: FormData) {
  const user = await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) return;

  const title = String(formData.get("title") ?? "").trim();
  const speakerRole = String(formData.get("speakerRole") ?? "").trim() || null;
  const text = String(formData.get("text") ?? "");
  const originRaw = String(formData.get("origin") ?? "upload");
  const origin: Origin = originRaw === "recorder" ? "recorder" : "upload";
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && !!f.name);

  const redact = formData.get("redactPii") !== "0";
  const savedIds: string[] = [];
  const failed: string[] = [];
  if (files.length) {
    const result = await ingestFiles({ clientId, files, speakerRole, title, origin, addedBy: user.name, redact });
    savedIds.push(...result.saved.map((s) => s.id));
    failed.push(...result.failed.map((f) => `${f.name}: ${f.error}`));
  }
  if (text.trim()) {
    const source = await ingestText({ clientId, title: title || "Pasted notes", text, speakerRole, origin: "paste", addedBy: user.name, redact });
    savedIds.push(source.id);
  }

  if (savedIds.length) {
    await markAnalysisStarting(clientId);
    after(() => scheduleAnalysis(clientId, { sourceId: savedIds[savedIds.length - 1], by: user.name }));
  }

  const params = new URLSearchParams();
  if (savedIds.length) params.set("added", String(savedIds.length));
  if (failed.length) params.set("failed", failed.join("\n").slice(0, 600));
  refreshLists();
  redirect(`/clients/${clientId}?${params}`);
}

export async function reanalyse(formData: FormData) {
  const user = await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  const client = await prisma.client.findUnique({ where: { id: clientId }, include: { _count: { select: { sources: true } } } });
  if (!client || client._count.sources === 0) return;
  await markAnalysisStarting(clientId);
  after(() => scheduleAnalysis(clientId, { sourceId: null, by: user.name }));
  refreshLists();
  redirect(`/clients/${clientId}`);
}

export async function retryBrief(formData: FormData) {
  await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  const website = normaliseWebsite(String(formData.get("website") ?? ""));
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) return;
  await prisma.client.update({
    where: { id: clientId },
    data: { website: website ?? client.website, briefStatus: website || client.website ? "running" : "none" },
  });
  after(() => buildBrief(clientId));
  redirect(`/clients/${clientId}`);
}

export async function rotateIngestKey(formData: FormData) {
  await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  await prisma.client.update({ where: { id: clientId }, data: { ingestKey: newIngestKey() } });
  redirect(`/clients/${clientId}?connections=1`);
}

const stale = "This version changed. Review the latest details and try again.";

function reviewConflict(v: {clientId: string; number: number}): never {
  redirect(`/clients/${v.clientId}?version=${v.number}&notice=${encodeURIComponent(stale)}`);
}

export async function approveVersion(formData: FormData) {
  const user = await requireUser();
  const versionId = String(formData.get("versionId") ?? "");
  const version = await prisma.version.findUnique({ where: { id: versionId } });
  if (!version) return;
  if (version.status !== "draft" || revision(version) !== formData.get("revision")) reviewConflict(version);
  const scoped = scopeDiagnosis(EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson)), version.sourceIdsJson);
  if (!await saveDraft(version, JSON.stringify(scoped), user.name)) reviewConflict(version);

  refreshLists();
  redirect(`/clients/${version.clientId}?version=${version.number}`);
}

// Consultant review: edit or remove a finding in a draft before it is approved.
export async function editFinding(formData: FormData) {
  const user = await requireUser();
  const versionId = String(formData.get("versionId") ?? "");
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const op = String(formData.get("op") ?? "update");
  const version = await prisma.version.findUnique({ where: { id: versionId } });
  if (!version) return;
  if (version.status !== "draft" || revision(version) !== formData.get("revision")) reviewConflict(version);

  const d = EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson));
  const text = (name: string) => String(formData.get(name) ?? "").trim();

  if (kind === "problem") {
    if (op === "delete") {
      d.problems = d.problems.filter((p) => p.id !== id).sort((a, b) => a.rank - b.rank).map((p, i) => ({ ...p, rank: i + 1 }));
    } else {
      d.problems = d.problems.map((p) => {
        if (p.id !== id) return p;
        const category = text("category");
        return {
          ...p,
          title: text("title") || p.title,
          description: text("description") || p.description,
          recommendation: {
            ...p.recommendation,
            category: (["existing_tool", "ai_or_custom", "digitise_first"].includes(category) ? category : p.recommendation.category) as typeof p.recommendation.category,
            suggestedSolution: text("suggestedSolution") || p.recommendation.suggestedSolution,
          },
          editedBy: user.name,
        };
      });
    }
  } else if (kind === "step") {
    const validTools = ["paper", "excel", "whatsapp", "email", "phone", "in_person", "software", "none", "unknown"] as const;
    if (op === "delete") {
      d.process.steps = d.process.steps.filter((s) => s.id !== id);
      d.process.flows = d.process.flows.filter((f) => f.from !== id && f.to !== id);
      d.problems = d.problems.map((p) => ({ ...p, relatedStepIds: p.relatedStepIds.filter((sid) => sid !== id) }));
      d.contradictions = d.contradictions.map((c) => ({ ...c, relatedStepIds: c.relatedStepIds.filter((sid) => sid !== id) }));
    } else {
      const toolVal = text("tool");
      const manualVal = formData.get("isManual");
      const waitVal = text("waitTime");
      d.process.steps = d.process.steps.map((s) => {
        if (s.id !== id) return s;
        return {
          ...s,
          evidence: (text("label") === s.label && text("description") === s.description &&
            toolVal === s.tool && (waitVal || null) === s.waitTime && (manualVal === "1") === s.isManual)
            ? s.evidence : s.evidence.map(e => ({ ...e, verified: false, matchedLocation: null })),
          label: text("label") || s.label,
          description: text("description") || s.description,
          tool: (validTools as readonly string[]).includes(toolVal) ? (toolVal as typeof s.tool) : s.tool,
          isManual: manualVal === "1" || manualVal === "on" || manualVal === "true",
          waitTime: waitVal || null,
          editedBy: user.name,
        };
      });
    }
  } else if (kind === "contradiction") {
    if (op === "delete") {
      d.contradictions = d.contradictions.filter((c) => c.id !== id);
    } else {
      const validStatuses = ["open", "both_true", "confirmed_by_data", "resolved"] as const;
      const statusRaw = text("resolutionStatus");
      const noteRaw = text("resolutionNote");
      d.contradictions = d.contradictions.map((c) => {
        if (c.id !== id) return c;
        return {
          ...c,
          resolutionStatus: (validStatuses as readonly string[]).includes(statusRaw)
            ? (statusRaw as (typeof validStatuses)[number])
            : c.resolutionStatus ?? "open",
          resolutionNote: noteRaw || null,
          editedBy: user.name,
        };
      });
    }
  } else if (kind === "assumption" && op === "delete") {
    d.assumptions = d.assumptions.filter((a) => a.id !== id);
  } else {
    return;
  }

  if (kind === "step" && op === "delete") assertConnected(d.process);
  markStepAssumptions(d);
  if (!await saveDraft(version, JSON.stringify(EnrichedDiagnosis.parse(d)))) reviewConflict(version);
  refreshLists();
  redirect(`/clients/${version.clientId}?version=${version.number}`);
}

// Finishes the welcome flow: saves the role and opens where the person chose to start.
export async function completeOnboarding(formData: FormData) {
  const user = await requireUser();
  const role = String(formData.get("role") ?? "");
  const next = String(formData.get("next") ?? "/");
  await prisma.user.update({
    where: { id: user.id },
    data: { onboardedAt: new Date(), ...(TEAM_ROLES.includes(role) ? { role } : {}) },
  });
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

// ---------- Gmail and Drive: find earlier emails and documents about a client ----------

export async function searchGoogle(clientId: string) {
  const user = await requireUser();
  const { googleConfigured, searchDrive, searchGmail, searchTerms } = await import("@/lib/google");
  if (!googleConfigured()) return { error: "Google is not set up on this server yet.", emails: [], files: [] };
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) return { error: "Client not found.", emails: [], files: [] };
  try {
    const terms = searchTerms(client);
    const [emails, files] = await Promise.all([searchGmail(user.id, terms.gmail), searchDrive(user.id, terms.drive)]);
    return { error: null, emails, files, searchedFor: terms.domain ? `${client.name} or ${terms.domain}` : client.name };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Search failed.", emails: [], files: [] };
  }
}

export async function importFromGoogle(clientId: string, emailIds: string[], files: { id: string; name: string; mimeType: string }[]) {
  const user = await requireUser();
  const { driveFile, emailThreadText } = await import("@/lib/google");
  const { extractFile, normaliseText } = await import("@/lib/extract");
  const { saveSource } = await import("@/lib/ingest");
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client) return { added: 0, failed: ["Client not found."] };

  const ids: string[] = [];
  const failed: string[] = [];
  for (const id of emailIds.slice(0, 20)) {
    try {
      const { title, text } = await emailThreadText(user.id, id);
      const source = await saveSource({
        clientId,
        title,
        extracted: { kind: "document", text: normaliseText(text), mimeType: "message/rfc822" },
        origin: "email",
        addedBy: user.name,
      });
      ids.push(source.id);
    } catch (error) {
      failed.push(error instanceof Error ? error.message : "An email could not be read.");
    }
  }
  for (const f of files.slice(0, 15)) {
    try {
      const file = await driveFile(user.id, f);
      const extracted = await extractFile(file);
      const source = await saveSource({ clientId, title: f.name, extracted, origin: "drive", addedBy: user.name, originalFilename: f.name });
      ids.push(source.id);
    } catch (error) {
      failed.push(`${f.name}: ${error instanceof Error ? error.message : "could not be read"}`);
    }
  }
  if (ids.length) {
    await markAnalysisStarting(clientId);
    after(() => scheduleAnalysis(clientId, { sourceId: ids[ids.length - 1], by: user.name }));
  }
  return { added: ids.length, failed };
}

export async function disconnectGoogle() {
  const user = await requireUser();
  await prisma.googleAccount.deleteMany({ where: { userId: user.id } });
}

/** Deletes every access key the signed-in user created; connected assistants lose access at once. */
export async function revokeApiTokens() {
  const user = await requireUser();
  const { count } = await prisma.apiToken.deleteMany({ where: { userId: user.id } });
  return count;
}

export async function countApiTokens() {
  const user = await requireUser();
  return prisma.apiToken.count({ where: { userId: user.id } });
}

// Personal token for an AI coding tool (MCP). Returned once, stored only as a hash.
export async function createApiToken(name: string, clientId: string, version: number, sources: boolean) {
  const user = await requireUser();
  const { createToken } = await import("@/lib/apiTokens");
  return createToken(user.id, name || "AI tool", clientId, version, sources);
}

export async function deleteSource(formData: FormData) {
  await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  const sourceId = String(formData.get("sourceId") ?? "");
  if (!clientId || !sourceId) return;
  if (!await removeUnusedSource(clientId, sourceId)) {
    redirect(`/clients/${clientId}?tab=sources&notice=Evidence+in+use+or+unavailable.+Nothing+removed.`);
  }
  refreshLists();
  redirect(`/clients/${clientId}?tab=sources`);
}

export async function deleteClient(formData: FormData) {
  await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  if (!clientId) return;
  await prisma.client.deleteMany({ where: { id: clientId } });
  refreshLists();
  redirect("/");
}

// Applies consultant-confirmed AI Copilot edits to a Draft version.
// If the currently viewed version is already Approved, clones it into a fresh Draft first so approved snapshots stay immutable.
export async function applyCopilotEdits(clientId: string, versionId: string, rawEdits: unknown, expectedRevision: string) {
  const user = await requireUser();
  const { z } = await import("zod");
  const { applyCopilotEditsToDiagnosis, CopilotEdit } = await import("@/lib/copilot");
  const parsedEdits = z.array(CopilotEdit).safeParse(rawEdits);
  if (!parsedEdits.success || parsedEdits.data.length === 0) {
    return { ok: false as const, error: "No valid edits to apply." };
  }

  const version = await prisma.version.findFirst({ where: { id: versionId, clientId } });
  if (!version) return { ok: false as const, error: "Diagnosis version not found." };

  if (revision(version) !== expectedRevision) return { ok: false as const, error: stale };
  const current = EnrichedDiagnosis.parse(JSON.parse(version.diagnosisJson));
  let result;
  try {
    result = applyCopilotEditsToDiagnosis(current, parsedEdits.data, `AI Copilot (${user.name})`);
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Invalid edit" };
  }
  const { next, applied } = result;
  if (applied === 0) return { ok: false as const, error: "None of the proposed edits matched the current diagnosis." };

  if (version.status === "approved") {
    const latest = await prisma.version.findFirst({ where: { clientId }, orderBy: { number: "desc" } });
    const nextNumber = (latest?.number ?? version.number) + 1;
    await prisma.version.create({
      data: {
        clientId,
        number: nextNumber,
        status: "draft",
        diagnosisJson: JSON.stringify(next),
        changesJson: JSON.stringify(diff(current, next)),
        sourceIdsJson: version.sourceIdsJson,
        triggerSourceId: null,
        triggeredBy: `${user.name} (AI Copilot)`,
        model: version.model,
        durationMs: 0,
        fromCache: false,
      },
    });
    refreshLists();
    return { ok: true as const, applied, versionNumber: nextNumber, createdDraft: true };
  }

  if (!await saveDraft(version, JSON.stringify(next))) return { ok: false as const, error: stale };
  refreshLists();
  return { ok: true as const, applied, versionNumber: version.number, createdDraft: false };
}

/** Archives a finished client (hidden from home and the main list) or restores it. Nothing is deleted. */
export async function setClientArchived(formData: FormData) {
  await requireUser();
  const clientId = String(formData.get("clientId") ?? "");
  const archive = formData.get("archive") === "1";
  if (!clientId) return;
  await prisma.client.update({ where: { id: clientId }, data: { archivedAt: archive ? new Date() : null } });
  refreshLists();
  redirect(archive ? "/" : `/clients/${clientId}`);
}
