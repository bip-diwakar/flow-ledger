import { Suspense } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { NewWorkspace } from "@/components/NewWorkspace";
import { formatWhen, problemTypeLabel } from "@/lib/labels";
import { categoryColor } from "@/lib/metrics";
import { loadTeam } from "@/lib/loadTeam";
import { requireUser } from "@/lib/session";
import { categoryMeta, initials } from "@/lib/ui";

// An analysis takes 2 to 3 minutes and runs after the response is sent.
export const maxDuration = 300;

const card = "rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.05]";
const people = ["#993F23", "#993F23", "#266448", "#68546C", "#855063", "#276746"];

const columns = [
  { stage: "collecting", title: "Collecting material", hint: "Interviews and files coming in", dot: "#9E9B93" },
  { stage: "draft", title: "Draft to review", hint: "Check the diagnosis, then approve", dot: "#885110" },
  { stage: "approved", title: "Approved", hint: "Ready to share with the client", dot: "#266448" },
] as const;

function Avatar({ name, index, size = 24 }: { name: string; index: number; size?: number }) {
  return (
    <span
      title={name}
      className="flex items-center justify-center rounded-full font-semibold text-white ring-2 ring-white"
      style={{ width: size, height: size, fontSize: size * 0.4, background: people[index % people.length] }}
    >
      {initials(name)}
    </span>
  );
}

