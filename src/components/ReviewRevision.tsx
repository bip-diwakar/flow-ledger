"use client";

import { createContext, useContext, useState } from "react";

export const ReviewRevision = createContext("");

// Keep an open editor tied to the revision that populated its form.
export function RevisionInput() {
  const current = useContext(ReviewRevision);
  const [original] = useState(current);
  return <input type="hidden" name="revision" value={original} />;
}
