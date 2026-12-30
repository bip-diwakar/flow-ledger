"use client";

import { useState, useTransition } from "react";
import { createApiToken, revokeApiTokens } from "@/app/actions";
import { Sheet } from "@/components/ios";
import { toolLogos } from "@/lib/toolLogos";

type ToolId = keyof typeof toolLogos | "manual";

const tools: { id: ToolId; name: string; blurb: string }[] = [
  { id: "claude", name: "Claude", blurb: "One command" },
  { id: "copilot", name: "GitHub Copilot", blurb: "A file in VS Code" },
  { id: "windsurf", name: "Windsurf", blurb: "Paste into Cascade" },
  { id: "cursor", name: "Cursor", blurb: "One click in the app" },
  { id: "manual", name: "Something else", blurb: "Any assistant that speaks MCP" },
];

function Mark({ id }: { id: ToolId }) {
  if (id === "manual") {
    return (
      <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-canvas text-[22px] font-semibold text-charcoal">
        +
      </span>
    );
  }
  const logo = toolLogos[id];
  return (
    <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-white ring-1 ring-black/[0.08]">
      <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden>
        <path d={logo.path} fill={logo.color} />
      </svg>
    </span>
  );
}

function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3">
      <p className="mb-1 px-1 text-[13px] font-semibold text-charcoal">{label}</p>
      <div className="relative">
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-canvas p-3 pr-16 text-[12px] leading-relaxed">{value}</pre>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
          className="absolute right-2 top-2 text-[13px] font-semibold text-action"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

