"use client";

import { VoiceLanguage } from "@/components/VoiceLanguage";
import { useEffect, useRef, useState } from "react";
import { recentTurns } from "@/lib/conversation";
import { useRouter } from "next/navigation";
import { applyCopilotEdits } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { readChat } from "@/lib/readChat";
import { newThread, changeThread, type Thread } from "@/lib/chatThreads";
import type { ChatTurn, CopilotEdit } from "@/lib/copilot";
import type { WorkspaceData } from "@/lib/loadWorkspace";
import { useVoiceInput, useVoicePlayback } from "@/lib/voice";

type DrawerMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  followUpQuestions?: string[];
  revision?: string;
  proposedEdits?: CopilotEdit[];
  appliedMessage?: string | null;
  applyError?: string | null;
  mode?: "ai" | "fallback";
};

const STARTER_PROMPTS = [
  "Prepare 5 targeted questions for our next interview",
  "What are our biggest blind spots before approving?",
  "Draft a short follow-up message to send to the client",
  "Suggest improvements to the process map steps",
];

export function CopilotDrawer({ storageKey, open, data, onClose, focus, setFocus }: { storageKey: string; focus: string; setFocus: (id: string) => void; open: boolean; data: WorkspaceData; onClose: () => void }) {
  const router = useRouter();
  const version = data.showing?.number ?? 0;
  const [threads, setThreads] = useState<Thread<DrawerMessage>[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (Array.isArray(stored) && stored.length && stored.every(t => typeof t?.id === "string" && Array.isArray(t.messages))) return stored.some(t => !t.archived && t.version === version) ? stored : [newThread(version), ...stored];
    } catch { /* browser storage unavailable */ }
    return [newThread(version)];
  });
  const [id, select] = useState(() => {
    try {
      const previous = localStorage.getItem(storageKey + ":active");
      if (threads.some(t=>t.id===previous && !t.archived && t.version===version)) return previous!;
    } catch { /* use the newest available thread */ }
    return threads.find(t=>!t.archived && t.version===version)?.id ?? threads[0].id;
  });
  const thread = threads.find(t=>t.id===id) ?? threads[0];
  const messages = thread.messages;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(threads)); localStorage.setItem(storageKey + ":active", id); }
    catch { queueMicrotask(() => setStorageError(true)); }
  }, [storageKey, threads, id]);
  function setMessages(update:(prev:DrawerMessage[])=>DrawerMessage[]) {
    setThreads(all=>all.map(t=>t.id===thread.id?{...t,messages:update(t.messages),updated:Date.now()}:t));
  }
  function create() {
    const next = newThread<DrawerMessage>(version);
    setThreads(all=>[next,...all]); select(next.id); setInput(""); setConfirmDelete(false); setFocus("");
  }
  function manage(action:"archive"|"restore"|"delete") {
    const next = changeThread(threads,thread.id,action);
    const active = action==="restore" ? thread : next.find(t=>!t.archived && t.version===version);
    const target = active ?? newThread<DrawerMessage>(version);
    setThreads(active ? next : [target,...next]); select(target.id); setConfirmDelete(false); setInput(""); setFocus("");
  }
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const [autoSpeak, setAutoSpeak] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const nextId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
  const [language, setLanguage] = useState("en-US");
  const playback = useVoicePlayback(language);
  const voiceInput = useVoiceInput((text, isFinal) => {
    if (isFinal) {
      setInput((prev) => (prev ? `${prev} ${text}` : text));
    }
  }, language);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const clean = text.trim();
    if (!clean || busy || thread.archived || thread.version!==version) return;
    const userMsg: DrawerMessage = { id: nextId("u"), role: "user", text: clean };
    const history: ChatTurn[] = recentTurns(messages.filter(m => m.id !== "welcome"));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch(`/api/clients/${data.client.id}/copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          focus,
          versionNumber: data.showing?.number ?? null,
          history,
        }),
      });
      if (res.headers.get("content-type")?.includes("ndjson")) {
        const id = nextId("a");
        setMessages(prev=>[...prev,{id,role:"assistant",text:""}]);
        const answer = await readChat(res,(text,guided)=>setMessages(prev=>prev.map(m=>m.id===id?{...m,text,mode:guided?"fallback":"ai"}:m)));
        if (autoSpeak) playback.speak(answer);
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        setInput(clean);
        setMessages(prev => prev.filter(m => m.id !== userMsg.id));
        setMessages((prev) => [
          ...prev,
          { id: nextId("e"), role: "assistant", text: json.error || "Could not reach the copilot. Try again." },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId("a"),
            role: "assistant",
            text: json.reply,
            followUpQuestions: Array.isArray(json.followUpQuestions) ? json.followUpQuestions : [],
            revision: data.showing?.revision,
            proposedEdits: Array.isArray(json.proposedEdits) ? json.proposedEdits : [],
            mode: json.mode,
          },
        ]);
        if (autoSpeak && typeof json.reply === "string") playback.speak(json.reply);
      }
    } catch {
        setInput(clean);
        setMessages(prev => prev.filter(m => m.id !== userMsg.id));
      setMessages((prev) => [
        ...prev,
        { id: nextId("e"), role: "assistant", text: "Connection error. Please try again." },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function handleApply(msgId: string, edits: CopilotEdit[]) {
    if (!data.showing || applyingId) return;
    setApplyingId(msgId);
    try {
      const res = await applyCopilotEdits(data.client.id, data.showing.versionId, edits, messages.find(m => m.id === msgId)?.revision ?? "");
      if (res.ok) {
        const label = res.createdDraft
          ? `Created draft v${res.versionNumber} with ${res.applied} change${res.applied === 1 ? "" : "s"}`
          : `Applied ${res.applied} change${res.applied === 1 ? "" : "s"} to draft v${res.versionNumber}`;
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, appliedMessage: label, applyError: null } : m)),
        );
        if (res.createdDraft) {
          router.push(`/clients/${data.client.id}?version=${res.versionNumber}`);
        } else {
          router.refresh();
        }
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, applyError: res.error } : m)),
        );
      }
    } finally {
      setApplyingId(null);
    }
  }

  function closeDrawer() {
    playback.stop();
    voiceInput.stop();
    onClose();
  }

  if (!open) return null;
  return (
    <aside aria-label="Client chat" className="fixed inset-0 z-50 flex flex-col bg-[#F5F4ED] lg:left-auto lg:w-[400px] lg:border-l lg:border-black/[0.08] lg:shadow-[-8px_0_30px_rgba(0,0,0,0.06)]">
      <header className="border-b border-black/[0.06] bg-white px-4 pb-3 pt-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-action/12 text-action">
            <Icon name="sparkle" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-semibold leading-tight text-ink">Chat</p>
            <p className="truncate text-[12px] text-muted">{data.client.name} · v{version}</p>
          </div>
          <button type="button" disabled={busy || !!applyingId} onClick={create} title="New chat"
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-semibold text-action hover:bg-action/8 disabled:opacity-40">
            <Icon name="plus" className="h-3.5 w-3.5" /> New
          </button>
          <button type="button" onClick={closeDrawer} aria-label="Collapse chat" title="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-black/[0.05] hover:text-ink">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-1.5">
          <select aria-label="Current chat" value={thread.id} disabled={busy || !!applyingId}
            onChange={e=>{select(e.target.value); setInput(""); setFocus(""); setConfirmDelete(false);}}
            className="h-8 min-w-0 flex-1 cursor-pointer truncate rounded-lg bg-canvas px-2 text-[13px] font-medium text-ink outline-none hover:bg-line">
            {[false,true].map(archived=><optgroup key={String(archived)} label={archived?"Archived":"Chats"}>
              {threads.filter(t=>t.archived===archived).map(t=><option key={t.id} value={t.id}>v{t.version} · {t.messages.find(m=>m.role==="user")?.text.slice(0,42) || "New chat"}</option>)}
            </optgroup>)}
          </select>
          <VoiceLanguage compact value={language} onChange={value=>{voiceInput.stop(); playback.stop(); setLanguage(value);}} />
          {playback.supported && (
            <button type="button" aria-pressed={autoSpeak} onClick={()=>{playback.stop();setAutoSpeak(!autoSpeak);}}
              title={autoSpeak ? "Read answers aloud: on" : "Read answers aloud: off"}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${autoSpeak ? "bg-action text-white" : "bg-canvas text-muted hover:bg-line"}`}>
              <Icon name="speaker" className="h-4 w-4" />
            </button>
          )}
          <details className="relative">
            <summary aria-label="Manage chat" title="Manage chat"
              className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg bg-canvas text-muted hover:bg-line [&::-webkit-details-marker]:hidden">
              <Icon name="more" className="h-4 w-4" strokeWidth={3} />
            </summary>
            <fieldset disabled={busy || !!applyingId}
              className="absolute right-0 top-9 z-10 flex w-44 flex-col rounded-xl bg-white p-1 text-[14px] shadow-lg ring-1 ring-black/[0.08]">
              <button type="button" className="rounded-lg px-3 py-2 text-left hover:bg-canvas" onClick={()=>manage(thread.archived?"restore":"archive")}>{thread.archived?"Restore chat":"Archive chat"}</button>
              {confirmDelete ? <>
                <button type="button" className="rounded-lg px-3 py-2 text-left font-semibold text-[#A5362C] hover:bg-[#A5362C]/8" onClick={()=>manage("delete")}>Confirm delete</button>
                <button type="button" className="rounded-lg px-3 py-2 text-left hover:bg-canvas" onClick={()=>setConfirmDelete(false)}>Cancel</button>
              </> : <button type="button" className="rounded-lg px-3 py-2 text-left text-[#A5362C] hover:bg-[#A5362C]/8" onClick={()=>setConfirmDelete(true)}>Delete chat</button>}
            </fieldset>
          </details>
        </div>
      </header>
      {storageError && <p className="px-4 pt-2 text-[12px] text-muted">Browser storage is unavailable, so chats last for this session only.</p>}
      {!messages.length && (
        <div className="px-4 pt-6">
          <div className="rounded-2xl bg-white p-4 ring-1 ring-black/[0.06]">
            <p className="text-[15px] font-semibold text-ink">Ask about this client</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">Questions about the material, a problem on the map, or changes to the draft. Type, or tap the microphone and speak.</p>
            <div className="mt-3 flex flex-col gap-2">
              {STARTER_PROMPTS.slice(0,2).map(p=>(
                <button key={p} type="button" disabled={busy || thread.archived || thread.version!==version} onClick={()=>send(p)}
                  className="flex items-center gap-2 rounded-xl bg-canvas px-3 py-2.5 text-left text-[13px] font-medium text-ink transition hover:bg-action/10 hover:text-[#7B2FA6] disabled:opacity-40">
                  <Icon name="sparkle" className="h-3.5 w-3.5 shrink-0 text-action" /> {p}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Chat thread */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
            <div
              className={`max-w-[92%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                m.role === "user"
                  ? "bg-action text-white"
                  : "bg-white text-ink ring-1 ring-black/[0.06]"
              }`}
            >
              {m.mode === "fallback" && <small className="text-stone-500">Guided reply</small>}
              <div className="whitespace-pre-wrap break-words">{m.text.split(/(\*\*[^*]+\*\*|\[(?:step|source):[^\]]+\])/g).map((part,i)=>{
                if(part.startsWith("**") && part.endsWith("**"))return <strong key={i}>{part.slice(2,-2)}</strong>;
                if(part.startsWith("[source:")){
                  const source=data.sources.find(s=>s.id===part.slice(8,-1) && data.showing?.sourceIds.includes(s.id));
                  if(source)return <a key={i} className="underline" href={`/clients/${data.client.id}/sources/${source.id}`}>{source.title}</a>;
                  return null;
                }
                if(part.startsWith("[step:")){
                  const step=data.showing?.diagnosis.process.steps.find(s=>s.id===part.slice(6,-1));
                  if(step)return <button key={i} className="underline" onClick={()=>setFocus(step.id)}>{step.label}</button>;
                  return null;
                }
                return part;
              })}</div>

              {m.followUpQuestions?.map(q=><p key={q} className="text-sm">• {q}</p>)}
              {m.proposedEdits && m.proposedEdits.length > 0 ? (
                <div className="mt-3 rounded-xl bg-canvas p-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                    Proposed changes ({m.proposedEdits.length})
                  </p>
                  <ul className="mt-1.5 space-y-1 text-[13px] text-ink">
                    {m.proposedEdits.map((e, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="mt-0.5 text-action">•</span>
                        <span>{e.summary}</span>
                      </li>
                    ))}
                  </ul>
                  {m.appliedMessage ? (
                    <p className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#236346]/15 px-3 py-1 text-[12px] font-semibold text-[#1B7A34]">
                      <Icon name="check" className="h-3.5 w-3.5" /> {m.appliedMessage}
                    </p>
                  ) : m.revision !== data.showing?.revision ? (
                    <p>Version changed. Ask for a fresh proposal.</p>
                  ) : data.showing ? (
                    <button
                      type="button"
                      disabled={!!applyingId || thread.version!==version || thread.archived}
                      onClick={() => handleApply(m.id, m.proposedEdits!)}
                      className="mt-2.5 w-full rounded-xl bg-action px-3 py-2 text-[14px] font-semibold text-white transition hover:bg-[#7C321B] disabled:opacity-50"
                    >
                      {applyingId === m.id
                        ? "Applying…"
                        : data.showing.status === "approved"
                        ? "Clone to new draft & apply"
                        : `Apply ${m.proposedEdits.length} change${m.proposedEdits.length === 1 ? "" : "s"} to draft`}
                    </button>
                  ) : null}
                  {m.applyError ? <p className="mt-1.5 text-[12px] text-[#A5362C]">{m.applyError}</p> : null}
                </div>
              ) : null}
            </div>
          </div>
        ))}

        {busy ? (
          <div className="flex items-center gap-2 px-1 text-[13px] text-muted">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-action border-t-transparent" />
            Thinking with client context…
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {focus && <button onClick={()=>setFocus("")} className="mx-4 mb-2 self-start rounded-full bg-action/10 px-3 py-1 text-[12px] font-medium text-[#7B2FA6]">Focused: {data.showing?.diagnosis.problems.find(p=>p.id===focus)?.title ?? data.showing?.diagnosis.contradictions.find(p=>p.id===focus)?.topic ?? data.showing?.diagnosis.process.steps.find(p=>p.id===focus)?.label} ×</button>}
      {voiceInput.interimTranscript && <p className="px-4 pb-1 text-[13px] italic text-muted">{voiceInput.interimTranscript}</p>}
      {(thread.archived || thread.version!==version) && <p className="px-4 pb-1 text-[12px] text-muted">This chat is from another version. Start a new chat to ask about this one.</p>}
      {voiceInput.error ? <p className="px-4 pb-1 text-[12px] text-[#A5362C]">{voiceInput.error}</p> : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          voiceInput.stop();
          send(input);
        }}
        className="m-3 mt-1 flex items-center gap-2 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-black/[0.08]"
      >
        {voiceInput.supported ? (
          <button
            type="button"
            onClick={voiceInput.toggle}
            title={voiceInput.listening ? "Listening… tap to stop" : "Tap to speak"}
            aria-label={voiceInput.listening ? "Stop listening" : "Speak your question"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
              voiceInput.listening ? "animate-pulse bg-[#A5362C] text-white" : "bg-canvas text-charcoal hover:bg-line"
            }`}
          >
            <Icon name="mic" className="h-[18px] w-[18px]" />
          </button>
        ) : null}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={voiceInput.listening ? "Listening… speak naturally" : "Ask a question or request a draft edit…"}
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-muted"
        />
        <button
          type="submit"
          disabled={busy || !input.trim() || thread.archived || thread.version!==version}
          className="rounded-xl bg-action px-3.5 py-1.5 text-[14px] font-semibold text-white transition hover:bg-[#71361F] disabled:opacity-35"
        >
          Send
        </button>
      </form>
    </aside>
  );
}
