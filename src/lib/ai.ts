import "server-only";

import { accessSync, constants, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKJsonValue, SDKUserMessage, ToolName } from "@cursor/sdk";
import type { SqliteLocalAgentStore } from "@cursor/sdk/sqlite";
import { z } from "zod";
import { localModel, localStructured, streamLocalText } from "@/lib/ollama";

export class AiNotConfiguredError extends Error {}

export const AI_MODEL = "grok-4.7";
const AI_MODEL_PARAMS = [
  { id: "fast", value: "true" },
  { id: "reasoning_effort", value: "low" },
  { id: "context", value: "256k" },
];

function apiKey(): string {
  const key = process.env.CURSOR_API_KEY?.trim();
  if (!key) throw new AiNotConfiguredError("CURSOR_API_KEY is not set in .env.");
  return key;
}

// Working directory and SQLite store for the local agent.
// The SDK's default store is `homedir()/.cursor/projects/<slug>/sdk-agent-store/<hash>`.
// `local.stateRoot` is not read. On hosts whose home is the Linux sandbox path
// `/home/sbx_user…`, that mkdir throws ENOENT. Create a real directory first and
// pass it as `local.store`. On Vercel the project directory is read-only, so both
// live under the temp dir.
//
// The agent also reads its home folder while preparing each request. On Vercel that
// folder (/home/sbx_user…) does not exist and every run fails with "Failed to get
// request context", so point HOME at a writable folder in /tmp first.
function ensureWritableHome() {
  try {
    accessSync(homedir(), constants.W_OK);
  } catch {
    const home = join(tmpdir(), "home");
    mkdirSync(home, { recursive: true });
    process.env.HOME = home;
  }
}

function agentDirs(): { cwd: string; stateRoot: string } {
  ensureWritableHome();
  const base = process.env.VERCEL ? tmpdir() : process.cwd();
  const cwd = join(base, ".agent-workspace");
  const stateRoot = join(cwd, "sdk-state");
  mkdirSync(stateRoot, { recursive: true });
  return { cwd, stateRoot };
}

let storePromise: Promise<SqliteLocalAgentStore> | undefined;

function localStore(cwd: string, stateRoot: string): Promise<SqliteLocalAgentStore> {
  storePromise ??= import("@cursor/sdk/sqlite")
    .then(({ SqliteLocalAgentStore }) => SqliteLocalAgentStore.open({ workspaceRef: cwd, stateRoot }))
    .catch((error: unknown) => {
      storePromise = undefined;
      throw error;
    });
  return storePromise;
}

export type AiImage = { data: string; mimeType: string };

export async function runStructured<T extends z.ZodType>(
  schema: T,
  prompt: string,
  options: { images?: AiImage[]; tools?: ToolName[]; maxSteps?: number; timeoutMs?: number } = {},
): Promise<z.infer<T>> {
  const model = localModel();
  if (model) {
    if (options.tools?.length) throw new Error("This Ollama integration cannot run Cursor tools.");
    return localStructured(model, schema, prompt, options.images?.map(({ data }) => data), !!options.timeoutMs);
  }
  if (options.timeoutMs) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        executeStructured(schema, prompt, options, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("AI reply timed out"));
          }, options.timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return executeStructured(schema, prompt, options);
}

