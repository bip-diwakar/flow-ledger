"use client";

import { accountLabels, publishedDiagnosis, resolutionText } from "@/lib/snapshot";
import { Dashboard } from "@/components/Dashboard";
import { LogoMark } from "@/components/Logo";
import { ProcessMap } from "@/components/ProcessMap";
import type { WorkspaceData } from "@/lib/loadWorkspace";
import { categoryMeta } from "@/lib/ui";

// Print-ready diagnosis report. "Save as PDF" in the browser's print dialog produces the client PDF.
export function ReportView({ data }: { data: WorkspaceData }) {
  const showing = data.showing;
  if (!showing) return <p className="p-10 text-[15px] text-muted">No diagnosis to report yet.</p>;
  const d = publishedDiagnosis(structuredClone(showing.diagnosis), JSON.stringify(showing.sourceIds));
  const date = showing.status === "approved" ? showing.approvedAt : showing.createdAt;
  const problems = [...d.problems].sort((a, b) => a.rank - b.rank);
  const noop = () => {};

  return (
    <div className="min-h-screen bg-canvas print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-black/[0.06] bg-white/90 px-6 py-3 backdrop-blur print:hidden">
        <span className="text-[14px] text-muted">Use “Save as PDF” as the destination to download.</span>
        <button type="button" onClick={() => window.print()} className="rounded-full bg-action px-4 py-2 text-[15px] font-semibold text-white">
          Print / Save as PDF
        </button>
      </div>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8 print:max-w-none print:px-0 print:py-0">
        <header className="flex items-start justify-between gap-6 border-b border-black/10 pb-5">
          <div>
            <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Diagnosis report</p>
            <h1 className="mt-1 text-[32px] font-bold tracking-tight">{data.client.name}</h1>
            <p className="mt-1 text-[14px] text-muted">
              Version {showing.number} · {showing.status === "approved" ? `approved by ${showing.approvedBy ?? "the team"}` : "draft, not yet approved"} ·{" "}
              {date ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "Approval date unavailable"} · {showing.sourceIds.length} sources
            </p>
          </div>
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <LogoMark size={28} /> Flow Ledger
          </div>
        </header>

        <section>
          <h2 className="text-[18px] font-bold">Summary</h2>
          <p className="mt-2 text-[16px] leading-relaxed">{d.summary}</p>
        </section>

        <Dashboard diagnosis={d} onProblem={noop} onContradiction={noop} onMap={noop} />

        <section className="break-before-page">
          <h2 className="mb-3 text-[18px] font-bold">Process map: {d.process.name}</h2>
          <ProcessMap diagnosis={d} />
        </section>

        <section className="break-before-page">
          <h2 className="text-[18px] font-bold">Recommendations</h2>
          <div className="mt-3 space-y-4">
            {problems.map((p) => (
              <article key={p.id} className="break-inside-avoid rounded-xl bg-white p-4 ring-1 ring-black/[0.06]">
                <p className="text-[13px] font-semibold text-muted">
                  #{p.rank} · {categoryMeta[p.recommendation.category].label} · effort {p.recommendation.effort} · score {p.score}/10
                </p>
                <h3 className="mt-1 text-[16px] font-semibold">{p.title}</h3>
                <p className="mt-1 text-[14px] text-charcoal">{p.description}</p>
                <p className="mt-2 text-[14px]">
                  <span className="font-semibold">Recommendation: </span>
                  {p.recommendation.suggestedSolution}
                </p>
                {p.indicator ? (
                  <p className="mt-1 text-[14px]">
                    <span className="font-semibold">Measure: </span>
                    {p.indicator.name}
                    {p.indicator.today ? ` (today: ${p.indicator.today})` : ""}
                  </p>
                ) : null}
                <ul className="mt-2 space-y-1 border-l-2 border-line pl-3 text-[13px] text-charcoal">
                  {p.evidence.map((e) => (
                    <li key={e.sourceId + e.location + e.quote.slice(0, 10)}>
                      “{e.quote}” <span className="text-muted">({e.speakerRole ?? "data"}, {e.location})</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-[18px] font-bold">Conflicting accounts</h2>
          <div className="mt-3 space-y-4">
            {d.contradictions.map((c) => {
              const [labelA, labelB] = accountLabels(c);
              return (
              <article key={c.id} className="break-inside-avoid rounded-xl bg-white p-4 ring-1 ring-black/[0.06]">
                <h3 className="text-[16px] font-semibold">{c.topic}</h3>
                <p>{resolutionText(c)}</p>
                <p className="mt-1 text-[14px]">
                  <span className="font-semibold">{labelA}: </span>
                  {c.statementA.claim}
                </p>
                <p className="text-[14px]">
                  <span className="font-semibold">{labelB}: </span>
                  {c.statementB.claim}
                </p>
                <p className="mt-1 text-[14px] text-charcoal">{c.whyItMatters}</p>
              </article>
              );
            })}
          </div>
        </section>

        <footer className="border-t border-black/10 pt-4 text-[12px] text-muted">
          Quotes match the recorded evidence. Check assumptions and open questions before acting.
        </footer>
      </main>
    </div>
  );
}
