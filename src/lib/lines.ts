import type { Evidence, EnrichedEvidence } from "./schema";

export type SourceLine = {
  location: string;
  text: string;
};

export function sourceLines(content: string, kind: string): SourceLine[] {
  const rows = content.split("\n");
  return rows.map((row, index) => {
    const sheet = kind === "spreadsheet" ? /^(R\d+):\s?(.*)$/.exec(row) : null;
    if (sheet) return { location: sheet[1], text: sheet[2] };
    return { location: `L${index + 1}`, text: row };
  });
}

type SourceText = { content: string; kind: string };
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

// One verifier per diagnosis. Never retain client material across requests.
export function createVerifier(sources: ReadonlyMap<string, SourceText>) {
  const cache = new Map<string, { rows: SourceLine[]; matches: Map<string, string | null> }>();
  return function verify(evidence: Evidence): EnrichedEvidence {
    const { sourceId } = evidence;
    const source = sources.get(sourceId);
    const quote = normalize(evidence.quote);
    if (!source || !quote) return { ...evidence, verified: false, matchedLocation: null };

    let index = cache.get(sourceId);
    if (!index) {
      const rows = sourceLines(source.content, source.kind);
      for (const row of rows) row.text = normalize(row.text);
      index = { rows, matches: new Map() };
      cache.set(sourceId, index);
    }
    const { rows, matches } = index;
    let location = matches.get(quote);
    if (location === undefined) {
      // Prefer a whole-line match anywhere over a match spanning two adjacent rows.
      location = rows.find(row => row.text.includes(quote))?.location ?? null;
      if (!location && quote.includes(" ")) {
        for (let i = 1; i < rows.length; i++) {
          if ((rows[i - 1].text + " " + rows[i].text).includes(quote)) {
            location = rows[i - 1].location;
            break;
          }
        }
      }
      matches.set(quote, location);
    }
    return { ...evidence, verified: location !== null, matchedLocation: location };
  };
}
