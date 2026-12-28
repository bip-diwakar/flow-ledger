// The local runtime never selects a hosted model just because a key exists.
export function runtimeModel(provider?: string, configured?: string) {
  if (provider === "cursor") return undefined;
  const model = configured?.trim() || "qwen3-vl:2b-instruct";
  if (/cloud/i.test(model)) throw new Error("Choose a downloaded Ollama model.");
  return model;
}

export function ollamaUrl(port = "11434") {
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Invalid Ollama port.");
  }
  return `http://127.0.0.1:${port}/api/chat`;
}
