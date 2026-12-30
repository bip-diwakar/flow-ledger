import { scopeForToken } from "@/lib/apiTokens";

import { buildBrief, loadHandoff, mermaid } from "@/lib/handoff";

// MCP server (Streamable HTTP, stateless JSON responses) so AI coding tools such as
// Cursor or Claude Code can read an approved discovery directly. Auth: Bearer <personal token>.

const SERVER = { name: "flow-ledger", version: "1.0.0" };
const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];

const clientArg = { type: "string", description: "Client id or client name (from list_clients)." };
const versionArg = { type: "number", description: "Optional version. Must match the approved version linked to this key." };

const TOOLS = [
  {
    name: "list_clients",
    description: "Show the client and approved version linked to this key.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_build_brief",
    description:
      "The build specification from an approved discovery: users, current process (Mermaid), ranked things to build with success measures and evidence, what to digitise first, contradictions, data the client keeps and open questions. Start here before writing code.",
    inputSchema: { type: "object", properties: { client: clientArg, version: versionArg }, required: ["client"], additionalProperties: false },
  },
  {
    name: "get_process_diagram",
    description: "The client's current process as a Mermaid flowchart, one swimlane per role. Problem steps are outlined; dashed arrows are rework.",
    inputSchema: { type: "object", properties: { client: clientArg, version: versionArg }, required: ["client"], additionalProperties: false },
  },
  {
    name: "get_diagnosis",
    description: "The full structured diagnosis as JSON: actors, process steps and flows, problems with scores and recommendations, contradictions, assumptions, and the verified quotes behind each.",
    inputSchema: { type: "object", properties: { client: clientArg, version: versionArg }, required: ["client"], additionalProperties: false },
  },
  {
    name: "list_sources",
    description: "List the interviews, notes, documents and spreadsheets collected for a client.",
    inputSchema: { type: "object", properties: { client: clientArg }, required: ["client"], additionalProperties: false },
  },
  {
    name: "get_source",
    description: "The full text of one source (interview transcript, email, document or spreadsheet rows) by id from list_sources.",
    inputSchema: { type: "object", properties: { source_id: { type: "string" } }, required: ["source_id"], additionalProperties: false },
  },
];

const PROMPTS = [
  {
    name: "start_building",
    description: "Start development from an approved Flow Ledger discovery. Loads the full build brief into the conversation.",
    arguments: [{ name: "client", description: "Client name or id. Leave empty to use the client linked to this key.", required: false }],
  },
];

type Scope = NonNullable<Awaited<ReturnType<typeof scopeForToken>>>;
type Handoff = NonNullable<Awaited<ReturnType<typeof loadHandoff>>>;

async function selection(scope: Scope, args: Record<string, unknown>) {
  if (args.version !== undefined && args.version !== scope.number) return null;
  const h = await loadHandoff(scope.clientId, scope.number);
  if (!h || h.version.id !== scope.id) return null;
  if (args.client !== undefined && args.client !== h.client.id &&
      String(args.client).trim().toLowerCase() !== h.client.name.toLowerCase()) return null;
  return h;
}

function startBuildingPrompt(handoff: Handoff, sources: boolean) {
  const {client} = handoff;
  const text = `You are starting development from an approved business discovery (Flow Ledger). The build brief is below.

1. Save it as flow-ledger/BUILD_BRIEF.md in this project and add a short AGENTS.md pointing to it, so later sessions keep the context.
2. Propose a short architecture in flow-ledger/PLAN.md that fits this repository.
3. Build the first item under "What to build", end to end. Respect "Fix or digitise first".
4. Do not add requirements the brief does not support. Use the flow-ledger tools (get_process_diagram, get_diagnosis) when you need more detail.

<build_brief>
${buildBrief(handoff, sources)}
</build_brief>`;
  return {
    description: `Build from ${client.name}, diagnosis v${handoff.version.number}`,
    messages: [{ role: "user", content: { type: "text", text } }],
  };
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const reply = (id: Rpc["id"], result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
const fail = (id: Rpc["id"], code: number, message: string, status = 200) => Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
const text = (value: string, isError = false) => ({ content: [{ type: "text", text: value }], ...(isError ? { isError: true } : {}) });

const sourceTool = (name:string) => name === "get_source" || name === "list_sources";

async function callTool(name: string, args: Record<string, unknown>, scope: Scope) {
  if (!scope.sources && sourceTool(name)) return text("Source access was not granted.", true);
  const handoff = await selection(scope, args);
  if (!handoff) return text("Select the approved discovery linked to this key.", true);
  const {client} = handoff;
  if (name === "list_clients") return text(`- ${client.name} (id: ${client.id}): approved v${scope.number}`);
  if (name === "get_source") {
    const source = client.sources.find(s => s.id === args.source_id);
    if (!source) return text("Source not found.", true);
    return text(`# ${source.title}\nClient: ${client.name} · ${source.kind}\n\n${source.content}`);
  }
  if (name === "list_sources") {
    return text(client.sources.map(s => `- ${s.title} (id: ${s.id}) · ${s.kind}`).join("\n") || "No sources yet.");
  }
  if (name === "get_build_brief") return text(buildBrief(handoff, scope.sources));
  if (name === "get_process_diagram") return text("```mermaid\n" + mermaid(handoff.diagnosis) + "\n```");
  if (name === "get_diagnosis") return text(JSON.stringify(handoff.diagnosis, null, 2));
  return text(`Unknown tool: ${name}`, true);
}

export async function POST(request: Request) {
  const scope = await scopeForToken(request.headers.get("authorization"));
  if (!scope) {
    return new Response(JSON.stringify({ error: "Create a new key for an approved version under Your coding assistant." }), {
      status: 401,
      headers: { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer realm="flow-ledger"' },
    });
  }

  let msg: Rpc;
  try {
    msg = (await request.json()) as Rpc;
  } catch {
    return fail(null, -32700, "Parse error", 400);
  }
  if (!msg || typeof msg.method !== "string") return fail(msg?.id, -32600, "Invalid request", 400);
  // Notifications (no id) need no answer.
  if (msg.id === undefined || msg.id === null) return new Response(null, { status: 202 });

  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return reply(msg.id, {
        protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: SERVER,
        instructions: "Flow Ledger holds approved business discoveries. Call list_clients, then get_build_brief for the client you are building for.",
      });
    }
    case "ping":
      return reply(msg.id, {});
    case "prompts/list":
      return reply(msg.id, { prompts: PROMPTS });
    case "prompts/get": {
      if (msg.params?.name !== "start_building") return fail(msg.id, -32602, "Unknown prompt");
      try {
        const handoff = await selection(scope, (msg.params?.arguments as Record<string, unknown>) ?? {});
        if (!handoff) return fail(msg.id, -32602, "Selection unavailable.");
        return reply(msg.id, startBuildingPrompt(handoff, scope.sources));
      } catch {
        return fail(msg.id, -32603, "Prompt failed.");
      }
    }
    case "tools/list":
      return reply(msg.id, { tools: TOOLS.filter(t => scope.sources || !sourceTool(t.name)) });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments as Record<string, unknown>) ?? {};
      try {
        return reply(msg.id, await callTool(name, args, scope));
      } catch {
        return reply(msg.id, text("Tool failed.", true));
      }
    }
    default:
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function GET() {
  return new Response("Flow Ledger MCP endpoint. Use POST with a Bearer token.", { status: 405, headers: { Allow: "POST" } });
}
