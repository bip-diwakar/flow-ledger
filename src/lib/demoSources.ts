export const demoSources = {
  src_owner: {
    title: "Owner interview",
    kind: "transcript",
    speakerRole: "Owner",
    file: "owner.txt",
  },
  src_office: {
    title: "Office worker interview",
    kind: "transcript",
    speakerRole: "Office worker",
    file: "office.txt",
  },
  src_workshop: {
    title: "Workshop worker interview",
    kind: "transcript",
    speakerRole: "Workshop worker",
    file: "workshop.txt",
  },
  src_quotes: {
    title: "Quotes spreadsheet",
    kind: "spreadsheet",
    speakerRole: null,
    file: "quotes.txt",
  },
} as const;

export type DemoSourceId = keyof typeof demoSources;

export function isDemoSourceId(id: string): id is DemoSourceId {
  return id in demoSources;
}
