import Link from "next/link";
import { Icon } from "@/components/Icon";
import { demoSources, isDemoSourceId } from "@/lib/demoSources";
import type { EnrichedEvidence } from "@/lib/schema";
import { roleColor } from "@/lib/ui";

export function EvidenceQuote({
  clientId,
  evidence,
  preview = false,
  readOnly = false,
  sourceTitles,
  compact = false,
}: {
  clientId: string;
  evidence: EnrichedEvidence;
  preview?: boolean;
  readOnly?: boolean;
  sourceTitles?: Record<string, string>;
  compact?: boolean;
}) {
  const params = new URLSearchParams({ line: evidence.matchedLocation ?? evidence.location });
  if (preview) params.set("preview", "v2");
  const href = `/clients/${clientId}/sources/${evidence.sourceId}?${params}`;
  const title =
    sourceTitles?.[evidence.sourceId] ??
    (isDemoSourceId(evidence.sourceId) ? demoSources[evidence.sourceId].title : "Source");
  const color = roleColor(evidence.speakerRole ?? title);

  const footer = (
    <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
      {evidence.speakerRole ? (
        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium" style={{ background: `${color}18`, color }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
          {evidence.speakerRole}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-black/5 px-2 py-0.5 font-medium text-muted">
          <Icon name="table" className="h-3 w-3" /> Data
        </span>
      )}
      <span className="text-muted">
        {title} · {evidence.location}
      </span>
      {evidence.verified ? (
        <span className="inline-flex items-center gap-0.5 text-[#256346]">
          <Icon name="check" className="h-3 w-3" strokeWidth={3} /> Verified
        </span>
      ) : (
        <span className="inline-flex items-center gap-0.5 text-[#873A19]">
          <Icon name="alert" className="h-3 w-3" /> Not found in source
        </span>
      )}
    </span>
  );

  const body = (
    <>
      {!evidence.speakerRole && evidence.quote.includes("|") ? (
        <span className="flex flex-wrap gap-1">
          {evidence.quote.split("|").map((cell, i) => (
            <span key={i} className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[12px] text-ink ring-1 ring-black/5">
              {cell.trim() || "–"}
            </span>
          ))}
        </span>
      ) : (
        <span className={`block leading-snug text-ink ${compact ? "text-[13px]" : "text-[14px]"}`}>“{evidence.quote}”</span>
      )}
      {footer}
    </>
  );

  const className = "block rounded-xl border-l-[3px] bg-canvas px-3 py-2.5 transition";
  if (readOnly) {
    return (
      <blockquote className={className} style={{ borderColor: color }}>
        {body}
      </blockquote>
    );
  }
  return (
    <Link href={href} className={`${className} hover:bg-line`} style={{ borderColor: color }} title="Open the source at this line">
      {body}
    </Link>
  );
}