async function executeStructured<T extends z.ZodType>(
  schema: T, prompt: string, options: { images?: AiImage[]; tools?: ToolName[]; maxSteps?: number }, signal?: AbortSignal,
): Promise<z.infer<T>> {
  const agent = await createAgent(options.tools ?? []);
  const close = () => agent.close();
  signal?.addEventListener("abort", close, { once: true });
  try {
    signal?.throwIfAborted();
    const outputSchema = z.toJSONSchema(schema, { target: "draft-2020-12" }) as unknown as Record<string, SDKJsonValue>;
    const limits = options.maxSteps ? { maxSteps: options.maxSteps } : undefined;
    let nextMessage: SDKUserMessage = { text: prompt, images: options.images };
    let lastError = "unknown";

    for (let attempt = 0; attempt < 2; attempt++) {
      const run = await agent.send(nextMessage, { outputSchema, limits });
      const result = await run.wait();
      if (result.status !== "finished") {
        lastError = result.error?.message ?? `The model run ended with status ${result.status}.`;
        if (attempt === 1) throw new Error(lastError);
        nextMessage = {
          text: `The previous attempt did not finish cleanly (${lastError}). Reply now with ONLY a single valid JSON object matching the required output schema.`,
        };
        continue;
      }

      const value = result.structuredOutput ?? safeJson(result.result);
      const parsed = schema.safeParse(value);
      if (parsed.success) return parsed.data;

      lastError = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      if (attempt === 1) {
        throw new Error(`The model reply did not match the expected shape: ${lastError || "unknown"}`);
      }
      nextMessage = {
        text: `Your previous JSON reply failed schema validation (${lastError}). Fix only the invalid fields and return a complete, valid JSON object matching the schema.`,
      };
    }
    throw new Error(`The model reply did not match the expected shape: ${lastError}`);
  } finally {
    signal?.removeEventListener("abort", close);
    agent.close();
  }
}

export async function runText(prompt: string, options: { images?: AiImage[] } = {}): Promise<string> {
  const Out = z.object({ text: z.string() });
  const out = await runStructured(Out, `${prompt}\n\nReturn the result in the "text" field.`, options);
  return out.text;
}

function safeJson(text: string | undefined): unknown {
  if (!text) return null;
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

async function createAgent(tools: ToolName[]) {
  const key = apiKey();
  const { cwd, stateRoot } = agentDirs();
  const { Agent } = await import("@cursor/sdk");
  return Agent.create({
    apiKey: key,
    model: { id: AI_MODEL, params: AI_MODEL_PARAMS },
    tools,
    local: {
      cwd,
      store: await localStore(cwd, stateRoot),
      settingSources: [],
    },
  });
}

/** One free-form model turn. Only visible answer deltas reach the browser. */
export function streamText(prompt: string, fallback: () => string, signal: AbortSignal) {
  const model = localModel();
  const localRequest = model ? new AbortController() : undefined;
  const encoder = new TextEncoder();
  let cancel = () => {};
  let readerCancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let done = false;
      let emitted = false;
      let agent: Awaited<ReturnType<typeof createAgent>> | undefined;
      const send = (packet: object) => controller.enqueue(encoder.encode(JSON.stringify(packet) + "\n"));
      const sendDelta = (delta: string) => {
        if (done) return;
        if (delta.trim() || !model) emitted = true;
        send({ delta });
      };
      const finish = (useFallback: boolean) => {
        if (done) return;
        done = true;
        localRequest?.abort();
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        if (useFallback) send({replace: fallback(), guided: true});
        if (!readerCancelled) controller.close();
        agent?.close();
      };
      cancel = () => finish(false);
      const timer = setTimeout(() => finish(true), model ? 75000 : 20000);
      signal.addEventListener("abort", cancel, {once:true});
      if (signal.aborted) { cancel(); return; }
      void (async () => {
        try {
          if (model && localRequest) {
            await streamLocalText(model, prompt, localRequest.signal, sendDelta);
            finish(!emitted);
            return;
          }
          agent = await createAgent([]);
          if (done) { agent.close(); return; }
          const run = await agent.send({text:prompt}, {limits:{maxSteps:1,maxOutputTokens:700}, onDelta: ({update}) => {
            if (update.type === "text-delta") sendDelta(update.text);
          }});
          const result = await run.wait();
          if (done) return;
          if (!emitted && result.result) send({delta:result.result});
          finish(result.status !== "finished" || (!emitted && !result.result));
        } catch { finish(true); }
      })();
    },
    cancel() { readerCancelled = true; cancel(); },
  });
  return new Response(body, {headers:{"Content-Type":"application/x-ndjson","Cache-Control":"no-store"}});
}
