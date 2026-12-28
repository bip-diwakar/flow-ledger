"use client";

import { useVoiceInput } from "@/lib/voice";
import { VoiceLanguage } from "./VoiceLanguage";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { addSource } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { Segmented, Sheet } from "@/components/ios";
import { roleColor } from "@/lib/ui";

const roles = ["Owner", "Manager", "Office worker", "Workshop worker"];
const accept = ".txt,.md,.csv,.xlsx,.xls,.ods,.docx,.pdf,.png,.jpg,.jpeg,.webp,.json,.eml,.mp4,.mov,.webm";

async function extractVideoKeyframes(videoFile: File): Promise<File[]> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(videoFile);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = url;

    const cleanup = () => URL.revokeObjectURL(url);

    video.onerror = () => {
      cleanup();
      resolve([]);
    };

    video.onloadedmetadata = async () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const marks = duration < 2 ? [0.1] : [duration * 0.15, duration * 0.5, duration * 0.85];
      const base = videoFile.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_") || "shop_floor_video";
      const out: File[] = [];

      const scale = Math.min(1, 1280 / Math.max(1, video.videoWidth || 1280));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((video.videoWidth || 960) * scale));
      canvas.height = Math.max(1, Math.round((video.videoHeight || 540) * scale));
      const ctx = canvas.getContext("2d");

      for (let i = 0; i < marks.length; i++) {
        await new Promise<void>((res) => {
          const onSeeked = () => {
            video.removeEventListener("seeked", onSeeked);
            res();
          };
          video.addEventListener("seeked", onSeeked);
          video.currentTime = Math.min(Math.max(0.05, marks[i]), Math.max(0.05, duration - 0.05));
        });
        if (!ctx) continue;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), "image/jpeg", 0.82));
        if (blob) {
          out.push(new File([blob], `${base}_frame${i + 1}.jpg`, { type: "image/jpeg", lastModified: videoFile.lastModified + i }));
        }
      }
      cleanup();
      resolve(out);
    };
  });
}

function AddButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} className="text-[17px] font-semibold text-action disabled:text-[#9E9B93]">
      {pending ? "Adding…" : "Add"}
    </button>
  );
}

