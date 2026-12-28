"use client";

import { RevisionInput } from "./ReviewRevision";

import { useState, type ReactNode } from "react";
import { editFinding } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { categoryColor, metrics, series, severityColor } from "@/lib/metrics";
import type { EnrichedContradiction, EnrichedDiagnosis, EnrichedProblem } from "@/lib/schema";
import { categoryMeta, roleColor } from "@/lib/ui";

// Visual overview of one diagnosis. Every mark opens the item behind it.

export function Card({ title, subtitle, action, children, className = "" }: { title?: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.05] ${className}`}>
      {title ? (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

function Ring({ value, color }: { value: number; color: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r={r} fill="none" stroke="#DDDAD1" strokeWidth="6" />
      <circle cx="28" cy="28" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 28 28)" />
    </svg>
  );
}

function Kpi({ label, value, sub, visual, tone }: { label: string; value: string; sub: string; visual?: ReactNode; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.05]">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <p className="mt-1 text-[28px] font-bold leading-none tracking-tight" style={tone ? { color: tone } : undefined}>
          {value}
        </p>
        <p className="mt-1.5 text-[12px] text-muted">{sub}</p>
      </div>
      {visual}
    </div>
  );
}

function CategoryLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-charcoal">
      {Object.entries(categoryMeta).map(([key, meta]) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: categoryColor[key] }} />
          {meta.short}
        </span>
      ))}
    </div>
  );
}

function Matrix({ problems, onOpen }: { problems: EnrichedProblem[]; onOpen: (p: EnrichedProblem) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const cols = ["low", "medium", "high"] as const;
  return (
    <div>
      <div className="relative h-[260px] rounded-xl bg-[#F5F4ED]">
        {/* quadrants */}
        <div className="absolute inset-0 grid grid-cols-2 grid-rows-2">
          <div className="rounded-tl-xl border-b border-r border-dashed border-black/10 bg-[#266448]/[0.07] p-2 text-[11px] font-semibold text-[#1C613B]">Quick wins</div>
          <div className="border-b border-dashed border-black/10 p-2 text-right text-[11px] font-semibold text-muted">Big projects</div>
          <div className="border-r border-dashed border-black/10 p-2 pt-[100px] text-[11px] font-semibold text-muted">Small fixes</div>
          <div className="p-2 pt-[100px] text-right text-[11px] font-semibold text-muted">Reconsider</div>
        </div>
        {problems.map((p) => {
          const col = cols.indexOf(p.recommendation.effort);
          const sameCell = problems.filter((q) => q.recommendation.effort === p.recommendation.effort && Math.abs(q.score - p.score) < 1.2);
          const offset = (sameCell.indexOf(p) - (sameCell.length - 1) / 2) * 34;
          const left = `calc(${((col + 0.5) / 3) * 100}% + ${offset}px)`;
          const top = `${(1 - p.score / 10) * 100}%`;
          const color = categoryColor[p.recommendation.category];
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpen(p)}
              onMouseEnter={() => setHover(p.id)}
              onMouseLeave={() => setHover(null)}
              className="absolute z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[13px] font-bold text-white ring-2 ring-white transition hover:scale-110"
              style={{ left, top: `clamp(44px, ${top}, calc(100% - 20px))`, background: color }}
              aria-label={`#${p.rank} ${p.title}`}
            >
              {p.rank}
              {hover === p.id ? (
                <span className="pointer-events-none absolute bottom-10 left-1/2 w-56 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-left text-[12px] font-normal leading-snug text-white shadow-lg">
                  <span className="block font-semibold">{p.title}</span>
                  Score {p.score}/10 · effort {p.recommendation.effort} · {categoryMeta[p.recommendation.category].short}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 grid grid-cols-3 text-center text-[11px] font-medium text-muted">
        <span>Low effort</span>
        <span>Medium</span>
        <span>High effort</span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <CategoryLegend />
        <span className="text-[11px] text-muted">↑ impact score</span>
      </div>
    </div>
  );
}

function RankedBars({ problems, onOpen }: { problems: EnrichedProblem[]; onOpen: (p: EnrichedProblem) => void }) {
  return (
    <div className="space-y-1">
      {problems.map((p) => (
        <button key={p.id} type="button" onClick={() => onOpen(p)} className="group block w-full rounded-lg px-2 py-2 text-left transition hover:bg-canvas">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-[14px] font-medium text-ink">
              <span className="mr-1.5 text-muted">{p.rank}</span>
              {p.title}
            </span>
            <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">{p.score}/10</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-[#EAE8E0]">
            <div className="h-2 rounded-full" style={{ width: `${p.score * 10}%`, background: categoryColor[p.recommendation.category] }} />
          </div>
          <p className="mt-1 text-[12px] text-muted">
            {categoryMeta[p.recommendation.category].short} · effort {p.recommendation.effort}
            {p.indicator ? ` · measure ${p.indicator.name.toLowerCase()}` : ""}
          </p>
        </button>
      ))}
    </div>
  );
}

export function Dashboard({
  diagnosis,
  versionId = null,
  view = "all",
  onProblem,
  onContradiction,
  onMap,
}: {
  diagnosis: EnrichedDiagnosis;
  versionId?: string | null;
  view?: "all" | "priorities" | "conflicts";
  onProblem: (p: EnrichedProblem) => void;
  onContradiction: (c: EnrichedContradiction) => void;
  onMap: () => void;
}) {
  const m = metrics(diagnosis);
  const problems = [...diagnosis.problems].sort((a, b) => a.rank - b.rank);
  const maxSteps = Math.max(1, ...m.roles.map((r) => r.steps));

  return (
    <div className="space-y-4">
      {view !== "conflicts" && <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Done by hand" value={`${Math.round(m.manualShare * 100)}%`} sub={`${m.manual} of ${m.steps} steps`} visual={<Ring value={m.manualShare} color="#993F23" />} />
        <Kpi
          label="Hand-offs"
          value={String(m.handoffs)}
          sub={`between ${m.roleCount} roles`}
          visual={
            <div className="flex -space-x-2">
              {m.roles.slice(0, 4).map((r) => (
                <span key={r.id} className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white" style={{ background: roleColor(r.role) }}>
                  {r.role.slice(0, 1)}
                </span>
              ))}
            </div>
          }
        />
        <Kpi label="Rework loops" value={String(m.loops)} sub={m.loops ? "work is sent back" : "no work sent back"} tone={m.loops ? "#A5362C" : undefined} visual={<Icon name="history" className="h-8 w-8 text-[#A5362C]/70" />} />
        <Kpi
          label="Conflicts"
          value={String(diagnosis.contradictions.length)}
          sub={`${m.high} high impact`}
          visual={
            <div className="flex items-end gap-1">
              {diagnosis.contradictions.map((c) => (
                <span key={c.id} className="w-2 rounded-sm" style={{ height: c.severity === "high" ? 32 : c.severity === "medium" ? 22 : 12, background: severityColor[c.severity] }} />
              ))}
            </div>
          }
        />
      </div>

      {/* Priorities */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Impact vs. effort" subtitle="Start top-left. Click a dot for the proof.">
          <Matrix problems={problems} onOpen={onProblem} />
        </Card>
        <Card title="What to automate" subtitle="Ranked by frequency, time lost and how many people mention it">
          <RankedBars problems={problems} onOpen={onProblem} />
        </Card>
      </div>

      {/* Organisation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card
          title="Where the work sits"
          subtitle="Steps per role and the problems that touch them"
          action={
            <button type="button" onClick={onMap} className="text-[13px] font-semibold text-action">
              Open map
            </button>
          }
        >
          <div className="space-y-3">
            {m.roles.map((r) => (
              <div key={r.id}>
                <div className="flex items-center justify-between gap-3 text-[14px]">
                  <span className="flex items-center gap-2 font-medium">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: roleColor(r.role) }}>
                      {r.role.slice(0, 1)}
                    </span>
                    {r.role}
                  </span>
                  <span className="text-[13px] text-muted">
                    {r.steps} steps · {r.manual} by hand
                    {r.problems ? <span className="ml-1.5 rounded-full bg-[#A5362C]/10 px-1.5 py-0.5 font-semibold text-[#C4262B]">{r.problems} problems</span> : null}
                  </span>
                </div>
                <div className="mt-1.5 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-[#EAE8E0]" style={{ width: `${(r.steps / maxSteps) * 100}%`, minWidth: 8 }}>
                  <span className="h-full rounded-l-full" style={{ width: `${(r.manual / Math.max(1, r.steps)) * 100}%`, background: roleColor(r.role) }} />
                  <span className="h-full flex-1 rounded-r-full" style={{ background: `${roleColor(r.role)}55` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] text-muted">Solid part of each bar: steps done by hand.</p>
        </Card>

        <Card title="Tools in use" subtitle={`${Math.round(m.digitalShare * 100)}% of steps run in a digital tool`}>
          <div className="flex h-8 gap-[2px] overflow-hidden rounded-lg">
            {m.toolMix.map((t, i) => (
              <span key={t.tool} className="h-full" style={{ width: `${t.share * 100}%`, background: series[i % series.length] }} title={`${t.label}: ${t.n} steps`} />
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2">
            {m.toolMix.map((t, i) => (
              <div key={t.tool} className="flex items-center justify-between gap-2 text-[14px]">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: series[i % series.length] }} />
                  {t.label}
                </span>
                <span className="tabular-nums text-muted">
                  {t.n} · {Math.round(t.share * 100)}%
                </span>
              </div>
            ))}
          </div>
          {m.toolMix.some((t) => t.tool === "paper" || t.tool === "whatsapp") ? (
            <p className="mt-4 rounded-lg bg-[#993F23]/10 px-3 py-2 text-[13px] text-[#B3470F]">Check whether these handoffs also have missing details or conflicting accounts.</p>
          ) : null}
        </Card>
      </div>

      </>}
      {view !== "priorities" && <>
      <Card title="Conflicting accounts" subtitle="Where people describe the same work differently">
        {diagnosis.contradictions.length === 0 ? (
          <p className="text-[14px] text-muted">None yet. Add another person&apos;s interview to compare accounts.</p>
        ) : (
          <div className="grid gap-3">
            {diagnosis.contradictions.map((c) => {
              const rolesA = [...new Set(c.statementA.evidence.map((e) => e.speakerRole ?? "Data"))];
              const rolesB = [...new Set(c.statementB.evidence.map((e) => e.speakerRole ?? "Data"))];
              return (
                <button key={c.id} type="button" onClick={() => onContradiction(c)} className="rounded-xl border border-black/[0.06] p-3 text-left transition hover:border-black/15 hover:bg-[#F8F6F1]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold">{c.topic}</span>
                    <span className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: c.severity === "low" ? "#635F58" : "#343431" }}>
                      <span className="h-2 w-2 rounded-full" style={{ background: severityColor[c.severity] }} />
                      {c.severity}
                    </span>
                  </div>
                  <span className="mt-3 grid overflow-hidden rounded-lg border border-line text-sm sm:grid-cols-2">
                    <span className="bg-canvas p-3">
                      <span className="eyebrow mb-1 block text-charcoal">{rolesA.join(" · ") || "First account"}</span>
                      {c.statementA.claim}
                    </span>
                    <span className="border-t border-line bg-wash p-3 sm:border-t-0 sm:border-l">
                      <span className="eyebrow mb-1 block text-action">{rolesB.join(" · ") || "Second account"}</span>
                      {c.statementB.claim}
                    </span>
                  </span>
                  <div className="mt-2 flex items-center gap-2 text-xs">
                    <span className="font-semibold text-action">Review evidence →</span>
                    {c.resolutionStatus && c.resolutionStatus !== "open" ? (
                      <span className="ml-auto rounded-full bg-[#236346]/15 px-2 py-0.5 font-semibold text-[#1B7A34]">
                        {c.resolutionStatus === "both_true"
                          ? "Both true"
                          : c.resolutionStatus === "confirmed_by_data"
                          ? "Verified"
                          : "Resolved"}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      </>}
      {diagnosis.assumptions.length ? (
        <Card title="Ask in the next interview" subtitle="Conclusions nobody said directly">
          <ul className="space-y-2">
            {diagnosis.assumptions.map((a) => (
              <li key={a.id} className="flex items-start gap-2.5 text-[14px]">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#885110]/20 text-[11px] font-bold text-[#946200]">?</span>
                <span className="min-w-0 flex-1">
                  {a.questionForNextInterview}
                  <span className="block text-[12px] text-muted">{a.statement}</span>
                </span>
                {versionId ? (
                  <form action={editFinding} className="shrink-0">
                    <RevisionInput />
                    <input type="hidden" name="versionId" value={versionId} />
                    <input type="hidden" name="kind" value="assumption" />
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="op" value="delete" />
                    <button
                      type="submit"
                      title="Dismiss this assumption from the draft"
                      className="rounded-lg px-2 py-0.5 text-[12px] font-medium text-muted transition hover:bg-[#A5362C]/10 hover:text-[#A5362C]"
                    >
                      Dismiss
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <p className="px-1 text-[12px] text-muted">
        {m.verified} of {m.evidence} quotes verified word for word against the sources.
      </p>
    </div>
  );
}
