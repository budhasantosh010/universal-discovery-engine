import type { DeveloperAdapterAttemptTelemetryV1 } from "../../contracts/developer.js";

export interface GitHubThreadProvenance {
  adapterId: string;
  method:
    | "global_issue_search"
    | "global_pr_search"
    | "repository_issue_search"
    | "repository_pr_search"
    | "repository_discussion"
    | "existing_search_result";
  queryId?: string | undefined;
  observedAt: string;
}

export interface GitHubThreadCandidate {
  sourceNativeId: string;
  repositoryFullName: string;
  nativeNumber: number;
  kind: "issue" | "pull_request" | "discussion";
  title: string;
  body?: string | undefined;
  bodyTruncated: boolean;
  state: "open" | "closed" | "merged" | "unknown";
  labels: string[];
  authorHandle?: string | undefined;
  authorAssociation?: string | undefined;
  locked?: boolean | undefined;
  draft?: boolean | undefined;
  baseRepositoryFullName?: string | undefined;
  headRepositoryFullName?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  closedAt?: string | undefined;
  mergedAt?: string | undefined;
  url: string;
  reactions?: number | undefined;
  comments?: number | undefined;
  queryIds: string[];
  queryIntents: string[];
  relevanceScore: number;
  developerLocalScore: number;
  selectedForDrill: boolean;
  selectionReasons: string[];
  provenance: GitHubThreadProvenance[];
  limitations: string[];
}

export interface GitHubNormalizedComment {
  sourceNativeId: string;
  kind: "issue_comment" | "review_comment" | "review" | "discussion_comment";
  body: string;
  authorHandle?: string | undefined;
  authorAssociation?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  url?: string | undefined;
  reactions?: number | undefined;
  path?: string | undefined;
  line?: number | undefined;
  startLine?: number | undefined;
  inReplyToSourceNativeId?: string | undefined;
  limitations: string[];
}

export type DeveloperRunnerAttempt = DeveloperAdapterAttemptTelemetryV1;
