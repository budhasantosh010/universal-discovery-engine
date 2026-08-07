/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-base-to-string */
import { describe, expect, it } from "vitest";
import {
  applyArchiveObservations,
  buildShredditCommentsUrl,
  buildShredditListingUrl,
  canonicalRedditCommentUrl,
  canonicalRedditThreadUrl,
  clearArcticCacheForTests,
  createCommunityHttpClients,
  fetchArcticBackfill,
  parseRedditAtomFeed,
  parseShredditComments,
  parseShredditListing,
  parseSourceAdapterConfiguration,
  redditPostRef,
  redditTimeframe,
  type CommunityQueryV1,
  type SubredditTargetV1,
} from "../../src/source-adapters/index.js";

const observedAt = "2026-08-07T12:00:00.000Z";
const query: CommunityQueryV1 = {
  queryId: "q1",
  query: "PostgreSQL frustrating problems",
  intent: "pain",
  sourceConcepts: ["PostgreSQL"],
  primaryEntity: "PostgreSQL",
  importance: 1,
  selected: true,
  selectionReasons: ["test"],
  limitations: [],
};
const broadTarget: SubredditTargetV1 = {
  targetId: "t1",
  subreddit: "database",
  type: "broad_category",
  source: "search_results",
  confidence: 0.7,
  dedicated: false,
  selectionReasons: ["test"],
  limitations: [],
};
const dedicatedTarget: SubredditTargetV1 = {
  ...broadTarget,
  targetId: "t2",
  subreddit: "PostgreSQL",
  type: "dedicated_entity_home",
  confidence: 0.95,
  dedicated: true,
};

function communityConfig(environment: Record<string, string> = {}) {
  return parseSourceAdapterConfiguration({
    DISCOVERY_SOURCE_ADAPTER_MODE: "selected_sources",
    DISCOVERY_SOURCE_FAMILIES: "community",
    ...environment,
  });
}

function atom(entries: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${entries}</feed>`;
}
function atomEntry(input: {
  id: string;
  subreddit?: string;
  title?: string;
  updated?: string;
  author?: string;
  content?: string;
  href?: string;
}): string {
  const subreddit = input.subreddit ?? "PostgreSQL";
  const href = input.href ?? `https://www.reddit.com/r/${subreddit}/comments/${input.id}/example/`;
  return `<entry><title>${input.title ?? "PostgreSQL is frustrating"}</title><link href="${href}"/><updated>${input.updated ?? "2026-08-07T10:00:00Z"}</updated><author><name>${input.author ?? "/u/tester"}</name></author><category term="r/${subreddit}"/><content type="html">&lt;p&gt;${input.content ?? "PostgreSQL workflow is frustrating"}&lt;/p&gt;</content></entry>`;
}

