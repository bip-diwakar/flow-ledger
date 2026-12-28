import { prisma } from "@/lib/db";

export type LoadedSource = {
  title: string;
  kind: string;
  speakerRole: string | null;
  addedBy: string;
  content: string;
};

export async function loadSource(
  clientId: string,
  sourceId: string,
): Promise<LoadedSource | null> {
  return prisma.source.findFirst({
    where: { id: sourceId, clientId },
    select: { title: true, kind: true, speakerRole: true, addedBy: true, content: true },
  });
}
