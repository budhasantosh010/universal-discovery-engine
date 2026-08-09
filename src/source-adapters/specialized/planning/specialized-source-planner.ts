import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import {
  SpecializedCoverageV1Schema,
  SpecializedSourcePlanArtifactV1Schema,
  type SpecializedCoverageV1,
  type SpecializedDesiredSignalV1,
  type SpecializedSourceCandidateV1,
  type SpecializedSourceContextArtifactV1,
  type SpecializedSourceDiscoveryQueryV1,
  type SpecializedSourcePackV1,
  type SpecializedSourceRegistryV1,
  type SpecializedSourceSelectionV1,
  type SpecializedSourceDescriptorV1,
} from "../../contracts/specialized.js";
import {
  deterministicSpecializedDiscoveryQueryId,
  deterministicSpecializedPlanId,
  deterministicSpecializedSelectionId,
} from "../../contracts/specialized-identity.js";

export const SPECIALIZED_SOURCE_SCORING_VERSION = "c1-j5.source-score.v1";
export const SPECIALIZED_COVERAGE_VERSION = "c1-j5.coverage.v1";
export const SPECIALIZED_DYNAMIC_DISCOVERY_VERSION = "c1-j5.dynamic-source-discovery.v1";

const AUTHORITY_SCORE: Record<SpecializedSourceDescriptorV1["authorityClass"], number> = {
  official_primary: 1,
  regulatory_primary: 1,
  industry_body: 0.85,
  specialist_secondary: 0.72,
  directory: 0.5,
  community: 0.35,
  unknown: 0.25,
};

const FRESHNESS_SCORE: Record<SpecializedSourceDescriptorV1["expectedFreshness"], number> = {
  realtime: 1,
  daily: 0.95,
  weekly: 0.8,
  monthly: 0.65,
  slow_changing: 0.55,
  unknown: 0.4,
};

function contextIndustries(context: SpecializedSourceContextArtifactV1): Set<string> {
  return new Set(context.industries.map((entry) => entry.industryId));
}

function contextSignals(
  context: SpecializedSourceContextArtifactV1,
): Set<SpecializedDesiredSignalV1> {
  return new Set(context.desiredSignals.map((entry) => entry.signalType));
}

function geographyScore(
  sourceGeographies: string[],
  context: SpecializedSourceContextArtifactV1,
): number {
  if (sourceGeographies.includes("global")) return 0.85;
  const wanted = new Set(
    context.geographies.flatMap((geo) =>
      [geo.code?.toLowerCase(), geo.label.toLowerCase()].filter(
        (value): value is string => value !== undefined,
      ),
    ),
  );
  return sourceGeographies.some((geo) => wanted.has(geo.toLowerCase())) ? 1 : 0.15;
}

export function registeredSourceScore(
  source: SpecializedSourceDescriptorV1,
  context: SpecializedSourceContextArtifactV1,
): number {
  const industries = contextIndustries(context);
  const signals = contextSignals(context);
  const industry = Math.max(
    0,
    ...source.industries
      .filter((entry) => industries.has(entry.industryId))
      .map((entry) => entry.relevance),
  );
  const signal =
    source.signalTypes.filter((entry) => signals.has(entry)).length / Math.max(1, signals.size);
  const geography = geographyScore(source.geographies, context);
  const authority = AUTHORITY_SCORE[source.authorityClass];
  const freshness = FRESHNESS_SCORE[source.expectedFreshness];
  const structure = source.routes.some(
    (route) => route.route === "dedicated_adapter" || route.route === "generic_feed",
  )
    ? 0.95
    : 0.7;
  const accessibility =
    source.accessCategory === "keyless_free"
      ? 1
      : source.accessCategory === "authenticated_free"
        ? 0.7
        : source.accessCategory === "manual"
          ? 0.25
          : 0;
  const diversity = 0.7;
  const raw =
    industry * 0.28 +
    signal * 0.22 +
    geography * 0.15 +
    authority * 0.12 +
    freshness * 0.08 +
    structure * 0.07 +
    accessibility * 0.05 +
    diversity * 0.03;
  const unrelatedPenalty = industry === 0 ? 0.28 : 0;
  const accessPenalty =
    source.accessCategory === "paid" ? 0.25 : source.accessCategory === "manual" ? 0.12 : 0;
  return Math.max(0, Math.min(1, raw - unrelatedPenalty - accessPenalty));
}

