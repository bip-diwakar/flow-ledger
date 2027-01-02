import type { WorkspaceData } from "@/lib/loadWorkspace";

export type Tab = "simple" | "diagnosis" | "map" | "sources" | "history" | "conflicts" | "priorities";

export function startingTab(value: string | null, readOnly: boolean, hasReport: boolean): Tab {
  if (readOnly) return value === "map" || value === "diagnosis" ? value : "simple";
  if (value === "sources" || value === "history") return value;
  if (!hasReport) return "diagnosis";
  if (value === "conflicts" || value === "priorities") return value;
  return "map";
}

export type ConflictReviewNotice = {
  href: string;
  version: number;
  count: number;
  droppedTopics: string[];
  replaced: boolean;
};

export function conflictReview(
  history: WorkspaceData["history"],
  number: number,
  count: number,
  currentTopics?: string[],
  removedIds?: string[],
): ConflictReviewNotice | null {
  const prior = history.find(v => v.number === number - 1);
  if (!prior?.stats) return null;
  const normalize = (t: string) => t.trim().toLowerCase();
  const currentSet = currentTopics ? new Set(currentTopics.map(normalize)) : null;
  const droppedTopics = currentSet && prior.stats.conflictTopics
    ? prior.stats.conflictTopics.filter(topic => !currentSet.has(normalize(topic)))
    : [];
  const droppedByCount = prior.stats.contradictions > count;
  const droppedByChange = droppedTopics.length > 0 || (removedIds?.length ?? 0) > 0;
  if (!droppedByCount && !droppedByChange) return null;
  return {
    href: prior.href + "&tab=conflicts",
    version: prior.number,
    count: prior.stats.contradictions,
    droppedTopics,
    replaced: !droppedByCount && droppedByChange,
  };
}

export function WorkspaceTabs({ data, tab, readOnly, select }: {
  data: WorkspaceData; tab: Tab; readOnly: boolean; select: (value: Tab) => void;
}) {
  const d = data.showing?.diagnosis;
  const tabs: [Tab, string, string, number?][] = readOnly
    ? [["simple", "Simple story", "Story"], ["diagnosis", "Overview", "Overview"], ["map", "Process map", "Map"]]
    : d ? [
        ["map", "Overview & process map", "Map"],
        ["conflicts", "Conflicting accounts", "Conflicts", d.contradictions.length],
        ["priorities", "Automation triage", "Priorities", d.problems.length],
        ["sources", "Evidence & history", "Evidence", data.sources.length],
      ] : [["diagnosis", "Overview", "Overview"], ["sources", "Evidence & history", "Evidence", data.sources.length]];
  return (
    <nav className="ledger-tabs" aria-label="Workspace sections">
      {tabs.map(([id, title, short, count]) => (
        <button key={id} type="button" onClick={() => select(id)}
          aria-current={tab === id || (id === "sources" && tab === "history") ? "page" : undefined}>
          <span className="hidden md:inline">{title}</span><span className="md:hidden">{short}</span>
          {count !== undefined && <small>{count}</small>}
        </button>
      ))}
    </nav>
  );
}

export function Overview({ version, readOnly }: { version: NonNullable<WorkspaceData["showing"]>; readOnly: boolean }) {
  const { diagnosis: d, changes, number } = version;
  const first = d.summary.match(/^.*?[.!?](?=\s)/)?.[0];
  const cited = d.process.steps.filter(s => s.evidence.some(e => e.verified)).length;
  return (
    <section className="ledger-summary" aria-label="Diagnosis overview">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="eyebrow text-action">Diagnosis · v{number}</h2>
        <span className="text-xs text-muted">
          {cited} of {d.process.steps.length} steps cited · {d.actors.length} roles
          {!readOnly && <> · {version.model === "fixture" ? "Demo example" : version.model}</>}
        </span>
      </div>
      {first && d.summary.length > 150 ? <>
        <p className="hidden sm:block">{d.summary}</p>
        <div className="sm:hidden">
          <p>{first}</p>
          <details><summary>Full summary</summary><p>{d.summary.slice(first.length).trim()}</p></details>
        </div>
      </> : <p>{d.summary}</p>}
      {!readOnly && number > 1 && changes.lines.length > 0 && (
        <details className="mt-2">
          <summary>What changed since v{number - 1}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{changes.lines.map(line => <li key={line}>{line}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