describe("Reddit RSS XML safety and normalization", () => {
  it("parses thread entries and keeps RSS engagement unknown rather than zero", () => {
    const threads = parseRedditAtomFeed({
      xml: atom(atomEntry({ id: "abc123" })),
      query,
      target: dedicatedTarget,
      sourceUrl: "https://www.reddit.com/r/PostgreSQL/search.rss?q=postgres",
      observedAt,
      maximumBytes: 2_097_152,
    });
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({
      postId: "abc123",
      subreddit: "PostgreSQL",
      author: "tester",
      dedicated: true,
    });
    expect(threads[0]?.engagementObservations).toEqual([]);
    expect(threads[0]?.createdAt).toBe("2026-08-07T10:00:00.000Z");
  });

  it("drops non-thread links, preserves unknown dates, and canonicalizes Reddit thread IDs", () => {
    const threads = parseRedditAtomFeed({
      xml: atom(
        atomEntry({ id: "abc123", updated: "not-a-date" }) +
          atomEntry({ id: "bad", href: "https://www.reddit.com/r/PostgreSQL/" }),
      ),
      query,
      sourceUrl: "https://www.reddit.com/search.rss?q=postgres",
      observedAt,
      maximumBytes: 2_097_152,
    });
    expect(threads).toHaveLength(1);
    expect(threads[0]?.createdAt).toBeUndefined();
    expect(threads[0]?.dateConfidence).toBeLessThan(0.5);
    expect(
      canonicalRedditThreadUrl("https://old.reddit.com/r/PostgreSQL/comments/ABC123/title/?x=1"),
    ).toBe("https://www.reddit.com/r/PostgreSQL/comments/abc123/");
    expect(redditPostRef("https://www.reddit.com/r/PostgreSQL/comments/abc123/")).toEqual({
      subreddit: "PostgreSQL",
      postId: "abc123",
    });
  });

  it("rejects malformed DTD/entity inputs before XML parsing and enforces response bytes", () => {
    expect(() =>
      parseRedditAtomFeed({
        xml: `<?xml version="1.0"?><!DOCTYPE feed [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><feed>&xxe;</feed>`,
        query,
        sourceUrl: "https://www.reddit.com/search.rss?q=postgres",
        observedAt,
        maximumBytes: 2_097_152,
      }),
    ).toThrow(/REDDIT_RSS_INVALID_XML|DTD/u);
    expect(() =>
      parseRedditAtomFeed({
        xml: atom(atomEntry({ id: "abc123" })),
        query,
        sourceUrl: "https://www.reddit.com/search.rss?q=postgres",
        observedAt,
        maximumBytes: 10,
      }),
    ).toThrow(/REDDIT_RSS_RESPONSE_TOO_LARGE/u);
  });

  it("maps temporal windows conservatively", () => {
    expect(redditTimeframe({ preset: "last_24_hours" })).toBe("day");
    expect(redditTimeframe({ preset: "last_7_days" })).toBe("week");
    expect(redditTimeframe({ preset: "last_30_days" })).toBe("month");
    expect(redditTimeframe({ preset: "last_90_days" })).toBe("year");
    expect(redditTimeframe({ preset: "historical" })).toBe("all");
    expect(
      redditTimeframe({ from: "2026-07-01T00:00:00.000Z", to: "2026-08-07T00:00:00.000Z" }),
    ).toBe("year");
  });
});

describe("Shreddit listing parser", () => {
  it("distinguishes real zero score/comment count from missing metrics", () => {
    const html = `
      <shreddit-post score="0" comment-count="0" post-title="PostgreSQL frustrating setup" permalink="/r/PostgreSQL/comments/zero1/title/" author="alice" subreddit-name="PostgreSQL" created-timestamp="2026-08-07T10:00:00Z"></shreddit-post>
      <shreddit-post post-title="PostgreSQL frustrating migration" permalink="/r/PostgreSQL/comments/miss1/title/" author="bob" subreddit-name="PostgreSQL"></shreddit-post>`;
    const threads = parseShredditListing({
      html,
      query,
      target: dedicatedTarget,
      sourceUrl: buildShredditListingUrl({
        target: dedicatedTarget,
        sort: "top",
        timeframe: "week",
      }),
      observedAt,
      maximumBytes: 4_194_304,
    });
    expect(threads).toHaveLength(2);
    expect(threads[0]?.engagementObservations[0]).toMatchObject({ upvotes: 0, comments: 0 });
    expect(threads[1]?.engagementObservations).toHaveLength(0);
  });

  it("parses live post attributes and source-native safety flags", () => {
    const threads = parseShredditListing({
      html: `<shreddit-post score="42" comment-count="13" post-title="PostgreSQL is frustrating" permalink="/r/PostgreSQL/comments/live1/title/" author="alice" subreddit-name="PostgreSQL" created-timestamp="2026-08-07T10:00:00Z"></shreddit-post><shreddit-post score="5" post-title="safety fixture" permalink="/r/PostgreSQL/comments/safe1/title/" subreddit-name="PostgreSQL" over-18="true"></shreddit-post>`,
      query,
      target: dedicatedTarget,
      sourceUrl:
        "https://www.reddit.com/svc/shreddit/community-more-posts/top/?name=PostgreSQL&t=week",
      observedAt,
      maximumBytes: 4_194_304,
    });
    expect(threads[0]).toMatchObject({ postId: "live1", author: "alice" });
    expect(threads[0]?.engagementObservations[0]).toMatchObject({
      source: "reddit_live_listing",
      upvotes: 42,
      comments: 13,
      stalePossible: false,
    });
    expect(threads[1]).toMatchObject({ contentSafetyExcluded: true });
  });

  it.each([
    [
      "challenge",
      "<html><body>Verify you are human - CAPTCHA challenge</body></html>",
      /CHALLENGE/u,
    ],
    ["schema drift", "<html><body>ordinary unexpected shell</body></html>", /SCHEMA_DRIFT/u],
  ])("classifies %s without bypass", (_name, html, expected) => {
    expect(() =>
      parseShredditListing({
        html,
        query,
        target: broadTarget,
        sourceUrl:
          "https://www.reddit.com/svc/shreddit/community-more-posts/top/?name=database&t=week",
        observedAt,
        maximumBytes: 4_194_304,
      }),
    ).toThrow(expected);
  });
});

