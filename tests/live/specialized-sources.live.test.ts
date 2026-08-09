import { describe, expect, it } from "vitest";
import { DiscoveryRequestV1Schema } from "../../src/contracts/index.js";
import { parseExtractionConfiguration } from "../../src/extraction/config/index.js";
import {
  createSpecializedPublicFetcher,
  parseSourceAdapterConfiguration,
  runSelectedSpecializedSourceAdapters,
} from "../../src/source-adapters/index.js";

const runLive = process.env.RUN_LIVE_SPECIALIZED === "1";
const liveIt = runLive ? it : it.skip;

function techRequest() {
  return DiscoveryRequestV1Schema.parse({
    schemaVersion: "1.0",
    artifactKind: "discovery_request.v1",
    requestId: "req_live_specialized_tech",
    goal: "evidence_collection",
    description:
      "Find current artificial intelligence and large language model research, new methods, benchmarks, and technical developments.",
    answerRequirement: {
      outputType: "evidence_collection",
      completenessTarget: "balanced",
      evidenceRequirement: "multiple_sources",
      maximumResults: 10,
    },
    retrievalObjective: {
      recallPriority: 0.7,
      precisionPriority: 0.8,
      freshnessPriority: 0.8,
      authorityPriority: 0.9,
      diversityPriority: 0.7,
    },
    subject: {
      type: "technology",
      name: "large language models",
      description: "AI model research, methods, evaluation, and benchmarks",
    },
    targetEntityTypes: ["technology"],
    languages: ["en"],
    domainPackIds: ["technology-function"],
    discoveryMode: "free_only",
    providerPreference: "free_first",
  });
}

function nonTechRequest() {
  return DiscoveryRequestV1Schema.parse({
    schemaVersion: "1.0",
    artifactKind: "discovery_request.v1",
    requestId: "req_live_specialized_hr",
    goal: "evidence_collection",
    description:
      "Find UK human resources employment-law regulation changes, employer compliance guidance, and official workplace requirements.",
    answerRequirement: {
      outputType: "evidence_collection",
      completenessTarget: "balanced",
      evidenceRequirement: "official_source",
      maximumResults: 10,
    },
    retrievalObjective: {
      recallPriority: 0.7,
      precisionPriority: 0.9,
      freshnessPriority: 0.7,
      authorityPriority: 1,
      diversityPriority: 0.6,
    },
    subject: {
      type: "industry",
      name: "human resources employment compliance",
      description: "Employer HR policy, employment law, and workplace compliance",
    },
    targetEntityTypes: ["government", "regulator", "professional_body"],
    geography: { country: "United Kingdom" },
    languages: ["en"],
    domainPackIds: ["generic-business"],
    discoveryMode: "free_only",
    providerPreference: "free_first",
  });
}

