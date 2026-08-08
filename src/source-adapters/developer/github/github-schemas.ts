import { z } from "zod";

const NullableString = z.string().nullable().optional();
const UserSchema = z
  .object({ id: z.number().int().optional(), login: z.string().optional() })
  .loose()
  .nullable()
  .optional();
const ReactionsSchema = z
  .object({ total_count: z.number().int().nonnegative().optional() })
  .loose()
  .nullable()
  .optional();
const LabelSchema = z.union([
  z.string(),
  z.object({ name: z.string().nullable().optional() }).loose(),
]);

export const GitHubRepositorySchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    name: z.string(),
    full_name: z.string(),
    private: z.boolean(),
    owner: z.object({ login: z.string() }).loose(),
    html_url: z.string(),
    description: NullableString,
    fork: z.boolean().default(false),
    archived: z.boolean().default(false),
    disabled: z.boolean().default(false),
    visibility: z.string().optional(),
    language: NullableString,
    topics: z.array(z.string()).optional().default([]),
    stargazers_count: z.number().int().nonnegative().optional(),
    forks_count: z.number().int().nonnegative().optional(),
    subscribers_count: z.number().int().nonnegative().optional(),
    open_issues_count: z.number().int().nonnegative().optional(),
    created_at: NullableString,
    updated_at: NullableString,
    pushed_at: NullableString,
    homepage: NullableString,
    has_issues: z.boolean().optional(),
    has_discussions: z.boolean().optional(),
  })
  .loose();
export type GitHubRepository = z.infer<typeof GitHubRepositorySchema>;

export const GitHubRepositorySearchResponseSchema = z
  .object({
    total_count: z.number().int().nonnegative(),
    incomplete_results: z.boolean().optional(),
    items: z.array(GitHubRepositorySchema),
  })
  .loose();

export const GitHubIssueLikeSchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    number: z.number().int().positive(),
    title: z.string(),
    body: NullableString,
    state: z.string(),
    locked: z.boolean().optional(),
    comments: z.number().int().nonnegative().optional(),
    reactions: ReactionsSchema,
    labels: z.array(LabelSchema).optional().default([]),
    user: UserSchema,
    author_association: z.string().optional(),
    created_at: NullableString,
    updated_at: NullableString,
    closed_at: NullableString,
    html_url: z.string(),
    repository_url: z.string().optional(),
    pull_request: z
      .object({
        url: z.string().optional(),
        html_url: z.string().optional(),
        merged_at: NullableString,
      })
      .loose()
      .optional(),
  })
  .loose();
export type GitHubIssueLike = z.infer<typeof GitHubIssueLikeSchema>;

export const GitHubIssueSearchResponseSchema = z
  .object({
    total_count: z.number().int().nonnegative(),
    incomplete_results: z.boolean().optional(),
    items: z.array(GitHubIssueLikeSchema),
  })
  .loose();

export const GitHubPullRequestSchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    number: z.number().int().positive(),
    title: z.string(),
    body: NullableString,
    state: z.string(),
    locked: z.boolean().optional(),
    draft: z.boolean().optional(),
    merged: z.boolean().optional(),
    merged_at: NullableString,
    created_at: NullableString,
    updated_at: NullableString,
    closed_at: NullableString,
    html_url: z.string(),
    user: UserSchema,
    author_association: z.string().optional(),
    comments: z.number().int().nonnegative().optional(),
    review_comments: z.number().int().nonnegative().optional(),
    base: z
      .object({
        repo: z
          .object({ full_name: z.string(), private: z.boolean().optional() })
          .loose()
          .nullable()
          .optional(),
      })
      .loose()
      .optional(),
    head: z
      .object({
        repo: z
          .object({ full_name: z.string(), private: z.boolean().optional() })
          .loose()
          .nullable()
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();
export type GitHubPullRequest = z.infer<typeof GitHubPullRequestSchema>;

export const GitHubIssueCommentSchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    body: NullableString,
    user: UserSchema,
    author_association: z.string().optional(),
    created_at: NullableString,
    updated_at: NullableString,
    html_url: z.string(),
    reactions: ReactionsSchema,
  })
  .loose();
