import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

// Read-only Gmail and Drive access for a consultant, used to find earlier emails and
// documents about a client. Nothing is imported until the consultant picks it.

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.readonly",
];

export function googleConfigured(): boolean {
  return !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
}

export function redirectUri(origin: string): string {
  return `${origin}/api/google/callback`;
}

// ---------- token encryption (AES-256-GCM, key derived from SESSION_PASSWORD) ----------

function key(): Buffer {
  const secret = process.env.SESSION_PASSWORD;
  if (!secret) throw new Error("SESSION_PASSWORD is not set.");
  return createHash("sha256").update(`google-tokens:${secret}`).digest();
}

export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

function decrypt(value: string): string {
  const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

// ---------- OAuth ----------

export async function exchangeCode(code: string, origin: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  const body = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(body.error_description ?? "Google sign-in failed.");
  const email = body.id_token ? (JSON.parse(Buffer.from(body.id_token.split(".")[1], "base64url").toString()) as { email?: string }).email : undefined;
  return { ...body, email: email ?? "Google account" };
}

async function accessToken(userId: string): Promise<string> {
  const account = await prisma.googleAccount.findUnique({ where: { userId } });
  if (!account) throw new Error("Connect your Google account first.");
  if (account.accessToken && account.expiresAt && account.expiresAt.getTime() > Date.now() + 60_000) {
    return decrypt(account.accessToken);
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: decrypt(account.refreshToken),
      grant_type: "refresh_token",
    }),
  });
  const body = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === "invalid_grant") await prisma.googleAccount.delete({ where: { userId } });
    throw new Error("Google access expired. Connect your Google account again.");
  }
  await prisma.googleAccount.update({
    where: { userId },
    data: { accessToken: encrypt(body.access_token), expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000) },
  });
  return body.access_token;
}

async function google<T>(userId: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken(userId)}` } });
  if (!res.ok) throw new Error(`Google API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function googleBytes(userId: string, url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken(userId)}` } });
  if (!res.ok) throw new Error(`Google API error ${res.status}`);
  return res.arrayBuffer();
}

// ---------- search ----------

export type FoundEmail = { id: string; subject: string; from: string; date: string; snippet: string; messages: number };
export type FoundFile = { id: string; name: string; mimeType: string; modified: string; owner: string };

type Header = { name: string; value: string };
type GmailPart = { mimeType?: string; body?: { data?: string; size?: number }; parts?: GmailPart[]; headers?: Header[] };
type GmailMessage = { id: string; snippet?: string; internalDate?: string; payload?: GmailPart };

const header = (m: GmailMessage, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

export function searchTerms(client: { name: string; website: string | null }) {
  const domain = client.website ? new URL(client.website).hostname.replace(/^www\./, "") : null;
  const name = client.name.replace(/["']/g, "").trim();
  const gmail = [domain ? `from:${domain}` : null, domain ? `to:${domain}` : null, `"${name}"`].filter(Boolean).join(" OR ");
  return { gmail: `(${gmail}) newer_than:3y`, drive: name.replace(/\\/g, ""), domain };
}

export async function searchGmail(userId: string, query: string): Promise<FoundEmail[]> {
  const list = await google<{ threads?: { id: string }[] }>(userId, `https://gmail.googleapis.com/gmail/v1/users/me/threads?maxResults=20&q=${encodeURIComponent(query)}`);
  const threads = list.threads ?? [];
  return Promise.all(
    threads.map(async (t) => {
      const thread = await google<{ messages?: GmailMessage[] }>(
        userId,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${t.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
      );
      const messages = thread.messages ?? [];
      const first = messages[0];
      const last = messages[messages.length - 1] ?? first;
      return {
        id: t.id,
        subject: (first && header(first, "Subject")) || "(no subject)",
        from: first ? header(first, "From").replace(/<.*>/, "").trim() : "",
        date: last?.internalDate ? new Date(Number(last.internalDate)).toISOString() : "",
        snippet: last?.snippet ?? "",
        messages: messages.length,
      };
    }),
  );
}

export async function searchDrive(userId: string, term: string): Promise<FoundFile[]> {
  const q = `fullText contains '${term.replace(/'/g, "\\'")}' and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
  const res = await google<{ files?: { id: string; name: string; mimeType: string; modifiedTime: string; owners?: { displayName?: string }[] }[] }>(
    userId,
    `https://www.googleapis.com/drive/v3/files?pageSize=15&fields=files(id,name,mimeType,modifiedTime,owners(displayName))&q=${encodeURIComponent(q)}`,
  );
  return (res.files ?? []).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, modified: f.modifiedTime, owner: f.owners?.[0]?.displayName ?? "" }));
}

// ---------- fetch full content for import ----------

function decodeBody(data?: string) {
  return data ? Buffer.from(data, "base64url").toString("utf8") : "";
}

function textOf(part: GmailPart | undefined): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return decodeBody(part.body.data);
  const plain = part.parts?.map(textOf).find((t) => t.trim());
  if (plain) return plain;
  if (part.mimeType === "text/html" && part.body?.data) {
    return decodeBody(part.body.data).replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  }
  return "";
}

export async function emailThreadText(userId: string, threadId: string): Promise<{ title: string; text: string }> {
  const thread = await google<{ messages?: GmailMessage[] }>(userId, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`);
  const messages = thread.messages ?? [];
  const subject = (messages[0] && header(messages[0], "Subject")) || "(no subject)";
  const parts = messages.map((m) => {
    const body = textOf(m.payload)
      .split("\n")
      .filter((line) => !line.trim().startsWith(">"))
      .join("\n")
      .split(/\nOn .{5,120} wrote:\n/)[0]
      .trim();
    return `From: ${header(m, "From")}\nDate: ${header(m, "Date")}\n\n${body}`;
  });
  return { title: `Email: ${subject}`.slice(0, 200), text: `Subject: ${subject}\n\n${parts.join("\n\n-----\n\n")}` };
}

const exportAs: Record<string, { mime: string; ext: string }> = {
  "application/vnd.google-apps.document": { mime: "text/plain", ext: ".txt" },
  "application/vnd.google-apps.presentation": { mime: "text/plain", ext: ".txt" },
  "application/vnd.google-apps.spreadsheet": { mime: "text/csv", ext: ".csv" },
};

export async function driveFile(userId: string, file: { id: string; name: string; mimeType: string }): Promise<File> {
  const exp = exportAs[file.mimeType];
  if (exp) {
    const bytes = await googleBytes(userId, `https://www.googleapis.com/drive/v3/files/${file.id}/export?mimeType=${encodeURIComponent(exp.mime)}`);
    return new File([bytes], `${file.name}${exp.ext}`, { type: exp.mime });
  }
  if (file.mimeType.startsWith("application/vnd.google-apps")) throw new Error(`${file.name} is a Google file type that can't be read as text.`);
  const bytes = await googleBytes(userId, `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`);
  return new File([bytes], file.name, { type: file.mimeType });
}
