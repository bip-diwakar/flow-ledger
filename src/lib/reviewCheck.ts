import type { EnrichedDiagnosis } from "./schema";

export type ReadinessItem = {
  key: "evidence" | "conflicts" | "prior_conflicts" | "assumptions";
  status: "ok" | "review";
  label: string;
};

export type ApprovalReadiness = {
  ready: boolean;
  unverifiedSteps: string[];
  openConflicts: string[];
  openAssumptions: number;
  hasConflictRegression: boolean;
  items: ReadinessItem[];
};

export function approvalReadiness(
  diagnosis: EnrichedDiagnosis,
  priorConflictNotice: { version: number; replaced: boolean; droppedTopics: string[] } | null,
): ApprovalReadiness {
  const unverifiedSteps = diagnosis.process.steps
    .filter(step => !step.evidence.some(e => e.verified))
    .map(step => step.label);
  const openConflicts = diagnosis.contradictions
    .filter(c => !c.resolutionStatus || c.resolutionStatus === "open")
    .map(c => c.topic);
  const openAssumptions = diagnosis.assumptions.filter(a => !a.id.startsWith("review_step:")).length;
  const hasConflictRegression = !!priorConflictNotice;

  const items: ReadinessItem[] = [
    unverifiedSteps.length
      ? {
          key: "evidence",
          status: "review",
          label: `${unverifiedSteps.length} step${unverifiedSteps.length === 1 ? "" : "s"} missing verified quote`,
        }
      : {
          key: "evidence",
          status: "ok",
          label: `All ${diagnosis.process.steps.length} steps cited`,
        },
    openConflicts.length
      ? {
          key: "conflicts",
          status: "review",
          label: `${openConflicts.length} open conflict${openConflicts.length === 1 ? "" : "s"}`,
        }
      : {
          key: "conflicts",
          status: "ok",
          label: diagnosis.contradictions.length ? "All conflicts reviewed" : "No open conflicts",
        },
  ];

  if (priorConflictNotice) {
    items.push({
      key: "prior_conflicts",
      status: "review",
      label: priorConflictNotice.replaced
        ? `Prior conflicts changed from v${priorConflictNotice.version}`
        : `Fewer conflicts than v${priorConflictNotice.version}`,
    });
  }

  if (openAssumptions > 0) {
    items.push({
      key: "assumptions",
      status: "review",
      label: `${openAssumptions} open assumption${openAssumptions === 1 ? "" : "s"}`,
    });
  }

  return {
    ready: unverifiedSteps.length === 0 && openConflicts.length === 0 && !hasConflictRegression,
    unverifiedSteps,
    openConflicts,
    openAssumptions,
    hasConflictRegression,
    items,
  };
}
