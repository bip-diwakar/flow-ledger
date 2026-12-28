"use client";

import { useEffect, useRef } from "react";
import { enterLocalDemo } from "@/app/actions";

export function LocalDemoForm({ launch }: { launch: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const submitted = useRef(false);

  useEffect(() => {
    if (!launch || submitted.current || !form.current) return;
    submitted.current = true;
    form.current.requestSubmit();
  }, [launch]);

  return (
    <form action={enterLocalDemo} ref={form}>
      {launch && <input type="hidden" name="launch" value="1" />}
      <button type="submit" className="mb-5 w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white transition active:bg-[#76321B]">
        Open local demo
      </button>
    </form>
  );
}
