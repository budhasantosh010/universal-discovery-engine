import type { NormalizedDiscoveryResultV2 } from "../contracts/index.js";
import { dedupeKeys } from "./dedupe-key.js";
import type { DuplicateGroupV1 } from "./duplicate-group.js";

const CREDIBILITY = { low: 0, medium: 1, high: 2, official: 3 } as const;

function chooseCanonical(
  left: NormalizedDiscoveryResultV2,
  right: NormalizedDiscoveryResultV2,
): NormalizedDiscoveryResultV2 {
  const leftCredibility = left.credibility ? CREDIBILITY[left.credibility] : 0;
  const rightCredibility = right.credibility ? CREDIBILITY[right.credibility] : 0;
  const preferred = rightCredibility > leftCredibility ? right : left;
  const other = preferred === left ? right : left;
  const publishedAt = [preferred.publishedAt, other.publishedAt]
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  return {
    ...other,
    ...preferred,
    snippet: preferred.snippet.length >= other.snippet.length ? preferred.snippet : other.snippet,
    ...(publishedAt ? { publishedAt } : {}),
    ...((preferred.authorOrCompany ?? other.authorOrCompany)
      ? { authorOrCompany: preferred.authorOrCompany ?? other.authorOrCompany }
      : {}),
  };
}

export function dedupeResults(results: NormalizedDiscoveryResultV2[]): {
  results: NormalizedDiscoveryResultV2[];
  groups: DuplicateGroupV1[];
} {
  const keyToIndex = new Map<string, number>();
  const groups: DuplicateGroupV1[] = [];

  for (const result of results) {
    const matchingIndex = dedupeKeys(result)
      .map((key) => keyToIndex.get(key))
      .find((index): index is number => index !== undefined);
    if (matchingIndex === undefined) {
      const index = groups.length;
      groups.push({ canonical: result, duplicateCount: 0, duplicateSourceIds: [] });
      for (const key of dedupeKeys(result)) keyToIndex.set(key, index);
      continue;
    }
    const group = groups[matchingIndex];
    if (!group) continue;
    group.duplicateCount += 1;
    group.duplicateSourceIds.push(result.id);
    group.canonical = chooseCanonical(group.canonical, result);
    for (const key of dedupeKeys(result)) keyToIndex.set(key, matchingIndex);
  }

  return { results: groups.map((group) => group.canonical), groups };
}
