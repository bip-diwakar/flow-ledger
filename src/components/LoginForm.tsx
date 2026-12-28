"use client";

import { useActionState, useState } from "react";
import { login, signup, type AuthState } from "@/app/actions";
import { Segmented } from "@/components/ios";

const field = "w-full bg-transparent px-4 py-3 text-[17px] text-ink outline-none placeholder:text-muted";
const initial: AuthState = { error: null };

function SignIn() {
  const [state, action, pending] = useActionState(login, initial);
  return (
    <form action={action}>
      <div className="divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
        <input name="email" type="text" required autoComplete="username" autoCapitalize="none" placeholder="Email or username" defaultValue={state.email} className={field} />
        <input name="password" type="password" required autoComplete="current-password" placeholder="Password" className={field} />
      </div>
      {state.error ? <p className="mt-3 px-1 text-[14px] text-[#A5362C]">{state.error}</p> : null}
      <button type="submit" disabled={pending} className="mt-5 w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white transition active:bg-[#76321B] disabled:opacity-60">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

function CreateAccount({ needsCode }: { needsCode: boolean }) {
  const [state, action, pending] = useActionState(signup, initial);
  return (
    <form action={action}>
      <div className="divide-y divide-black/[0.08] overflow-hidden rounded-xl bg-white">
        <input name="name" required autoComplete="name" placeholder="Full name" defaultValue={state.name} className={field} />
        <input name="email" type="email" required autoComplete="email" placeholder="Work email" defaultValue={state.email} className={field} />
        <input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="Password (at least 8 characters)" className={field} />
        {needsCode ? <input name="code" required autoComplete="off" placeholder="Team code" className={field} /> : null}
      </div>
      {state.error ? <p className="mt-3 px-1 text-[14px] text-[#A5362C]">{state.error}</p> : null}
      <button type="submit" disabled={pending} className="mt-5 w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white transition active:bg-[#76321B] disabled:opacity-60">
        {pending ? "Creating account…" : "Create account"}
      </button>
      <p className="mt-3 px-1 text-[13px] text-muted">Everyone on your team creates their own account and sees the same clients.</p>
    </form>
  );
}

export function LoginForm({ initialMode = "signin", needsCode = false }: { initialMode?: "signin" | "signup"; needsCode?: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  return (
    <div>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { id: "signin", label: "Sign in" },
          { id: "signup", label: "Create account" },
        ]}
      />
      <div className="mt-5">{mode === "signin" ? <SignIn /> : <CreateAccount needsCode={needsCode} />}</div>
    </div>
  );
}
