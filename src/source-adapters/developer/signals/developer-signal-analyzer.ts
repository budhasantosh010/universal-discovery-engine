import type { CommentCollectionArtifactV1, ThreadArtifactV1 } from "../../contracts/universal.js";
import type {
  DeveloperCommentMetadataArtifactV1,
  DeveloperRepositoryCollectionArtifactV1,
  DeveloperSignalTypeV1,
  DeveloperSignalsArtifactV1,
  DeveloperSourcePlanArtifactV1,
  DeveloperThreadMetadataArtifactV1,
} from "../../contracts/developer.js";
import {
  deterministicDeveloperSignalId,
  deterministicDeveloperSignalsId,
} from "../../contracts/developer-identity.js";
import { DEVELOPER_SIGNAL_RULES_VERSION } from "../github/github-policy.js";
import { developerTokens } from "../github/github-relevance.js";

type Rule = {
  type: DeveloperSignalTypeV1;
  id: string;
  positive: RegExp;
  negative?: RegExp;
};

const rules: Rule[] = [
  {
    type: "bug_pain",
    id: "bug-problem-context",
    positive:
      /\b(?:bug|regression|crash|failure|broken|does not work|exception|incorrect behavior|fails?)\b/iu,
    negative: /\b(?:not broken|isn't broken|is not broken|no bug|works fine|not a bug)\b/iu,
  },
  {
    type: "feature_demand",
    id: "feature-request-language",
    positive:
      /\b(?:feature request|please support|add support for|would be useful|any plans to support|missing support|could you add|enhancement)\b/iu,
    negative: /\b(?:no feature needed|not needed|already supported)\b/iu,
  },
  {
    type: "integration_problem",
    id: "integration-problem-context",
    positive:
      /\b(?:integration|sdk|webhook|plugin|connector|adapter|interop|api incompatib)\w*\b[\s\S]{0,120}\b(?:fail|error|broken|incompatib|problem|issue|cannot|can't)\w*\b|\b(?:fail|error|broken|incompatib|problem|cannot|can't)\w*\b[\s\S]{0,120}\b(?:integration|sdk|webhook|plugin|connector|adapter|interop)\b/iu,
  },
  {
    type: "implementation_difficulty",
    id: "implementation-difficulty",
    positive:
      /\b(?:hard to configure|difficult setup|documentation (?:is )?unclear|can't get (?:it )?working|cannot get (?:it )?working|migration difficult|deployment issue|complex configuration|hard to setup|hard to set up)\b/iu,
  },
  {
    type: "migration_signal",
    id: "migration-language",
    positive:
      /\b(?:migrating from|migrating to|replace .{1,80} with|moving away from|deprecated in favor of|switching to|remove dependency on)\b/iu,
    negative:
      /\b(?:not migrating|are not migrating|not switching|no migration|not moving away)\b/iu,
  },
  {
    type: "alternative_search",
    id: "alternative-language",
    positive:
      /\b(?:alternative to|replacement for|instead of|better option|similar library|what else can)\b/iu,
    negative:
      /\b(?:no alternative needed|don't need an alternative|do not need an alternative)\b/iu,
  },
  {
    type: "performance_problem",
    id: "performance-problem",
    positive:
      /\b(?:slow|latency|memory leak|high memory|cpu usage|performance regression|timeout|throughput)\b/iu,
    negative:
      /\b(?:performance is fine|performance is not an issue|no performance issue|not slow)\b/iu,
  },
  {
    type: "security_problem",
    id: "security-problem",
    positive:
      /\b(?:security (?:issue|problem|vulnerability)|vulnerability|unsafe|permission escalation|auth(?:entication)? issue|exposure)\b/iu,
    negative: /\b(?:not vulnerable|no security issue|security is fine)\b/iu,
  },
  {
    type: "dependency_problem",
    id: "dependency-problem",
    positive:
      /\b(?:dependency conflict|version conflict|peer dependency|incompatible version|upgrade breaks|package resolution)\b/iu,
    negative: /\b(?:no dependency conflict|dependencies are fine)\b/iu,
  },
  {
    type: "breaking_change",
    id: "breaking-change",
    positive:
      /\b(?:breaking change|removed api|deprecated|upgrade broke|migration required|major version incompatib)\w*\b/iu,
    negative: /\b(?:not a breaking change|no breaking change)\b/iu,
  },
  {
    type: "technology_adoption_possible",
    id: "adoption-context",
    positive:
      /\b(?:add integration with|adopt(?:ing|ed)?|migrate to|implement(?:ed|ing)? using)\b/iu,
    negative: /\b(?:not adopting|decided not to adopt|not migrating to)\b/iu,
  },
];

const TEMPLATE_ONLY =
  /^\s*(?:describe the bug|steps to reproduce|expected behavior|actual behavior|additional context|feature request)\s*[:-]?\s*$/iu;
const CODE_HEAVY =
  /```|(?:^|\n)\s*(?:at\s+\S+\s+\([^\n]+:\d+:\d+\)|Traceback \(most recent call last\)|[A-Za-z_$][\w$]*\([^)]*\)\s*\{)/u;

interface Evidence {
  threadId: string;
  repositoryId: string;
  commentId?: string;
  author?: string;
  text: string;
  maintainerLike: boolean;
  fork: boolean;
}

function missionConcepts(plan: DeveloperSourcePlanArtifactV1): string[] {
  return [
    ...new Set(
      plan.queries
        .flatMap((query) => [
          query.primaryEntity ?? "",
          ...query.concepts,
          ...developerTokens(query.plainTextQuery),
        ])
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].slice(0, 100);
}

function relevance(text: string, concepts: string[]): { score: number; matched: string[] } {
  const words = new Set(developerTokens(text));
  const matched = concepts
    .filter((concept) => words.has(concept) || text.toLowerCase().includes(concept))
    .slice(0, 100);
  const score = concepts.length === 0 ? 0.5 : Math.min(1, 0.35 + matched.length * 0.15);
  return { score, matched };
}

function matchingRule(text: string, rule: Rule): boolean {
  const lines = text
    .split(/\n+/gu)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 0 && lines.every((line) => TEMPLATE_ONLY.test(line))) return false;
  if (rule.negative?.test(text)) return false;
  return rule.positive.test(text);
}

function confidence(input: { evidence: Evidence[]; relevanceScore: number }): number {
  const threads = new Set(input.evidence.map((item) => item.threadId)).size;
  const repos = new Set(input.evidence.map((item) => item.repositoryId)).size;
  const authors = new Set(input.evidence.map((item) => item.author).filter(Boolean)).size;
  const maintainer = input.evidence.some((item) => item.maintainerLike) ? 0.06 : 0;
  const codePenalty = input.evidence.every((item) => CODE_HEAVY.test(item.text)) ? 0.15 : 0;
  const forkPenalty = input.evidence.every((item) => item.fork) ? 0.12 : 0;
  return Math.max(
    0,
    Math.min(
      1,
      0.48 +
        Math.min(0.18, threads * 0.06) +
        Math.min(0.12, repos * 0.06) +
        Math.min(0.08, authors * 0.02) +
        maintainer +
        input.relevanceScore * 0.12 -
        codePenalty -
        forkPenalty,
    ),
  );
}

function countType(
  signals: DeveloperSignalsArtifactV1["signals"],
  type: DeveloperSignalTypeV1,
): number {
  return signals.filter((signal) => signal.type === type).length;
}

export function analyzeDeveloperSignals(input: {
  plan: DeveloperSourcePlanArtifactV1;
  repositories: DeveloperRepositoryCollectionArtifactV1;
  threads: ThreadArtifactV1[];
  threadMetadata: DeveloperThreadMetadataArtifactV1;
  commentCollections: CommentCollectionArtifactV1[];
  commentMetadata: DeveloperCommentMetadataArtifactV1;
  now?: Date;
}): DeveloperSignalsArtifactV1 {
  const repositoryById = new Map(
    input.repositories.repositories.map((repo) => [repo.repositoryId, repo]),
  );
  const metadataByThread = new Map(
    input.threadMetadata.threads.map((metadata) => [metadata.threadArtifactId, metadata]),
  );
  const evidence: Evidence[] = [];
  for (const thread of input.threads) {
    const metadata = metadataByThread.get(thread.artifactId);
    if (metadata === undefined) continue;
    const repo = repositoryById.get(metadata.repositoryId);
    const text = [thread.title ?? "", thread.body ?? "", metadata.labels.join(" ")]
      .filter(Boolean)
      .join("\n");
    if (text.trim().length > 0)
      evidence.push({
        threadId: thread.artifactId,
        repositoryId: metadata.repositoryId,
        ...(thread.author?.handle === undefined ? {} : { author: thread.author.handle }),
        text,
        maintainerLike: ["OWNER", "MEMBER", "COLLABORATOR"].includes(
          metadata.authorAssociation ?? "",
        ),
        fork: repo?.fork ?? false,
      });
  }
  const commentMetadataById = new Map(
    input.commentMetadata.comments.map((metadata) => [metadata.commentId, metadata]),
  );
  for (const collection of input.commentCollections) {
    const threadMeta = metadataByThread.get(collection.threadArtifactId);
    if (threadMeta === undefined) continue;
    const repo = repositoryById.get(threadMeta.repositoryId);
    for (const comment of collection.comments) {
      const meta = commentMetadataById.get(comment.commentId);
      evidence.push({
        threadId: collection.threadArtifactId,
        repositoryId: threadMeta.repositoryId,
        commentId: comment.commentId,
        ...(comment.author?.handle === undefined ? {} : { author: comment.author.handle }),
        text: comment.body,
        maintainerLike: ["OWNER", "MEMBER", "COLLABORATOR"].includes(meta?.authorAssociation ?? ""),
        fork: repo?.fork ?? false,
      });
    }
  }

  const concepts = missionConcepts(input.plan);
  const signals: DeveloperSignalsArtifactV1["signals"] = [];
  for (const rule of rules) {
    const support = evidence.filter((item) => matchingRule(item.text, rule));
    if (support.length === 0) continue;
    const threadIds = [...new Set(support.map((item) => item.threadId))];
    const repoIds = [...new Set(support.map((item) => item.repositoryId))];
    const commentIds = [
      ...new Set(
        support
          .map((item) => item.commentId)
          .filter((value): value is string => value !== undefined),
      ),
    ];
    const authors = new Set(support.map((item) => item.author).filter(Boolean));
    const combined = support.map((item) => item.text).join("\n");
    const mission = relevance(combined, concepts);
    const signalConfidence = confidence({ evidence: support, relevanceScore: mission.score });
    const signalId = deterministicDeveloperSignalId({
      requestId: input.plan.requestId,
      type: rule.type,
      ruleId: rule.id,
      repositoryIds: repoIds,
      supportingThreadArtifactIds: threadIds,
      supportingCommentIds: commentIds,
    });
    signals.push({
      signalId,
      type: rule.type,
      ...(mission.matched[0] === undefined ? {} : { primaryConcept: mission.matched[0] }),
      repositoryIds: repoIds,
      supportingThreadArtifactIds: threadIds,
      supportingCommentIds: commentIds,
      independentThreadCount: threadIds.length,
      independentRepositoryCount: repoIds.length,
      independentAuthorCount: authors.size,
      observedFacts: [
        `${String(threadIds.length)} independent public GitHub thread(s) matched the deterministic ${rule.type.replaceAll("_", " ")} rule.`,
        `${String(repoIds.length)} independent public repository/repositories contributed supporting evidence.`,
      ],
      inference: `Public GitHub evidence is consistent with a ${rule.type.replaceAll("_", " ")} indicator; it is not proof of representative market demand, buying intent, budget, or buyer identity.`,
      confidence: signalConfidence,
      missionRelevance: {
        relevant: mission.score >= 0.5,
        score: mission.score,
        matchedConcepts: mission.matched,
      },
      ruleId: rule.id,
      ruleVersion: DEVELOPER_SIGNAL_RULES_VERSION,
      limitations: [
        "GitHub issue, pull-request, and comment evidence is anecdotal public developer evidence.",
        ...(support.every((item) => item.fork)
          ? ["All supporting repository evidence came from forks; confidence was reduced."]
          : []),
        ...(support.some((item) => CODE_HEAVY.test(item.text))
          ? [
              "Some supporting text contained code/stack-trace context; confidence was conservatively bounded.",
            ]
          : []),
      ],
    });
  }

  const windowFrom =
    input.plan.temporalWindow.from === undefined
      ? undefined
      : Date.parse(input.plan.temporalWindow.from);
  const windowTo =
    input.plan.temporalWindow.to === undefined
      ? undefined
      : Date.parse(input.plan.temporalWindow.to);
  const nowMs = (input.now ?? new Date()).getTime();
  for (const repo of input.repositories.repositories) {
    const recentReleases = repo.releases.filter((release) => {
      const timestamp = Date.parse(release.publishedAt ?? release.createdAt ?? "");
      if (!Number.isFinite(timestamp)) return false;
      return (
        (windowFrom === undefined || timestamp >= windowFrom) &&
        (windowTo === undefined || timestamp <= windowTo)
      );
    });
    if (recentReleases.length > 0) {
      const relevanceInfo = relevance(
        [repo.fullName, repo.description ?? "", repo.topics.join(" ")].join(" "),
        concepts,
      );
      signals.push({
        signalId: deterministicDeveloperSignalId({
          requestId: input.plan.requestId,
          type: "release_activity",
          ruleId: "release-in-window",
          repositoryIds: [repo.repositoryId],
          supportingThreadArtifactIds: [],
          supportingCommentIds: [],
        }),
        type: "release_activity",
        repositoryIds: [repo.repositoryId],
        supportingThreadArtifactIds: [],
        supportingCommentIds: [],
        independentThreadCount: 0,
        independentRepositoryCount: 1,
        independentAuthorCount: 0,
        observedFacts: [
          `The public repository published ${String(recentReleases.length)} release(s) inside the requested temporal window.`,
        ],
        inference:
          "The repository shows recent release activity; this is a current activity observation, not a growth or purchase-intent claim.",
        confidence: 0.85,
        missionRelevance: {
          relevant: relevanceInfo.score >= 0.5,
          score: relevanceInfo.score,
          matchedConcepts: relevanceInfo.matched,
        },
        ruleId: "release-in-window",
        ruleVersion: DEVELOPER_SIGNAL_RULES_VERSION,
        limitations: [
          "Release activity alone does not establish adoption, growth, buyer intent, or market demand.",
        ],
      });
    }
    const pushed = Date.parse(repo.pushedAt ?? "");
    const inactive =
      repo.archived ||
      repo.disabled ||
      (Number.isFinite(pushed) && nowMs - pushed > 365 * 86_400_000);
    if (inactive) {
      const relevanceInfo = relevance(
        [repo.fullName, repo.description ?? "", repo.topics.join(" ")].join(" "),
        concepts,
      );
      signals.push({
        signalId: deterministicDeveloperSignalId({
          requestId: input.plan.requestId,
          type: "maintenance_inactivity_possible",
          ruleId: "maintenance-inactivity-indicator",
          repositoryIds: [repo.repositoryId],
          supportingThreadArtifactIds: [],
          supportingCommentIds: [],
        }),
        type: "maintenance_inactivity_possible",
        repositoryIds: [repo.repositoryId],
        supportingThreadArtifactIds: [],
        supportingCommentIds: [],
        independentThreadCount: 0,
        independentRepositoryCount: 1,
        independentAuthorCount: 0,
        observedFacts: [
          repo.archived
            ? "The public repository is marked archived."
            : repo.disabled
              ? "The public repository is marked disabled."
              : "The repository's most recent known push is older than one year.",
        ],
        inference:
          "The repository has a maintenance-inactivity indicator; this does not establish that the project is abandoned or dead.",
        confidence: repo.archived || repo.disabled ? 0.9 : 0.65,
        missionRelevance: {
          relevant: relevanceInfo.score >= 0.5,
          score: relevanceInfo.score,
          matchedConcepts: relevanceInfo.matched,
        },
        ruleId: "maintenance-inactivity-indicator",
        ruleVersion: DEVELOPER_SIGNAL_RULES_VERSION,
        limitations: [
          "A current metadata snapshot cannot establish a historical maintenance trend.",
        ],
      });
    }
  }

  const withoutId: Omit<DeveloperSignalsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "developer_signals.v1",
    requestId: input.plan.requestId,
    developerSourcePlanArtifactId: input.plan.artifactId,
    repositoryCollectionArtifactId: input.repositories.artifactId,
    threadManifestArtifactId: input.threadMetadata.threadManifestArtifactId,
    commentCollectionManifestArtifactId: input.commentMetadata.commentCollectionManifestArtifactId,
    rulesVersion: DEVELOPER_SIGNAL_RULES_VERSION,
    signals,
    summary: {
      repositoriesAnalyzed: input.repositories.repositories.length,
      threadsAnalyzed: input.threads.length,
      commentsAnalyzed: input.commentCollections.reduce(
        (sum, collection) => sum + collection.comments.length,
        0,
      ),
      bugPainSignals: countType(signals, "bug_pain"),
      featureDemandSignals: countType(signals, "feature_demand"),
      integrationProblemSignals: countType(signals, "integration_problem"),
      implementationDifficultySignals: countType(signals, "implementation_difficulty"),
      migrationSignals: countType(signals, "migration_signal"),
      alternativeSearchSignals: countType(signals, "alternative_search"),
      performanceProblemSignals: countType(signals, "performance_problem"),
      securityProblemSignals: countType(signals, "security_problem"),
      dependencyProblemSignals: countType(signals, "dependency_problem"),
      breakingChangeSignals: countType(signals, "breaking_change"),
      maintenanceInactivitySignals: countType(signals, "maintenance_inactivity_possible"),
      releaseActivitySignals: countType(signals, "release_activity"),
      technologyAdoptionSignals: countType(signals, "technology_adoption_possible"),
      independentRepositoryCount: new Set(signals.flatMap((signal) => signal.repositoryIds)).size,
    },
    limitations: [
      "Developer signals are deterministic observations from bounded public GitHub evidence and are not representative market-demand estimates.",
      "GitHub author handles remain source attribution only and are not identity/contact evidence.",
    ],
    warnings: [],
  };
  return { ...withoutId, artifactId: deterministicDeveloperSignalsId(withoutId) };
}
