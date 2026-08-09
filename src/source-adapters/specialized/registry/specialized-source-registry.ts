import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import techAiPack from "../packs/tech-ai.v1.json" with { type: "json" };
import { canonicalDigest } from "../../../extraction/contracts/artifact-identity.js";
import { registrableDomain } from "../../hiring/discovery/official-domain-validator.js";
import {
  SpecializedSourcePackV1Schema,
  SpecializedSourceRegistryV1Schema,
  SpecializedSourceDescriptorV1Schema,
  type SpecializedSourceDescriptorV1,
  type SpecializedSourcePackV1,
  type SpecializedSourceRegistryV1,
} from "../../contracts/specialized.js";

export const SPECIALIZED_REGISTRY_VERSION = "c1-j5.0";
export const SPECIALIZED_DEDICATED_ADAPTER_ALLOWLIST = new Set([
  "arxiv_public_api",
  "techmeme_public_archive",
  "digg_ai_clusters",
]);

const TECH_AI_PACK: SpecializedSourcePackV1 = SpecializedSourcePackV1Schema.parse(techAiPack);

const BUILT_IN_SOURCES: SpecializedSourceDescriptorV1[] = [
  {
    sourceId: "arxiv",
    displayName: "arXiv",
    domains: ["arxiv.org", "export.arxiv.org"],
    sourceType: "research_database",
    industries: [
      { industryId: "artificial_intelligence", relevance: 1 },
      { industryId: "technology", relevance: 0.9 },
      { industryId: "software", relevance: 0.75 },
    ],
    subIndustries: ["machine_learning", "software_infrastructure"],
    geographies: ["global"],
    signalTypes: ["research", "new_method", "benchmark", "technical_development"],
    authorityClass: "specialist_secondary",
    accessCategory: "keyless_free",
    routes: [{ route: "dedicated_adapter", adapterId: "arxiv_public_api" }],
    expectedFreshness: "daily",
    dedicatedAdapterId: "arxiv_public_api",
    limitations: [
      "arXiv is a research repository; a paper does not by itself establish market demand, product adoption, or buyer intent.",
    ],
  },
  {
    sourceId: "techmeme",
    displayName: "Techmeme",
    domains: ["techmeme.com"],
    sourceType: "specialist_news_aggregator",
    industries: [
      { industryId: "technology", relevance: 1 },
      { industryId: "artificial_intelligence", relevance: 0.95 },
      { industryId: "software", relevance: 0.9 },
    ],
    subIndustries: ["machine_learning", "developer_tools", "software_infrastructure"],
    geographies: ["global"],
    signalTypes: [
      "industry_news",
      "company_event",
      "technical_development",
      "technology_attention",
    ],
    authorityClass: "specialist_secondary",
    accessCategory: "keyless_free",
    routes: [
      { route: "dedicated_adapter", adapterId: "techmeme_public_archive" },
      { route: "generic_site_search" },
      { route: "generic_page_extraction" },
    ],
    expectedFreshness: "realtime",
    dedicatedAdapterId: "techmeme_public_archive",
    limitations: [
      "Techmeme clusters technology-news coverage; multiple links in one cluster are not automatically independent Cluvvi signals.",
    ],
  },
  {
    sourceId: "digg_ai",
    displayName: "Digg AI",
    domains: ["digg.com"],
    sourceType: "specialist_news_aggregator",
    industries: [
      { industryId: "artificial_intelligence", relevance: 1 },
      { industryId: "technology", relevance: 0.85 },
    ],
    subIndustries: ["machine_learning"],
    geographies: ["global"],
    signalTypes: ["industry_news", "technology_attention", "technical_development"],
    authorityClass: "specialist_secondary",
    accessCategory: "keyless_free",
    routes: [{ route: "dedicated_adapter", adapterId: "digg_ai_clusters" }],
    expectedFreshness: "daily",
    dedicatedAdapterId: "digg_ai_clusters",
    limitations: [
      "Digg AI is optional and requires a separately installed compatible local digg-pp-cli; missing binary degrades the pack without runtime installation.",
    ],
  },
].map((source) => SpecializedSourceDescriptorV1Schema.parse(source));

