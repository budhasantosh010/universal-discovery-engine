import type { SearchExecutionPlanV1 } from "../../contracts/index.js";
import type { FixtureCatalogRecord } from "./fixture-catalog.js";

export interface FixtureMatch {
  record: FixtureCatalogRecord;
  score: number;
}

function tokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 2),
  );
}

export function scoreFixtureRecord(
  record: FixtureCatalogRecord,
  plan: SearchExecutionPlanV1,
): number {
  if (!plan.domainPackIds.includes(record.domainPackId)) return 0;

  let relevanceScore = 0;
  if (record.sourceZone === plan.sourceZone) relevanceScore += 4;
  if (record.signalIntent === plan.signalIntent) relevanceScore += 4;
  if (plan.negative && record.signalIntent === "negative_evidence") relevanceScore += 4;

  const queryTokens = tokens(plan.query);
  const recordTokens = tokens(
    `${record.title} ${record.snippet} ${record.keywords.join(" ")} ${record.authorOrCompany}`,
  );
  let overlap = 0;
  for (const token of queryTokens) if (recordTokens.has(token)) overlap += 1;
  relevanceScore += Math.min(overlap, 5);

  if (
    record.targetEntityTypes.some((entityType) =>
      plan.query.toLowerCase().includes(entityType.replaceAll("_", " ")),
    )
  ) {
    relevanceScore += 2;
  }

  if (relevanceScore <= 4) return 0;

  let geographyScore = 0;
  if (plan.geography?.country && record.country === plan.geography.country) geographyScore += 3;
  if (plan.geography?.region && record.region === plan.geography.region) geographyScore += 3;
  return relevanceScore + geographyScore;
}

export function matchFixtureRecords(
  records: FixtureCatalogRecord[],
  plan: SearchExecutionPlanV1,
): FixtureMatch[] {
  return records
    .map((record) => ({ record, score: scoreFixtureRecord(record, plan) }))
    .filter((match) => match.score > 0)
    .sort(
      (left, right) => right.score - left.score || left.record.id.localeCompare(right.record.id),
    );
}
