import type {
  CommunityEngagementObservationV1,
  CommunitySourcePlanArtifactV1,
} from "../../contracts/community.js";
import { redditEngagementBonus, redditFreshness, redditLocalScore } from "./relevance.js";
import type { RedditThreadCandidate } from "./types.js";

function key(thread: RedditThreadCandidate): string {
  return thread.postId?.toLowerCase() ?? thread.url.toLowerCase();
}
function bestObservation(
  observations: CommunityEngagementObservationV1[],
): CommunityEngagementObservationV1 | undefined {
  const priority: Record<CommunityEngagementObservationV1["source"], number> = {
    reddit_live_listing: 3,
    reddit_live_comments: 2,
    arctic_shift_archive: 1,
  };
  return [...observations].sort(
    (left, right) =>
      priority[right.source] - priority[left.source] || right.confidence - left.confidence,
  )[0];
}
function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

export function mergeThreadCandidates(input: {
  dedicatedListings: RedditThreadCandidate[];
  broadListingDiscovery: RedditThreadCandidate[];
  rssThreads: RedditThreadCandidate[];
  scoreOnlyListings: RedditThreadCandidate[];
}): { threads: RedditThreadCandidate[]; duplicatesRemoved: number } {
  const scoreMap = new Map(input.scoreOnlyListings.map((thread) => [key(thread), thread]));
  const ordered = [...input.dedicatedListings, ...input.broadListingDiscovery, ...input.rssThreads];
  const map = new Map<string, RedditThreadCandidate>();
  let duplicatesRemoved = 0;
  for (const incoming of ordered) {
    const id = key(incoming);
    const enrichment = scoreMap.get(id);
    const current = map.get(id);
    const combinedIncoming: RedditThreadCandidate =
      enrichment === undefined
        ? incoming
        : {
            ...incoming,
            engagementObservations: [
              ...incoming.engagementObservations,
              ...enrichment.engagementObservations,
            ],
            provenance: [...incoming.provenance, ...enrichment.provenance],
            limitations: uniqueStrings([...incoming.limitations, ...enrichment.limitations]),
          };
    if (current === undefined) {
      map.set(id, combinedIncoming);
      continue;
    }
    duplicatesRemoved += 1;
    const title = current.title ?? combinedIncoming.title;
    const body = current.body ?? combinedIncoming.body;
    const author = current.author ?? combinedIncoming.author;
    const createdAt = current.createdAt ?? combinedIncoming.createdAt;
    const updatedAt = current.updatedAt ?? combinedIncoming.updatedAt;
    const contentSafetyIndicator =
      current.contentSafetyIndicator ?? combinedIncoming.contentSafetyIndicator;
    map.set(id, {
      ...current,
      ...(title === undefined ? {} : { title }),
      ...(body === undefined ? {} : { body }),
      ...(author === undefined ? {} : { author }),
      ...(createdAt === undefined ? {} : { createdAt }),
      ...(updatedAt === undefined ? {} : { updatedAt }),
      dedicated: current.dedicated || combinedIncoming.dedicated,
      dedicatedRelationshipConfidence: Math.max(
        current.dedicatedRelationshipConfidence,
        combinedIncoming.dedicatedRelationshipConfidence,
      ),
      dateConfidence: Math.max(current.dateConfidence, combinedIncoming.dateConfidence),
      relevanceScore: Math.max(current.relevanceScore, combinedIncoming.relevanceScore),
      queryIds: uniqueStrings([...current.queryIds, ...combinedIncoming.queryIds]),
      queryIntents: [...new Set([...current.queryIntents, ...combinedIncoming.queryIntents])],
      queryTexts: uniqueStrings([...current.queryTexts, ...combinedIncoming.queryTexts]),
      contentSafetyExcluded:
        current.contentSafetyExcluded || combinedIncoming.contentSafetyExcluded,
      ...(contentSafetyIndicator === undefined ? {} : { contentSafetyIndicator }),
      provenance: [...current.provenance, ...combinedIncoming.provenance].filter(
        (item, index, array) =>
          array.findIndex(
            (other) =>
              other.adapterId === item.adapterId &&
              other.method === item.method &&
              other.sourceUrl === item.sourceUrl,
          ) === index,
      ),
      engagementObservations: [
        ...current.engagementObservations,
        ...combinedIncoming.engagementObservations,
      ].filter(
        (item, index, array) =>
          array.findIndex(
            (other) =>
              other.source === item.source &&
              other.observedAt === item.observedAt &&
              other.upvotes === item.upvotes &&
              other.comments === item.comments,
          ) === index,
      ),
      selectionReasons: uniqueStrings([
        ...current.selectionReasons,
        ...combinedIncoming.selectionReasons,
      ]),
      limitations: uniqueStrings([...current.limitations, ...combinedIncoming.limitations]),
    });
  }
  return { threads: [...map.values()], duplicatesRemoved };
}

