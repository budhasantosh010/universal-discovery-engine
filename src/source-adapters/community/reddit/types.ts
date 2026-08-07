import type {
  CommunityEngagementObservationV1,
  CommunityQueryIntentV1,
} from "../../contracts/community.js";

export interface RedditProvenance {
  adapterId: string;
  method:
    "global_rss" | "subreddit_rss" | "subreddit_listing" | "dedicated_listing" | "archive_backfill";
  observedAt: string;
  sourceUrl: string;
}

export interface RedditThreadCandidate {
  postId?: string;
  title?: string;
  body?: string;
  author?: string;
  url: string;
  subreddit: string;
  createdAt?: string;
  updatedAt?: string;
  queryIds: string[];
  queryIntents: CommunityQueryIntentV1[];
  queryTexts: string[];
  dedicated: boolean;
  dedicatedRelationshipConfidence: number;
  dateConfidence: number;
  relevanceScore: number;
  redditLocalScore: number;
  selectedForDrill: boolean;
  selectionReasons: string[];
  contentSafetyExcluded: boolean;
  contentSafetyIndicator?: string;
  provenance: RedditProvenance[];
  engagementObservations: CommunityEngagementObservationV1[];
  limitations: string[];
}

export interface RedditCommentCandidate {
  sourceNativeId?: string;
  parentSourceNativeId?: string;
  author?: string;
  body?: string;
  score?: number;
  createdAt?: string;
  permalink?: string;
  sequence: number;
  limitations: string[];
}

export interface RedditLaneAttempt {
  adapterId: string;
  queryId?: string;
  subreddit?: string;
  threadArtifactId?: string;
  attempted: boolean;
  requestCount: number;
  durationMs: number;
  rawItems: number;
  acceptedItems: number;
  outcome:
    | "success"
    | "partial"
    | "zero_results"
    | "failed"
    | "rate_limited"
    | "challenge_detected"
    | "schema_drift"
    | "budget_exhausted"
    | "content_safety_excluded";
  safeFailureCode?: string;
  safeFailureMessage?: string;
}
