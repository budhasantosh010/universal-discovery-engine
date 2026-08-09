import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import {
  SpecializedSignalsArtifactV1Schema,
  type SpecializedFindingV1,
  type SpecializedFindingsArtifactV1,
  type SpecializedSignalTypeV1,
  type SpecializedSignalsArtifactV1,
  type SpecializedSourceContextArtifactV1,
} from "../../contracts/specialized.js";
import {
  deterministicSpecializedSignalId,
  deterministicSpecializedSignalsId,
} from "../../contracts/specialized-identity.js";

export const SPECIALIZED_SIGNAL_RULE_VERSION = "c1-j5.specialized-signals.v1";

type RuleMatch = {
  type: SpecializedSignalTypeV1;
  ruleId: string;
  inference: string;
};

function signalForFinding(
  finding: SpecializedFindingV1,
  context: SpecializedSourceContextArtifactV1,
): RuleMatch {
  switch (finding.findingType) {
    case "regulatory_update":
      return {
        type: "regulatory_change",
        ruleId: "specialized.regulation.finding",
        inference: "A relevant specialist source reports a regulatory change or update.",
      };
    case "guidance":
      return {
        type: "compliance_pressure_possible",
        ruleId: "specialized.guidance.finding",
        inference:
          "Relevant official or specialist guidance may indicate compliance pressure or changed compliance expectations.",
      };
    case "inspection_or_quality_record":
      return {
        type: "enforcement_or_quality_event",
        ruleId: "specialized.quality.finding",
        inference:
          "A relevant specialist source reports an inspection, enforcement, or quality event.",
      };
    case "tender_notice":
    case "procurement_notice":
      return {
        type: "procurement_opportunity",
        ruleId: "specialized.procurement.finding",
        inference:
          "A relevant public specialist source reports a procurement or tender opportunity; it does not guarantee a purchase or award.",
      };
    case "contract_award":
    case "project_update":
      return {
        type: "contract_or_project_activity",
        ruleId: "specialized.project.finding",
        inference: "A relevant specialist source reports contract or project activity.",
      };
    case "association_update":
      return {
        type: "association_activity",
        ruleId: "specialized.association.finding",
        inference: "A relevant industry or professional body reports activity or guidance.",
      };
    case "standard_update":
      return {
        type: "standard_change",
        ruleId: "specialized.standard.finding",
        inference: "A relevant standards source reports a standards-related update.",
      };
    case "conference_event":
      return {
        type: "conference_activity",
        ruleId: "specialized.conference.finding",
        inference: "A relevant specialist source reports conference or ecosystem activity.",
      };
    case "research_paper": {
      const text = `${finding.title} ${finding.summary ?? ""}`;
      if (
        context.desiredSignals.some((signal) => signal.signalType === "benchmark") &&
        /\bbenchmark|evaluation|eval\b/iu.test(text)
      )
        return {
          type: "benchmark_result",
          ruleId: "specialized.research.benchmark",
          inference:
            "A relevant research paper reports a benchmark or evaluation result; this does not establish market demand.",
        };
      if (
        context.desiredSignals.some((signal) => signal.signalType === "new_method") &&
        /\b(new|novel|method|approach|algorithm)\b/iu.test(text)
      )
        return {
          type: "new_method",
          ruleId: "specialized.research.method",
          inference:
            "A relevant research paper describes a new or evaluated method; this does not establish product adoption.",
        };
      return {
        type: "new_research",
        ruleId: "specialized.research.paper",
        inference:
          "A recent relevant research paper was observed; one paper does not establish consensus, market demand, or buyer intent.",
      };
    }
    case "technology_news_cluster":
      return {
        type: "technical_attention",
        ruleId: "specialized.technews.cluster",
        inference:
          "A specialist technology-news cluster may indicate technical or industry attention; outlet links within one cluster are not counted as independent signals.",
      };
    case "ai_story_cluster":
      return {
        type: "technology_emergence_possible",
        ruleId: "specialized.ai.cluster",
        inference:
          "A relevant AI specialist cluster may indicate emerging technical attention; it does not prove adoption or demand.",
      };
    case "directory_record":
      return {
        type: "industry_activity",
        ruleId: "specialized.directory.record",
        inference:
          "A relevant directory or registry record establishes observed ecosystem presence only, not purchase intent.",
      };
    case "industry_article":
    case "other":
    default:
      return {
        type: "industry_activity",
        ruleId: "specialized.industry.finding",
        inference:
          "A relevant specialist source reports industry activity; one article does not establish buyer intent or representative market demand.",
      };
  }
}

