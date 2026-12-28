"use client";

import Link from "next/link";
import { Card } from "@/components/Dashboard";
import { Icon } from "@/components/Icon";
import { formatWhen } from "@/lib/labels";
import type { WorkspaceData } from "@/lib/loadWorkspace";
import { initials } from "@/lib/ui";

const metric = [
  { key: "steps", label: "Steps mapped", color: "#425C6A" },
  { key: "problems", label: "To automate", color: "#266448" },
  { key: "contradictions", label: "Contradictions", color: "#993F23" },
] as const;

const people = ["#993F23", "#993F23", "#266448", "#68546C", "#855063", "#276746"];

function Delta({ n, label }: { n: number; label: string }) {
  if (!n) return null;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${n > 0 ? "bg-[#266448]/12 text-[#1C613B]" : "bg-[#A5362C]/10 text-[#C4262B]"}`}>
      {n > 0 ? "+" : ""}
      {n} {label}
    </span>
  );
}

export function ClientHistory({ data }: { data: WorkspaceData }) {
  const versions = data.history.filter((v) => v.stats);
  const max = Math.max(1, ...versions.flatMap((v) => metric.map((m) => v.stats![m.key])));
  const newest = [...data.history].reverse();

  return (
    <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">
        <Card title="How the diagnosis grew" subtitle="Each new interview or file adds evidence. Click a version to open it.">
          {versions.length === 0 ? (
            <p className="text-[14px] text-muted">No versions yet.</p>
          ) : (
            <>
              <div className="flex h-44 items-end gap-6 overflow-x-auto border-b border-black/[0.08] px-1">
                {versions.map((v) => (
                  <Link key={v.number} href={v.href} className="group flex shrink-0 flex-col items-center gap-2" title={`Version ${v.number}`}>
                    <div className="flex h-36 items-end gap-[3px]">
                      {metric.map((m) => (
                        <span
                          key={m.key}
                          className="relative w-5 rounded-t-[4px] transition group-hover:opacity-80"
                          style={{ height: `${(v.stats![m.key] / max) * 100}%`, minHeight: 2, background: m.color }}
                        >
                          <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-semibold tabular-nums text-charcoal">{v.stats![m.key]}</span>
                        </span>
                      ))}
                    </div>
                  </Link>
                ))}
              </div>
              <div className="mt-2 flex gap-6 px-1">
                {versions.map((v) => (
                  <span key={v.number} className={`w-[66px] shrink-0 text-center text-[12px] font-semibold ${v.current ? "text-action" : "text-muted"}`}>
                    v{v.number}
                    {v.status === "approved" ? " ✓" : ""}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-charcoal">
                {metric.map((m) => (
                  <span key={m.key} className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: m.color }} />
                    {m.label}
                  </span>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card title="Versions" subtitle="What each version changed, who created it and who approved it">
          <ol className="relative ml-3 border-l-2 border-line">
            {newest.map((v) => (
              <li key={v.number} className="relative pb-5 pl-6 last:pb-0">
                <span
                  className="absolute -left-[11px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ring-4 ring-white"
                  style={{ background: v.status === "approved" ? "#266448" : "#885110" }}
                >
                  {v.status === "approved" ? <Icon name="check" className="h-3 w-3" strokeWidth={3} /> : v.number}
                </span>
                <Link href={v.href} className="block rounded-xl p-2 -m-2 transition hover:bg-[#F5F4ED]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold">Version {v.number}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${v.status === "approved" ? "bg-[#266448]/12 text-[#1C613B]" : "bg-[#885110]/15 text-[#946200]"}`}>
                      {v.status === "approved" ? `Approved by ${v.approvedBy?.split(" ")[0] ?? "team"}` : "Draft"}
                    </span>
                    {v.current ? <span className="text-[12px] font-semibold text-action">Viewing</span> : null}
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {v.triggerTitle ? `After "${v.triggerTitle}" · ` : ""}
                    {v.triggeredBy} · {formatWhen(v.createdAt)}
                  </p>
                  {v.delta ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Delta n={v.delta.steps} label="steps" />
                      <Delta n={v.delta.problems} label="to automate" />
                      <Delta n={v.delta.contradictions} label="contradictions" />
                      {v.delta.rankChanges ? <span className="rounded-full bg-[#425C6A]/10 px-2 py-0.5 text-[12px] font-semibold text-[#1F65B8]">{v.delta.rankChanges} priorities moved</span> : null}
                    </div>
                  ) : null}
                  {v.lines.length ? <p className="mt-1.5 text-[13px] leading-snug text-charcoal">{v.lines.join(" · ")}</p> : null}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <aside className="space-y-4">
        <Card title="Team on this client" subtitle="Anyone can pick up where a colleague stopped">
          {data.team.length === 0 ? <p className="text-[14px] text-muted">Nobody yet.</p> : null}
          <div className="space-y-3">
            {data.team.map((m, i) => (
              <div key={m.name} className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: people[i % people.length] }}>
                  {initials(m.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium">
                    {m.name} <span className="font-normal text-muted">· {m.role}</span>
                  </p>
                  <p className="text-[12px] text-muted">
                    {[m.added ? `added ${m.added} source${m.added > 1 ? "s" : ""}` : null, m.created ? `ran ${m.created} analysis` : null, m.approved ? `approved ${m.approved}` : null]
                      .filter(Boolean)
                      .join(" · ") || "joined"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Recent material">
          <ol className="space-y-2.5">
            {[...data.sources]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .slice(0, 8)
              .map((s) => (
                <li key={s.id} className="flex gap-2.5 text-[13px] leading-snug">
                  <Icon name={s.kind === "spreadsheet" ? "table" : "file"} className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                  <span>
                    <span className="font-semibold">{s.addedBy.split(" ")[0]}</span> added{" "}
                    <Link href={`/clients/${data.client.id}/sources/${s.id}`} className="text-action">
                      {s.title}
                    </Link>
                    <span className="block text-[12px] text-muted">{formatWhen(s.createdAt)}</span>
                  </span>
                </li>
              ))}
          </ol>
        </Card>
      </aside>
    </div>
  );
}