function stepsFor(id: ToolId, url: string, token: string) {
  const header = `Authorization: Bearer ${token}`;
  if (id === "cursor") {
    const config = { url, headers: { Authorization: `Bearer ${token}` } };
    return {
      href: `cursor://anysphere.cursor-deeplink/mcp/install?name=flow-ledger&config=${btoa(JSON.stringify(config))}`,
      action: "Add to Cursor",
      note: "Opens Cursor and adds this connection. Your Cursor account stays yours. Flow Ledger never reads it.",
      blocks: [] as { label: string; value: string }[],
    };
  }
  if (id === "claude") {
    return {
      href: null,
      action: null,
      note: "Run this in a terminal. Claude Code then sees the discovery only when you ask it to.",
      blocks: [{ label: "Command", value: `claude mcp add --transport http flow-ledger ${url} --header "${header}"` }],
    };
  }
  if (id === "copilot") {
    const json = JSON.stringify(
      { servers: { "flow-ledger": { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } },
      null,
      2,
    );
    return {
      href: null,
      action: null,
      note: "In VS Code, save this as .vscode/mcp.json, or use the command palette: MCP: Add Server.",
      blocks: [{ label: "mcp.json", value: json }],
    };
  }
  if (id === "windsurf") {
    const json = JSON.stringify(
      { mcpServers: { "flow-ledger": { serverUrl: url, headers: { Authorization: `Bearer ${token}` } } } },
      null,
      2,
    );
    return {
      href: null,
      action: null,
      note: "Windsurf → Settings → Cascade → MCP. Add a server and paste this, or put it in ~/.codeium/windsurf/mcp_config.json.",
      blocks: [{ label: "MCP config", value: json }],
    };
  }
  const json = JSON.stringify(
    { mcpServers: { "flow-ledger": { url, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  );
  return {
    href: null,
    action: null,
    note: "Any assistant that can call an MCP server over HTTP. Give it this address and the key. If its settings use a different shape, the address and the Bearer key are the only two things it needs.",
    blocks: [
      { label: "Address", value: url },
      { label: "Key", value: token },
      { label: "Config most tools accept", value: json },
    ],
  };
}

export function BuildSheet({
  clientId,
  clientName,
  version,
  approved,
  approvedBy,
  onClose,
}: {
  clientId: string;
  clientName: string;
  version: number;
  approved: boolean;
  approvedBy: string | null;
  onClose: () => void;
}) {
  const [tool, setTool] = useState<ToolId | null>(null);
  const [sources, setSources] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const url = `${origin}/api/mcp`;
  const chosen = tools.find((item) => item.id === tool) ?? null;
  const setup = token && tool ? stepsFor(tool, url, token) : null;
  if (!approved) return (
    <Sheet title="Your coding assistant" onClose={onClose}>
      <p className="mt-4">Approve version {version} or select an approved version before starting development.</p>
    </Sheet>
  );
  const prompt = `Use the flow-ledger tools. Call get_build_brief for "${clientName}" (version ${version}), then build the first item under "What to build". You can also run /start_building.`;

  return (
    <Sheet title="Your coding assistant" onClose={onClose}>
      <p className="mt-5 px-1 text-[15px] leading-6 text-charcoal">
        Pick your coding assistant. The key only covers this approved version, including its verified quotes. Keep the key private or download the approved Build Kit instead.
      </p>
      <p className="mt-3 rounded-xl bg-[#236346]/12 px-4 py-3 text-[14px] text-[#256346]">
        From version {version}, approved by {approvedBy ?? "the team"}.
      </p>

      <div className="mt-5 grid grid-cols-2 gap-2">
        {tools.map((item) => {
          const selected = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTool(item.id)}
              className={`flex items-center gap-3 rounded-2xl bg-white p-3 text-left ring-1 transition ${
                item.id === "manual" ? "col-span-2" : ""
              } ${selected ? "ring-2 ring-action" : "ring-black/[0.06]"}`}
            >
              <Mark id={item.id} />
              <span className="min-w-0">
                <span className="block text-[17px] font-semibold">{item.name}</span>
                <span className="block text-[13px] text-muted">{item.blurb}</span>
              </span>
            </button>
          );
        })}
      </div>

      {chosen && !token ? (
        <div className="mt-4 rounded-2xl bg-white p-4">
          <p className="text-[15px] leading-6 text-charcoal">
            Create a personal key for {chosen.name}. It is shown once, then only a hash is kept. Disconnect it any time and the assistant loses access.
          </p>
          <label className="mt-3 flex gap-2 text-sm">
            <input type="checkbox" checked={sources} disabled={pending} onChange={e => setSources(e.target.checked)} />
            Allow access to full source text for this version
          </label>
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => setToken(await createApiToken(chosen.name, clientId, version, sources)))}
            className="mt-3 w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Creating…" : `Create a key for ${chosen.name}`}
          </button>
        </div>
      ) : null}

      {chosen && setup ? (
        <div className="mt-4 rounded-2xl bg-white p-4">
          <p className="rounded-lg bg-[#895315]/10 px-3 py-2 text-[13px] leading-5 text-[#873A19]">
            This key is shown once. It is inside the steps below. Treat it like a password.
          </p>
          <p className="mt-3 text-[15px] leading-6 text-charcoal">{setup.note}</p>
          {setup.href && setup.action ? (
            <a href={setup.href} className="mt-3 flex items-center justify-center rounded-xl bg-ink py-3 text-[17px] font-semibold text-white">
              {setup.action}
            </a>
          ) : null}
          {setup.blocks.map((block) => (
            <CopyBlock key={block.label} label={block.label} value={block.value} />
          ))}
          <CopyBlock label="Then tell it" value={prompt} />
        </div>
      ) : null}

      <a
        href={`/api/clients/${clientId}/buildkit?version=${version}`}
        className="mt-4 block rounded-xl bg-white py-3 text-center text-[17px] font-medium text-action ring-1 ring-black/[0.06]"
      >
        Download Build Kit with full sources (.zip)
      </a>

      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await revokeApiTokens();
            setToken(null);
          })
        }
        className="mt-3 w-full rounded-xl py-3 text-[15px] font-medium text-[#A5362C] disabled:opacity-50"
      >
        {pending ? "Disconnecting…" : "Disconnect every assistant"}
      </button>
    </Sheet>
  );
}