async function Content() {
  const t = await loadTeam();
  const nameIndex = new Map(t.team.map((m, i) => [m.name, i]));
  const totalProblems = t.categories.reduce((s, c) => s + c.n, 0);

  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Active clients", value: t.stats.clients, sub: `${t.board.filter((b) => b.stage === "approved").length} approved` },
          { label: "Drafts to review", value: t.stats.drafts, sub: t.stats.drafts ? "Waiting for approval" : "Nothing waiting", tone: t.stats.drafts ? "#B37400" : undefined },
          { label: "Material this week", value: t.stats.sourcesThisWeek, sub: "interviews and files added" },
          { label: "Contradictions found", value: t.stats.contradictions, sub: `${Math.round(t.stats.manualShare * 100)}% of mapped work done by hand` },
        ].map((k) => (
          <div key={k.label} className={card}>
            <p className="text-[13px] font-medium text-muted">{k.label}</p>
            <p className="mt-1 text-[30px] font-bold leading-none tracking-tight" style={k.tone ? { color: k.tone } : undefined}>
              {k.value}
            </p>
            <p className="mt-1.5 text-[12px] text-muted">{k.sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <section>
            <h2 className="mb-3 text-[17px] font-semibold">Pipeline</h2>
            <div className="grid gap-3 md:grid-cols-3">
              {columns.map((col) => {
                const items = t.board.filter((b) => b.stage === col.stage);
                return (
                  <div key={col.stage} className="rounded-2xl bg-[#E9E9EE] p-2.5">
                    <div className="flex items-center justify-between px-1.5 pb-2 pt-1">
                      <span className="flex items-center gap-2 text-[13px] font-semibold">
                        <span className="h-2 w-2 rounded-full" style={{ background: col.dot }} />
                        {col.title}
                      </span>
                      <span className="text-[12px] font-semibold text-muted">{items.length}</span>
                    </div>
                    <div className="space-y-2">
                      {items.length === 0 ? <p className="rounded-xl border border-dashed border-black/10 px-3 py-4 text-center text-[12px] text-muted">{col.hint}</p> : null}
                      {items.map((b) => (
                        <Link key={b.id} href={`/clients/${b.id}`} className="block rounded-xl bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition hover:shadow-md">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-semibold">{b.name}</p>
                              <p className="truncate text-[12px] text-muted">{b.industry ?? "Client"}</p>
                            </div>
                            {b.version ? <span className="shrink-0 rounded-md bg-canvas px-1.5 py-0.5 text-[11px] font-semibold text-charcoal">v{b.version}</span> : null}
                          </div>
                          {b.analysing ? (
                            <p className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-action">
                              <span className="h-3 w-3 animate-spin rounded-full border-2 border-action border-t-transparent" /> Analysing…
                            </p>
                          ) : null}
                          {b.summary?.top ? (
                            <p className="mt-2 line-clamp-2 rounded-lg bg-[#F5F4ED] px-2 py-1.5 text-[12px] leading-snug text-charcoal">
                              <span className="font-semibold">#1 </span>
                              {b.summary.top}
                            </p>
                          ) : null}
                          <div className="mt-2.5 flex items-center justify-between">
                            <div className="flex gap-3 text-[12px] text-muted">
                              <span title="Sources">
                                <Icon name="file" className="mr-0.5 inline h-3 w-3" />
                                {b.sources}
                              </span>
                              {b.summary ? (
                                <>
                                  <span title="To automate">
                                    <Icon name="bolt" className="mr-0.5 inline h-3 w-3" />
                                    {b.summary.problems}
                                  </span>
                                  <span title="Contradictions">
                                    <Icon name="split" className="mr-0.5 inline h-3 w-3" />
                                    {b.summary.contradictions}
                                  </span>
                                </>
                              ) : null}
                            </div>
                            <div className="flex -space-x-1.5">
                              {b.people.slice(0, 4).map((p) => (
                                <Avatar key={p} name={p} index={nameIndex.get(p) ?? 0} size={22} />
                              ))}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className={card}>
              <h3 className="text-[15px] font-semibold">What we recommend, across clients</h3>
              <p className="mt-0.5 text-[13px] text-muted">{totalProblems} opportunities in the latest diagnoses</p>
              {totalProblems ? (
                <>
                  <div className="mt-4 flex h-8 gap-[2px] overflow-hidden rounded-lg">
                    {t.categories.map((c) => (
                      <span key={c.key} style={{ width: `${(c.n / totalProblems) * 100}%`, background: categoryColor[c.key] }} title={`${categoryMeta[c.key].short}: ${c.n}`} />
                    ))}
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {t.categories.map((c) => (
                      <div key={c.key} className="flex items-center justify-between text-[14px]">
                        <span className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: categoryColor[c.key] }} />
                          {categoryMeta[c.key].label}
                        </span>
                        <span className="tabular-nums text-muted">{c.n}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="mt-4 text-[13px] text-muted">Appears after the first diagnosis.</p>
              )}
            </div>

            <div className={card}>
              <h3 className="text-[15px] font-semibold">Recurring problems</h3>
              <p className="mt-0.5 text-[13px] text-muted">Problem types and how many clients have them. Repeats can become a product.</p>
              <div className="mt-4 space-y-3">
                {t.recurring.length === 0 ? <p className="text-[13px] text-muted">Appears after the first diagnosis.</p> : null}
                {t.recurring.map((r) => (
                  <div key={r.type}>
                    <div className="flex items-center justify-between text-[14px]">
                      <span>{problemTypeLabel[r.type] ?? r.type}</span>
                      <span className="text-[13px] tabular-nums text-muted">
                        {r.clients} of {t.stats.clients}
                      </span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-[#EAE8E0]">
                      <div className="h-2 rounded-full bg-[#425C6A]" style={{ width: `${(r.clients / Math.max(1, t.stats.clients)) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className={card}>
            <h3 className="text-[15px] font-semibold">Team</h3>
            <div className="mt-3 space-y-3">
              {t.team.map((m, i) => (
                <div key={m.id} className="flex items-center gap-3">
                  <Avatar name={m.name} index={i} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium">
                      {m.name} <span className="font-normal text-muted">· {m.role}</span>
                    </p>
                    <p className="text-[12px] text-muted">
                      {m.clients} client{m.clients === 1 ? "" : "s"} · {m.sources} added · {m.approvals} approved
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className={card}>
            <h3 className="text-[15px] font-semibold">Activity</h3>
            <ol className="mt-3 space-y-3">
              {t.activity.length === 0 ? <p className="text-[13px] text-muted">Nothing yet.</p> : null}
              {t.activity.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                    style={{ background: a.kind === "approval" ? "#26644822" : a.kind === "version" ? "#425C6A22" : "#F5F4ED", color: a.kind === "approval" ? "#1C613B" : a.kind === "version" ? "#1F65B8" : "#635F58" }}
                  >
                    <Icon name={a.kind === "approval" ? "check" : a.kind === "version" ? "sparkle" : "file"} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 text-[13px] leading-snug">
                    <p>
                      <span className="font-semibold">{a.who.split(" ")[0]}</span> {a.what}
                    </p>
                    <p className="text-[12px] text-muted">
                      <Link href={`/clients/${a.clientId}`} className="hover:text-action">
                        {a.client}
                      </Link>{" "}
                      · {formatWhen(a.at)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}

async function Greeting() {
  const user = await requireUser();
  return <h1 className="text-[30px] font-bold tracking-tight">Hi, {user.name.split(" ")[0]}</h1>;
}

export default function Home() {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pb-16 pt-7 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] font-medium text-muted">Team workspace</p>
          <Suspense fallback={<h1 className="text-[30px] font-bold tracking-tight">Home</h1>}>
            <Greeting />
          </Suspense>
        </div>
        <NewWorkspace />
      </div>
      <Suspense fallback={<p className="mt-10 text-[15px] text-muted">Loading…</p>}>
        <Content />
      </Suspense>
    </main>
  );
}
