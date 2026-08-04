import type { HTMLElement } from "node-html-parser";
import type { JsonLdEntityV1 } from "../contracts/index.js";

const RECOGNIZED_TYPES = new Set([
  "Article",
  "NewsArticle",
  "BlogPosting",
  "Organization",
  "Corporation",
  "LocalBusiness",
  "Product",
  "SoftwareApplication",
  "JobPosting",
  "Event",
  "FAQPage",
  "WebPage",
]);

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function strings(value: unknown, maximum = 25): string[] | undefined {
  const values = (Array.isArray(value) ? value : [value])
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, maximum);
  return values.length > 0 ? [...new Set(values)] : undefined;
}

function nameFrom(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  const object = objectValue(value);
  return typeof object?.["name"] === "string" ? object["name"].trim() || undefined : undefined;
}

function namesFrom(value: unknown): string[] | undefined {
  const entries = Array.isArray(value) ? value : [value];
  const names = entries.map(nameFrom).filter((entry): entry is string => entry !== undefined);
  return names.length > 0 ? [...new Set(names)].slice(0, 25) : undefined;
}

function isoDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function publicUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function addressFrom(value: unknown): JsonLdEntityV1["address"] | undefined {
  const address = objectValue(value);
  if (address === undefined) return undefined;
  const field = (key: string) =>
    typeof address[key] === "string" ? address[key].trim() || undefined : undefined;
  const normalized = {
    ...(field("streetAddress") === undefined ? {} : { streetAddress: field("streetAddress") }),
    ...(field("addressLocality") === undefined ? {} : { locality: field("addressLocality") }),
    ...(field("addressRegion") === undefined ? {} : { region: field("addressRegion") }),
    ...(field("postalCode") === undefined ? {} : { postalCode: field("postalCode") }),
    ...(field("addressCountry") === undefined ? {} : { country: field("addressCountry") }),
  };
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function flatten(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(flatten);
  const object = objectValue(value);
  if (object === undefined) return [];
  const graph = object["@graph"];
  return graph === undefined ? [object] : [object, ...flatten(graph)];
}

function normalizeEntity(
  object: Record<string, unknown>,
  sourceBlockIndex: number,
): JsonLdEntityV1 | undefined {
  const types = strings(object["@type"]);
  const recognized = types?.filter((type) => RECOGNIZED_TYPES.has(type));
  if (recognized === undefined || recognized.length === 0) return undefined;
  const offers = objectValue(object["offers"]);
  const hiringOrganization = objectValue(object["hiringOrganization"]);
  const publisher = objectValue(object["publisher"]);
  const location = objectValue(object["jobLocation"]);
  const locationAddress = objectValue(location?.["address"]);
  const jobLocationText = [
    nameFrom(location),
    typeof locationAddress?.["addressLocality"] === "string"
      ? locationAddress["addressLocality"].trim()
      : undefined,
    typeof locationAddress?.["addressRegion"] === "string"
      ? locationAddress["addressRegion"].trim()
      : undefined,
  ].filter((entry): entry is string => Boolean(entry));
  return {
    types: recognized,
    ...(typeof object["@id"] === "string" ? { id: object["@id"].slice(0, 2_048) } : {}),
    ...(publicUrl(object["url"]) === undefined ? {} : { url: publicUrl(object["url"]) }),
    ...(nameFrom(object["name"]) === undefined ? {} : { name: nameFrom(object["name"]) }),
    ...(typeof object["headline"] === "string"
      ? { headline: object["headline"].trim().slice(0, 2_000) }
      : {}),
    ...(typeof object["description"] === "string"
      ? { description: object["description"].trim().slice(0, 5_000) }
      : {}),
    ...(namesFrom(object["author"]) === undefined
      ? {}
      : { authorNames: namesFrom(object["author"]) }),
    ...(nameFrom(publisher) === undefined ? {} : { publisherName: nameFrom(publisher) }),
    ...(isoDate(object["datePublished"]) === undefined
      ? {}
      : { datePublished: isoDate(object["datePublished"]) }),
    ...(isoDate(object["dateModified"]) === undefined
      ? {}
      : { dateModified: isoDate(object["dateModified"]) }),
    ...(strings(object["sameAs"]) === undefined
      ? {}
      : {
          sameAs: strings(object["sameAs"])
            ?.map(publicUrl)
            .filter((entry): entry is string => entry !== undefined),
        }),
    ...(recognized.some((type) =>
      ["Organization", "Corporation", "LocalBusiness"].includes(type),
    ) && nameFrom(object["name"]) !== undefined
      ? { organizationName: nameFrom(object["name"]) }
      : {}),
    ...(nameFrom(hiringOrganization) === undefined
      ? {}
      : { hiringOrganizationName: nameFrom(hiringOrganization) }),
    ...(strings(object["employmentType"], 20) === undefined
      ? {}
      : { employmentType: strings(object["employmentType"], 20) }),
    ...(jobLocationText.length === 0
      ? {}
      : { jobLocationText: [...new Set(jobLocationText)].slice(0, 20) }),
    ...(isoDate(object["validThrough"]) === undefined
      ? {}
      : { validThrough: isoDate(object["validThrough"]) }),
    ...(addressFrom(object["address"] ?? locationAddress) === undefined
      ? {}
      : { address: addressFrom(object["address"] ?? locationAddress) }),
    ...(offers !== undefined &&
    (typeof offers["price"] === "string" || typeof offers["price"] === "number")
      ? { price: String(offers["price"]) }
      : {}),
    ...(typeof offers?.["priceCurrency"] === "string"
      ? { priceCurrency: offers["priceCurrency"] }
      : {}),
    sourceBlockIndex,
    confidence: 0.8,
    limitations: [
      "JSON-LD was normalized into a bounded recognized-field contract; arbitrary fields were discarded.",
    ],
  };
}

export interface JsonLdExtractionResult {
  entities: JsonLdEntityV1[];
  limitations: string[];
}

export function extractJsonLdValues(
  values: Array<{ value: string; blockIndex: number }>,
): JsonLdExtractionResult {
  const entities: JsonLdEntityV1[] = [];
  const limitations: string[] = [];
  let totalBytes = 0;
  for (const block of values.slice(0, 50)) {
    const byteLength = Buffer.byteLength(block.value, "utf8");
    totalBytes += byteLength;
    if (byteLength > 262_144) {
      limitations.push(
        `JSON-LD block ${String(block.blockIndex)} exceeded 256 KB and was skipped.`,
      );
      continue;
    }
    if (totalBytes > 1_048_576) {
      limitations.push("Total JSON-LD exceeded 1 MB; remaining blocks were skipped.");
      break;
    }
    try {
      const parsed = JSON.parse(block.value) as unknown;
      for (const object of flatten(parsed)) {
        const entity = normalizeEntity(object, block.blockIndex);
        if (entity !== undefined) entities.push(entity);
        if (entities.length >= 100) {
          limitations.push("JSON-LD entity limit of 100 was reached.");
          return { entities, limitations };
        }
      }
    } catch {
      limitations.push(`JSON-LD block ${String(block.blockIndex)} was malformed and was skipped.`);
    }
  }
  return { entities, limitations };
}

export function extractJsonLd(root: HTMLElement): JsonLdExtractionResult {
  return extractJsonLdValues(
    root.querySelectorAll("script[type='application/ld+json']").map((script, blockIndex) => ({
      value: script.innerHTML.trim(),
      blockIndex,
    })),
  );
}
