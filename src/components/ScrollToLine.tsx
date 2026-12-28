"use client";

import { useEffect } from "react";

export function ScrollToLine({ line }: { line: string | null }) {
  useEffect(() => {
    if (!line) return;
    document.getElementById(`loc-${line}`)?.scrollIntoView({ block: "center" });
  }, [line]);

  return null;
}
