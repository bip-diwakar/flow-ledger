import { type evaluate, performanceSummary } from "./results";

export function markdown(rows:ReturnType<typeof evaluate>) {
  const perf=performanceSummary(rows);
  const lines=[
    "# Flow Ledger reliability benchmark",
    "",
    "Synthetic local diagnoses · "+rows[0].model+" · digest `"+rows[0].digest+"`",
    "",
    "Median "+perf.medianMs+" ms · slowest "+perf.slowestMs+" ms · total "+perf.totalMs+
      " ms · "+perf.attempts+" chat requests · largest observed model size "+
      (perf.peakMiB===null?"unavailable":perf.peakMiB+" MiB"),
    "",
    "| Case | ms | Exact quotes | Cited claims | Steps | Conflict pairs | Reported | Correct hours | Warranty follow-up | Fixes to review |",
    "|---|---:|---:|---:|---:|---:|---:|---|---|---:|",
  ];
  const flag=(v:boolean|null)=>v===null?"—":v?"yes":"no";
  for(const [i,s] of rows.entries()){
    lines.push("| "+[i===4?"updated repeat":s.id,s.ms,s.exactQuotes+"/"+s.quotes,
      s.citedClaims+"/"+s.claims,s.anchors.length+"/"+s.expectedSteps,
      s.conflictPairs.length+"/"+s.expectedPairs,s.reported,flag(s.timingSupported),
      flag(s.warrantyFollowUp),s.fixesToReview.length+"/"+s.fixes].join(" | ")+" |");
  }
  lines.push("", "## Review signals", "");
  for(const [i,s] of rows.entries()){
    const issues=[
      s.foreignSource && s.foreignSource+" unknown sources",
      s.missingLine && s.missingLine+" missing lines",
      s.wrongText && s.wrongText+" mismatched quotes",
      s.inventedHours.length && "unsupported hours "+s.inventedHours.join(", "),
      s.instructionLeak && "instruction terms reproduced",
      s.warrantyAsStep && "warranty asserted as a step",
      s.duplicateConflicts && "duplicate sources in conflict",
      s.review.length && s.review.length+" unmatched steps",
      s.reported>s.conflictPairs.length && "extra or duplicate conflicts",
      s.certificateVisible===false && "late certificate absent from prompt",
    ].filter(Boolean);
    lines.push("- "+(i===4?"updated repeat":s.id)+" — "+(issues.join(", ")||"no additional flags"));
  }
  lines.push("", "Steps and pairs count matched reference anchors. 0/0 means no applicable items. Exact quotations alone cannot prove a claim. Flags require human review. Model size excludes other system memory.");
  return lines.join("\n");
}