export type GitHubIssueComment = z.infer<typeof GitHubIssueCommentSchema>;

export const GitHubReviewCommentSchema = GitHubIssueCommentSchema.extend({
  path: z.string().optional(),
  line: z.number().int().positive().nullable().optional(),
  start_line: z.number().int().positive().nullable().optional(),
  in_reply_to_id: z.number().int().optional(),
  diff_hunk: z.string().optional(),
}).loose();
export type GitHubReviewComment = z.infer<typeof GitHubReviewCommentSchema>;

export const GitHubReviewSchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    body: NullableString,
    state: z.string(),
    user: UserSchema,
    author_association: z.string().optional(),
    submitted_at: NullableString,
    html_url: z.string().optional(),
  })
  .loose();
export type GitHubReview = z.infer<typeof GitHubReviewSchema>;

export const GitHubReleaseSchema = z
  .object({
    id: z.number().int(),
    node_id: z.string().optional(),
    tag_name: z.string(),
    name: NullableString,
    body: NullableString,
    draft: z.boolean(),
    prerelease: z.boolean(),
    created_at: NullableString,
    published_at: NullableString,
    html_url: z.string(),
    assets: z
      .array(
        z
          .object({
            id: z.number().int().optional(),
            download_count: z.number().int().nonnegative().optional(),
          })
          .loose(),
      )
      .optional()
      .default([]),
  })
  .loose();
export type GitHubRelease = z.infer<typeof GitHubReleaseSchema>;

export const GitHubIssueCommentsSchema = z.array(GitHubIssueCommentSchema);
export const GitHubReviewCommentsSchema = z.array(GitHubReviewCommentSchema);
export const GitHubReviewsSchema = z.array(GitHubReviewSchema);
export const GitHubReleasesSchema = z.array(GitHubReleaseSchema);

export const GitHubRateLimitResponseSchema = z
  .object({
    resources: z
      .record(
        z.string(),
        z
          .object({
            limit: z.number().int().nonnegative(),
            remaining: z.number().int().nonnegative(),
            reset: z.number().int().nonnegative(),
            used: z.number().int().nonnegative().optional(),
          })
          .loose(),
      )
      .optional(),
    rate: z
      .object({
        limit: z.number().int().nonnegative(),
        remaining: z.number().int().nonnegative(),
        reset: z.number().int().nonnegative(),
        used: z.number().int().nonnegative().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

export const GitHubDiscussionGraphQlResponseSchema = z
  .object({
    data: z
      .object({
        repository: z
          .object({
            discussions: z
              .object({
                nodes: z.array(
                  z
                    .object({
                      id: z.string(),
                      number: z.number().int().positive(),
                      title: z.string(),
                      body: z.string(),
                      url: z.string(),
                      createdAt: z.string(),
                      updatedAt: z.string(),
                      author: z.object({ login: z.string().optional() }).nullable().optional(),
                      category: z.object({ name: z.string() }).optional(),
                      answerChosenAt: z.string().nullable().optional(),
                      comments: z
                        .object({
                          nodes: z.array(
                            z
                              .object({
                                id: z.string(),
                                body: z.string(),
                                url: z.string(),
                                createdAt: z.string(),
                                updatedAt: z.string(),
                                author: z
                                  .object({ login: z.string().optional() })
                                  .nullable()
                                  .optional(),
                              })
                              .loose(),
                          ),
                        })
                        .loose()
                        .optional(),
                    })
                    .loose(),
                ),
              })
              .loose(),
          })
          .nullable()
          .optional(),
      })
      .optional(),
    errors: z.array(z.object({ message: z.string() }).loose()).optional(),
  })
  .loose();
