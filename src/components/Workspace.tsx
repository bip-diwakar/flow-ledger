"use client";

import { RevisionInput, ReviewRevision } from "./ReviewRevision";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import { approveVersion, deleteClient, setClientArchived, deleteSource, editFinding, reanalyse, retryBrief } from "@/app/actions";
import { BuildSheet } from "@/components/BuildHandoff";
import { ClientHistory } from "@/components/ClientHistory";
import { ClientSimpleView } from "@/components/ClientSimpleView";
import { PortalGuide } from "./PortalGuide";
import { CopilotDrawer } from "@/components/CopilotDrawer";
import { AddMaterialDialog } from "@/components/AddMaterialDialog";
import { Dashboard } from "@/components/Dashboard";
import { EvidenceQuote } from "@/components/EvidenceQuote";
import { IconTile, NavBar, Pill, Row, Section, Segmented, Sheet } from "@/components/ios";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { MapLegend, ProcessMap } from "@/components/ProcessMap";
import { ConnectionsDialog } from "@/components/WorkspaceExtras";
import { GoogleImportSheet, type GoogleStatus } from "@/components/GoogleImport";
import { clientFacingAnalysisError } from "@/lib/analysisError";
import { formatWhen, problemTypeLabel } from "@/lib/labels";
import type { WorkspaceData } from "@/lib/loadWorkspace";
import type { EnrichedContradiction, EnrichedProblem, EnrichedStep, EnrichedDiagnosis } from "@/lib/schema";
import { approvalReadiness } from "@/lib/reviewCheck";
import { accountLabels } from "@/lib/snapshot";
import { categoryMeta, levelWord, roleColor, toolName } from "@/lib/ui";

import { Overview, WorkspaceTabs, startingTab, conflictReview, type Tab } from "./WorkspaceTabs";

type Detail =
  | { kind: "problem"; item: EnrichedProblem }
  | { kind: "contradiction"; item: EnrichedContradiction }
  | { kind: "step"; item: EnrichedStep }
  | { kind: "brief" }
  | null;

function resolveSelection(selection: Detail, diagnosis?: EnrichedDiagnosis): Detail {
  if (!selection || selection.kind === "brief") return selection;
  const id = selection.item.id;
  switch (selection.kind) {
    case "step": {
      const item = diagnosis?.process.steps.find(s => s.id === id);
      return item ? { kind: "step", item } : null;
    }
    case "problem": {
      const item = diagnosis?.problems.find(p => p.id === id);
      return item ? { kind: "problem", item } : null;
    }
    case "contradiction": {
      const item = diagnosis?.contradictions.find(c => c.id === id);
      return item ? { kind: "contradiction", item } : null;
    }
  }
}

const originLabel: Record<string, string> = { upload: "Upload", paste: "Pasted", recorder: "Recorder", email: "Email", drive: "Drive", api: "API", client_qa: "Client self-service", client_note: "Client note" };

function Submit({ idle, busy, className }: { idle: string; busy: string; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? busy : idle}
    </button>
  );
}

function RankDot({ rank, color }: { rank: number; color: string }) {
  return (
    <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full text-[15px] font-bold text-white" style={{ background: color }}>
      {rank}
    </span>
  );
}

