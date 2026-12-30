"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { disconnectGoogle, importFromGoogle, searchGoogle } from "@/app/actions";
import { IconTile, Sheet } from "@/components/ios";
import { formatWhen } from "@/lib/labels";

type Email = { id: string; subject: string; from: string; date: string; snippet: string; messages: number };
type DriveFile = { id: string; name: string; mimeType: string; modified: string; owner: string };

export type GoogleStatus = { configured: boolean; email: string | null };

function Check({ on }: { on: boolean }) {
  return (
    <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-action bg-action" : "border-[#9E9B93]"}`}>
      {on ? (
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6.2l2.3 2.3 4.7-4.9" />
        </svg>
      ) : null}
    </span>
  );
}

export function GoogleImportSheet({ clientId, clientName, google, onClose }: { clientId: string; clientName: string; google: GoogleStatus; onClose: () => void }) {
  const router = useRouter();
  const [loading, startSearch] = useTransition();
  const [importing, startImport] = useTransition();
  const [result, setResult] = useState<{ error: string | null; emails: Email[]; files: DriveFile[]; searchedFor?: string } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<{ added: number; failed: string[] } | null>(null);
  const connectHref = `/api/google/connect?next=${encodeURIComponent(`/clients/${clientId}?import=1`)}`;

  useEffect(() => {
    if (!google.email) return;
    startSearch(async () => setResult(await searchGoogle(clientId)));
  }, [clientId, google.email]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const add = () =>
    startImport(async () => {
      const emailIds = result?.emails.filter((e) => picked.has(`e:${e.id}`)).map((e) => e.id) ?? [];
      const files = result?.files.filter((f) => picked.has(`f:${f.id}`)).map(({ id, name, mimeType }) => ({ id, name, mimeType })) ?? [];
      setDone(await importFromGoogle(clientId, emailIds, files));
      router.refresh();
    });

  const action = google.email && result && !done && picked.size ? (
    <button type="button" onClick={add} disabled={importing} className="text-[17px] font-semibold text-action disabled:text-[#9E9B93]">
      {importing ? "Adding…" : `Add ${picked.size}`}
    </button>
  ) : null;

  return (
    <Sheet title="Gmail & Drive" onClose={onClose} action={action}>
      {!google.configured ? (
        <p className="mt-6 rounded-xl bg-white p-4 text-[15px] text-charcoal">
          Google isn&apos;t set up on this server yet. An admin adds <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>.
        </p>
      ) : !google.email ? (
        <div className="mt-8 flex flex-col items-center px-4 text-center">
          <IconTile icon="link" color="#236346" />
          <h2 className="mt-3 text-[20px] font-semibold">Find what you already have about {clientName}</h2>
          <p className="mt-2 max-w-md text-[15px] text-charcoal">
            Connect your Google account to search your Gmail and Drive for earlier emails, negotiations and documents about this client. Read-only. You choose what gets added.
          </p>
          <a href={connectHref} className="mt-5 rounded-full bg-action px-6 py-3 text-[17px] font-semibold text-white">
            Connect Google account
          </a>
        </div>
      ) : done ? (
        <div className="mt-8 flex flex-col items-center px-4 text-center">
          <IconTile icon="check" color="#236346" />
          <h2 className="mt-3 text-[20px] font-semibold">Added {done.added} source{done.added === 1 ? "" : "s"}</h2>
          <p className="mt-2 text-[15px] text-charcoal">The diagnosis is updating with them now.</p>
          {done.failed.length ? <p className="mt-3 text-[13px] text-[#873A19]">{done.failed.join(" · ")}</p> : null}
          <button type="button" onClick={onClose} className="mt-5 rounded-full bg-action px-6 py-3 text-[17px] font-semibold text-white">
            Done
          </button>
        </div>
      ) : (
        <>
          <p className="mt-5 px-1 text-[13px] text-muted">
            Searching as {google.email}
            {result?.searchedFor ? ` for “${result.searchedFor}”` : ""}.{" "}
            <button
              type="button"
              onClick={async () => {
                await disconnectGoogle();
                router.refresh();
              }}
              className="text-[#A5362C]"
            >
              Disconnect
            </button>
          </p>

          {loading || !result ? (
            <div className="mt-10 flex flex-col items-center text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-[2.5px] border-action border-t-transparent" />
              <p className="mt-3 text-[15px] text-muted">Searching Gmail and Drive…</p>
            </div>
          ) : result.error ? (
            <div className="mt-5 rounded-xl bg-[#A5362C]/10 p-4 text-[14px] text-[#D70015]">
              {result.error}{" "}
              <a href={connectHref} className="font-semibold text-action">
                Reconnect
              </a>
            </div>
          ) : (
            <>
              <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Emails ({result.emails.length})</h3>
              <div className="overflow-hidden rounded-xl bg-white">
                {result.emails.length === 0 ? <p className="px-4 py-3 text-[15px] text-muted">No emails found.</p> : null}
                {result.emails.map((e) => (
                  <button key={e.id} type="button" onClick={() => toggle(`e:${e.id}`)} className="flex w-full items-start gap-3 border-b border-black/[0.08] px-4 py-3 text-left last:border-b-0 active:bg-line">
                    <Check on={picked.has(`e:${e.id}`)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-semibold">{e.subject}</span>
                        <span className="shrink-0 text-[12px] text-muted">{e.date ? formatWhen(e.date) : ""}</span>
                      </span>
                      <span className="block truncate text-[13px] text-charcoal">
                        {e.from}
                        {e.messages > 1 ? ` · ${e.messages} messages` : ""}
                      </span>
                      <span className="line-clamp-2 text-[13px] text-muted">{e.snippet}</span>
                    </span>
                  </button>
                ))}
              </div>

              <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Drive files ({result.files.length})</h3>
              <div className="overflow-hidden rounded-xl bg-white">
                {result.files.length === 0 ? <p className="px-4 py-3 text-[15px] text-muted">No files found.</p> : null}
                {result.files.map((f) => (
                  <button key={f.id} type="button" onClick={() => toggle(`f:${f.id}`)} className="flex w-full items-center gap-3 border-b border-black/[0.08] px-4 py-3 text-left last:border-b-0 active:bg-line">
                    <Check on={picked.has(`f:${f.id}`)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{f.name}</span>
                      <span className="block text-[13px] text-muted">
                        {f.owner ? `${f.owner} · ` : ""}
                        {formatWhen(f.modified)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 px-4 text-[13px] text-muted">Only what you select is added to the client. Names in emails stay out of findings: the diagnosis refers to roles.</p>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
