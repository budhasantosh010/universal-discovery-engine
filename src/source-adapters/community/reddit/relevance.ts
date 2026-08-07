const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "for",
  "from",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
  "what",
  "how",
  "why",
]);

export const REDDIT_RELEVANCE_POLICY_VERSION = "reddit_relevance@1.0.0";
export const REDDIT_DRILL_POLICY_VERSION = "reddit_drill@1.0.0";

export function redditTokens(value: string): string[] {
  return [
    ...new Set(
      value
        .toLowerCase()
        .normalize("NFKC")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
    ),
  ];
}

export function redditRelevance(query: string, text: string): number {
  const queryTokens = redditTokens(query);
  if (queryTokens.length === 0) return 0;
  const document = new Set(redditTokens(text));
  const matched = queryTokens.filter((token) => document.has(token)).length;
  const phrase = text.toLowerCase().includes(query.trim().toLowerCase()) ? 0.2 : 0;
  return Math.max(0, Math.min(1, Number((matched / queryTokens.length + phrase).toFixed(6))));
}

export function redditFreshness(createdAt: string | undefined, now: Date): number {
  if (createdAt === undefined) return 0;
  const parsed = Date.parse(createdAt);
  if (!Number.isFinite(parsed)) return 0;
  const ageDays = Math.max(0, (now.getTime() - parsed) / 86_400_000);
  if (ageDays <= 1) return 0.1;
  if (ageDays <= 7) return 0.075;
  if (ageDays <= 30) return 0.05;
  if (ageDays <= 90) return 0.025;
  return 0;
}

export function redditEngagementBonus(
  upvotes: number | undefined,
  comments: number | undefined,
): number {
  const total = (upvotes ?? 0) + (comments ?? 0);
  return Math.min(0.25, Math.log10(total + 1) / 20);
}

export function redditLocalScore(input: {
  relevance: number;
  upvotes?: number;
  comments?: number;
  createdAt?: string;
  now: Date;
}): number {
  return Number(
    (
      input.relevance +
      redditEngagementBonus(input.upvotes, input.comments) +
      redditFreshness(input.createdAt, input.now)
    ).toFixed(6),
  );
}
