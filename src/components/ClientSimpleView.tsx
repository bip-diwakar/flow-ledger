"use client";

import { processStory } from "@/lib/processStory";
import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { Pill } from "@/components/ios";
import type { EnrichedContradiction, EnrichedDiagnosis, EnrichedProblem, EnrichedStep } from "@/lib/schema";
import { categoryMeta, roleColor, toolName } from "@/lib/ui";
import { useVoiceInput, useVoicePlayback } from "@/lib/voice";

const plainCategory: Record<EnrichedProblem["recommendation"]["category"], { label: string; color: string; hint: string }> = {
  digitise_first: {
    label: "Fix basics first",
    color: "#895315",
    hint: "Organize this step clearly before adding AI or automation.",
  },
  existing_tool: {
    label: "Use an existing tool",
    color: "#236346",
    hint: "An off-the-shelf tool solves this quickly without custom code.",
  },
  ai_or_custom: {
    label: "Automate with AI / software",
    color: "#993F23",
    hint: "Good candidate for AI or a tailored software solution.",
  },
};

export function ClientSimpleView({
  language,
  clientName,
  shareToken,
  diagnosis,
  onStep,
  onProblem,
  onContradiction,
  onOpenMap,
}: {
  language: string;
  clientName: string;
  shareToken: string | null;
  diagnosis: EnrichedDiagnosis;
  onStep: (s: EnrichedStep) => void;
  onProblem: (p: EnrichedProblem) => void;
  onContradiction: (c: EnrichedContradiction) => void;
  onOpenMap: () => void;
}) {
  const roleOf = useMemo(() => new Map(diagnosis.actors.map((a) => [a.id, a.role])), [diagnosis.actors]);
  const { routeSteps: workSteps, alternate } = useMemo(() => processStory(diagnosis.process), [diagnosis.process]);
  const topProblems = useMemo(
    () => [...diagnosis.problems].sort((a, b) => a.rank - b.rank),
    [diagnosis.problems],
  );

  const playback = useVoicePlayback(language);
  const [role, setRole] = useState("Owner");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const voiceInput = useVoiceInput((text, isFinal) => {
    if (isFinal) {
      setNote((prev) => (prev ? `${prev} ${text}` : text));
    }
  }, language);

  function buildAudioScript() {
    const parts = [
      `Here is the plain-English summary for ${clientName}.`,
      diagnosis.summary,
    ];
    if (topProblems.length) {
      parts.push(
        `Top recommendation: ${topProblems[0].title}. ${plainCategory[topProblems[0].recommendation.category].label}: ${topProblems[0].recommendation.suggestedSolution}.`,
      );
    }
    if (diagnosis.contradictions.length) {
      parts.push(
        `We also found ${diagnosis.contradictions.length} place${diagnosis.contradictions.length === 1 ? "" : "s"} where team accounts differed, starting with ${diagnosis.contradictions[0].topic}.`,
      );
    }
    return parts.join(" ");
  }

  async function submitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!shareToken || !note.trim() || sending) return;
    setSending(true);
    setNoteError(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(shareToken)}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, note: note.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNoteError(json.error || "Could not send your note. Please try again.");
      } else {
        setSent(true);
        setNote("");
      }
    } catch {
      setNoteError("Connection error. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mt-5 space-y-5">
      {/* 1. Plain-English Summary + Listen */}
      <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-action">In plain English</p>
            <h2 className="mt-0.5 text-[22px] font-bold tracking-tight text-ink">What we found at {clientName}</h2>
          </div>
            {playback.supported ? (
            <button
              type="button"
              onClick={() => (playback.speaking ? playback.stop() : playback.speak(buildAudioScript()))}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[14px] font-semibold transition ${
                playback.speaking
                  ? "bg-[#A5362C]/12 text-[#D70015] hover:bg-[#A5362C]/20"
                  : "bg-action/10 text-action hover:bg-action/18"
              }`}
            >
              <span aria-hidden="true">{playback.speaking ? "■" : "▶"}</span>
              {playback.speaking ? "Stop listening" : "Listen to summary"}
            </button>
          ) : null}
        </div>
        <p className="mt-3 text-[17px] leading-relaxed text-ink">{diagnosis.summary}</p>
        <div className="mt-4 flex flex-wrap gap-2 text-[13px] text-muted">
          <span className="rounded-full bg-canvas px-3 py-1">{workSteps.length} everyday steps</span>
          <span className="rounded-full bg-canvas px-3 py-1">{topProblems.length} improvement areas</span>
          {diagnosis.contradictions.length ? (
            <span className="rounded-full bg-[#895315]/12 px-3 py-1 font-medium text-[#873A19]">
              {diagnosis.contradictions.length} mixed account{diagnosis.contradictions.length === 1 ? "" : "s"} to align
            </span>
          ) : null}
        </div>
      </section>

      {/* 2. Step-by-step story (no diagram overwhelm) */}
      <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Step 1 of 3</p>
            <h3 className="text-[19px] font-bold text-ink">How the work runs today</h3>
          </div>
          <button
            type="button"
            onClick={onOpenMap}
            className="text-[14px] font-semibold text-action hover:underline"
          >
            Open visual diagram →
          </button>
        </div>
        <p className="mt-1 text-[14px] text-muted">One route through the work. Tap a step to check its evidence.</p>

        <ol className="mt-4 space-y-2.5">
          {workSteps.map((step, i) => {
            const roleName = roleOf.get(step.actorId) ?? "Team";
            const tool = toolName[step.tool];
            return (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => onStep(step)}
                  className="flex w-full items-start gap-3 rounded-xl bg-[#F8F6F1] p-3.5 text-left transition hover:bg-canvas"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-bold text-ink ring-1 ring-black/[0.08]">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[16px] font-semibold text-ink">{step.label}{!step.evidence.some(e => e.verified) && " (assumption)"}</span>
                      <Pill color={roleColor(roleName)}>{roleName}</Pill>
                      {step.waitTime ? (
                        <span className="rounded-full bg-[#895315]/15 px-2 py-0.5 text-[12px] font-semibold text-[#873A19]">
                          Waits {step.waitTime}
                        </span>
                      ) : null}
                    </div>
                    {step.description !== step.label && <p className="mt-1 text-[14px] leading-snug text-muted">{step.description}</p>}
                    <p className="mt-1 text-[12px] text-muted">
                      {tool ? `Uses ${tool}` : "Direct step"}
                      {step.isManual ? " · done by hand" : ""}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
        {!workSteps.length && <p>Open the map to inspect the available steps.</p>}
        {alternate && <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm">
          <strong>When the route changes</strong>
          <p>From “{alternate.from.label}”{alternate.label ? `, when the branch is “${alternate.label}”` : ""}, work goes to “{alternate.to.label}”.</p>
          <button type="button" className="underline" onClick={() => onStep(alternate.to)}>Check this step</button>
        </div>}
      </section>

      {/* 3. What to fix first */}
      <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] sm:p-6">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Step 2 of 3</p>
        <h3 className="text-[19px] font-bold text-ink">What to fix first</h3>
        <p className="mt-1 text-[14px] text-muted">Ranked using frequency, time cost and how many roles mentioned the problem. Tap any item for the evidence.</p>

        <div className="mt-4 space-y-3">
          {topProblems.map((p) => {
            const cat = plainCategory[p.recommendation.category];
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onProblem(p)}
                className="block w-full rounded-xl border border-black/[0.07] bg-[#F8F6F1] p-4 text-left transition hover:bg-canvas"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-bold text-white"
                    style={{ background: categoryMeta[p.recommendation.category].color }}
                  >
                    {p.rank}
                  </span>
                  <span className="text-[16px] font-bold text-ink">{p.title}</span>
                  <Pill color={cat.color}>{cat.label}</Pill>
                </div>
                <p className="mt-2 text-[15px] leading-relaxed text-charcoal">{p.recommendation.suggestedSolution}</p>
                <p className="mt-1 text-[13px] text-muted">{cat.hint}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Where accounts disagreed (Conflicting accounts) */}
      {diagnosis.contradictions.length > 0 ? (
        <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] sm:p-6">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Step 3 of 3</p>
          <h3 className="text-[19px] font-bold text-ink">Where people described the work differently</h3>
          <p className="mt-1 text-[14px] text-muted">Both perspectives are kept side by side so nothing is overlooked.</p>
          <div className="mt-4 space-y-3">
            {diagnosis.contradictions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onContradiction(c)}
                className="block w-full rounded-xl border border-black/[0.07] bg-[#F8F6F1] p-4 text-left transition hover:bg-canvas"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[16px] font-bold text-ink">{c.topic}</span>
                  {c.resolutionStatus && c.resolutionStatus !== "open" ? (
                    <Pill color="#236346">
                      {c.resolutionStatus === "both_true"
                        ? "Both true (context differs)"
                        : c.resolutionStatus === "confirmed_by_data"
                        ? "Verified with data"
                        : "Resolved"}
                    </Pill>
                  ) : null}
                </div>
                <div className="mt-2 grid gap-2 text-[14px] sm:grid-cols-2">
                  <p className="rounded-lg bg-white p-2.5 text-charcoal">
                    <span className="block text-[11px] font-semibold uppercase text-muted">One account</span>
                    {c.statementA.claim}
                  </p>
                  <p className="rounded-lg bg-white p-2.5 text-charcoal">
                    <span className="block text-[11px] font-semibold uppercase text-muted">Other account / data</span>
                    {c.statementB.claim}
                  </p>
                </div>
                {c.resolutionNote ? (
                  <p className="mt-2 text-[13px] font-medium text-[#1B7A34]">Consultant note: {c.resolutionNote}</p>
                ) : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* 5. Lightweight client clarification note (with Voice input!) */}
      {shareToken ? (
        <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] sm:p-6">
          <h3 className="text-[19px] font-bold text-ink">Does anything look wrong or missing?</h3>
          <p className="mt-1 text-[14px] text-muted">
            Speak or type a note for your consultant. Use roles instead of names. The app masks common phone and email patterns.
          </p>

          {sent ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-[#236346]/12 px-4 py-3 text-[15px] font-medium text-[#1B7A34]">
              <Icon name="check" className="h-5 w-5 shrink-0" />
              <span>Received for consultant review. The published diagnosis stays the same until a consultant approves an update.</span>
            </div>
          ) : (
            <form onSubmit={submitNote} className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {["Owner", "Manager", "Office", "Workshop"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRole(preset)}
                    className={`rounded-full px-3 py-1 text-[13px] font-medium transition ${
                      role === preset ? "bg-action text-white" : "bg-canvas text-charcoal hover:bg-line"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="rounded-xl bg-canvas p-3">
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder="e.g. Rush orders go directly to the workshop lead on Fridays, not through the office…"
                  className="w-full resize-none bg-transparent text-[15px] outline-none placeholder:text-muted"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  {voiceInput.supported ? (
                    <button
                      type="button"
                      onClick={voiceInput.toggle}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                        voiceInput.listening
                          ? "bg-[#A5362C] text-white"
                          : "bg-white text-ink ring-1 ring-black/[0.08] hover:bg-[#F8F6F1]"
                      }`}
                    >
                      <span aria-hidden="true">{voiceInput.listening ? "●" : "🎙"}</span>
                      {voiceInput.listening ? "Listening… tap to stop" : "Tap to speak"}
                    </button>
                  ) : <span />}
                  <button
                    type="submit"
                    disabled={sending || !note.trim()}
                    className="rounded-full bg-action px-4 py-1.5 text-[14px] font-semibold text-white transition hover:bg-[#7C321B] disabled:opacity-35"
                  >
                    {sending ? "Sending…" : "Send to consultant"}
                  </button>
                </div>
              </div>
              {voiceInput.interimTranscript && <small>{voiceInput.interimTranscript}</small>}
              {voiceInput.error ? <p className="text-[13px] text-[#A5362C]">{voiceInput.error}</p> : null}
              {noteError ? <p className="text-[13px] text-[#A5362C]">{noteError}</p> : null}
            </form>
          )}
        </section>
      ) : null}
    </div>
  );
}