function routePriority(
  source: SpecializedSourceDescriptorV1,
): SpecializedSourceDescriptorV1["routes"][number] {
  const fallback = source.routes[0];
  if (fallback === undefined)
    throw new Error(`Specialized source ${source.sourceId} has no execution route.`);
  return (
    source.routes.find((route) => route.route === "dedicated_adapter") ??
    source.routes.find((route) => route.route === "generic_feed") ??
    source.routes.find((route) => route.route === "generic_site_search") ??
    source.routes.find((route) => route.route === "generic_page_extraction") ??
    fallback
  );
}

export function selectKnownSpecializedSources(input: {
  requestId: string;
  context: SpecializedSourceContextArtifactV1;
  registry: SpecializedSourceRegistryV1;
  configuration: SourceAdapterConfiguration;
  providerPolicy: "free_only" | "balanced" | "paid_deep";
}): {
  packs: Array<{ pack: SpecializedSourcePackV1; score: number; reasons: string[] }>;
  sources: SpecializedSourceSelectionV1[];
} {
  const industries = contextIndustries(input.context);
  const desiredSignals = contextSignals(input.context);
  const packScores = input.registry.packs.map((pack) => {
    const industryMatches = pack.industries.filter((industry) => industries.has(industry)).length;
    const signalMatches = pack.desiredSignals.filter((signal) => desiredSignals.has(signal)).length;
    const industryScore =
      industryMatches / Math.max(1, Math.min(pack.industries.length, industries.size));
    const signalScore =
      signalMatches / Math.max(1, Math.min(pack.desiredSignals.length, desiredSignals.size));
    const score = Math.max(0, Math.min(1, industryScore * 0.7 + signalScore * 0.3));
    return {
      pack,
      score,
      reasons:
        score >= 0.5
          ? [
              `Pack matches mission industry (${String(industryMatches)}) and desired specialized signals (${String(signalMatches)}).`,
            ]
          : ["Pack does not sufficiently match the mission industry and specialist-signal needs."],
    };
  });
  const packs =
    input.configuration.specialized.mode === "dynamic_only"
      ? []
      : packScores
          .filter((entry) => entry.score >= 0.5)
          .sort((a, b) => b.score - a.score || a.pack.packId.localeCompare(b.pack.packId))
          .slice(0, input.configuration.specialized.maximumPacks);
  const allowedSourceIds = new Set(packs.flatMap((entry) => entry.pack.sourceIds));
  const sourceCandidates = input.registry.sources
    .filter((source) => allowedSourceIds.has(source.sourceId))
    .filter((source) => !(input.providerPolicy === "free_only" && source.accessCategory === "paid"))
    .map((source) => ({ source, score: registeredSourceScore(source, input.context) }))
    .filter((entry) => entry.score >= input.configuration.specialized.sourceScoreThreshold)
    .sort((a, b) => b.score - a.score || a.source.sourceId.localeCompare(b.source.sourceId))
    .slice(0, input.configuration.specialized.maximumSelectedSources);
  const sources = sourceCandidates.map(({ source, score }) => {
    const domain = source.domains[0];
    if (domain === undefined) {
      throw new Error(`Specialized source ${source.sourceId} has no validated domain.`);
    }
    return {
      selectionId: deterministicSpecializedSelectionId({
        requestId: input.requestId,
        sourceId: source.sourceId,
        domain,
      }),
      sourceId: source.sourceId,
      domain,
      registered: true,
      sourceType: source.sourceType,
      authorityClass: source.authorityClass,
      score,
      matchedIndustries: source.industries
        .filter((entry) => industries.has(entry.industryId))
        .map((entry) => entry.industryId),
      matchedGeographies: source.geographies.filter(
        (geo) =>
          geo === "global" ||
          input.context.geographies.some(
            (contextGeo) =>
              contextGeo.code?.toLowerCase() === geo.toLowerCase() ||
              contextGeo.label.toLowerCase() === geo.toLowerCase(),
          ),
      ),
      matchedSignals: source.signalTypes.filter((signal) => desiredSignals.has(signal)),
      selectedRoute: routePriority(source),
      selectionReasons: [
        `Selected registered source at ${score.toFixed(3)} using ${SPECIALIZED_SOURCE_SCORING_VERSION}.`,
      ],
      limitations: source.limitations,
    } satisfies SpecializedSourceSelectionV1;
  });
  return { packs, sources };
}