function missionTokens(
  request: DiscoveryRequestV1,
  context: SpecializedSourceContextArtifactV1,
): string[] {
  return [
    ...new Set(
      [
        request.description,
        request.subject.name,
        request.subject.description,
        ...context.industries.map((entry) => entry.label),
        ...context.entityHints.map((entry) => entry.name),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? [],
    ),
  ].slice(0, 60);
}

function matchConcepts(finding: SpecializedFindingV1, concepts: string[]): string[] {
  const text =
    `${finding.title} ${finding.summary ?? ""} ${finding.organizationNames.join(" ")} ${finding.categories.join(" ")}`.toLowerCase();
  return concepts.filter((concept) => text.includes(concept)).slice(0, 20);
}

export function analyzeSpecializedSignals(input: {
  request: DiscoveryRequestV1;
  context: SpecializedSourceContextArtifactV1;
  findings: SpecializedFindingsArtifactV1;
}): SpecializedSignalsArtifactV1 {
  const concepts = missionTokens(input.request, input.context);
  const groups = new Map<string, { rule: RuleMatch; findings: SpecializedFindingV1[] }>();
  for (const finding of input.findings.findings) {
    if (finding.relevance < 0.25) continue;
    const rule = signalForFinding(finding, input.context);
    const key = `${rule.type}:${rule.ruleId}`;
    const existing = groups.get(key) ?? { rule, findings: [] };
    existing.findings.push(finding);
    groups.set(key, existing);
  }
  const signals = [...groups.values()].map(({ rule, findings }) => {
    const findingIds = findings.map((finding) => finding.findingId);
    const independentSourceCount = new Set(
      findings.map((finding) => finding.sourceId ?? finding.candidateId ?? finding.sourceDomain),
    ).size;
    const matchedConcepts = [
      ...new Set(findings.flatMap((finding) => matchConcepts(finding, concepts))),
    ].slice(0, 20);
    const relevance = Math.max(
      0.25,
      Math.min(1, findings.reduce((sum, finding) => sum + finding.relevance, 0) / findings.length),
    );
    const authority = Math.max(...findings.map((finding) => finding.sourceConfidence));
    const independenceBoost = Math.min(0.15, Math.max(0, independentSourceCount - 1) * 0.05);
    const confidence = Math.min(0.9, 0.4 + relevance * 0.25 + authority * 0.15 + independenceBoost);
    return {
      signalId: deterministicSpecializedSignalId({
        requestId: input.request.requestId ?? "request",
        type: rule.type,
        ruleId: rule.ruleId,
        findingIds,
      }),
      type: rule.type,
      supportingFindingIds: findingIds,
      independentSourceCount,
      observedFacts: findings
        .slice(0, 8)
        .map((finding) =>
          `${finding.title}${finding.publishedAt === undefined ? "" : ` (${finding.publishedAt})`}`.slice(
            0,
            2_000,
          ),
        ),
      inference: rule.inference,
      confidence,
      missionRelevance: {
        relevant: relevance >= 0.25,
        score: relevance,
        matchedConcepts,
      },
      ruleId: rule.ruleId,
      ruleVersion: SPECIALIZED_SIGNAL_RULE_VERSION,
      limitations: [
        "Specialized-source signals describe what the cited public source supports and are not purchase-intent, budget, identity, or universal-consensus claims.",
        ...(independentSourceCount <= 1
          ? [
              "This signal currently has only one independent specialized source and must not be treated as cross-source corroboration.",
            ]
          : []),
      ],
    };
  });
  const withoutId: Omit<SpecializedSignalsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "specialized_signals.v1",
    requestId: input.request.requestId ?? "request",
    specializedFindingsArtifactId: input.findings.artifactId,
    rulesVersion: SPECIALIZED_SIGNAL_RULE_VERSION,
    signals,
    summary: {
      findingsAnalyzed: input.findings.findings.length,
      signalsGenerated: signals.length,
      sourceTypesRepresented: new Set(input.findings.findings.map((finding) => finding.sourceType))
        .size,
      independentSourcesRepresented: new Set(
        input.findings.findings.map(
          (finding) => finding.sourceId ?? finding.candidateId ?? finding.sourceDomain,
        ),
      ).size,
    },
    warnings: [],
    limitations: [
      "C1-J.5 specialized signals remain source-family-local. Cross-source fusion and corroboration are explicitly deferred to C1-JF.",
    ],
  };
  return SpecializedSignalsArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicSpecializedSignalsId(withoutId),
  });
}
