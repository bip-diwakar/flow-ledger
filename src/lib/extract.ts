import "server-only";

// Turns any uploaded file into plain text that the analysis can quote from.
// Text stays exactly as uploaded, so quotes can be verified against it later.

export type Extracted = {
  kind: "transcript" | "notes" | "spreadsheet" | "document" | "image";
  text: string;
  mimeType: string;
};

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

const imageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function normaliseText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t]+$/g, ""));
  while (lines.length && lines[0] === "") lines.shift();
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

async function spreadsheetRows(file: File, binary: boolean): Promise<string> {
  const { read, utils } = await import("xlsx");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const workbook = binary
    ? read(bytes, { type: "array" })
    : read(new TextDecoder("utf-8", { fatal: true }).decode(bytes), { type: "string" });
  const out: string[] = [];
  let row = 1;
  for (const name of workbook.SheetNames) {
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, blankrows: false, raw: false });
    for (const cells of rows) {
      const line = cells.map((c) => String(c ?? "").trim()).join(" | ");
      if (line.replace(/[| ]/g, "")) out.push(`R${row++}: ${line}`);
    }
  }
  return out.join("\n");
}

function looksLikeTranscript(text: string): boolean {
  const speakerLines = text.split("\n").filter((l) => /^[A-Z][\w .'-]{1,30}:\s/.test(l)).length;
  return speakerLines >= 3;
}

export async function extractFile(file: File): Promise<Extracted> {
  if (!file.size) throw new Error("Empty file.");
  const extracted = await parseFile(file);
  if (!extracted.text.trim() || extracted.text.includes("\0")) throw new Error("No readable text found.");
  return extracted;
}

async function parseFile(file: File): Promise<Extracted> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 20 MB.`);
  const name = file.name.toLowerCase();
  const type = file.type || "application/octet-stream";
  const binarySheet = /\.(xlsx|xls|ods)$/.test(name);
  if (binarySheet || name.endsWith(".csv") || type === "text/csv") {
    const text = await spreadsheetRows(file, binarySheet);
    return { kind: "spreadsheet", text, mimeType: binarySheet ? type : "text/csv" };
  }
  if (name.endsWith(".docx")) {
    const { default: mammoth } = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(await file.arrayBuffer()) });
    const text = normaliseText(value);
    return { kind: looksLikeTranscript(text) ? "transcript" : "document", text, mimeType: type };
  }
  if (name.endsWith(".pdf") || type === "application/pdf") {
    const { extractText } = await import("unpdf");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { text } = await extractText(bytes, { mergePages: true });
    const clean = normaliseText(text);
    if (!clean) throw new Error(`${file.name} has no selectable text. Upload a photo of the pages instead.`);
    return { kind: looksLikeTranscript(clean) ? "transcript" : "document", text: clean, mimeType: "application/pdf" };
  }
  if (imageTypes.has(type)) {
    const { runText } = await import("@/lib/ai");
    const text = await runText(
      "This is a photo or scan from a small business: a paper form, order sheet, handwritten note, whiteboard or screenshot. " +
        "Transcribe everything readable, line by line, in reading order. For a table or form, write one row per line with cells separated by ' | ' " +
        "and keep field labels next to their values. Mark unreadable parts as [unreadable]. Do not summarise or add anything that is not on the page.",
      { images: [{ data: Buffer.from(await file.arrayBuffer()).toString("base64"), mimeType: type }] },
    );
    return { kind: "image", text: normaliseText(text), mimeType: type };
  }
  if (type.startsWith("audio/") || type.startsWith("video/") || /\.(mp3|m4a|wav|mp4|mov|ogg)$/.test(name)) {
    throw new Error(`${file.name} is a recording. Export the transcript from your recorder and upload that file.`);
  }

  if (!type.startsWith("text/") && !/\.(txt|md|json|eml|log|tsv|vtt|srt)$/.test(name)) {
    throw new Error("Unsupported format. Export as text, PDF, Word or a spreadsheet.");
  }
  const text = normaliseText(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
  if (!text) throw new Error(`${file.name} is empty or not a text file.`);
  return { kind: looksLikeTranscript(text) ? "transcript" : "notes", text, mimeType: type };
}
