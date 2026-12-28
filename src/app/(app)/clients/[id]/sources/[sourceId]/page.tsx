import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Icon } from "@/components/Icon";
import { BackLink, NavBar } from "@/components/ios";
import { ScrollToLine } from "@/components/ScrollToLine";
import { requireUser } from "@/lib/session";
import { loadSource } from "@/lib/loadSource";
import { sourceLines } from "@/lib/lines";
import { roleColor } from "@/lib/ui";

async function SourceScreen({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; sourceId: string }>;
  searchParams: Promise<{ line?: string; preview?: string }>;
}) {
  const { id, sourceId } = await params;
  const query = await searchParams;
  await requireUser();
  const source = await loadSource(id, sourceId);
  if (!source) notFound();

  const lines = sourceLines(source.content, source.kind);
  const highlighted = query.line ?? null;
  const back = query.preview === "v2" ? `/clients/${id}?preview=v2` : `/clients/${id}`;
  const color = roleColor(source.speakerRole ?? (source.kind === "spreadsheet" ? null : source.title));
  const speakerPrefix = /^([A-Z][\w ]{1,30}):\s/;

  return (
    <div className="min-h-screen bg-canvas pb-16">
      <NavBar left={<BackLink href={back} label="Back" />} title={<span className="text-[15px]">{source.title}</span>} />
    <main className="mx-auto max-w-3xl px-4">
      <ScrollToLine line={highlighted} />
      <h1 className="mt-5 text-[28px] font-bold leading-tight tracking-tight">{source.title}</h1>
      <p className="mt-0.5 text-[15px] text-muted">
        {source.speakerRole ? `${source.speakerRole} · ` : ""}added by {source.addedBy} · {lines.length} {source.kind === "spreadsheet" ? "rows" : "lines"}
      </p>
      {highlighted ? (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#FFCC00]/25 px-3 py-1.5 text-[13px] font-semibold text-[#8A6D00]">
          <Icon name="eye" className="h-4 w-4" /> Showing the quoted line {highlighted}
        </p>
      ) : null}
      <ol className="mt-4 overflow-hidden rounded-2xl bg-white text-[14px] ring-1 ring-[#3434311A]">
        {lines.map((line) => {
          const active = line.location === highlighted;
          const speaker = speakerPrefix.exec(line.text);
          return (
            <li
              key={line.location}
              id={`loc-${line.location}`}
              className={`grid grid-cols-[3.5rem_1fr] gap-3 border-t border-black/5 px-4 py-2 first:border-t-0 ${
                active ? "bg-[#FFCC00]/25 ring-2 ring-inset ring-[#FFCC00]" : ""
              } ${source.kind === "spreadsheet" ? "font-mono text-[13px]" : ""}`}
            >
              <span className="select-none pt-0.5 text-[12px] text-[#9E9B93]">{line.location}</span>
              <span className="whitespace-pre-wrap leading-relaxed">
                {speaker ? (
                  <>
                    <span className="font-semibold" style={{ color: /interviewer/i.test(speaker[1]) ? "#635F58" : color }}>
                      {speaker[1]}:
                    </span>{" "}
                    {line.text.slice(speaker[0].length)}
                  </>
                ) : (
                  line.text
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </main>
    </div>
  );
}

export default function SourcePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; sourceId: string }>;
  searchParams: Promise<{ line?: string; preview?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-[15px] text-muted">Loading source…</p>}>
      <SourceScreen params={params} searchParams={searchParams} />
    </Suspense>
  );
}
