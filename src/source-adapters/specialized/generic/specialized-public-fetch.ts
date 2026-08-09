import { parse as parseHtml } from "node-html-parser";
import type { ExtractionConfiguration } from "../../../extraction/config/index.js";
import {
  PublicHttpFetcher,
  type PublicResourceFetchResult,
} from "../../../extraction/fetch/public-http-fetcher.js";
import { extractJsonLd } from "../../../extraction/html/json-ld-extractor.js";
import { NodeExtractionDnsResolver } from "../../../extraction/security/dns-resolver.js";
import { NodeSafePublicConnector } from "../../../extraction/security/safe-connector.js";
import { PublicUrlSafetyValidator } from "../../../extraction/security/url-safety-validator.js";
import type { SpecializedCandidateProbe } from "../discovery/specialized-candidate-evaluator.js";

export interface SpecializedPublicFetchDependencies {
  fetcher?: PublicHttpFetcher;
  now?: () => Date;
}

export function createSpecializedPublicFetcher(
  extractionConfiguration: ExtractionConfiguration,
  dependencies: SpecializedPublicFetchDependencies = {},
): PublicHttpFetcher {
  if (dependencies.fetcher !== undefined) return dependencies.fetcher;
  const resolver = new NodeExtractionDnsResolver();
  const validator = new PublicUrlSafetyValidator(resolver);
  const connector = new NodeSafePublicConnector();
  return new PublicHttpFetcher(
    extractionConfiguration,
    validator,
    connector,
    dependencies.now ?? (() => new Date()),
  );
}

function absoluteUrl(value: string | undefined, baseUrl: string): string | undefined {
  if (value === undefined || value.trim().length === 0) return undefined;
  try {
    const url = new URL(value, baseUrl);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function metaContent(root: ReturnType<typeof parseHtml>, selector: string): string | undefined {
  const content = root.querySelector(selector)?.getAttribute("content")?.trim();
  return content === undefined || content.length === 0 ? undefined : content;
}

export function probeHtmlResult(result: PublicResourceFetchResult): SpecializedCandidateProbe {
  const html = new TextDecoder().decode(result.body);
  const root = parseHtml(html, { lowerCaseTagName: true, comment: false });
  const jsonLd = extractJsonLd(root);
  const organization = jsonLd.entities.find((entity) => entity.types.includes("Organization"));
  const title =
    root.querySelector("title")?.text.trim() ||
    metaContent(root, "meta[property='og:title']") ||
    undefined;
  const description =
    metaContent(root, "meta[name='description']") ??
    metaContent(root, "meta[property='og:description']");
  const feedUrls = [
    ...root.querySelectorAll("link[rel='alternate'][type='application/rss+xml']"),
    ...root.querySelectorAll("link[rel='alternate'][type='application/atom+xml']"),
  ]
    .map((element) => absoluteUrl(element.getAttribute("href"), result.finalUrl))
    .filter((value): value is string => value !== undefined)
    .slice(0, 10);
  const bodyText = root.querySelector("body")?.text.replace(/\s+/gu, " ").trim().slice(0, 5_000);
  return {
    url: result.finalUrl,
    ...(title === undefined ? {} : { title: title.slice(0, 1_000) }),
    ...(organization?.name === undefined
      ? {}
      : { organizationName: organization.name.slice(0, 1_000) }),
    ...(description === undefined ? {} : { description: description.slice(0, 5_000) }),
    ...(bodyText === undefined || bodyText.length === 0 ? {} : { textExcerpt: bodyText }),
    ...(feedUrls.length === 0 ? {} : { feedUrls: [...new Set(feedUrls)] }),
    ...(organization?.datePublished === undefined
      ? {}
      : { publishedAt: organization.datePublished }),
    accessible: true,
    limitations: [
      ...result.warnings,
      ...jsonLd.limitations,
      "Candidate probe used the existing SSRF-safe public fetch path and inert HTML/JSON-LD parsing; page instructions were not executed.",
    ],
  };
}

export async function probeSpecializedCandidate(input: {
  fetcher: PublicHttpFetcher;
  url: string;
  maximumBytes: number;
  signal?: AbortSignal;
}): Promise<SpecializedCandidateProbe> {
  try {
    const result = await input.fetcher.fetchResource(
      input.url,
      {
        maximumBytes: input.maximumBytes,
        accept: "text/html,application/xhtml+xml;q=0.9",
      },
      input.signal,
    );
    input.fetcher.validateHtmlResult(result);
    return probeHtmlResult(result);
  } catch (error) {
    return {
      url: input.url,
      accessible: false,
      limitations: [
        `Candidate probe failed safely: ${error instanceof Error ? error.message.slice(0, 300) : "unknown failure"}`,
      ],
    };
  }
}
