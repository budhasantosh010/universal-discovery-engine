import { describe, expect, it } from "vitest";
import {
  CommentCollectionArtifactV1Schema,
  EngagementSignalsV1Schema,
  SourceAccessCategoryV1Schema,
  SourceAdapterCapabilityV1Schema,
  ThreadArtifactV1Schema,
  TranscriptArtifactV1Schema,
} from "../../src/source-adapters/index.js";

const hash = "a".repeat(64);

describe("universal source-adapter contracts", () => {
  it("freezes all access categories and a complete capability", () => {
    expect(SourceAccessCategoryV1Schema.options).toEqual([
      "keyless_free",
      "authenticated_free",
      "paid",
      "manual",
      "fixture",
    ]);
    expect(
      SourceAdapterCapabilityV1Schema.parse({
        adapterId: "fixture_hiring",
        adapterVersion: "1.0.0",
        sourceFamily: "hiring",
        accessCategory: "fixture",
        sourceZones: ["company_websites"],
        searchMethods: ["fixture"],
        supportsTemporalFilter: false,
        supportsPagination: false,
        supportsDetailEnrichment: false,
        supportsEngagement: false,
        authentication: { required: false, configurationKeys: [] },
        limits: {
          maximumRequestsPerTarget: 1,
          maximumPagesPerTarget: 1,
          maximumItemsPerTarget: 10,
        },
        riskLevel: "low",
        doctorChecks: ["registration"],
        limitations: ["Fixture only."],
      }).adapterId,
    ).toBe("fixture_hiring");
  });

  it("keeps missing engagement absent rather than zero", () => {
    const engagement = EngagementSignalsV1Schema.parse({
      observedAt: "2026-08-06T00:00:00.000Z",
      confidence: 0.8,
      limitations: ["Source-native metrics are not cross-platform comparable."],
    });
    expect(engagement.views).toBeUndefined();
    expect(() => EngagementSignalsV1Schema.parse({ ...engagement, likes: -1 })).toThrow();
  });

  it("validates future thread and rejects raw HTML fields", () => {
    const thread = ThreadArtifactV1Schema.parse({
      schemaVersion: "1.0",
      artifactKind: "thread.v1",
      artifactId: "thread_1",
      requestId: "request_1",
      sourceAdapterId: "fixture",
      title: "Public thread",
      url: "https://example.com/thread",
      trustClassification: "untrusted_public_content",
      limitations: ["Retrieval is not implemented in C1-J.1."],
    });
    expect(thread.title).toBe("Public thread");
    expect(() => ThreadArtifactV1Schema.parse({ ...thread, rawHtml: "<p>no</p>" })).toThrow();
  });

  it("rejects missing comment parents and parent cycles", () => {
    const base = {
      schemaVersion: "1.0" as const,
      artifactKind: "comment_collection.v1" as const,
      artifactId: "comments_1",
      requestId: "request_1",
      threadArtifactId: "thread_1",
      limitations: ["Future contract only."],
    };
    expect(() =>
      CommentCollectionArtifactV1Schema.parse({
        ...base,
        comments: [
          {
            commentId: "child",
            parentCommentId: "missing",
            body: "text",
            sequence: 0,
            trustClassification: "untrusted_public_content",
            limitations: [],
          },
        ],
        summary: { commentsCollected: 1, maximumDepthObserved: 1, truncated: false },
      }),
    ).toThrow(/Parent comment/u);
    expect(() =>
      CommentCollectionArtifactV1Schema.parse({
        ...base,
        comments: [
          {
            commentId: "a",
            parentCommentId: "b",
            body: "a",
            sequence: 0,
            trustClassification: "untrusted_public_content",
            limitations: [],
          },
          {
            commentId: "b",
            parentCommentId: "a",
            body: "b",
            sequence: 1,
            trustClassification: "untrusted_public_content",
            limitations: [],
          },
        ],
        summary: { commentsCollected: 2, maximumDepthObserved: 2, truncated: false },
      }),
    ).toThrow(/acyclic/u);
  });

  it("enforces transcript ordering and time bounds", () => {
    expect(
      TranscriptArtifactV1Schema.parse({
        schemaVersion: "1.0",
        artifactKind: "transcript.v1",
        artifactId: "transcript_1",
        requestId: "request_1",
        sourceAdapterId: "fixture",
        mediaUrl: "https://example.com/video",
        durationSeconds: 10,
        segments: [
          {
            segmentId: "segment_0",
            sequence: 0,
            startSeconds: 0,
            endSeconds: 5,
            text: "Hello",
            contentHash: hash,
          },
        ],
        trustClassification: "untrusted_public_content",
        limitations: ["Future contract only."],
      }).segments,
    ).toHaveLength(1);
    expect(() =>
      TranscriptArtifactV1Schema.parse({
        schemaVersion: "1.0",
        artifactKind: "transcript.v1",
        artifactId: "transcript_1",
        requestId: "request_1",
        sourceAdapterId: "fixture",
        mediaUrl: "https://example.com/video",
        durationSeconds: 10,
        segments: [
          {
            segmentId: "segment_1",
            sequence: 1,
            startSeconds: 8,
            endSeconds: 12,
            text: "Late",
            contentHash: hash,
          },
        ],
        trustClassification: "untrusted_public_content",
        limitations: [],
      }),
    ).toThrow();
  });
});
