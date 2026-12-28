// Shared visual vocabulary: role colours, recommendation categories, tool names.

const rolePalette = ["#494844", "#993F23", "#895315", "#236346", "#883854", "#993F23", "#37646E"];

// Workspace colours per role.
const knownRoles: [RegExp, string][] = [
  [/owner|founder|director|ceo/i, "#494844"],
  [/office|admin|sales|account/i, "#993F23"],
  [/workshop|production|factory|floor|fitter/i, "#895315"],
  [/manager|lead|supervisor/i, "#236346"],
];

export function roleColor(role: string | null | undefined): string {
  if (!role || /^data$/i.test(role)) return "#635F58";
  for (const [pattern, color] of knownRoles) if (pattern.test(role)) return color;
  let hash = 0;
  for (const char of role) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return rolePalette[hash % rolePalette.length];
}

// Roles inside the consultancy team (not the client's staff).
export const TEAM_ROLES = ["Lead consultant", "Consultant", "Product engineer", "Analyst"];

export function initials(text: string): string {
  return text
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word))
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export const categoryMeta: Record<string, { label: string; short: string; color: string; soft: string; text: string; hint: string }> = {
  existing_tool: {
    label: "Use an existing tool",
    short: "Existing tool",
    color: "#236346",
    soft: "bg-[#236346]/12",
    text: "text-[#256346]",
    hint: "Cheap and fast: an off-the-shelf tool solves it.",
  },
  ai_or_custom: {
    label: "AI or custom build",
    short: "AI / custom",
    color: "#993F23",
    soft: "bg-action/12",
    text: "text-[#425C6A]",
    hint: "Needs AI or custom software.",
  },
  digitise_first: {
    label: "Digitise & fix first",
    short: "Fix first",
    color: "#895315",
    soft: "bg-[#895315]/14",
    text: "text-[#873A19]",
    hint: "Runs on paper or people disagree. Make it consistent before automating.",
  },
};

export const severityMeta: Record<string, { label: string; className: string }> = {
  high: { label: "High impact", className: "bg-[#A5362C]/12 text-[#D70015]" },
  medium: { label: "Medium impact", className: "bg-[#895315]/14 text-[#873A19]" },
  low: { label: "Low impact", className: "bg-black/5 text-muted" },
};

export const toolName: Record<string, string> = {
  paper: "Paper",
  excel: "Excel",
  whatsapp: "WhatsApp",
  email: "Email",
  phone: "Phone",
  in_person: "In person",
  software: "Software",
  none: "",
  unknown: "Unknown tool",
};

export const levelWord: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  rare: "Rarely",
  unknown: "Unknown",
  high: "High",
  medium: "Medium",
  low: "Low",
};