const OverlaySchema = z.strictObject({
  registryVersion: z.string().trim().min(1).max(100),
  packs: z.array(SpecializedSourcePackV1Schema).max(100),
  sources: z.array(SpecializedSourceDescriptorV1Schema).max(1_000),
});

export class SpecializedRegistryError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SpecializedRegistryError";
  }
}

function validateSourceRoutes(sources: SpecializedSourceDescriptorV1[]): void {
  for (const source of sources) {
    const sourceDomains = new Set(source.domains.map((domain) => registrableDomain(domain)));
    for (const route of source.routes) {
      if (
        route.route === "dedicated_adapter" &&
        !SPECIALIZED_DEDICATED_ADAPTER_ALLOWLIST.has(route.adapterId)
      ) {
        throw new SpecializedRegistryError(
          "SPECIALIZED_UNKNOWN_ADAPTER",
          `Specialized source ${source.sourceId} references unapproved dedicated adapter ${route.adapterId}.`,
        );
      }
      if (route.route === "generic_feed" && !sourceDomains.has(registrableDomain(route.feedUrl))) {
        throw new SpecializedRegistryError(
          "SPECIALIZED_FEED_DOMAIN_MISMATCH",
          `Specialized source ${source.sourceId} has a trusted feed URL outside its declared domains.`,
        );
      }
    }
  }
}

function registryWithDigest(input: {
  registryVersion: string;
  packs: SpecializedSourcePackV1[];
  sources: SpecializedSourceDescriptorV1[];
}): SpecializedSourceRegistryV1 {
  validateSourceRoutes(input.sources);
  const withoutDigest = {
    schemaVersion: "1.0" as const,
    artifactKind: "specialized_source_registry.v1" as const,
    registryVersion: input.registryVersion,
    packs: input.packs,
    sources: input.sources,
  };
  return SpecializedSourceRegistryV1Schema.parse({
    ...withoutDigest,
    registryDigest: canonicalDigest(withoutDigest),
  });
}

export function builtInSpecializedRegistry(): SpecializedSourceRegistryV1 {
  return registryWithDigest({
    registryVersion: SPECIALIZED_REGISTRY_VERSION,
    packs: [TECH_AI_PACK],
    sources: BUILT_IN_SOURCES,
  });
}

export async function loadSpecializedRegistry(
  overlayPath?: string,
): Promise<SpecializedSourceRegistryV1> {
  const builtIn = builtInSpecializedRegistry();
  if (overlayPath === undefined) return builtIn;
  const resolvedPath = resolve(overlayPath);
  let parsed: z.infer<typeof OverlaySchema>;
  try {
    parsed = OverlaySchema.parse(JSON.parse(await readFile(resolvedPath, "utf8")) as unknown);
  } catch {
    throw new SpecializedRegistryError(
      "SPECIALIZED_REGISTRY_INVALID",
      "The operator-approved specialized source registry overlay could not be read or validated.",
    );
  }
  const sourceById = new Map(builtIn.sources.map((source) => [source.sourceId, source]));
  for (const source of parsed.sources) sourceById.set(source.sourceId, source);
  const packById = new Map(builtIn.packs.map((pack) => [pack.packId, pack]));
  for (const pack of parsed.packs) packById.set(pack.packId, pack);
  return registryWithDigest({
    registryVersion: `${builtIn.registryVersion}+overlay:${parsed.registryVersion}`,
    packs: [...packById.values()].sort((left, right) => left.packId.localeCompare(right.packId)),
    sources: [...sourceById.values()].sort((left, right) =>
      left.sourceId.localeCompare(right.sourceId),
    ),
  });
}

export function assertSpecializedRegistryDigest(registry: SpecializedSourceRegistryV1): void {
  const expected = canonicalDigest({
    schemaVersion: registry.schemaVersion,
    artifactKind: registry.artifactKind,
    registryVersion: registry.registryVersion,
    packs: registry.packs,
    sources: registry.sources,
  });
  if (registry.registryDigest !== expected) {
    throw new SpecializedRegistryError(
      "SPECIALIZED_REGISTRY_DIGEST_INVALID",
      "Specialized source registry digest did not match its validated data.",
    );
  }
  validateSourceRoutes(registry.sources);
}
