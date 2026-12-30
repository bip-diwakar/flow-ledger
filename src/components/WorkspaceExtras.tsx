"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { rotateIngestKey } from "@/app/actions";
import { IconTile, Sheet } from "@/components/ios";
import type { WorkspaceData } from "@/lib/loadWorkspace";

function RotateButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="w-full px-4 py-[11px] text-left text-[17px] text-[#A5362C] active:bg-line">
      {pending ? "Generating…" : "Generate a new link"}
    </button>
  );
}

export function ConnectionsDialog({ data, onClose }: { data: WorkspaceData; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const url = `${origin}/api/ingest/${data.ingestKey}`;

  async function copy(text: string, id: string) {
    await navigator.clipboard.writeText(text);
    setCopied(id);
  }

  const channels = [
    {
      id: "recorder",
      title: "Recording device",
      icon: "clock",
      color: "#895315",
      body: "Export each transcript from your recorder's app and send it to this link, or use Add material → Recorder.",
      code: `curl -X POST "${url}" \\\n  -F origin=recorder -F role="Owner" \\\n  -F files=@transcript.txt`,
    },
    {
      id: "email",
      title: "Gmail",
      icon: "link",
      color: "#993F23",
      body: "In Zapier, Make or n8n: when a Gmail message arrives from the client's domain, post its text or attachments to this link with origin=email.",
      code: `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"origin":"email","title":"Email from client","text":"..."}'`,
    },
    {
      id: "drive",
      title: "Google Drive",
      icon: "table",
      color: "#236346",
      body: "In Zapier, Make or n8n: when a file is added to the client's Google Drive folder, post it to this link as a file with origin=drive. PDF, Word, Excel, CSV, images and text are read.",
      code: null,
    },
  ];

  return (
    <Sheet title="Connected sources" onClose={onClose}>
      <p className="mt-5 px-1 text-[15px] text-charcoal">Anything sent to this private link is added to {data.client.name} and updates the diagnosis.</p>

      <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Workspace link</h3>
      <div className="overflow-hidden rounded-xl bg-white">
        <div className="border-b border-black/[0.08] px-4 py-[11px] font-mono text-[13px] break-all">{url}</div>
        <button type="button" onClick={() => copy(url, "url")} className="w-full border-b border-black/[0.08] px-4 py-[11px] text-left text-[17px] text-action active:bg-line">
          {copied === "url" ? "Copied" : "Copy link"}
        </button>
        <form action={rotateIngestKey}>
          <input type="hidden" name="clientId" value={data.client.id} />
          <RotateButton />
        </form>
      </div>
      <p className="mt-1.5 px-4 text-[13px] text-muted">Keep it private. A new link stops the old one.</p>

      {channels.map((c) => (
        <div key={c.id} className="mt-6">
          <div className="overflow-hidden rounded-xl bg-white p-4">
            <div className="flex items-center gap-3">
              <IconTile icon={c.icon} color={c.color} />
              <p className="text-[17px] font-semibold">{c.title}</p>
            </div>
            <p className="mt-2 text-[15px] leading-relaxed text-charcoal">{c.body}</p>
            {c.code ? (
              <div className="relative mt-3">
                <pre className="overflow-x-auto rounded-lg bg-canvas p-3 pr-16 text-[12px] leading-relaxed text-ink">{c.code}</pre>
                <button type="button" onClick={() => copy(c.code!, c.id)} className="absolute right-2 top-2 text-[13px] font-semibold text-action">
                  {copied === c.id ? "Copied" : "Copy"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ))}
      <p className="mt-1.5 px-4 text-[13px] text-muted">Fields: files or text, title, role, origin (recorder, email, drive, api).</p>
    </Sheet>
  );
}