describe("Shreddit comment parsing", () => {
  it("extracts IDs, parents, scores, permalink, dates and isolates each comment body", () => {
    const html = `
      <div total-comments="2"></div>
      <shreddit-comment thingid="t1_child" parentid="t1_parent" author="child-user" score="5" created="2026-08-07T11:00:00Z" permalink="/r/PostgreSQL/comments/post1/title/child/">
        <div id="t1_child-post-rtjson-content"><p>Child reply body</p></div>
      </shreddit-comment>
      <shreddit-comment thingid="t1_parent" author="parent-user" score="0" created="2026-08-07T10:00:00Z" permalink="/r/PostgreSQL/comments/post1/title/parent/">
        <div id="t1_parent-post-rtjson-content"><p>Parent body only &amp; normalized.</p></div>
      </shreddit-comment>`;
    const parsed = parseShredditComments({ html, maximumComments: 10, maximumBytes: 4_194_304 });
    expect(parsed.totalComments).toBe(2);
    expect(parsed.comments).toHaveLength(2);
    const child = parsed.comments.find((comment) => comment.sourceNativeId === "child");
    const parent = parsed.comments.find((comment) => comment.sourceNativeId === "parent");
    expect(child).toMatchObject({ parentSourceNativeId: "parent", score: 5 });
    expect(parent).toMatchObject({ score: 0 });
    expect(parent?.body).toBe("Parent body only & normalized.");
    expect(parent?.body).not.toContain("Child reply body");
    expect(
      canonicalRedditCommentUrl("https://www.reddit.com/r/PostgreSQL/comments/post1/title/parent/"),
    ).toContain("/parent/");
    expect(
      buildShredditCommentsUrl("https://www.reddit.com/r/PostgreSQL/comments/post1/title/"),
    ).toBe("https://www.reddit.com/svc/shreddit/comments/r/PostgreSQL/t3_post1?sort=top");
  });

  it("drops deleted/removed semantic bodies, deduplicates IDs and truncates long bodies", () => {
    const long = `${"Useful implementation complaint. ".repeat(300)} End.`;
    const html = `<div total-comments="4"></div>
      <shreddit-comment thingid="t1_deleted" author="[deleted]" score="3"><div id="t1_deleted-post-rtjson-content"><p>[deleted]</p></div></shreddit-comment>
      <shreddit-comment thingid="t1_long" author="alice" score="4"><div id="t1_long-post-rtjson-content"><p>${long}</p></div></shreddit-comment>
      <shreddit-comment thingid="t1_long" author="alice" score="4"><div id="t1_long-post-rtjson-content"><p>${long}</p></div></shreddit-comment>`;
    const parsed = parseShredditComments({ html, maximumComments: 10, maximumBytes: 4_194_304 });
    expect(parsed.comments).toHaveLength(1);
    const only = parsed.comments[0];
    if (only?.body === undefined) throw new Error("Expected one retained comment body.");
    expect(only.body.length).toBeLessThanOrEqual(4_000);
    expect(only.limitations.join(" ")).toMatch(/truncated/iu);
  });

  it("returns a truthful real zero total-comment count and classifies challenges/schema drift", () => {
    expect(
      parseShredditComments({
        html: '<div total-comments="0"></div>',
        maximumComments: 10,
        maximumBytes: 4_194_304,
      }),
    ).toEqual({ comments: [], totalComments: 0 });
    expect(() =>
      parseShredditComments({
        html: "CAPTCHA verify you are human",
        maximumComments: 10,
        maximumBytes: 4_194_304,
      }),
    ).toThrow(/CHALLENGE/u);
    expect(() =>
      parseShredditComments({
        html: "<div>unexpected</div>",
        maximumComments: 10,
        maximumBytes: 4_194_304,
      }),
    ).toThrow(/SCHEMA_DRIFT/u);
  });
});