describe("C1-J.5 live specialized-source proofs", () => {
  liveIt(
    "uses Tech/AI Pack #1 and the real public arXiv Atom API with zero paid usage",
    async () => {
      const configuration = parseSourceAdapterConfiguration(
        {
          DISCOVERY_SPECIALIZED_MODE: "known_only",
          DISCOVERY_SPECIALIZED_DYNAMIC_DISCOVERY: "false",
          DISCOVERY_SPECIALIZED_ARXIV_ENABLED: "true",
          DISCOVERY_SPECIALIZED_ARXIV_MAX_RESULTS: "3",
          DISCOVERY_SPECIALIZED_ARXIV_MAX_TOTAL_RESULTS: "3",
          DISCOVERY_SPECIALIZED_TECHMEME_ENABLED: "false",
          DISCOVERY_SPECIALIZED_DIGG_ENABLED: "false",
        },
        "selected_sources",
        ["specialized"],
      );
      const result = await runSelectedSpecializedSourceAdapters({
        request: techRequest(),
        sourceConfiguration: configuration,
        providerPolicy: "free_only",
      });

      expect(result.plan.selectedPacks.map((entry) => entry.packId)).toContain("tech_ai");
      expect(result.findings.findings.some((finding) => finding.sourceId === "arxiv")).toBe(true);
      expect(result.providerStates.arxiv).toBe("healthy");
      expect(result.telemetry.arxivRequests).toBeGreaterThan(0);
      expect(result.telemetry.paidRequests).toBe(0);
      expect(result.telemetry.paidCredits).toBe(0);
    },
    120_000,
  );

  liveIt(
    "dynamically discovers and safely probes a non-tech official HR source without forcing Tech/AI",
    async () => {
      const configuration = parseSourceAdapterConfiguration(
        {
          DISCOVERY_SPECIALIZED_MODE: "dynamic_only",
          DISCOVERY_SPECIALIZED_DYNAMIC_DISCOVERY: "true",
          DISCOVERY_SPECIALIZED_MAX_DISCOVERY_QUERIES: "2",
          DISCOVERY_SPECIALIZED_MAX_CANDIDATES: "2",
          DISCOVERY_SPECIALIZED_MAX_SELECTED_SOURCES: "2",
          DISCOVERY_SPECIALIZED_MAX_SITE_QUERIES_PER_SOURCE: "1",
          DISCOVERY_SPECIALIZED_MAX_PAGES_PER_SOURCE: "1",
          DISCOVERY_SPECIALIZED_MAX_TOTAL_PAGES: "2",
          DISCOVERY_SPECIALIZED_SOURCE_SCORE_THRESHOLD: "0.35",
          DISCOVERY_SPECIALIZED_ARXIV_ENABLED: "false",
          DISCOVERY_SPECIALIZED_TECHMEME_ENABLED: "false",
          DISCOVERY_SPECIALIZED_DIGG_ENABLED: "false",
        },
        "selected_sources",
        ["specialized"],
      );
      const fetcher = createSpecializedPublicFetcher(
        parseExtractionConfiguration(
          {
            DISCOVERY_EXTRACTION_TIMEOUT_MS: "15000",
            DISCOVERY_EXTRACTION_MAX_ATTEMPTS: "1",
            DISCOVERY_EXTRACTION_MAX_URLS_PER_QUERY: "2",
            DISCOVERY_EXTRACTION_MAX_URLS_PER_DOMAIN: "2",
            DISCOVERY_EXTRACTION_MAX_HTML_BYTES: "1500000",
            DISCOVERY_EXTRACTION_RESPECT_ROBOTS: "true",
          },
          "selected_public_pages",
          2,
        ),
      );
      const officialUrl = "https://www.gov.uk/employment-contracts-and-conditions";
      const result = await runSelectedSpecializedSourceAdapters({
        request: nonTechRequest(),
        sourceConfiguration: configuration,
        providerPolicy: "free_only",
        dependencies: {
          fetcher,
          search: (_query, maximumResults) =>
            Promise.resolve(
              [
                {
                  url: officialUrl,
                  title: "Employment contracts and conditions - GOV.UK",
                  snippet:
                    "Official UK government human resources employment-law requirements and employer compliance guidance for contracts and workplace conditions.",
                  authorOrCompany: "GOV.UK",
                },
              ].slice(0, maximumResults),
            ),
        },
      });

      expect(result.plan.selectedPacks.map((entry) => entry.packId)).not.toContain("tech_ai");
      expect(result.plan.dynamicDiscoveryTriggered).toBe(true);
      expect(result.candidates.candidates.some((candidate) => candidate.domain === "gov.uk")).toBe(
        true,
      );
      expect(result.plan.selectedDynamicSources.some((source) => source.domain === "gov.uk")).toBe(
        true,
      );
      expect(result.findings.findings.some((finding) => finding.sourceDomain === "gov.uk")).toBe(
        true,
      );
      expect(result.telemetry.pageExtractionAttempts).toBeLessThanOrEqual(2);
      expect(result.telemetry.paidRequests).toBe(0);
      expect(result.telemetry.paidCredits).toBe(0);
    },
    120_000,
  );
});