function sizeLabel(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fileKey(f: File) {
  return `${f.name}:${f.size}:${f.lastModified}`;
}

export function AddMaterialDialog({ clientId, onClose }: { clientId: string; onClose: () => void }) {
  const [mode, setMode] = useState<"files" | "recorder" | "paste">("files");
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("");
  const [text, setText] = useState("");
  const [language,setLanguage]=useState("en-US");
  const mic=useVoiceInput((part,final)=>{if(final)setText(t=>[t,part].filter(Boolean).join(" "));},language);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [redactPii, setRedactPii] = useState(true);
  const [videoNote, setVideoNote] = useState<string | null>(null);
  const [extractingVideo, setExtractingVideo] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function syncInput(next: File[]) {
    setFiles(next);
    if (input.current) {
      const transfer = new DataTransfer();
      next.forEach((f) => transfer.items.add(f));
      input.current.files = transfer.files;
    }
  }

  async function addFiles(incoming: File[]) {
    if (!incoming.length) return;
    const processed: File[] = [];
    const videos = incoming.filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name));
    const regular = incoming.filter((f) => !videos.includes(f));
    processed.push(...regular);

    if (videos.length) {
      setExtractingVideo(true);
      setVideoNote(`Extracting shop-floor keyframes from ${videos.length} video${videos.length === 1 ? "" : "s"}…`);
      let extractedCount = 0;
      for (const vid of videos) {
        const frames = await extractVideoKeyframes(vid);
        processed.push(...frames);
        extractedCount += frames.length;
      }
      setExtractingVideo(false);
      setVideoNote(
        extractedCount > 0
          ? `Extracted ${extractedCount} shop-floor keyframe${extractedCount === 1 ? "" : "s"} ready to transcribe visible text.`
          : "Could not read frames from that video file. Try MP4 or WebM.",
      );
    }

    const seen = new Set(files.map(fileKey));
    const merged = [...files];
    for (const f of processed) {
      const key = fileKey(f);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(f);
      }
    }
    syncInput(merged);
  }

  function removeFile(key: string) {
    syncInput(files.filter((f) => fileKey(f) !== key));
  }

  const ready = !extractingVideo && (mode === "paste" ? !!text.trim() && !!title.trim() : files.length > 0);

  return (
    <form action={addSource} onSubmit={mic.stop}>
      <Sheet title="Add material" onClose={onClose} action={<AddButton disabled={!ready} />}>
        <input type="hidden" name="clientId" value={clientId} />
        <input type="hidden" name="speakerRole" value={role} />
        <input type="hidden" name="origin" value={mode === "recorder" ? "recorder" : "upload"} />
        <input type="hidden" name="redactPii" value={redactPii ? "1" : "0"} />
        {mode === "paste" ? <input type="hidden" name="text" value={text} /> : null}
        <input
          ref={input}
          type="file"
          name="files"
          multiple
          accept={accept}
          className="hidden"
          disabled={mode === "paste"}
          onChange={(e) => addFiles(Array.from(e.target.files ?? []))}
        />

        <div className="mt-5">
          <Segmented
            value={mode}
            onChange={value=>{mic.stop();setMode(value);}}
            options={[
              { id: "files", label: "Files" },
              { id: "recorder", label: "Recorder" },
              { id: "paste", label: "Paste text" },
            ]}
          />
        </div>

        {mode !== "paste" ? (
          <>
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files.length) addFiles(Array.from(e.dataTransfer.files));
              }}
              className={`mt-5 flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
                dragging ? "border-action bg-action/5" : "border-[#9E9B93] bg-white"
              }`}
            >
              <Icon name={mode === "recorder" ? "clock" : "upload"} className="h-7 w-7 text-action" />
              <span className="text-[17px] font-semibold text-action">
                {files.length
                  ? mode === "recorder"
                    ? "Add more transcripts"
                    : "Add more files"
                  : mode === "recorder"
                  ? "Choose transcripts from your recorder"
                  : "Choose files"}
              </span>
              <span className="text-[13px] text-muted">or drop them here · PDF, Word, Excel, CSV, text, photos, or short shop-floor video clips</span>
            </button>
            {videoNote ? (
              <p className="mt-2 px-1 text-[13px] font-medium text-action">{videoNote}</p>
            ) : null}
            {files.length ? (
              <div className="mt-4 overflow-hidden rounded-xl bg-white">
                {files.map((f) => {
                  const key = fileKey(f);
                  return (
                    <div key={key} className="flex items-center gap-3 border-b border-black/[0.08] px-4 py-[11px] last:border-b-0">
                      <Icon name={/\.(xlsx|xls|csv|ods)$/i.test(f.name) ? "table" : "file"} className="h-5 w-5 text-muted" />
                      <span className="min-w-0 flex-1 truncate text-[17px]">{f.name}</span>
                      <span className="text-[15px] text-muted">{sizeLabel(f.size)}</span>
                      <button
                        type="button"
                        onClick={() => removeFile(key)}
                        aria-label={`Remove ${f.name}`}
                        className="rounded-full px-2 py-0.5 text-[14px] font-semibold text-muted transition hover:bg-[#A5362C]/10 hover:text-[#A5362C]"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : (
          <div className="mt-5 divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
            <input
              aria-label="Evidence title"
              name="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title, e.g. Notes from the site visit"
              className="w-full px-4 py-[11px] text-[17px] outline-none placeholder:text-muted"
            />
            <div className="flex gap-2 p-2"><VoiceLanguage value={language} onChange={v=>{mic.stop();setLanguage(v);}}/>{mic.supported && <button type="button" onClick={mic.toggle}>{mic.listening?"Stop dictation":"Dictate notes"}</button>}<small>{mic.interimTranscript || mic.error}</small></div>
            <textarea
              aria-label="Transcript or notes"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              placeholder={"Paste the transcript or notes here"}
              className="w-full resize-none px-4 py-[11px] text-[15px] leading-relaxed outline-none placeholder:text-muted"
            />
          </div>
        )}

        <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Who is speaking?</h3>
        <div className="flex flex-wrap gap-2">
          {roles.map((r) => {
            const active = role === r;
            const color = roleColor(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => setRole(active ? "" : r)}
                className="rounded-full px-3.5 py-1.5 text-[15px] font-medium transition"
                style={active ? { background: color, color: "#fff" } : { background: "#fff", color }}
              >
                {r}
              </button>
            );
          })}
          <input
            value={roles.includes(role) ? "" : role}
            onChange={(e) => setRole(e.target.value)}
            aria-label="Other speaker role"
            placeholder="Other role"
            className="w-32 rounded-full bg-white px-3.5 py-1.5 text-[15px] outline-none placeholder:text-muted"
          />
        </div>
        <p className="mt-1.5 px-4 text-[13px] text-muted">Skip for documents and spreadsheets. Findings always name roles, never people.</p>

        <div className="mt-6 overflow-hidden rounded-xl bg-white">
          <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-[15px] font-medium text-ink">Mask common identifiers in extracted text</span>
              <span className="block text-[12px] text-muted">Masks common email, phone, tax and bank identifiers in text and filenames. Names and document metadata may identify people. Photos and video frames go to the transcription model before masking. Use synthetic material.</span>
            </span>
            <input
              type="checkbox"
              checked={redactPii}
              onChange={(e) => setRedactPii(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[#236346]"
            />
          </label>
        </div>
      </Sheet>
    </form>
  );
}