export function applyArchiveObservations(
  threads: RedditThreadCandidate[],
  observations: ReadonlyMap<string, CommunityEngagementObservationV1>,
  observedAt: string,
): void {
  for (const thread of threads) {
    if (thread.postId === undefined) continue;
    const hasLiveScore = thread.engagementObservations.some(
      (observation) =>
        observation.source === "reddit_live_listing" && observation.upvotes !== undefined,
    );
    if (hasLiveScore) continue;
    const archive = observations.get(thread.postId);
    if (archive === undefined) continue;
    thread.engagementObservations.push(archive);
    thread.provenance.push({
      adapterId: "reddit_arctic_score_backfill",
      method: "archive_backfill",
      observedAt,
      sourceUrl: `https://arctic-shift.photon-reddit.com/api/posts/ids?ids=${thread.postId}`,
    });
    thread.limitations = uniqueStrings([
      ...thread.limitations,
      "Archive engagement is a point-in-time snapshot and may differ from current Reddit engagement.",
    ]);
  }
}

export function filterTemporalAndRelevant(input: {
  threads: RedditThreadCandidate[];
  plan: CommunitySourcePlanArtifactV1;
  relevanceFloor: number;
  now: Date;
}): RedditThreadCandidate[] {
  const from =
    input.plan.temporalWindow.from === undefined
      ? undefined
      : Date.parse(input.plan.temporalWindow.from);
  const to =
    input.plan.temporalWindow.to === undefined
      ? undefined
      : Date.parse(input.plan.temporalWindow.to);
  const temporal = input.threads.filter((thread) => {
    if (thread.createdAt === undefined) {
      thread.dateConfidence = Math.min(thread.dateConfidence, 0.35);
      return true;
    }
    const created = Date.parse(thread.createdAt);
    if (!Number.isFinite(created)) {
      thread.dateConfidence = Math.min(thread.dateConfidence, 0.35);
      return true;
    }
    if (from !== undefined && created < from) return false;
    if (to !== undefined && created > to) return false;
    return true;
  });
  const broad = temporal.filter((thread) => !thread.dedicated && !thread.contentSafetyExcluded);
  const onTopic = broad.filter((thread) => thread.relevanceScore >= input.relevanceFloor);
  const relevantBroad =
    onTopic.length >= 5
      ? new Set(onTopic.map(key))
      : broad.some((thread) => thread.relevanceScore > 0)
        ? new Set(broad.filter((thread) => thread.relevanceScore > 0).map(key))
        : new Set(broad.map(key));
  const kept = temporal.filter(
    (thread) => thread.dedicated || thread.contentSafetyExcluded || relevantBroad.has(key(thread)),
  );
  for (const thread of kept) {
    const best = bestObservation(thread.engagementObservations);
    thread.redditLocalScore = redditLocalScore({
      relevance: thread.dedicated ? Math.max(thread.relevanceScore, 0.35) : thread.relevanceScore,
      ...(best?.upvotes === undefined ? {} : { upvotes: best.upvotes }),
      ...(best?.comments === undefined ? {} : { comments: best.comments }),
      ...(thread.createdAt === undefined ? {} : { createdAt: thread.createdAt }),
      now: input.now,
    });
  }
  return kept.sort(
    (left, right) =>
      right.redditLocalScore - left.redditLocalScore || left.url.localeCompare(right.url),
  );
}

export function selectThreadsForDrill(input: {
  threads: RedditThreadCandidate[];
  maximum: number;
  now: Date;
}): RedditThreadCandidate[] {
  const intentWeight = (thread: RedditThreadCandidate): number =>
    thread.queryIntents.some(
      (intent) =>
        intent === "switching" ||
        intent === "pain" ||
        intent === "alternatives" ||
        intent === "workflow_friction",
    )
      ? 0.2
      : 0;
  const ranked = input.threads
    .filter((thread) => !thread.contentSafetyExcluded)
    .sort((left, right) => {
      const leftBest = bestObservation(left.engagementObservations);
      const rightBest = bestObservation(right.engagementObservations);
      const leftPriority =
        (left.dedicated ? 0.3 : 0) +
        intentWeight(left) +
        left.relevanceScore * 0.5 +
        redditEngagementBonus(leftBest?.upvotes, leftBest?.comments) * 0.5 +
        redditFreshness(left.createdAt, input.now);
      const rightPriority =
        (right.dedicated ? 0.3 : 0) +
        intentWeight(right) +
        right.relevanceScore * 0.5 +
        redditEngagementBonus(rightBest?.upvotes, rightBest?.comments) * 0.5 +
        redditFreshness(right.createdAt, input.now);
      return rightPriority - leftPriority || left.url.localeCompare(right.url);
    });
  const selected = new Set(ranked.slice(0, input.maximum).map(key));
  for (const thread of input.threads) {
    thread.selectedForDrill = selected.has(key(thread));
    if (thread.selectedForDrill)
      thread.selectionReasons = uniqueStrings([
        ...thread.selectionReasons,
        "Selected for bounded comment drill by entity/topic relevance, high-value query intent, engagement, and freshness.",
      ]);
  }
  return ranked.slice(0, input.maximum);
}
