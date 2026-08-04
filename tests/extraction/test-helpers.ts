import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  SearchResultsArtifactV2Schema,
  type SearchResultsArtifactV2,
} from "../../src/contracts/index.js";
import type {
  ExtractionDnsResolver,
  ResolvedPublicAddress,
  SafeConnectorRequest,
  SafeConnectorResponse,
  SafePublicConnector,
} from "../../src/extraction/index.js";

export async function fixtureSearchResults(): Promise<SearchResultsArtifactV2> {
  return SearchResultsArtifactV2Schema.parse(
    JSON.parse(
      await readFile(resolve("fixtures", "video-editing.search-results.v2.json"), "utf8"),
    ) as unknown,
  );
}

export function publicSearchResults(urls: string[]): SearchResultsArtifactV2 {
  const base = {
    schemaVersion: "2.0" as const,
    artifactKind: "search_results.v2" as const,
    requestId: "req_extraction_test",
    discoveryGoal: "customer_opportunities",
    discoveryMode: "free_only",
    domainPackIds: ["technology-function"],
    summary: {
      queriesPlanned: urls.length,
      queriesExecuted: urls.length,
      providersUsed: ["duckduckgo_html_search"],
      rawResults: urls.length,
      dedupedResults: urls.length,
      paidCreditsUsed: 0,
      startedAt: "2026-08-01T00:00:00.000Z",
      completedAt: "2026-08-01T00:00:01.000Z",
    },
    providerBreakdown: [
      {
        providerId: "duckduckgo_html_search",
        providerCategory: "free" as const,
        sourceZone: "general_web",
        searchMethod: "keyword_search",
        queriesExecuted: urls.length,
        resultsReturned: urls.length,
        errors: 0,
      },
    ],
    results: urls.map((url, index) => ({
      id: `result_public_${String(index + 1)}`,
      queryId: `query_${String(index % 3)}`,
      query: "video editing workflow automation agency backlog",
      providerId: "duckduckgo_html_search",
      providerCategory: "free" as const,
      discoveryGoal: "customer_opportunities",
      searchMethod: "keyword_search",
      sourceZone: "general_web",
      signalIntent: index % 2 === 0 ? "complaint" : "hiring",
      title: `Specific video editing workflow article ${String(index + 1)}`,
      snippet:
        "A public agency describes a specific video editing workflow backlog, hiring need, and manual turnaround problem.",
      url,
      domain: new URL(url).hostname,
      authorOrCompany: `Agency ${String(index + 1)}`,
      publishedAt: `2026-07-${String(20 - index).padStart(2, "0")}T10:00:00.000Z`,
      discoveredAt: "2026-08-01T00:00:00.000Z",
      language: "en",
      credibility: index === 0 ? ("official" as const) : ("high" as const),
      riskLevel: "low" as const,
    })),
    coverage: {
      searchedSourceZones: ["general_web"],
      skippedSourceZones: [],
      providersUsed: ["duckduckgo_html_search"],
      providersUnavailable: [],
      manualReviewRecommended: [],
      confidenceLimitations: ["Search snippets may be incomplete."],
      nextBestSearches: [],
    },
    warnings: [],
  };
  return SearchResultsArtifactV2Schema.parse(base);
}

export class StaticPublicDnsResolver implements ExtractionDnsResolver {
  readonly calls: string[] = [];

  constructor(
    private readonly addresses: ResolvedPublicAddress[] = [{ address: "93.184.216.34", family: 4 }],
  ) {}

  resolve(hostname: string): Promise<ResolvedPublicAddress[]> {
    this.calls.push(hostname);
    return Promise.resolve(structuredClone(this.addresses));
  }
}

export interface ConnectorResponseDefinition {
  statusCode?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  durationMs?: number;
  error?: Error;
}

export class ScriptedConnector implements SafePublicConnector {
  readonly requests: SafeConnectorRequest[] = [];
  readonly definitions: ConnectorResponseDefinition[];

  constructor(definitions: ConnectorResponseDefinition[]) {
    this.definitions = [...definitions];
  }

  request(input: SafeConnectorRequest): Promise<SafeConnectorResponse> {
    this.requests.push(input);
    const definition = this.definitions.shift() ?? {};
    if (definition.error !== undefined) return Promise.reject(definition.error);
    const body =
      typeof definition.body === "string"
        ? new TextEncoder().encode(definition.body)
        : (definition.body ?? new Uint8Array());
    return Promise.resolve({
      statusCode: definition.statusCode ?? 200,
      headers: definition.headers ?? { "content-type": "text/html; charset=utf-8" },
      body,
      durationMs: definition.durationMs ?? 1,
    });
  }
}

export const usefulHtml = `<!doctype html>
<html lang="en">
<head>
  <title>Agency workflow backlog</title>
  <meta name="description" content="A production agency explains its video editing backlog.">
  <meta property="og:site_name" content="Example Studio">
  <script type="application/ld+json">{
    "@type":"Article",
    "headline":"Agency workflow backlog",
    "datePublished":"2026-07-20T10:00:00Z",
    "author":{"name":"A. Editor"},
    "publisher":{"name":"Example Studio"}
  }</script>
</head>
<body>
<nav>Home Pricing Login</nav>
<article>
<h1>Agency workflow backlog</h1>
<p>Our production team handles dozens of podcast episodes every week, but video editing remains a manual bottleneck that delays publishing and forces the team to hire extra editors.</p>
<p>We need a more reliable workflow for review, clipping, revisions, and final delivery. The delays are now affecting client turnaround times and team capacity.</p>
<ul><li>Manual review</li><li>Slow revisions</li><li>Capacity pressure</li></ul>
</article>
<footer>Copyright and newsletter signup</footer>
</body></html>`;
