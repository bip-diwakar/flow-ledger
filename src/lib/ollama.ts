import "server-only";

import { z } from "zod";

import { runtimeModel, ollamaUrl } from "./localRuntime";

const chatUrl = ollamaUrl(process.env.FLOW_LEDGER_OLLAMA_PORT);
const packetSchema = z.object({
  message: z.object({ content: z.string() }).optional(),
  done: z.boolean().optional(),
  error: z.string().optional(),
});

export function localModel() {
  return runtimeModel(process.env.FLOW_LEDGER_PROVIDER, process.env.OLLAMA_MODEL);
}

async function request(
  model: string,
  prompt: string,
  signal: AbortSignal,
  format?: object,
  images?: string[],
  longForm = false,
) {
  const response = await fetch(chatUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    redirect: "error",
    signal,
    body: JSON.stringify({
      model,
      stream: true,
      // Free unified memory after a turn on smaller Macs.
      keep_alive: process.env.OLLAMA_KEEP_WARM === "1" ? "2m" : 0,
      format,
      messages: [{ role: "user", content: prompt, images }],
      options: {
        temperature: format ? 0.15 : 0.3,
        repeat_penalty: 1.1,
        num_ctx: 8192,
        num_predict: longForm ? 3200 : format ? 1000 : 300,
      },
    }),
  });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}. Check the local server and model.`);
  return response;
}

export async function localStructured<T extends z.ZodType>(
  model: string,
  schema: T,
  prompt: string,
  images: string[] | undefined,
  shortTurn: boolean,
): Promise<z.infer<T>> {
  const format = z.toJSONSchema(schema);
  const signal = AbortSignal.timeout(shortTurn ? 90000 : 240000);
  let instruction = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request(model, instruction, signal, format, images, !shortTurn);
    let output = "";
    for await (const packet of readPackets(response)) {
      const delta = packet.message?.content ?? "";
      output += delta;
      if (!delta.includes("}") && !packet.done) continue;
      let value: unknown;
      try {
        value = JSON.parse(output);
      } catch {
        continue;
      }
      const parsed = schema.safeParse(value);
      if (parsed.success) return parsed.data;
      break;
    }
    instruction = `${prompt}\nReturn the complete JSON object, using short field values. Include the requested evidence and steps.`;
  }
  throw new Error("Ollama could not produce a complete, valid reply. Try fewer sources or a shorter request.");
}

export async function streamLocalText(
  model: string,
  prompt: string,
  signal: AbortSignal,
  onDelta: (delta: string) => void,
) {
  const response = await request(model, prompt, signal);
  for await (const packet of readPackets(response)) {
    if (packet.message?.content) onDelta(packet.message.content);
  }
}

async function* readPackets(response: Response) {
  if (!response.body) throw new Error("Ollama returned an empty stream.");

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let completed = false;
  try {
    while (!completed) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const packet = packetSchema.parse(JSON.parse(line));
        if (packet.error) throw new Error(packet.error);
        yield packet;
        if (packet.done) completed = true;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (!completed) throw new Error("Ollama closed the stream before finishing.");
}
