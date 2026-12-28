"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import { createClient } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { IconTile, Sheet } from "@/components/ios";

function CreateButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="text-[17px] font-semibold text-action disabled:text-[#9E9B93]">
      {pending ? "Creating…" : "Create"}
    </button>
  );
}

const input = "w-full bg-transparent px-4 py-[11px] text-[17px] outline-none placeholder:text-muted";

export function NewWorkspace() {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [connect, setConnect] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const params = useSearchParams();
  const router = useRouter();

  // The sidebar's "+" links to /?new=1, which opens this sheet.
  const fromLink = params.get("new") === "1";
  const close = () => {
    setOpen(false);
    if (fromLink) router.replace("/");
  };

  const syncInput = (next: File[]) => {
    if (!picker.current) return;
    const dt = new DataTransfer();
    for (const f of next) dt.items.add(f);
    picker.current.files = dt.files;
  };

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const seen = new Set(files.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
    const merged = [...files];
    for (const f of Array.from(list)) {
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(f);
      }
    }
    setFiles(merged);
    syncInput(merged);
  };

  const clearFiles = () => {
    setFiles([]);
    syncInput([]);
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-2 text-[15px] font-semibold text-white transition hover:bg-[#7C321B]"
      >
        <Icon name="plus" className="h-4 w-4" /> New client
      </button>

      {open || fromLink ? (
        <form action={createClient}>
          <Sheet title="New client" onClose={close} action={<CreateButton />}>
            <div className="mt-6 divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
              <input name="name" required autoFocus placeholder="Client name" className={input} />
              <input name="website" placeholder="Website (optional)" className={input} />
            </div>
            <p className="mt-1.5 px-4 text-[13px] text-muted">With a website, we read their public pages and prepare questions for the first interview.</p>

            <h3 className="mb-1.5 mt-6 px-4 text-[13px] uppercase tracking-wide text-muted">Material</h3>
            <div className="overflow-hidden rounded-xl bg-white">
              <input ref={picker} type="file" name="files" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
              <div className="flex items-center border-b border-black/[0.08]">
                <button type="button" onClick={() => picker.current?.click()} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-[10px] text-left active:bg-line">
                  <IconTile icon="upload" color="#993F23" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] text-action">{files.length ? `${files.length} file${files.length > 1 ? "s" : ""} ready · add more` : "Upload files you already have"}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {files.length ? files.map((f) => f.name).join(", ") : "Interview transcripts, documents, spreadsheets, photos"}
                    </span>
                  </span>
                </button>
                {files.length ? (
                  <button type="button" onClick={clearFiles} className="shrink-0 px-3 py-2 text-[13px] font-medium text-muted hover:text-[#A5362C]">
                    Clear
                  </button>
                ) : null}
              </div>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-[10px]">
                <IconTile icon="link" color="#236346" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px]">Search Gmail & Drive</span>
                  <span className="block text-[13px] text-muted">Find earlier emails, negotiations and documents about this company</span>
                </span>
                <input type="checkbox" name="connect" value="1" checked={connect} onChange={(e) => setConnect(e.target.checked)} className="peer sr-only" />
                <span className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition ${connect ? "bg-[#236346]" : "bg-[#E9E9EB]"}`}>
                  <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-all ${connect ? "left-[22px]" : "left-[2px]"}`} />
                </span>
              </label>
            </div>
            <p className="mt-1.5 px-4 text-[13px] text-muted">
              Both optional. {connect ? "After creating, we search your Gmail and Drive and you pick what to add." : "You can add files or search Gmail and Drive any time."}
            </p>
          </Sheet>
        </form>
      ) : null}
    </div>
  );
}