export function Workspace({ data, readOnly = false, google, userId }: { userId?: string; data: WorkspaceData; readOnly?: boolean; google?: GoogleStatus }) {
  const router = useRouter();
  const params = useSearchParams();
  const [language, setLanguage] = useState("en-US");
  const [tab, setTab] = useState<Tab>(() => startingTab(params.get("tab"), readOnly, !!data.showing));
  const [selection, setDetail] = useState<Detail>(null);
  const detail = resolveSelection(selection, data.showing?.diagnosis);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [building, setBuilding] = useState(false);
  const [focus, setFocus] = useState("");
  const [copilotOpen, toggleCopilot] = useState(false);
  const [chatMounted, setChatMounted] = useState(false);
  function setCopilotOpen(open: boolean) {
    if (open) setChatMounted(true);
    toggleCopilot(open);
  }
  const [copiedQa, setCopiedQa] = useState(false);
  const [connecting, setConnecting] = useState(params.get("connections") === "1");
  const [importing, setImporting] = useState(params.get("import") === "1");
  const [highlight, setHighlight] = useState<{ ids: string[]; label: string } | null>(null);

  const showing = data.showing;
  const diagnosis = showing?.diagnosis;
  const clientId = data.client.id;
  const working = !readOnly && (data.analysing || data.briefStatus === "running");
  // Findings can be edited until the version is approved.
  const editable = !readOnly && !!showing && showing.status !== "approved";

  const [refreshing, refreshPage] = useTransition();
  // Keep the page fresh while the analysis or the website brief runs.
  useEffect(() => {
    if (!working || refreshing) return;
    const id = setInterval(() => refreshPage(() => router.refresh()), 4000);
    return () => clearInterval(id);
  }, [working, router, refreshing]);

  // Broadcast approved version changes to open /share/[token] tabs, and auto-refresh shared views live.
  useEffect(() => {
    if (readOnly) {
      if (!data.shareToken || refreshing) return;
      const refresh = () => {
        if (!document.hidden) refreshPage(() => router.refresh());
      };
      const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("ledger-share-refresh") : null;
      if (channel) {
        channel.onmessage = (event) => {
          if (!event.data || event.data === data.shareToken) refresh();
        };
      }
      const timer = setInterval(refresh, 8000);
      window.addEventListener("focus", refresh);
      return () => {
        clearInterval(timer);
        window.removeEventListener("focus", refresh);
        channel?.close();
      };
    }
    if (showing?.status === "approved" && data.shareToken && typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("ledger-share-refresh");
      channel.postMessage(data.shareToken);
      channel.close();
    }
  }, [readOnly, data.shareToken, data.approved, showing?.number, showing?.status, router, refreshing]);

  const sourceTitles = useMemo(() => Object.fromEntries(data.sources.map((s) => [s.id, s.title])), [data.sources]);
  const problems = useMemo(() => (diagnosis ? [...diagnosis.problems].sort((a, b) => a.rank - b.rank) : []), [diagnosis]);
  const problemCount = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of problems) for (const id of p.relatedStepIds) count.set(id, (count.get(id) ?? 0) + 1);
    return count;
  }, [problems]);
  const roleOf = new Map(diagnosis?.actors.map((a) => [a.id, a.role]) ?? []);

  function showOnMap(ids: string[], label: string) {
    setDetail(null);
    setHighlight({ ids, label });
    setTab("map");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const subtitle = [
    data.client.industry,
    `${data.sources.length} source${data.sources.length === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ReviewRevision.Provider value={showing?.revision ?? ""}>
    <div className="min-h-screen bg-canvas pb-24">
      {readOnly ? <NavBar left={<Logo size={24} />} /> : null}

      <main className={`mx-auto max-w-6xl px-4 md:px-8 ${copilotOpen ? "lg:mr-[400px]" : ""}`}>
        <div className="ledger-heading">
          <div className="min-w-0">
            <p className="eyebrow mb-1 text-action">{readOnly ? "Approved discovery" : "Client workspace"}</p>
            <h1 className="mt-0.5 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">{data.client.name}</h1>
            <p className="mt-0.5 text-[15px] text-muted">
              {readOnly && showing?.approvedBy ? `Diagnosis v${showing.number}, approved by ${showing.approvedBy}${showing.approvedAt ? " · " + showing.approvedAt.slice(0, 10) : ""}` : subtitle}
            </p>
            {!readOnly && showing && (
              <div className="mt-2 flex flex-wrap items-center gap-1" aria-label="Versions">
                {data.history.map(v => (
                  <a key={v.number} href={v.href} aria-current={v.current ? "page" : undefined}
                    className={`version-link ${v.current ? "bg-charcoal text-white" : "border border-line bg-white hover:bg-wash"}`}>
                    v{v.number}
                  </a>
                ))}
                <Pill color={editable ? "#875018" : "#236346"}>{editable ? "Draft" : "Approved"}</Pill>
                <button type="button" onClick={() => setTab("history")} className="version-link text-muted hover:underline">History & team</button>
              </div>
            )}
          </div>
          {readOnly ? (
            data.shareToken && showing ? (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/api/share/${data.shareToken}/report?format=pdf`}
                  download
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-action px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-[#7C321B]"
                >
                  <Icon name="upload" className="h-4 w-4 rotate-180" /> Download PDF
                </a>
                <a
                  href={`/api/share/${data.shareToken}/report?format=zip`}
                  download
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-[15px] font-medium text-ink ring-1 ring-black/[0.08] transition hover:bg-[#F8F6F1]"
                >
                  Package .zip
                </a>
              </div>
            ) : null
          ) : (
            <div className="ledger-actions flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                title="Ask the Discovery Copilot or edit the draft with AI"
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-action/12 px-4 py-2 text-[15px] font-semibold text-action transition hover:bg-action/20"
              >
                <Icon name="sparkle" className="h-4 w-4" /> Chat
              </button>
              <button
                type="button"
                onClick={() => setExporting(true)}
                disabled={!showing}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-[15px] font-medium text-ink ring-1 ring-black/[0.08] transition hover:bg-[#F8F6F1] disabled:text-[#9E9B93]"
              >
                <Icon name="upload" className="h-4 w-4 rotate-180" /> Export
              </button>
              <button
                type="button"
                onClick={() => setSharing(true)}
                disabled={!data.approved || !data.shareToken}
                title={data.approved ? "Share with the client" : "Approve a version to share it"}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-[15px] font-medium text-ink ring-1 ring-black/[0.08] transition hover:bg-[#F8F6F1] disabled:text-[#9E9B93]"
              >
                <Icon name="share" className="h-4 w-4" /> Share
              </button>
              <button
                type="button"
                onClick={() => setBuilding(true)}
                disabled={!showing}
                title="Connect your coding assistant"
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-2 text-[15px] font-medium ring-1 ring-line hover:bg-wash disabled:opacity-30"
              >
                <Icon name="bolt" className="h-4 w-4" /> <span className="hidden sm:inline">Start building</span><span className="sm:hidden">Build</span>
              </button>
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-action px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-[#7C321B]"
              >
                <Icon name="plus" className="h-4 w-4" /> <span className="hidden sm:inline">Add material</span><span className="sm:hidden">Add</span>
              </button>
            </div>
          )}
        </div>

        {!readOnly && params.get("notice") && <p role="alert" className="p-3 text-amber-900">{params.get("notice")}</p>}
        {readOnly ? null : <StatusCard data={data} onDiscuss={id => { setFocus(id); setCopilotOpen(true); }} onAdd={() => setAdding(true)} />}

        <WorkspaceTabs data={data} tab={tab} readOnly={readOnly} select={next => {
          setTab(next);
          setDetail(null);
          setHighlight(null);
        }} />
        {showing && (tab === "diagnosis" || (tab === "map" && !readOnly)) &&
          <Overview version={showing} readOnly={readOnly} />}

        {readOnly && diagnosis && data.shareToken && <PortalGuide language={language} setLanguage={setLanguage} key={showing?.number} diagnosis={diagnosis} token={data.shareToken} spotlight={id=>{setTab("map");setDetail(null);setHighlight(id?{ids:[id],label:diagnosis.process.steps.find(s=>s.id===id)?.label ?? id}:null);}} />}
        {tab === "simple" && diagnosis ? (
          <ClientSimpleView
            language={language}
            clientName={data.client.name}
            shareToken={data.shareToken}
            diagnosis={diagnosis}
            onStep={(s) => setDetail({ kind: "step", item: s })}
            onProblem={(p) => setDetail({ kind: "problem", item: p })}
            onContradiction={(c) => setDetail({ kind: "contradiction", item: c })}
            onOpenMap={() => setTab("map")}
          />
        ) : null}

        {tab === "diagnosis" || tab === "priorities" || tab === "conflicts" ? (
          diagnosis ? (
              <div className="mt-4">
                <Dashboard
                  view={tab === "diagnosis" ? "all" : tab}
                  diagnosis={diagnosis}
                  versionId={editable ? showing!.versionId : null}
                  onProblem={(p) => setDetail({ kind: "problem", item: p })}
                  onContradiction={(c) => setDetail({ kind: "contradiction", item: c })}
                  onMap={() => setTab("map")}
                />
              </div>
          ) : readOnly ? null : data.sources.length === 0 ? (
            <EmptyState data={data} onAdd={() => setAdding(true)} onBrief={() => setDetail({ kind: "brief" })} />
          ) : (
            <SavedMaterial data={data} onAdd={() => setAdding(true)} />
          )
        ) : null}

        {tab === "map" ? (
          diagnosis ? (
            <div className="mt-5 space-y-3">
              {highlight ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#A5362C]/10 px-4 py-2.5 text-[15px] text-[#D70015]">
                  <span className="min-w-0 truncate">Showing: {highlight.label}</span>
                  <button type="button" onClick={() => setHighlight(null)} className="shrink-0 font-semibold text-action">
                    Show all
                  </button>
                </div>
              ) : null}
              {(diagnosis.problems.length > 0 || diagnosis.contradictions.length > 0) && (
                <details className="text-sm">
                  <summary className="font-semibold text-action">Inspect issues on the map</summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                {diagnosis.problems.map(p=><button key={p.id} className="rounded-full bg-white px-3 py-2" onClick={()=>{setDetail({kind:"problem",item:p});setHighlight({ids:p.relatedStepIds,label:p.title});}}>#{p.rank} {p.title}</button>)}
                {diagnosis.contradictions.filter(c=>!c.resolutionStatus || c.resolutionStatus==="open").map(c=><button key={c.id} className="rounded-full bg-amber-50 px-3 py-2" onClick={()=>{setDetail({kind:"contradiction",item:c});setHighlight({ids:c.relatedStepIds,label:c.topic});}}>⚡ {c.topic}</button>)}
                  </div>
                </details>
              )}
              <ProcessMap onFilterChange={()=>setHighlight(null)} selectedId={detail?.kind==="step"?detail.item.id:null} diagnosis={diagnosis} highlight={highlight?.ids} onSelect={(step) => setDetail({ kind: "step", item: step })} problemCount={problemCount} />
              <MapLegend />
              {detail && detail.kind!=="brief" && <div className="space-y-3">
                {detail.kind==="step" && <StepSheet key={detail.item.id} inline step={detail.item} role={roleOf.get(detail.item.actorId) ?? ""} problems={[]} onProblem={p=>setDetail({kind:"problem",item:p})} versionId={editable?showing!.versionId:null} clientId={clientId} readOnly={readOnly} sourceTitles={sourceTitles} onClose={()=>setDetail(null)} />}
                {diagnosis.problems.filter(p=>detail.kind==="problem"?p.id===detail.item.id:detail.kind==="step" && p.relatedStepIds.includes(detail.item.id)).map(p=><div key={p.id}><ProblemSheet inline problem={p} onMap={()=>setHighlight({ids:p.relatedStepIds,label:p.title})} versionId={editable?showing!.versionId:null} clientId={clientId} readOnly={readOnly} sourceTitles={sourceTitles} onClose={()=>setDetail(null)} />{!readOnly && <button className="p-2 text-action" onClick={()=>{setFocus(p.id);setCopilotOpen(true);}}>Discuss this problem in chat</button>}</div>)}
                {diagnosis.contradictions.filter(c=>detail.kind==="contradiction"?c.id===detail.item.id:detail.kind==="step" && c.relatedStepIds.includes(detail.item.id)).map(c=><div key={c.id}><ContradictionSheet inline item={c} onMap={()=>setHighlight({ids:c.relatedStepIds,label:c.topic})} versionId={editable?showing!.versionId:null} clientId={clientId} readOnly={readOnly} sourceTitles={sourceTitles} onClose={()=>setDetail(null)} />{!readOnly && <button className="p-2 text-action" onClick={()=>{setFocus(c.id);setCopilotOpen(true);}}>Discuss this conflict in chat</button>}</div>)}
                {!readOnly && detail.kind==="step" && <button onClick={()=>{setFocus(detail.item.id);setCopilotOpen(true);}}>Discuss this step in chat</button>}
              </div>}
            </div>
          ) : (
            <p className="mt-10 text-center text-[15px] text-muted">The map appears after the first analysis.</p>
          )
        ) : null}

        {(tab === "history" || tab === "sources") && !readOnly &&
          <div className="mt-4 max-w-xs">
            <Segmented value={tab} onChange={setTab} options={[{ id: "sources", label: "Evidence" }, { id: "history", label: "History & team" }]} />
          </div>}
        {tab === "history" && !readOnly ? <ClientHistory data={data} /> : null}

        {tab === "sources" && !readOnly ? (
          <div className="max-w-3xl">
            <Section header="Material" footer="Client notes await consultant review. Removing a source keeps previous diagnosis snapshots intact.">
              {data.sources.map((s) => (
                <div key={s.id} className="flex items-center">
                  <div className="min-w-0 flex-1">
                    <Row
                      href={`/clients/${clientId}/sources/${s.id}`}
                      chevron
                      leading={
                        <IconTile
                          icon={s.kind === "spreadsheet" ? "table" : s.kind === "image" ? "eye" : "file"}
                          color={roleColor(s.speakerRole ?? (s.kind === "spreadsheet" ? null : s.title))}
                        />
                      }
                      title={
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{s.title}</span>
                          {s.redactedCount > 0 ? (
                            <Pill color="#236346">{s.redactedCount} text patterns masked</Pill>
                          ) : null}
                        </span>
                      }
                      subtitle={`${s.speakerRole ?? (s.kind === "spreadsheet" ? "Spreadsheet" : s.kind === "image" ? "Photo" : "Document")} · ${originLabel[s.origin] ?? s.origin} by ${s.addedBy.split(" ")[0]} · ${formatWhen(s.createdAt)}`}
                    />
                  </div>
                  {s.retained || data.analysing ? (
                    <span className="pr-3 text-xs text-muted">{s.retained ? "In history" : "Analysing"}</span>
                  ) : <form action={deleteSource} className="shrink-0 pr-3" onSubmit={event => {
                    if (!window.confirm(`Permanently remove “${s.title}” from this workspace?`)) event.preventDefault();
                  }}>
                    <input type="hidden" name="clientId" value={clientId} />
                    <input type="hidden" name="sourceId" value={s.id} />
                    <Submit
                      idle="Remove"
                      busy="…"
                      className="rounded-lg px-2.5 py-1 text-[13px] font-medium text-muted transition hover:bg-[#A5362C]/10 hover:text-[#A5362C]"
                    />
                  </form>}
                </div>
              ))}
              <Row onClick={() => setAdding(true)} tone="action" leading={<IconTile icon="plus" color="#993F23" />} title="Add material" />
            </Section>

            <Section header="Find and connect" footer="Search your Gmail and Drive for earlier emails and documents about this client, send a self-service Q&A link, or connect automations.">
              <Row
                onClick={() => setImporting(true)}
                chevron
                leading={<IconTile icon="link" color="#236346" />}
                title="Find in Gmail & Drive"
                subtitle={google?.email ? `Connected as ${google.email}` : "Earlier emails, negotiations and documents"}
              />
              {data.interviewToken ? (
                <Row
                  onClick={async () => {
                    const url = `${window.location.origin}/interview/${data.interviewToken}`;
                    await navigator.clipboard.writeText(url);
                    setCopiedQa(true);
                    setTimeout(() => setCopiedQa(false), 2000);
                  }}
                  leading={<IconTile icon={copiedQa ? "check" : "sparkle"} color="#993F23" />}
                  title={copiedQa ? "Self-service Q&A link copied" : "Self-service client Q&A link"}
                  subtitle="Let the client answer adaptive AI questions; replies become a source"
                />
              ) : null}
              <Row onClick={() => setConnecting(true)} chevron leading={<IconTile icon="clock" color="#494844" />} title="Recorder & automations" subtitle="A private link for new material" />
            </Section>

            <Section header="Before the first interview">
              <Row
                onClick={() => setDetail({ kind: "brief" })}
                chevron
                leading={<IconTile icon="sparkle" color="#993F23" />}
                title="Company brief"
                subtitle={data.brief ? `From ${data.client.website}` : data.briefStatus === "running" ? "Reading the website…" : "Add the client's website"}
              />
            </Section>

            <Section header="Versions">
              {[...data.history].reverse().map((v) => (
                <Row
                  key={v.number}
                  href={v.href}
                  chevron
                  title={
                    <span className="flex items-center gap-2">
                      Version {v.number}
                      <Pill color={v.status === "approved" ? "#236346" : "#895315"}>{v.status === "approved" ? "Approved" : "Draft"}</Pill>
                      {v.current ? <span className="text-[13px] text-action">Viewing</span> : null}
                    </span>
                  }
                  subtitle={`${formatWhen(v.createdAt)}${v.lines.length ? ` · ${v.lines.join(", ")}` : ""}`}
                />
              ))}
              <form action={reanalyse}>
                <input type="hidden" name="clientId" value={clientId} />
                <Submit idle="Run the analysis again" busy="Starting…" className="w-full px-4 py-[11px] text-left text-[17px] text-action active:bg-line disabled:text-[#9E9B93]" />
              </form>
            </Section>

            <DeleteClientSection clientId={clientId} clientName={data.client.name} archived={data.archived} />
          </div>
        ) : null}
      </main>

      {tab !== "map" && detail?.kind === "problem" ? (
        <ProblemSheet
          problem={detail.item}
          versionId={editable ? showing!.versionId : null}
          clientId={clientId}
          readOnly={readOnly}
          sourceTitles={sourceTitles}
          onClose={() => setDetail(null)}
          onMap={() => showOnMap(detail.item.relatedStepIds, detail.item.title)}
        />
      ) : null}
      {tab !== "map" && detail?.kind === "contradiction" ? (
        <ContradictionSheet
          item={detail.item}
          versionId={editable ? showing!.versionId : null}
          clientId={clientId}
          readOnly={readOnly}
          sourceTitles={sourceTitles}
          onClose={() => setDetail(null)}
          onMap={() => showOnMap(detail.item.relatedStepIds, detail.item.topic)}
        />
      ) : null}
      {tab !== "map" && detail?.kind === "step" ? (
        <StepSheet
          step={detail.item}
          role={roleOf.get(detail.item.actorId) ?? ""}
          problems={problems.filter((p) => p.relatedStepIds.includes(detail.item.id))}
          versionId={editable ? showing!.versionId : null}
          clientId={clientId}
          readOnly={readOnly}
          sourceTitles={sourceTitles}
          onClose={() => setDetail(null)}
          onProblem={(p) => setDetail({ kind: "problem", item: p })}
        />
      ) : null}
      {detail?.kind === "brief" ? <BriefSheet data={data} onClose={() => setDetail(null)} /> : null}

      {adding ? <AddMaterialDialog clientId={clientId} onClose={() => setAdding(false)} /> : null}
      {importing && google ? <GoogleImportSheet clientId={clientId} clientName={data.client.name} google={google} onClose={() => setImporting(false)} /> : null}
      {connecting && data.ingestKey ? <ConnectionsDialog data={data} onClose={() => setConnecting(false)} /> : null}
      {building && showing ? (
        <BuildSheet key={showing.versionId}
          clientId={clientId}
          clientName={data.client.name}
          version={showing.number}
          approved={showing.status === "approved"}
          approvedBy={showing.approvedBy}
          onClose={() => setBuilding(false)}
        />
      ) : null}
      {exporting && showing ? <ExportSheet clientId={clientId} version={showing.number} sources={data.sources.filter(s => showing.sourceIds.includes(s.id))} onClose={() => setExporting(false)} /> : null}
      {sharing && data.shareToken ? <ShareSheet token={data.shareToken} interviewToken={data.interviewToken} onClose={() => setSharing(false)} /> : null}
      {!readOnly && userId && chatMounted && <CopilotDrawer storageKey={`ledger:chat:v1:${userId}:${clientId}`} focus={focus} setFocus={setFocus} open={copilotOpen} data={data} onClose={() => setCopilotOpen(false)} />}
    </div>
    </ReviewRevision.Provider>
  );
}

function StatusCard({ data, onAdd, onDiscuss }: { data: WorkspaceData; onAdd: () => void; onDiscuss: (id: string) => void }) {
  const params = useSearchParams();
  const failed = params.get("failed");
  const showing = data.showing;
  const review = showing && conflictReview(
    data.history,
    showing.number,
    showing.diagnosis.contradictions.length,
    showing.diagnosis.contradictions.map(c => c.topic),
    showing.changes.contradictionsRemoved,
  );
  const latest = Math.max(0, ...data.history.map(v => v.number));
  const pendingNotes = data.sources.filter(s => s.origin === "client_note" && (!showing || showing.number === latest) && !showing?.sourceIds.includes(s.id));
  const conflict = showing?.diagnosis.contradictions.find(c => !c.resolutionStatus || c.resolutionStatus === "open");
  const readiness = showing && showing.status !== "approved" ? approvalReadiness(showing.diagnosis, review ?? null) : null;
  const analysisError = clientFacingAnalysisError(data.analysisError);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!data.analysing) return;
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [data.analysing]);

  const box = "mt-4 flex items-center gap-3 rounded-xl bg-white p-4";
  return (
    <>
      {data.analysing ? (
        <div className={box}>
          <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-[2.5px] border-action border-t-transparent" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">Analysing {data.sources.length} sources…</p>
            <p className="text-[13px] text-muted">You can keep working; the new version appears here{seconds ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : ""}.</p>
          </div>
        </div>
      ) : analysisError ? (
        <div className={box}>
          <IconTile icon="alert" color="#A5362C" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">The analysis did not finish</p>
            <p className="line-clamp-2 text-[13px] text-muted">{analysisError}</p>
          </div>
          <form action={reanalyse}>
            <input type="hidden" name="clientId" value={data.client.id} />
            <Submit idle="Retry" busy="…" className="rounded-full bg-action/10 px-3.5 py-1.5 text-[15px] font-semibold text-action" />
          </form>
        </div>
      ) : pendingNotes.length ? (
        <div className={box}>
          <div className="flex-1"><strong>Client clarification awaiting review</strong>
            {pendingNotes.map(note => <a key={note.id} className="block text-action underline" href={`/clients/${data.client.id}/sources/${note.id}`}>{note.title}</a>)}
          </div>
          <form action={reanalyse}><input type="hidden" name="clientId" value={data.client.id} /><Submit idle="Update draft" busy="Starting…" className="rounded-full bg-wash px-3 py-2 text-action" /></form>
        </div>
      ) : !showing && !data.sources.length ? (
        <button className={box} onClick={() => onDiscuss("")}>Prepare the first interview →</button>
      ) : showing && showing.status !== "approved" ? (
        <div className={box}>
          <IconTile icon="check" color="#236346" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">Version {showing.number} is a draft</p>
            <p className="text-[13px] text-muted">{conflict ? <button className="text-action underline" onClick={() => onDiscuss(conflict.id)}>Investigate: {conflict.topic}</button> : "Review the evidence, then approve to share."}</p>
            {review && <p role="status" className="mt-1 text-sm text-amber-900">
              {review.replaced
                ? `Prior conflicts changed since v${review.version}${review.droppedTopics.length ? ` (no longer listed: ${review.droppedTopics.join(", ")})` : ""}. Check whether they were resolved.`
                : `Conflicts fell from ${review.count} to ${showing.diagnosis.contradictions.length}${review.droppedTopics.length ? ` (missing: ${review.droppedTopics.join(", ")})` : ""}. Check whether the missing ones were resolved.`}{" "}
              <a className="font-semibold underline" href={review.href}>Review v{review.version}</a>
            </p>}
            {readiness && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Approval checklist">
                {readiness.items.map(item => (
                  <li key={item.key} className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${item.status === "ok" ? "bg-[#236346]/12 text-[#1B6A3A]" : "bg-[#895315]/12 text-[#873A19]"}`}>
                    {item.status === "ok" ? "✓ " : "• "}
                    {item.label}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-amber-800">{readiness && readiness.unverifiedSteps.length > 0 && "Some steps lack verified evidence. They will be shared as assumptions with follow-up questions."}</p>
          </div>
          <form action={approveVersion}>
            <RevisionInput />
            <input type="hidden" name="versionId" value={showing.versionId} />
            <Submit idle="Approve" busy="…" className="rounded-full bg-[#236346] px-4 py-1.5 text-[15px] font-semibold text-white" />
          </form>
        </div>
      ) : null}
      {failed ? (
        <div className="mt-3 rounded-xl bg-[#895315]/12 px-4 py-3 text-[13px] text-[#873A19]">
          <span className="font-semibold">Some files could not be read. </span>
          {failed}
          <button type="button" onClick={onAdd} className="ml-1 font-semibold text-action">
            Try again
          </button>
        </div>
      ) : null}
    </>
  );
}

function SavedMaterial({ data, onAdd }: { data: WorkspaceData; onAdd: () => void }) {
  return (
    <div className="max-w-3xl">
      <Section header="Material" footer="The diagnosis appears here once analysis finishes.">
        {data.sources.map((s) => (
          <Row
            key={s.id}
            href={`/clients/${data.client.id}/sources/${s.id}`}
            chevron
            leading={
              <IconTile
                icon={s.kind === "spreadsheet" ? "table" : s.kind === "image" ? "eye" : "file"}
                color={roleColor(s.speakerRole ?? (s.kind === "spreadsheet" ? null : s.title))}
              />
            }
            title={s.title}
            subtitle={`${s.speakerRole ?? (s.kind === "spreadsheet" ? "Spreadsheet" : s.kind === "image" ? "Photo" : "Document")} · ${originLabel[s.origin] ?? s.origin} by ${s.addedBy.split(" ")[0]} · ${formatWhen(s.createdAt)}`}
          />
        ))}
        <Row onClick={onAdd} tone="action" leading={<IconTile icon="plus" color="#993F23" />} title="Add material" />
      </Section>
    </div>
  );
}

function EmptyState({ data, onAdd, onBrief }: { data: WorkspaceData; onAdd: () => void; onBrief: () => void }) {
  return (
    <>
      <div className="mt-5 flex flex-col items-center rounded-xl bg-white px-6 py-10 text-center">
        <IconTile icon="file" color="#993F23" />
        <h2 className="mt-3 text-[20px] font-semibold">Add the first interview</h2>
        <p className="mt-1 max-w-sm text-[15px] text-muted">Upload a transcript, document or spreadsheet. The diagnosis builds itself from everything you add.</p>
        <button type="button" onClick={onAdd} className="mt-4 rounded-full bg-action px-5 py-2.5 text-[15px] font-semibold text-white">
          Add material
        </button>
      </div>
      <Section header="Before the first interview">
        <Row
          onClick={onBrief}
          chevron
          leading={<IconTile icon="sparkle" color="#993F23" />}
          title="Company brief"
          subtitle={data.brief ? "Ready: profile and questions to ask" : data.briefStatus === "running" ? "Reading the website…" : "Add the client's website"}
        />
      </Section>
    </>
  );
}

function Block({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      {label ? <h3 className="mb-1.5 px-4 text-[13px] uppercase tracking-wide text-muted">{label}</h3> : null}
      <div className="rounded-xl bg-white p-4">{children}</div>
    </section>
  );
}

type QuoteProps = { list: EnrichedProblem["evidence"]; clientId: string; readOnly: boolean; sourceTitles: Record<string, string> };

function Quotes({ list, clientId, readOnly, sourceTitles }: QuoteProps) {
  return (
    <div className="space-y-2">
      {list.map((e) => (
        <EvidenceQuote key={`${e.sourceId}-${e.location}-${e.quote.slice(0, 12)}`} clientId={clientId} evidence={e} readOnly={readOnly} sourceTitles={sourceTitles} compact />
      ))}
    </div>
  );
}

function MapButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-6 w-full rounded-xl bg-white py-3 text-[17px] text-action active:bg-line">
      Show on process map
    </button>
  );
}

function InlineInspector({title,action,children}:React.ComponentProps<typeof Sheet>) {
  return <section className="rounded-2xl bg-white p-4 ring-1 ring-stone-200"><header className="flex items-center justify-between"><strong>{title}</strong>{action}</header>{children}</section>;
}
type SheetCommon = { inline?:boolean; clientId: string; readOnly: boolean; sourceTitles: Record<string, string>; onClose: () => void };

function ProblemSheet({ problem, onMap, versionId, ...q }: SheetCommon & { problem: EnrichedProblem; onMap: () => void; versionId: string | null }) {
  const Frame = q.inline ? InlineInspector : Sheet;
  const meta = categoryMeta[problem.recommendation.category];
  const s = problem.scoreBreakdown;
  const [editing, setEditing] = useState(false);
  if (editing && versionId) {
    return (
      <form action={editFinding}>
        <Frame title="Edit finding" onClose={() => setEditing(false)} action={<Submit idle="Save" busy="Saving…" className="text-[17px] font-semibold text-action" />}>
          <RevisionInput />
          <input type="hidden" name="versionId" value={versionId} />
          <input type="hidden" name="kind" value="problem" />
          <input type="hidden" name="id" value={problem.id} />
          <input type="hidden" name="op" value="update" />
          <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Finding</h3>
          <div className="divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
            <input name="title" defaultValue={problem.title} className="w-full px-4 py-3 text-[17px] outline-none" />
            <textarea name="description" defaultValue={problem.description} rows={3} className="w-full resize-none px-4 py-3 text-[15px] outline-none" />
          </div>
          <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Recommendation</h3>
          <div className="divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
            <label className="flex items-center justify-between px-4 py-3 text-[17px]">
              Type
              <select name="category" defaultValue={problem.recommendation.category} className="bg-transparent text-right text-[17px] text-muted outline-none">
                {Object.entries(categoryMeta).map(([key, m]) => (
                  <option key={key} value={key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <textarea name="suggestedSolution" defaultValue={problem.recommendation.suggestedSolution} rows={4} className="w-full resize-none px-4 py-3 text-[15px] outline-none" />
          </div>
          <p className="mt-1.5 px-4 text-[13px] text-muted">Your edit is saved in this draft under your name. The quotes stay unchanged.</p>
        </Frame>
      </form>
    );
  }
  return (
    <Frame
      title={`Priority #${problem.rank}`}
      onClose={q.onClose}
      action={
        versionId ? (
          <button type="button" onClick={() => setEditing(true)} className="text-[17px] text-action">
            Edit
          </button>
        ) : null
      }
    >
      <div className="mt-5 px-1">
        <div className="flex flex-wrap gap-1.5">
          <Pill color={meta.color}>{meta.label}</Pill>
          <Pill color="#635F58">{problemTypeLabel[problem.type] ?? problem.type}</Pill>
        </div>
        <h2 className="mt-2 text-[24px] font-bold leading-tight tracking-tight">{problem.title}</h2>
        <p className="mt-2 text-[17px] leading-relaxed text-charcoal">{problem.description}</p>
      </div>

      <Block label="Recommendation">
        <p className="text-[17px] leading-relaxed">{problem.recommendation.suggestedSolution}</p>
        <p className="mt-2 text-[15px] text-muted">
          Effort {problem.recommendation.effort}. {problem.recommendation.rationale}
        </p>
        {problem.indicator ? (
          <p className="mt-3 border-t border-black/[0.08] pt-3 text-[15px]">
            <span className="font-semibold">Measure: </span>
            {problem.indicator.name}
            {problem.indicator.today ? <span className="text-muted"> (today: {problem.indicator.today})</span> : null}
          </p>
        ) : null}
      </Block>

      <Block label={`Why it ranks #${problem.rank}`}>
        <div className="grid grid-cols-3 gap-2 text-center">
          {(
            [
              ["How often", levelWord[problem.frequency], s.frequency],
              ["Time lost", levelWord[problem.timeImpact], s.timeImpact],
              ["Mentioned by", `${problem.mentionedByRoles.length} roles`, s.mentions],
            ] as const
          ).map(([label, value, points]) => (
            <div key={label}>
              <p className="text-[22px] font-bold">+{points}</p>
              <p className="text-[13px] font-medium">{value}</p>
              <p className="text-[12px] text-muted">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 border-t border-black/[0.08] pt-3 text-center text-[13px] text-muted">
          Score {problem.score} of 10 · {s.evidenceBonus ? "Evidence verified" : "Evidence needs review"} · mentioned by {problem.mentionedByRoles.join(", ")}
        </p>
      </Block>

      <Block label={`Proof (${problem.evidence.length})`}>
        <Quotes list={problem.evidence} {...q} />
      </Block>

      {problem.relatedStepIds.length ? <MapButton onClick={onMap} /> : null}
      {problem.editedBy ? <p className="mt-3 px-4 text-center text-[13px] text-muted">Edited by {problem.editedBy}</p> : null}
      {versionId ? <RemoveButton versionId={versionId} kind="problem" id={problem.id} /> : null}
    </Frame>
  );
}

function RemoveButton({ versionId, kind, id }: { versionId: string; kind: string; id: string }) {
  return (
    <form action={editFinding} className="mt-3">
      <RevisionInput />
      <input type="hidden" name="versionId" value={versionId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value="delete" />
      <Submit idle="Remove from this draft" busy="Removing…" className="w-full rounded-xl bg-white py-3 text-[17px] text-[#A5362C] active:bg-line" />
    </form>
  );
}

function ContradictionSheet({ item, onMap, versionId, ...q }: SheetCommon & { item: EnrichedContradiction; onMap: () => void; versionId: string | null }) {
  const Frame = q.inline ? InlineInspector : Sheet;
  const statusLabel: Record<string, { text: string; color: string }> = {
    open: { text: "Needs verification", color: "#895315" },
    both_true: { text: "Both true (context differs)", color: "#236346" },
    confirmed_by_data: { text: "Confirmed by data", color: "#993F23" },
    resolved: { text: "Resolved", color: "#236346" },
  };
  const currentStatus = statusLabel[item.resolutionStatus ?? "open"] ?? statusLabel.open;

  const [rolesA, rolesB] = accountLabels(item);

  return (
    <Frame title="Conflicting accounts" onClose={q.onClose}>
      <div className="mt-5 px-1">
        <div className="flex flex-wrap items-center gap-2">
          <Pill color={item.severity === "high" ? "#A5362C" : item.severity === "medium" ? "#895315" : "#635F58"}>
            {item.severity === "high" ? "High impact" : item.severity === "medium" ? "Medium impact" : "Low impact"}
          </Pill>
          <Pill color={currentStatus.color}>{currentStatus.text}</Pill>
        </div>
        <h2 className="mt-2 text-[24px] font-bold leading-tight tracking-tight">{item.topic}</h2>
      </div>
      <div className="grid gap-3 md:grid-cols-2"><Block label={rolesA}>
        <p className="mb-3 text-[17px] font-semibold leading-snug">{item.statementA.claim}</p>
        <Quotes list={item.statementA.evidence} {...q} />
      </Block>
      <Block label={rolesB}>
        <p className="mb-3 text-[17px] font-semibold leading-snug">{item.statementB.claim}</p>
        <Quotes list={item.statementB.evidence} {...q} />
      </Block>
      </div>
      <Block label="Why it matters">
        <p className="text-[17px] leading-relaxed">{item.whyItMatters}</p>
        <p className="mt-3 border-t border-black/[0.08] pt-3 text-[15px]">
          <span className="font-semibold">Ask next: </span>
          {item.questionToResolve}
        </p>
      </Block>
      {item.resolutionNote ? (
        <Block label="Consultant resolution">
          <p className="text-[15px] leading-relaxed text-[#1B7A34]">{item.resolutionNote}</p>
          {item.editedBy ? <p className="mt-1 text-[12px] text-muted">Recorded by {item.editedBy}</p> : null}
        </Block>
      ) : null}
      {versionId ? (
        <Block label="Record fair resolution (keeps both accounts)">
          <form action={editFinding} className="space-y-3">
            <RevisionInput />
            <input type="hidden" name="versionId" value={versionId} />
            <input type="hidden" name="kind" value="contradiction" />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="op" value="update" />
            <select
              name="resolutionStatus"
              defaultValue={item.resolutionStatus ?? "open"}
              className="w-full rounded-xl bg-canvas px-3 py-2 text-[14px] outline-none"
            >
              <option value="open">Needs verification</option>
              <option value="both_true">Both true — depends on the situation</option>
              <option value="confirmed_by_data">Confirmed by data / records</option>
              <option value="resolved">Resolved with client</option>
            </select>
            <textarea
              name="resolutionNote"
              defaultValue={item.resolutionNote ?? ""}
              rows={2}
              placeholder="e.g. Owner described standard quotes; workshop described rush jobs."
              className="w-full resize-none rounded-xl bg-canvas px-3 py-2 text-[14px] outline-none placeholder:text-muted"
            />
            <Submit
              idle="Save resolution"
              busy="Saving…"
              className="w-full rounded-xl bg-action py-2.5 text-[15px] font-semibold text-white hover:bg-[#7C321B]"
            />
          </form>
        </Block>
      ) : null}
      {item.relatedStepIds.length ? <MapButton onClick={onMap} /> : null}
      {versionId ? <RemoveButton versionId={versionId} kind="contradiction" id={item.id} /> : null}
    </Frame>
  );
}

function DeleteClientSection({ clientId, clientName, archived }: { clientId: string; clientName: string; archived: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Section
      header="Workspace"
      footer={
        archived
          ? "Archived: hidden from Home and the client list. Restore it to work on it again."
          : "Archive hides a finished client and keeps everything. Delete removes its sources, versions and share link for good."
      }
    >
      <form action={setClientArchived} className="border-b border-black/[0.08]">
        <input type="hidden" name="clientId" value={clientId} />
        <input type="hidden" name="archive" value={archived ? "0" : "1"} />
        <Submit
          idle={archived ? "Restore client" : "Archive client"}
          busy={archived ? "Restoring…" : "Archiving…"}
          className="w-full px-4 py-[11px] text-left text-[17px] text-action active:bg-line"
        />
      </form>
      {confirming ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-[15px] text-ink">Delete &ldquo;{clientName}&rdquo; permanently?</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg px-3 py-1.5 text-[14px] font-medium text-muted hover:bg-black/5">
              Cancel
            </button>
            <form action={deleteClient}>
              <input type="hidden" name="clientId" value={clientId} />
              <Submit idle="Delete" busy="Deleting…" className="rounded-lg bg-[#A5362C] px-3 py-1.5 text-[14px] font-semibold text-white hover:bg-[#D70015]" />
            </form>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="w-full px-4 py-[11px] text-left text-[17px] text-[#A5362C] active:bg-line"
        >
          Delete client
        </button>
      )}
    </Section>
  );
}

function StepSheet({
  step,
  role,
  problems,
  versionId,
  onProblem,
  ...q
}: SheetCommon & { step: EnrichedStep; role: string; problems: EnrichedProblem[]; versionId: string | null; onProblem: (p: EnrichedProblem) => void }) {
  const Frame = q.inline ? InlineInspector : Sheet;
  const [editing, setEditing] = useState(false);

  if (editing && versionId) {
    return (
      <form action={editFinding}>
        <Frame title="Edit step" onClose={() => setEditing(false)} action={<Submit idle="Save" busy="…" className="text-[17px] font-semibold text-action" />}>
          <RevisionInput />
          <input type="hidden" name="versionId" value={versionId} />
          <input type="hidden" name="kind" value="step" />
          <input type="hidden" name="id" value={step.id} />
          <input type="hidden" name="op" value="update" />
          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1 block px-1 text-[13px] uppercase tracking-wide text-muted">Step name</span>
              <input name="label" defaultValue={step.label} required className="w-full rounded-xl bg-white px-4 py-2.5 text-[17px] outline-none" />
            </label>
            <label className="block">
              <span className="mb-1 block px-1 text-[13px] uppercase tracking-wide text-muted">Description</span>
              <textarea name="description" defaultValue={step.description} rows={3} className="w-full resize-none rounded-xl bg-white px-4 py-2.5 text-[15px] outline-none" />
            </label>
            <label className="block">
              <span className="mb-1 block px-1 text-[13px] uppercase tracking-wide text-muted">Tool</span>
              <select name="tool" defaultValue={step.tool} className="w-full rounded-xl bg-white px-4 py-2.5 text-[15px] outline-none">
                <option value="paper">Paper</option>
                <option value="excel">Spreadsheet</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="in_person">In person</option>
                <option value="software">Software</option>
                <option value="none">None</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block px-1 text-[13px] uppercase tracking-wide text-muted">Waiting time (optional)</span>
              <input name="waitTime" defaultValue={step.waitTime ?? ""} placeholder="e.g. 2 to 4 days" className="w-full rounded-xl bg-white px-4 py-2.5 text-[15px] outline-none" />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-white px-4 py-3 text-[15px]">
              <span>Done by hand</span>
              <input type="checkbox" name="isManual" value="1" defaultChecked={step.isManual} className="h-5 w-5 accent-action" />
            </label>
          </div>
        </Frame>
      </form>
    );
  }

  return (
    <Frame
      title="Step"
      onClose={q.onClose}
      action={
        versionId ? (
          <button type="button" onClick={() => setEditing(true)} className="text-[17px] text-action">
            Edit
          </button>
        ) : undefined
      }
    >
      <div className="mt-5 px-1">
        <div className="flex flex-wrap items-center gap-2">
          <Pill color={roleColor(role)}>{role}</Pill>
          {!step.evidence.some(e => e.verified) ? <Pill color="#885110">Inferred assumption</Pill> : null}
        </div>
        <h2 className="mt-2 text-[24px] font-bold leading-tight tracking-tight">{step.label}</h2>
        <p className="mt-2 text-[17px] leading-relaxed text-charcoal">{step.description}</p>
        {step.editedBy ? <p className="mt-1 text-[12px] text-muted">Edited by {step.editedBy}</p> : null}
      </div>
      <Section>
        <Row title="Tool" trailing={toolName[step.tool] || "None"} />
        <Row title="Done by hand" trailing={step.isManual ? "Yes" : "No"} />
        {step.waitTime ? <Row title="Waiting time" trailing={step.waitTime} /> : null}
      </Section>
      {problems.length ? (
        <Section header="Problems at this step">
          {problems.map((p) => (
            <Row key={p.id} onClick={() => onProblem(p)} chevron leading={<RankDot rank={p.rank} color={categoryMeta[p.recommendation.category].color} />} title={p.title} />
          ))}
        </Section>
      ) : null}
      {step.evidence.length ? (
        <Block label="Who said it">
          <Quotes list={step.evidence} {...q} />
        </Block>
      ) : (
        <Block label="Inferred step · needs confirmation">
          <p className="text-[15px] leading-relaxed text-[#946200]">
            No direct interview quote supports this step yet. Confirm it with the team in the next interview before approving.
          </p>
        </Block>
      )}
      {versionId ? <RemoveButton versionId={versionId} kind="step" id={step.id} /> : null}
    </Frame>
  );
}

function BriefSheet({ data, onClose }: { data: WorkspaceData; onClose: () => void }) {
  const b = data.brief;
  return (
    <Sheet title="Company brief" onClose={onClose}>
      {b ? (
        <>
          <p className="mt-5 px-1 text-[13px] text-muted">From {data.client.website}. Public information to prepare the interview, never used as evidence.</p>
          <Block>
            <p className="text-[17px] leading-relaxed">{b.summary}</p>
          </Block>
          <Section header="Questions for the first interview">
            {b.questionsForFirstInterview.map((question, i) => (
              <Row
                key={question}
                leading={<span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-action/15 text-[15px] font-bold text-action">{i + 1}</span>}
                title={question}
              />
            ))}
          </Section>
          <Section header="Company">
            <Row title="What they sell" subtitle={b.whatTheySell.join(", ")} />
            <Row title="Customers" subtitle={b.customers} />
            <Row title="Size and locations" subtitle={b.sizeAndLocations} />
            <Row title="Processes to explore" subtitle={b.likelyProcesses.join(", ")} />
            {b.toolsMentioned.length ? <Row title="Tools mentioned" subtitle={b.toolsMentioned.join(", ")} /> : null}
          </Section>
        </>
      ) : data.briefStatus === "running" ? (
        <div className="mt-10 flex flex-col items-center text-center">
          <span className="h-6 w-6 animate-spin rounded-full border-[2.5px] border-action border-t-transparent" />
          <p className="mt-3 text-[15px] text-muted">Reading {data.client.website}…</p>
        </div>
      ) : (
        <form action={retryBrief} className="mt-5">
          <input type="hidden" name="clientId" value={data.client.id} />
          {data.briefStatus.startsWith("failed") ? (
            <p className="mb-3 rounded-xl bg-[#A5362C]/10 px-4 py-3 text-[13px] text-[#D70015]">{data.briefStatus.replace(/^failed:\s*/, "")}</p>
          ) : null}
          <p className="px-1 text-[15px] text-charcoal">We read the client&apos;s public website and prepare a short profile with questions for the first interview.</p>
          <div className="mt-4 overflow-hidden rounded-xl bg-white">
            <input name="website" defaultValue={data.client.website ?? ""} required placeholder="client-website.com" className="w-full px-4 py-3 text-[17px] outline-none" />
          </div>
          <div className="mt-4">
            <Submit idle="Prepare brief" busy="Starting…" className="w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white disabled:opacity-50" />
          </div>
        </form>
      )}
    </Sheet>
  );
}

function ShareSheet({ token, interviewToken, onClose }: { token: string; interviewToken: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copiedQa, setCopiedQa] = useState(false);
  const url = typeof window === "undefined" ? `/share/${token}` : `${window.location.origin}/share/${token}`;
  const qaUrl = interviewToken ? (typeof window === "undefined" ? `/interview/${interviewToken}` : `${window.location.origin}/interview/${interviewToken}`) : null;
  return (
    <Sheet title="Share with client" onClose={onClose}>
      <p className="mt-5 px-1 text-[15px] text-charcoal">
        The client sees the latest approved version: summary, process map, contradictions and recommendations with proof. Drafts and transcripts stay private.
      </p>
      <Section header="Approved diagnosis (read-only)">
        <Row title={<span className="block truncate text-[15px]">{url}</span>} />
        <Row
          tone="action"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
          title={copied ? "Copied" : "Copy link"}
          leading={<IconTile icon={copied ? "check" : "link"} color="#993F23" />}
        />
        <Row tone="action" href={`/share/${token}`} title="Open client view" leading={<IconTile icon="eye" color="#236346" />} />
      </Section>

      {qaUrl && interviewToken ? (
        <Section header="Self-service discovery Q&A" footer="Optional: send this link to collect answers from the owner or staff. Their replies save as a new source and draft.">
          <Row title={<span className="block truncate text-[15px]">{qaUrl}</span>} />
          <Row
            tone="action"
            onClick={async () => {
              await navigator.clipboard.writeText(qaUrl);
              setCopiedQa(true);
            }}
            title={copiedQa ? "Copied" : "Copy Q&A interview link"}
            leading={<IconTile icon={copiedQa ? "check" : "sparkle"} color="#993F23" />}
          />
          <Row tone="action" href={`/interview/${interviewToken}`} title="Preview client Q&A" leading={<IconTile icon="eye" color="#993F23" />} />
        </Section>
      ) : null}
    </Sheet>
  );
}

function ExportSheet({
  clientId,
  version,
  sources,
  onClose,
}: {
  clientId: string;
  version: number;
  sources: WorkspaceData["sources"];
  onClose: () => void;
}) {
  const [includePdf, setIncludePdf] = useState(true);
  const [includeDiagram, setIncludeDiagram] = useState(true);
  const [includeSources, setIncludeSources] = useState(false);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => sources.map((s) => s.id));

  function toggleSource(id: string) {
    setSelectedSourceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const query = new URLSearchParams({
    version: String(version),
    pdf: includePdf ? "1" : "0",
    diagram: includeDiagram ? "1" : "0",
  });
  if (includeSources && selectedSourceIds.length > 0) {
    query.set("sourceIds", selectedSourceIds.join(","));
  }
  const packageUrl = `/api/clients/${clientId}/package?${query.toString()}`;

  return (
    <Sheet title="Export" onClose={onClose}>
      <p className="mt-5 px-1 text-[15px] text-charcoal">Version {version} of the diagnosis, ready to send or keep.</p>
      <Section footer="Opens the full print-formatted report (including interactive charts and process map) to print or Save as PDF.">
        <Row href={`/report/${clientId}?version=${version}`} chevron leading={<IconTile icon="file" color="#A5362C" />} title="Print-ready report view" subtitle="Summary, charts, process map, recommendations with proof" />
      </Section>

      <Section header="Client package (.zip)" footer="Choose exactly what to bundle into the .zip download (includes Markdown and structured JSON for engineering handoff).">
        <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[16px]">
          <span>Executive report (PDF)</span>
          <input type="checkbox" checked={includePdf} onChange={(e) => setIncludePdf(e.target.checked)} className="h-4 w-4 accent-action" />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[16px]">
          <span>Process map diagram (SVG + BPMN 2.0 XML)</span>
          <input type="checkbox" checked={includeDiagram} onChange={(e) => setIncludeDiagram(e.target.checked)} className="h-4 w-4 accent-action" />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[16px]">
          <span>Include chosen transcripts &amp; files</span>
          <input type="checkbox" checked={includeSources} onChange={(e) => setIncludeSources(e.target.checked)} className="h-4 w-4 accent-action" />
        </label>
        {includeSources && sources.length > 0 ? (
          <div className="divide-y divide-black/[0.06] bg-[#F8F6F1] px-4 py-1">
            {sources.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center justify-between gap-3 py-2.5 pl-3 text-[14px] text-charcoal">
                <span className="min-w-0 truncate">
                  {s.title}
                  {s.speakerRole ? <span className="ml-1.5 text-[12px] text-muted">· {s.speakerRole}</span> : null}
                </span>
                <input
                  type="checkbox"
                  checked={selectedSourceIds.includes(s.id)}
                  onChange={() => toggleSource(s.id)}
                  className="h-4 w-4 shrink-0 accent-action"
                />
              </label>
            ))}
          </div>
        ) : null}
      </Section>

      <a
        href={packageUrl}
        className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-action py-3 text-[16px] font-semibold text-white transition hover:bg-[#7C321B]"
      >
        <Icon name="upload" className="h-4 w-4 rotate-180" />
        Download client package (.zip)
      </a>
    </Sheet>
  );
}