export function calculateSpecializedCoverage(
  context: SpecializedSourceContextArtifactV1,
  selections: SpecializedSourceSelectionV1[],
): SpecializedCoverageV1 {
  const desired = context.desiredSignals;
  const signalCoverage = desired.map((desiredSignal) => {
    const candidates = selections.filter((selection) =>
      selection.matchedSignals.includes(desiredSignal.signalType),
    );
    // Coverage is signal-specific; a strong source cannot hide an uncovered high-importance signal.
    const score =
      candidates.length === 0
        ? 0
        : Math.min(
            1,
            candidates.reduce((sum, selection) => sum + selection.score, 0) /
              Math.max(1, Math.min(2, candidates.length)),
          );
    return {
      signalType: desiredSignal.signalType,
      score,
      selectedSourceCount: candidates.length,
      sourceTypeDiversity: new Set(candidates.map((selection) => selection.sourceType)).size,
      gaps:
        candidates.length === 0
          ? [`No viable specialist source covers ${desiredSignal.signalType}.`]
          : [],
    };
  });
  const importanceTotal = desired.reduce((sum, entry) => sum + entry.importance, 0) || 1;
  const signalScore =
    signalCoverage.reduce(
      (sum, entry) =>
        sum +
        entry.score *
          (desired.find((desiredEntry) => desiredEntry.signalType === entry.signalType)
            ?.importance ?? 0),
      0,
    ) / importanceTotal;
  const industryCoverage =
    selections.length === 0
      ? 0
      : Math.min(
          1,
          selections.reduce((sum, selection) => sum + selection.score, 0) /
            Math.max(1, Math.min(3, selections.length)),
        );
  const geographyCoverage =
    selections.length === 0
      ? 0
      : Math.min(
          1,
          selections.filter((selection) => selection.score >= 0.55).length /
            Math.max(1, Math.min(2, selections.length)),
        );
  const overallScore = Math.max(
    0,
    Math.min(1, signalScore * 0.6 + industryCoverage * 0.25 + geographyCoverage * 0.15),
  );
  const level = overallScore >= 0.75 ? "high" : overallScore >= 0.45 ? "medium" : "low";
  return SpecializedCoverageV1Schema.parse({
    overallScore,
    level,
    signalCoverage,
    geographyCoverage,
    industryCoverage,
    limitations: [
      `Coverage is a bounded routing score (${SPECIALIZED_COVERAGE_VERSION}), not proof that every relevant specialist source has been discovered.`,
    ],
  });
}

