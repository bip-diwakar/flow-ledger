"use client";

import { VoiceLanguage } from "@/components/VoiceLanguage";
import { recentTurns, canAddInterviewPair, interviewLimits } from "@/lib/conversation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import type { ChatTurn } from "@/lib/copilot";
import { useVoiceInput, useVoicePlayback } from "@/lib/voice";

type Turn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  suggestedReplies?: string[];
  mode?: "ai" | "fallback";
};

const ROLE_PRESETS = ["Owner / Manager", "Office / Admin", "Operations / Workshop", "Sales / Customer service"];

export function ClientInterview({
  token,
  clientName,
  industry,
  firstQuestion,
}: {
  token: string;
  clientName: string;
  industry: string | null;
  firstQuestion: string;
}) {
  const [role, setRole] = useState("");
  const [customRole, setCustomRole] = useState("");
  const [started, setStarted] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [readyToSubmit, setReadyToSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(1);
  const nextId = (prefix: string) => `${prefix}_${seqRef.current++}`;
  const [language, setLanguage] = useState("en-US");
  const playback = useVoicePlayback(language);
  const voiceInput = useVoiceInput((text, isFinal) => {
    if (isFinal) {
      setInput((prev) => (prev ? `${prev} ${text}` : text));
    }
  }, language);

  const activeRole = (customRole.trim() || role).trim();
  const full = !canAddInterviewPair(turns.length);
  const userAnswers = turns.filter((t) => t.role === "user").length;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, busy]);

  function startSession() {
    if (!activeRole) return;
    setStarted(true);
    const intro = `Hi! Thanks for sharing how work actually runs at ${clientName}. Your answers go straight to your consulting team so they can focus on removing repetitive admin work.\n\n${firstQuestion}`;
    setTurns([
      {
        id: "q0",
        role: "assistant",
        text: intro.slice(0, interviewLimits.text),
        suggestedReplies: [],
      },
    ]);
    if (autoSpeak) playback.speak(firstQuestion);
  }

  async function sendAnswer(text: string) {
    const clean = text.trim();
    if (!clean || busy || submitting || full) return;
    if (clean.length > interviewLimits.text) {
      setError("Please shorten your answer to 4,000 characters.");
      return;
    }
    setError(null);
    const userTurn: Turn = { id: nextId("u"), role: "user", text: clean };
    const history: ChatTurn[] = recentTurns(turns);

    setTurns((prev) => [...prev, userTurn]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch(`/api/interview/${encodeURIComponent(token)}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: activeRole, message: clean, history }),
      });
      const json = await res.json();
      if (!res.ok || !json.reply?.trim() || json.reply.length > interviewLimits.text) {
        setTurns(prev => prev.filter(t => t.id !== userTurn.id));
        setInput(clean);
        setError(json.error || "Something went wrong. Please try again.");
      } else {
        setTurns((prev) => [
          ...prev,
          {
            id: nextId("a"),
            role: "assistant",
            text: json.reply,
            mode: json.mode,
            suggestedReplies: Array.isArray(json.suggestedReplies) ? json.suggestedReplies : [],
          },
        ]);
        if (autoSpeak && typeof json.reply === "string") playback.speak(json.reply);
        if (json.readyToSubmit) setReadyToSubmit(true);
      }
    } catch {
      setTurns(prev => prev.filter(t => t.id !== userTurn.id));
        setInput(clean);
        setError("Connection issue — please try sending that reply again.");
    } finally {
      setBusy(false);
    }
  }

  async function finishAndSubmit() {
    if (userAnswers === 0 || busy || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/interview/${encodeURIComponent(token)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: activeRole,
          transcript: turns.map((t) => ({ role: t.role, text: t.text })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not send your answers. Please try again.");
      } else {
        setSubmitted(true);
      }
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-canvas px-4 py-12">
        <div className="mx-auto max-w-lg rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-black/[0.06]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#236346]/15 text-[#236346]">
            <Icon name="check" className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-[26px] font-bold tracking-tight text-ink">Sent to your consultant</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-muted">
            Thank you! Your {userAnswers} answer{userAnswers === 1 ? "" : "s"} ({activeRole}) have been added to {clientName}&apos;s discovery workspace. Your consultant will review everything before sharing the updated diagnosis.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-20 border-b border-black/[0.08] bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Logo size={24} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-ink">{clientName}</p>
              <p className="text-[12px] text-muted">{industry ? `${industry} · ` : ""}Discovery Q&amp;A</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {(playback.supported || voiceInput.supported) && <VoiceLanguage value={language} onChange={value => { playback.stop(); voiceInput.stop(); setLanguage(value); }} />}
            {playback.supported ? (
              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) playback.stop();
                }}
                title="Read questions aloud automatically"
                className={`rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                  autoSpeak ? "bg-action/12 text-action" : "bg-white text-muted ring-1 ring-black/[0.08]"
                }`}
              >
                {autoSpeak ? "🔊 Voice on" : "🔇 Voice off"}
              </button>
            ) : null}
            {started && userAnswers > 0 ? (
              <button
                type="button"
                disabled={submitting || busy}
                onClick={finishAndSubmit}
                className={`rounded-full px-4 py-1.5 text-[14px] font-semibold transition disabled:opacity-40 ${
                  readyToSubmit
                    ? "bg-[#236346] text-white hover:bg-[#28B34B]"
                    : "bg-white text-action ring-1 ring-black/[0.1] hover:bg-[#F8F6F1]"
                }`}
              >
                {submitting ? "Sending…" : "Finish & send"}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pb-32 pt-6">
        {!started ? (
          <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/[0.06] sm:p-8">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-action">Self-service discovery</p>
            <h1 className="mt-1.5 text-[28px] font-bold leading-tight tracking-tight text-ink">
              Tell us how work flows at {clientName}
            </h1>
            <p className="mt-2.5 text-[16px] leading-relaxed text-muted">
              Answer a few short, plain-language questions at your own pace (about 3 minutes). No technical terms — your consultant reviews everything before any recommendations are made.
            </p>

            <div className="mt-6">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">What is your role?</p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ROLE_PRESETS.map((preset) => {
                  const selected = role === preset && !customRole.trim();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setRole(preset);
                        setCustomRole("");
                      }}
                      className={`rounded-xl px-4 py-3 text-left text-[15px] font-medium transition ${
                        selected
                          ? "bg-action text-white shadow-sm"
                          : "bg-canvas text-ink hover:bg-line"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
              <input
                maxLength={interviewLimits.role}
                value={customRole}
                onChange={(e) => setCustomRole(e.target.value)}
                placeholder="Or type another role (e.g. Logistics, Accountant)"
                className="mt-3 w-full rounded-xl bg-canvas px-4 py-3 text-[15px] outline-none placeholder:text-muted focus:ring-2 focus:ring-action/40"
              />
            </div>

            <button
              type="button"
              disabled={!activeRole}
              onClick={startSession}
              className="mt-6 w-full rounded-2xl bg-action py-3.5 text-[16px] font-semibold text-white transition hover:bg-[#7C321B] disabled:opacity-35"
            >
              Start Q&amp;A
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1 text-[13px] text-muted">
              <span>Answering as <strong className="text-ink">{activeRole}</strong></span>
              <span>{userAnswers} answer{userAnswers === 1 ? "" : "s"} shared</span>
            </div>

            {turns.map((t, idx) => {
              const isLastAssistant = t.role === "assistant" && idx === turns.length - 1;
              return (
                <div key={t.id} className={`flex flex-col ${t.role === "user" ? "items-end" : "items-start"}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-4 py-3 text-[16px] leading-relaxed ${
                      t.role === "user"
                        ? "bg-action text-white"
                        : "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06]"
                    }`}
                  >
                    {t.mode && <small>{t.mode === "ai" ? "Live AI" : "Guided mode"}</small>}
                    <p className="whitespace-pre-wrap">{t.text}</p>
                  </div>
                  {isLastAssistant && !full && !busy && t.suggestedReplies && t.suggestedReplies.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {t.suggestedReplies.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => sendAnswer(chip)}
                          className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-action ring-1 ring-action/25 transition hover:bg-action/8"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {busy ? (
              <div className="flex items-center gap-2 px-1 text-[14px] text-muted">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-action border-t-transparent" />
                Thinking of the next question…
              </div>
            ) : null}

            {readyToSubmit || full ? (
              <div className="rounded-2xl bg-[#236346]/12 p-4 text-[14px] text-[#1B7A34]">
                <p className="font-semibold">Ready whenever you are</p>
                <p className="mt-0.5">{full ? "Interview limit reached. Send your answers now." : "You can keep adding details below, or send your answers now."}</p>
                <button
                  type="button"
                  disabled={submitting || busy}
                  onClick={finishAndSubmit}
                  className="mt-3 rounded-xl bg-[#236346] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#28B34B] disabled:opacity-50"
                >
                  {submitting ? "Sending…" : "Finish & send to consultant"}
                </button>
              </div>
            ) : null}

            {error ? <p className="rounded-xl bg-[#A5362C]/10 px-4 py-2.5 text-[14px] text-[#D70015]">{error}</p> : null}
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {started && !full ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-black/[0.08] bg-canvas/95 p-3 backdrop-blur">
          {voiceInput.interimTranscript && <small>{voiceInput.interimTranscript}</small>}
              {voiceInput.error ? (
            <p className="mx-auto mb-1.5 max-w-2xl px-1 text-[12px] text-[#A5362C]">{voiceInput.error}</p>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              voiceInput.stop();
              sendAnswer(input);
            }}
            className="mx-auto flex max-w-2xl items-center gap-2 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-black/[0.08]"
          >
            {voiceInput.supported ? (
              <button
                type="button"
                onClick={voiceInput.toggle}
                aria-label={voiceInput.listening ? "Stop voice input" : "Speak your answer"}
                title={voiceInput.listening ? "Listening… tap to stop" : "Tap to speak instead of typing"}
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-2 text-[14px] font-semibold transition ${
                  voiceInput.listening
                    ? "bg-[#A5362C] text-white"
                    : "bg-canvas text-ink hover:bg-line"
                }`}
              >
                <span aria-hidden="true">{voiceInput.listening ? "●" : "🎙"}</span>
                <span className="hidden sm:inline">{voiceInput.listening ? "Listening" : "Speak"}</span>
              </button>
            ) : null}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={voiceInput.listening ? "Listening… speak naturally" : "Speak or write your answer in plain words…"}
              className="min-w-0 flex-1 bg-transparent px-2 py-2 text-[16px] outline-none placeholder:text-muted"
            />
            <button
              type="submit"
              disabled={busy || submitting || !input.trim()}
              className="rounded-xl bg-action px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-[#7C321B] disabled:opacity-35"
            >
              Send
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
