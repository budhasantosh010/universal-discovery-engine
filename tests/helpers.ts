import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { DiscoveryRequestV1 } from "../src/contracts/index.js";
import { createDefaultFixtureContext, type DiscoveryClock } from "../src/runner/index.js";

export const FIXED_TIME = "2026-08-01T00:00:00.000Z";
export const fixedClock: DiscoveryClock = { now: () => FIXED_TIME };

export async function loadExample(name: string): Promise<unknown> {
  return JSON.parse(await readFile(resolve("examples", `${name}.json`), "utf8")) as unknown;
}

export function createTestContext() {
  return createDefaultFixtureContext(fixedClock);
}

export function baseRequest(overrides: Partial<DiscoveryRequestV1> = {}): DiscoveryRequestV1 {
  return {
    schemaVersion: "1.0",
    artifactKind: "discovery_request.v1",
    goal: "customer_opportunities",
    description: "Find fixture businesses with current workflow pain.",
    answerRequirement: {
      outputType: "evidence_collection",
      completenessTarget: "balanced",
      evidenceRequirement: "multiple_sources",
      maximumResults: 25,
    },
    retrievalObjective: {
      recallPriority: 0.7,
      precisionPriority: 0.8,
      freshnessPriority: 0.8,
      authorityPriority: 0.7,
      diversityPriority: 0.7,
    },
    subject: {
      type: "service",
      name: "video editing",
      description: "Managed video editing",
    },
    targetEntityTypes: ["agency"],
    buyerHypotheses: ["podcast agency"],
    geography: { country: "US" },
    temporal: { intent: "current", maxAgeDays: 90 },
    languages: ["en"],
    exclusions: ["full internal team"],
    domainPackIds: ["content-production"],
    discoveryMode: "free_only",
    providerPreference: "fixture_only",
    ...overrides,
  };
}