const DISCOVERY_TEMPLATES: Partial<Record<SpecializedDesiredSignalV1, string[]>> = {
  regulation_change: [
    "<industry> regulator <geography>",
    "<industry> government authority <geography>",
  ],
  compliance_guidance: [
    "<industry> compliance authority <geography>",
    "<industry> professional body <geography>",
  ],
  enforcement_event: ["<industry> regulator enforcement <geography>"],
  inspection_or_quality: ["<industry> inspection database <geography>"],
  tender: ["<industry> tenders <geography>", "<industry> procurement portal <geography>"],
  procurement_notice: [
    "<industry> procurement <geography>",
    "<industry> contract notices <geography>",
  ],
  contract_award: ["<industry> contract awards <geography>"],
  project_award: ["<industry> project awards <geography>"],
  standard_change: ["<industry> standards body <geography>"],
  certification_or_licensing: [
    "<industry> licensing regulator <geography>",
    "<industry> certification body <geography>",
  ],
  association_update: [
    "<industry> association <geography>",
    "<industry> professional body <geography>",
  ],
  conference_activity: ["<industry> conference <geography>"],
  directory_or_registry: ["<industry> directory <geography>", "<industry> registry <geography>"],
  industry_news: [
    "<industry> trade publication <geography>",
    "<industry> industry news <geography>",
  ],
  market_activity: [
    "<industry> trade association <geography>",
    "<industry> trade publication <geography>",
  ],
  research: ["<industry> research database <geography>"],
  new_method: ["<industry> research institute <geography>"],
  benchmark: ["<industry> benchmark research <geography>"],
  technical_development: ["<industry> technical publication <geography>"],
  technology_attention: ["<industry> specialist technology publication <geography>"],
  company_event: ["<industry> trade publication <geography>"],
};

function primaryIndustry(context: SpecializedSourceContextArtifactV1): string {
  return context.industries[0]?.label ?? "industry";
}

function primaryGeography(context: SpecializedSourceContextArtifactV1): string {
  return context.geographies.find((entry) => entry.type !== "global")?.label ?? "global";
}

export function buildSpecializedDiscoveryQueries(input: {
  requestId: string;
  context: SpecializedSourceContextArtifactV1;
  coverage: SpecializedCoverageV1;
  configuration: SourceAdapterConfiguration;
}): SpecializedSourceDiscoveryQueryV1[] {
  if (
    !input.configuration.specialized.dynamicDiscovery ||
    input.configuration.specialized.mode === "known_only"
  )
    return [];
  const highImportanceGaps = input.context.desiredSignals.filter((signal) => {
    const coverage = input.coverage.signalCoverage.find(
      (entry) => entry.signalType === signal.signalType,
    );
    return signal.importance >= 0.8 && (coverage?.selectedSourceCount ?? 0) === 0;
  });
  if (
    input.coverage.overallScore >= input.configuration.specialized.coverageThreshold &&
    highImportanceGaps.length === 0 &&
    input.configuration.specialized.mode !== "dynamic_only"
  )
    return [];
  const industry = primaryIndustry(input.context);
  const geography = primaryGeography(input.context);
  const orderedSignals = [...input.context.desiredSignals].sort(
    (a, b) => b.importance - a.importance || a.signalType.localeCompare(b.signalType),
  );
  const candidates: SpecializedSourceDiscoveryQueryV1[] = [];
  const seen = new Set<string>();
  for (const signal of orderedSignals) {
    const templates = DISCOVERY_TEMPLATES[signal.signalType] ?? [
      "<industry> professional body <geography>",
    ];
    for (const template of templates) {
      const query = template
        .replaceAll("<industry>", industry)
        .replaceAll("<geography>", geography)
        .replace(/\s+/gu, " ")
        .trim();
      const key = query.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({
        queryId: deterministicSpecializedDiscoveryQueryId({
          requestId: input.requestId,
          signalType: signal.signalType,
          query,
        }),
        query,
        signalType: signal.signalType,
        importance: signal.importance,
        selected: true,
        selectionReasons: [
          `Generated by ${SPECIALIZED_DYNAMIC_DISCOVERY_VERSION} to discover a source ecosystem for ${signal.signalType}, not final evidence.`,
        ],
      });
      if (candidates.length >= input.configuration.specialized.maximumDiscoveryQueries)
        return candidates;
    }
  }
  return candidates;
}

