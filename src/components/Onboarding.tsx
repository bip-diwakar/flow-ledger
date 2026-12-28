"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { completeOnboarding } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { LogoMark } from "@/components/Logo";

const roles = [
  { id: "Lead consultant", icon: "check", color: "#993F23", text: "Runs discovery, reviews drafts and approves what goes to the client." },
  { id: "Consultant", icon: "users", color: "#236346", text: "Interviews owners and staff, adds transcripts and files." },
  { id: "Product engineer", icon: "bolt", color: "#895315", text: "Turns the approved diagnosis into the solution to build." },
  { id: "Analyst", icon: "table", color: "#494844", text: "Checks the data, the evidence and the numbers behind findings." },
];

const how = [
  { icon: "upload", color: "#993F23", title: "Add what you collect", text: "Interview transcripts, notes, spreadsheets, photos of paper forms. Or connect your recorder." },
  { icon: "sparkle", color: "#993F23", title: "Get a living diagnosis", text: "Process map, where stories disagree, and what to automate, each with the quote behind it." },
  { icon: "share", color: "#236346", title: "Review, approve, share", text: "Edit the draft, approve it, then send the client a link or a PDF report." },
];

function Finish({ label, next, role }: { label: string; next: string; role: string }) {
  const { pending, data } = useFormStatus();
  const mine = data?.get("next") === next;
  return (
    <button
      type="submit"
      name="next"
      value={next}
      disabled={pending || !role}
      className="flex w-full items-center justify-between rounded-2xl bg-white px-5 py-4 text-left ring-1 ring-black/[0.06] transition hover:ring-action/50 disabled:opacity-60"
    >
      <span className="text-[17px] font-semibold">{pending && mine ? "Opening…" : label}</span>
      <Icon name="arrow" className="h-5 w-5 text-action" />
    </button>
  );
}

export function Onboarding({ name, hasDemo, appUrl, needsCode }: { name: string; hasDemo: boolean; appUrl: string; needsCode: boolean }) {
  const [step, setStep] = useState(0);
  const [role, setRole] = useState("");
  const [copied, setCopied] = useState(false);
  const first = name.split(" ")[0];

  return (
    <main className="flex min-h-screen flex-col bg-canvas">
      <header className="flex items-center justify-between px-6 py-5">
        <span className="flex items-center gap-2 text-[15px] font-semibold">
          <LogoMark size={26} /> Flow Ledger
        </span>
        <div className="flex gap-1.5" aria-label={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-8 bg-action" : i < step ? "w-4 bg-action/50" : "w-4 bg-black/10"}`} />
          ))}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 pb-16">
        {step === 0 ? (
          <>
            <p className="text-[15px] font-medium text-muted">Welcome, {first}</p>
            <h1 className="mt-1 text-[32px] font-bold tracking-tight">What do you do on the team?</h1>
            <p className="mt-1 text-[17px] text-muted">Your teammates see this next to your name.</p>
            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              {roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id)}
                  className={`rounded-2xl bg-white p-5 text-left transition ${role === r.id ? "ring-2 ring-action" : "ring-1 ring-black/[0.06] hover:ring-black/20"}`}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ background: r.color }}>
                    <Icon name={r.icon} className="h-5 w-5" />
                  </span>
                  <span className="mt-3 block text-[17px] font-semibold">{r.id}</span>
                  <span className="mt-1 block text-[14px] leading-snug text-muted">{r.text}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              disabled={!role}
              className="mt-8 self-end rounded-full bg-action px-7 py-3 text-[17px] font-semibold text-white transition disabled:opacity-40"
            >
              Continue
            </button>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h1 className="text-[32px] font-bold tracking-tight">How it works</h1>
            <p className="mt-1 text-[17px] text-muted">One workspace per client. Your team fills it, the diagnosis keeps itself up to date.</p>
            <div className="mt-7 space-y-3">
              {how.map((h, i) => (
                <div key={h.title} className="flex gap-4 rounded-2xl bg-white p-5 ring-1 ring-black/[0.06]">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: h.color }}>
                    <Icon name={h.icon} className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-muted">Step {i + 1}</p>
                    <p className="text-[17px] font-semibold">{h.title}</p>
                    <p className="mt-0.5 text-[15px] leading-snug text-charcoal">{h.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-8 flex justify-between">
              <button type="button" onClick={() => setStep(0)} className="px-2 py-3 text-[17px] text-action">
                Back
              </button>
              <button type="button" onClick={() => setStep(2)} className="rounded-full bg-action px-7 py-3 text-[17px] font-semibold text-white">
                Continue
              </button>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <form action={completeOnboarding}>
            <input type="hidden" name="role" value={role} />
            <h1 className="text-[32px] font-bold tracking-tight">Where do you want to start?</h1>
            <p className="mt-1 text-[17px] text-muted">You can do all of these later from the sidebar.</p>
            <div className="mt-7 space-y-3">
              <Finish label="Create your first client" next="/?new=1" role={role} />
              {hasDemo ? <Finish label="Explore the demo client" next="/clients/client_oak" role={role} /> : null}
              <Finish label="Go to the team home" next="/" role={role} />
            </div>

            <div className="mt-6 rounded-2xl bg-white p-5 ring-1 ring-black/[0.06]">
              <p className="text-[17px] font-semibold">Invite your team</p>
              <p className="mt-1 text-[14px] text-muted">
                Send them this link. They create an account and see the same clients{needsCode ? " (they need your team code too)" : ""}.
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-canvas p-2 pl-3">
                <span className="min-w-0 flex-1 truncate text-[14px]">{appUrl}/login</span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(`${appUrl}/login`);
                    setCopied(true);
                  }}
                  className="rounded-lg bg-action px-3 py-1.5 text-[13px] font-semibold text-white"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <button type="button" onClick={() => setStep(1)} className="mt-6 px-2 py-3 text-[17px] text-action">
              Back
            </button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