describe("Arctic Shift best-effort engagement backfill", () => {
  it("batches IDs, retains zero, labels staleness, caches results, and never overrides live score", async () => {
    clearArcticCacheForTests();
    const requests: string[] = [];
    const fetchImplementation: typeof fetch = async (input) => {
      const url = input.toString();
      requests.push(url);
      const ids = new URL(url).searchParams.get("ids")?.split(",") ?? [];
      return new Response(
        JSON.stringify({
          data: ids.map((id, index) => ({ id, score: index === 0 ? 0 : 15, num_comments: 2 })),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const configuration = communityConfig({
      DISCOVERY_REDDIT_ARCTIC_BATCH_SIZE: "2",
      DISCOVERY_REDDIT_ARCTIC_MAX_BATCHES: "3",
      DISCOVERY_REDDIT_ARCTIC_PACE_MS: "400",
    });
    const clients = createCommunityHttpClients(configuration, {}, fetchImplementation);
    const first = await fetchArcticBackfill({
      postIds: ["a", "b", "c"],
      clients,
      configuration,
      observedAt,
    });
    expect(requests).toHaveLength(2);
    expect(first.observations.get("a")).toMatchObject({
      upvotes: 0,
      source: "arctic_shift_archive",
      stalePossible: true,
    });
    const before = requests.length;
    const cached = await fetchArcticBackfill({
      postIds: ["a", "b"],
      clients,
      configuration,
      observedAt,
    });
    expect(cached.observations.size).toBe(2);
    expect(requests).toHaveLength(before);

    const liveThread = {
      postId: "a",
      title: "PostgreSQL pain",
      url: "https://www.reddit.com/r/PostgreSQL/comments/a/",
      subreddit: "PostgreSQL",
      queryIds: ["q1"],
      queryIntents: ["pain" as const],
      queryTexts: [query.query],
      dedicated: true,
      dedicatedRelationshipConfidence: 1,
      dateConfidence: 1,
      relevanceScore: 1,
      redditLocalScore: 1,
      selectedForDrill: false,
      selectionReasons: [],
      contentSafetyExcluded: false,
      provenance: [
        {
          adapterId: "reddit_shreddit_listing",
          method: "dedicated_listing" as const,
          observedAt,
          sourceUrl:
            "https://www.reddit.com/svc/shreddit/community-more-posts/top/?name=PostgreSQL",
        },
      ],
      engagementObservations: [
        {
          observedAt,
          source: "reddit_live_listing" as const,
          upvotes: 99,
          confidence: 0.95,
          stalePossible: false,
          limitations: [],
        },
      ],
      limitations: [],
    };
    applyArchiveObservations([liveThread], first.observations, observedAt);
    expect(liveThread.engagementObservations).toHaveLength(1);
    expect(liveThread.engagementObservations[0]?.upvotes).toBe(99);
  });

  it("degrades on archive rate limit instead of failing discovery", async () => {
    clearArcticCacheForTests();
    const configuration = communityConfig();
    const clients = createCommunityHttpClients(
      configuration,
      {},
      async () =>
        new Response("too many", { status: 429, headers: { "content-type": "text/plain" } }),
    );
    const result = await fetchArcticBackfill({
      postIds: ["abc"],
      clients,
      configuration,
      observedAt,
    });
    expect(result.observations.size).toBe(0);
    expect(result.attempts[0]).toMatchObject({ outcome: "rate_limited" });
  });
});