export function selectionsFromDynamicCandidates(input: {
  requestId: string;
  candidates: SpecializedSourceCandidateV1[];
  configuration: SourceAdapterConfiguration;
}): SpecializedSourceSelectionV1[] {
  return input.candidates
    .filter(
      (candidate) =>
        candidate.selected &&
        candidate.scores.total >= input.configuration.specialized.sourceScoreThreshold,
    )
    .sort((a, b) => b.scores.total - a.scores.total || a.domain.localeCompare(b.domain))
    .slice(0, input.configuration.specialized.maximumSelectedSources)
    .map((candidate) => {
      const selectedRoute =
        candidate.availableRoutes.find((route) => route.route === "generic_feed") ??
        candidate.availableRoutes.find((route) => route.route === "generic_site_search") ??
        candidate.availableRoutes[0];
      if (selectedRoute === undefined) {
        throw new Error(
          `Dynamic specialized candidate ${candidate.candidateId} has no validated route.`,
        );
      }
      return {
        selectionId: deterministicSpecializedSelectionId({
          requestId: input.requestId,
          candidateId: candidate.candidateId,
          domain: candidate.domain,
        }),
        candidateId: candidate.candidateId,
        domain: candidate.domain,
        registered: false,
        sourceType: candidate.sourceType,
        authorityClass: candidate.authorityClass,
        score: candidate.scores.total,
        matchedIndustries: candidate.industries,
        matchedGeographies: candidate.geographies,
        matchedSignals: candidate.signals,
        selectedRoute,
        selectionReasons: [
          ...candidate.selectionReasons,
          `Dynamic candidate selected by ${SPECIALIZED_SOURCE_SCORING_VERSION}.`,
        ],
        limitations: [
          ...candidate.limitations,
          "Runtime-discovered sources are per-run candidates only and are never automatically promoted into the trusted registry.",
        ],
      } satisfies SpecializedSourceSelectionV1;
    });
}

export function finalizeSpecializedSourcePlan(input: {
  requestId: string;
  context: SpecializedSourceContextArtifactV1;
  registry: SpecializedSourceRegistryV1;
  packs: Array<{ pack: SpecializedSourcePackV1; score: number; reasons: string[] }>;
  knownSources: SpecializedSourceSelectionV1[];
  coverageBefore: SpecializedCoverageV1;
  discoveryQueries: SpecializedSourceDiscoveryQueryV1[];
  dynamicSources: SpecializedSourceSelectionV1[];
  configuration: SourceAdapterConfiguration;
}): ReturnType<typeof SpecializedSourcePlanArtifactV1Schema.parse> {
  const allSelections = [...input.knownSources, ...input.dynamicSources].slice(
    0,
    input.configuration.specialized.maximumSelectedSources,
  );
  const coverageAfter = calculateSpecializedCoverage(input.context, allSelections);
  const withoutId = {
    schemaVersion: "1.0" as const,
    artifactKind: "specialized_source_plan.v1" as const,
    requestId: input.requestId,
    sourceFamily: "specialized" as const,
    contextArtifactId: input.context.artifactId,
    registryVersion: input.registry.registryVersion,
    registryDigest: input.registry.registryDigest,
    selectedPacks: input.packs.map((entry) => ({
      packId: entry.pack.packId,
      score: entry.score,
      reasons: entry.reasons,
    })),
    desiredSignals: input.context.desiredSignals.map((entry) => entry.signalType),
    knownSources: input.knownSources,
    coverageBeforeDiscovery: input.coverageBefore,
    dynamicDiscoveryTriggered: input.discoveryQueries.length > 0,
    discoveryQueries: input.discoveryQueries,
    selectedDynamicSources: input.dynamicSources,
    coverageAfterDiscovery: coverageAfter,
    policy: {
      mode: input.configuration.specialized.mode,
      maximumPacks: input.configuration.specialized.maximumPacks,
      maximumDiscoveryQueries: input.configuration.specialized.maximumDiscoveryQueries,
      maximumCandidates: input.configuration.specialized.maximumCandidates,
      maximumSelectedSources: input.configuration.specialized.maximumSelectedSources,
    },
    warnings:
      coverageAfter.level === "low"
        ? [
            "SPECIALIZED_SOURCE_COVERAGE_LOW: Specialist-source coverage remains low; unrelated sources were not substituted to fill the gap.",
          ]
        : [],
  };
  return SpecializedSourcePlanArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicSpecializedPlanId(withoutId),
  });
}
