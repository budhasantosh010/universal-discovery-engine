import { XMLParser } from "fast-xml-parser";
import { parse as parseHtml } from "node-html-parser";
import type {
  SpecializedFindingTypeV1,
  SpecializedFindingV1,
  SpecializedSourceSelectionV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedFindingId } from "../../contracts/specialized-identity.js";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  processEntities: false,
  htmlEntities: false,
  trimValues: true,
});

export class SpecializedFeedError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SpecializedFeedError";
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function array<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function text(value: unknown, maximum = 10_000): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = parseHtml(value).text.replace(/\s+/gu, " ").trim();
  return normalized.length === 0 ? undefined : normalized.slice(0, maximum);
}

function iso(value: unknown): string | undefined {
  const source = typeof value === "string" ? value.trim() : undefined;
  if (source === undefined) return undefined;
  const time = Date.parse(source);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function link(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  const record = object(value);
  if (record === undefined) return undefined;
  return typeof record["@_href"] === "string" ? record["@_href"] : undefined;
}

function dateAllowed(
  date: string | undefined,
  temporal?: { startDate?: string; endDate?: string },
): boolean {
  if (date === undefined || temporal === undefined) return true;
  const time = Date.parse(date);
  return (
    (temporal.startDate === undefined || time >= Date.parse(temporal.startDate)) &&
    (temporal.endDate === undefined || time <= Date.parse(temporal.endDate))
  );
}

function findingType(selection: SpecializedSourceSelectionV1): SpecializedFindingTypeV1 {
  if (selection.matchedSignals.includes("regulation_change")) return "regulatory_update";
  if (selection.matchedSignals.includes("compliance_guidance")) return "guidance";
  if (selection.matchedSignals.includes("inspection_or_quality"))
    return "inspection_or_quality_record";
  if (selection.matchedSignals.includes("tender")) return "tender_notice";
  if (selection.matchedSignals.includes("procurement_notice")) return "procurement_notice";
  if (selection.matchedSignals.includes("contract_award")) return "contract_award";
  if (selection.matchedSignals.includes("project_award")) return "project_update";
  if (selection.matchedSignals.includes("association_update")) return "association_update";
  if (selection.matchedSignals.includes("standard_change")) return "standard_update";
  if (selection.matchedSignals.includes("conference_activity")) return "conference_event";
  if (selection.matchedSignals.includes("directory_or_registry")) return "directory_record";
  if (selection.matchedSignals.includes("research")) return "research_paper";
  return "industry_article";
}

export function parseSpecializedFeed(input: {
  requestId: string;
  xml: string;
  feedUrl: string;
  selection: SpecializedSourceSelectionV1;
  maximumItems: number;
  maximumSummaryCharacters: number;
  observedAt: string;
  temporal?: { startDate?: string; endDate?: string };
}): SpecializedFindingV1[] {
  if (Buffer.byteLength(input.xml) > 2_097_152)
    throw new SpecializedFeedError(
      "SPECIALIZED_FEED_TOO_LARGE",
      "Specialized RSS/Atom feed exceeded 2 MB.",
    );
  if (/<!DOCTYPE|<!ENTITY/iu.test(input.xml))
    throw new SpecializedFeedError(
      "SPECIALIZED_FEED_XML_INVALID",
      "Specialized feed contained a prohibited DTD/entity declaration.",
    );
  let document: Record<string, unknown>;
  try {
    const parsed = parser.parse(input.xml) as unknown;
    const parsedObject = object(parsed);
    if (parsedObject === undefined) throw new Error("invalid root");
    document = parsedObject;
  } catch {
    throw new SpecializedFeedError(
      "SPECIALIZED_FEED_XML_INVALID",
      "Specialized RSS/Atom feed could not be parsed safely.",
    );
  }
  const feed = object(document.feed);
  const rss = object(document.rss);
  const channel = object(rss?.channel);
  const atomEntries = feed === undefined ? [] : array(feed.entry);
  const rssItems = channel === undefined ? [] : array(channel.item);
  const rawItems = atomEntries.length > 0 ? atomEntries : rssItems;
  const findings: SpecializedFindingV1[] = [];
  for (const raw of rawItems.slice(0, input.maximumItems)) {
    const entry = object(raw);
    if (entry === undefined) continue;
    const title = text(entry.title, 10_000);
    const url = link(entry.link) ?? link(entry.guid);
    if (title === undefined || url === undefined) continue;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url, input.feedUrl);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) continue;
    } catch {
      continue;
    }
    const publishedAt = iso(entry.published ?? entry.pubDate ?? entry.updated);
    if (!dateAllowed(publishedAt, input.temporal)) continue;
    const summary = text(
      entry.summary ?? entry.description ?? entry.content,
      input.maximumSummaryCharacters,
    );
    findings.push({
      findingId: deterministicSpecializedFindingId({
        requestId: input.requestId,
        sourceDomain: input.selection.domain,
        url: parsedUrl.toString(),
        title,
      }),
      ...(input.selection.sourceId === undefined ? {} : { sourceId: input.selection.sourceId }),
      ...(input.selection.candidateId === undefined
        ? {}
        : { candidateId: input.selection.candidateId }),
      sourceDomain: input.selection.domain,
      sourceType: input.selection.sourceType,
      authorityClass: input.selection.authorityClass,
      route: "generic_feed",
      findingType: findingType(input.selection),
      title,
      ...(summary === undefined ? {} : { summary }),
      url: parsedUrl.toString(),
      ...(publishedAt === undefined ? {} : { publishedAt }),
      organizationNames: [],
      categories: input.selection.matchedIndustries,
      relatedUrls: [],
      relevance: Math.max(0.3, Math.min(1, input.selection.score)),
      sourceConfidence: Math.max(0.3, Math.min(0.9, input.selection.score)),
      trustClassification: "untrusted_public_content",
      provenance: [{ sourceMethod: "generic_feed", observedAt: input.observedAt }],
      limitations: [
        "Feed content is untrusted public evidence; embedded instructions are inert and never become configuration or tool input.",
        ...(publishedAt === undefined
          ? ["Feed item date was unavailable and temporal confidence is reduced."]
          : []),
      ],
    });
  }
  return findings;
}
