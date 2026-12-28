import "server-only";

import { z } from "zod";
import { localModel } from "@/lib/ollama";
import { runStructured } from "@/lib/ai";
import { prisma } from "@/lib/db";

// Pre-interview brief built from the client's public website.
// It is background context for the consultant, never evidence in the diagnosis.

export const Brief = z.object({
  industry: z.string().optional(),
  summary: z.string(),
  whatTheySell: z.array(z.string()),
  sizeAndLocations: z.string(),
  customers: z.string(),
  likelyProcesses: z.array(z.string()),
  toolsMentioned: z.array(z.string()),
  questionsForFirstInterview: z.array(z.string()),
  pagesRead: z.array(z.string()),
});
export type Brief = z.infer<typeof Brief>;

export function normaliseWebsite(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase();
    // Public websites only.
    if (host === "localhost" || host.endsWith(".local") || /^(\d+\.){3}\d+$/.test(host) || host.includes(":")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function decodeHtml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fallbackBrief(client: {
  name: string;
  industry: string | null;
  focus: string | null;
  website: string;
}): Promise<Brief> {
  let pageTitle = "";
  let description = "";
  let headings: string[] = [];
  const toolsMentioned: string[] = [];
  let fetched = false;

  try {
    const response = await fetch(client.website, {
      headers: { "User-Agent": "FlowLedgerBriefBot/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok && (response.headers.get("content-type") ?? "").includes("text/html")) {
      const html = (await response.text()).slice(0, 200_000);
      fetched = true;
      const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
      const d =
        /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i.exec(html) ??
        /<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i.exec(html) ??
        /<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["']/i.exec(html);
      pageTitle = t ? decodeHtml(t[1]) : "";
      description = d ? decodeHtml(d[1]) : "";
      headings = [...html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)]
        .map((m) => decodeHtml(m[1].replace(/<[^>]+>/g, " ")))
        .filter((h) => h.length > 3 && h.length < 120)
        .slice(0, 5);
      const lower = html.toLowerCase();
      if (lower.includes("whatsapp") || lower.includes("wa.me")) toolsMentioned.push("WhatsApp");
      if (lower.includes("mailto:")) toolsMentioned.push("Email contact");
      if (lower.includes("<form")) toolsMentioned.push("Website contact form");
    }
  } catch {
    // Keep starter brief when the website cannot be reached directly.
  }

  const sector = client.industry || "SME operations";
  const headline = description || pageTitle || headings[0];
  const summary = headline
    ? `${client.name} (${sector}) describes itself publicly around: "${headline}". Use the first interview to verify how requests, handoffs, and exceptions run internally.`
    : `Website recorded (${client.website}) for ${client.name} (${sector}). Automatic multi-page crawl was unavailable, so use these targeted opening questions to map the real workflow in Meeting 1.`;

  return Brief.parse({
    industry: client.industry ?? undefined,
    summary,
    whatTheySell: headings.length ? headings.slice(0, 4) : [sector],
    sizeAndLocations: "Not stated",
    customers: `Customers of ${client.name} (${sector})`,
    likelyProcesses: client.focus
      ? [client.focus, "Customer intake & quoting", "Delivery & invoicing handoff"]
      : ["Customer intake & quoting", "Scheduling & execution", "Delivery & invoicing handoff"],
    toolsMentioned,
    questionsForFirstInterview: [
      `Walk me through the last customer request at ${client.name} from first contact to completion — where did it pause or wait on someone?`,
      "Which steps still rely on WhatsApp, phone calls, paper forms, or copying data by hand into spreadsheets?",
      "Who handles urgent requests or exceptions, and what happens when they are unavailable?",
      "Where do people most often have to chase missing information before work can move forward?",
      "What record or spreadsheet could we inspect to compare actual turnaround times with how people expect the process to run?",
      "Which task takes the most repetitive time each week, and what would have to be standardised before automating it?",
    ],
    pagesRead: fetched ? [client.website] : [],
  });
}

export async function buildBrief(clientId: string): Promise<void> {
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client?.website) return;
  await prisma.client.update({ where: { id: clientId }, data: { briefStatus: "running" } });

  try {
    const brief = localModel() ? await fallbackBrief({ ...client, website: client.website }) : await runStructured(
      Brief,
      `You prepare a consultant for a first discovery meeting with a small or medium business.
Company: ${client.name}${client.industry ? ` (${client.industry})` : ""}
Website: ${client.website}
${client.focus ? `The consultant wants to understand: ${client.focus}` : ""}

Use web fetch to read the home page and up to 4 more pages of THIS website that describe the company (about, services or products, contact, team, how to order). Do not use other websites.
Then fill the fields:
- industry: a short label for the industry, 2 to 4 words (e.g. "Custom furniture", "Dental clinic").
- summary: 2 to 3 plain sentences on what the company does and for whom.
- whatTheySell: products or services, short items.
- sizeAndLocations: what the site says about size, staff, locations, years in business. Say "Not stated" when the site does not say.
- customers: who they sell to.
- likelyProcesses: the business processes this company must run (e.g. "Quote to order", "Scheduling site visits"), based on what they sell and how customers order.
- toolsMentioned: software, booking systems, forms, WhatsApp, email addresses for orders, anything the site shows about how they work. Empty if none.
- questionsForFirstInterview: 6 to 8 open questions for the owner and staff that would reveal how the work really flows and where time is lost. Specific to this company.
- pagesRead: the URLs you actually read.
Only state what the website supports. Do not guess numbers.`,
      { tools: ["webFetch"], maxSteps: 8 },
    );
    await prisma.client.update({
      where: { id: clientId },
      data: {
        briefJson: JSON.stringify(brief),
        briefStatus: "ready",
        // Fill the industry from the website unless someone already set it.
        ...(!client.industry && brief.industry ? { industry: brief.industry.slice(0, 60) } : {}),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[brief] ${clientId} webFetch failed (${message}); using resilient fallback.`);
    try {
      const brief = await fallbackBrief({
        name: client.name,
        industry: client.industry,
        focus: client.focus,
        website: client.website,
      });
      await prisma.client.update({ where: { id: clientId }, data: { briefJson: JSON.stringify(brief), briefStatus: "ready" } });
    } catch (fallbackError) {
      const fbMsg = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
      await prisma.client.update({ where: { id: clientId }, data: { briefStatus: `failed: ${fbMsg.slice(0, 300)}` } });
    }
  }
}
