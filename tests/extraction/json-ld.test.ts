import { parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import { extractJsonLd, extractJsonLdValues } from "../../src/extraction/index.js";

function html(...blocks: string[]) {
  return parse(
    `<html><head>${blocks
      .map((block) => `<script type="application/ld+json">${block}</script>`)
      .join("")}</head></html>`,
  );
}

describe("C1-I bounded JSON-LD normalization", () => {
  it("normalizes a single Article with nested author and publisher", () => {
    const result = extractJsonLd(
      html(
        JSON.stringify({
          "@type": "Article",
          headline: "Public article",
          author: { name: "Writer" },
          publisher: { name: "Publisher" },
          datePublished: "2026-07-01",
        }),
      ),
    );
    expect(result.entities[0]).toMatchObject({
      types: ["Article"],
      headline: "Public article",
      authorNames: ["Writer"],
      publisherName: "Publisher",
      datePublished: "2026-07-01T00:00:00.000Z",
      sourceBlockIndex: 0,
    });
  });

  it("supports arrays and @graph", () => {
    const result = extractJsonLd(
      html(
        JSON.stringify([
          { "@type": "Organization", name: "Array Org" },
          {
            "@graph": [
              { "@type": "BlogPosting", headline: "Graph post" },
              { "@type": "WebPage", name: "Graph page" },
            ],
          },
        ]),
      ),
    );
    expect(result.entities.map((entity) => entity.types[0])).toEqual(
      expect.arrayContaining(["Organization", "BlogPosting", "WebPage"]),
    );
  });

  it("normalizes JobPosting fields without making job or buyer inferences", () => {
    const result = extractJsonLd(
      html(
        JSON.stringify({
          "@type": "JobPosting",
          name: "Video Editor",
          hiringOrganization: { name: "Studio" },
          employmentType: ["FULL_TIME", "CONTRACTOR"],
          validThrough: "2026-09-01",
          jobLocation: {
            name: "Dubai",
            address: {
              streetAddress: "1 Public Street",
              addressLocality: "Dubai",
              addressCountry: "AE",
            },
          },
        }),
      ),
    );
    expect(result.entities[0]).toMatchObject({
      types: ["JobPosting"],
      hiringOrganizationName: "Studio",
      employmentType: ["FULL_TIME", "CONTRACTOR"],
      validThrough: "2026-09-01T00:00:00.000Z",
      jobLocationText: ["Dubai"],
      address: {
        streetAddress: "1 Public Street",
        locality: "Dubai",
        country: "AE",
      },
    });
  });

  it.each([
    ["Organization", { organizationName: "Example" }],
    ["Corporation", { organizationName: "Example" }],
    ["LocalBusiness", { organizationName: "Example" }],
    ["Product", { price: "99", priceCurrency: "USD" }],
    ["SoftwareApplication", {}],
    ["Event", {}],
    ["FAQPage", {}],
    ["NewsArticle", {}],
  ])("recognizes %s", (type, expected) => {
    const result = extractJsonLd(
      html(
        JSON.stringify({
          "@type": type,
          name: "Example",
          offers: { price: 99, priceCurrency: "USD" },
        }),
      ),
    );
    expect(result.entities[0]).toMatchObject({ types: [type], ...expected });
  });

  it("skips unsupported types", () => {
    expect(extractJsonLd(html('{"@type":"Person","name":"Nope"}')).entities).toEqual([]);
  });

  it("continues after a malformed block", () => {
    const result = extractJsonLd(
      html("{broken", JSON.stringify({ "@type": "Organization", name: "Valid" })),
    );
    expect(result.entities).toHaveLength(1);
    expect(result.limitations.join(" ")).toMatch(/malformed/u);
  });

  it("skips an oversized block", () => {
    const result = extractJsonLdValues([
      { value: `{"@type":"Article","description":"${"x".repeat(263_000)}"}`, blockIndex: 0 },
    ]);
    expect(result.entities).toEqual([]);
    expect(result.limitations.join(" ")).toMatch(/256 KB/u);
  });

  it("caps normalized entities at 100", () => {
    const objects = Array.from({ length: 120 }, (_, index) => ({
      "@type": "Organization",
      name: `Organization ${String(index)}`,
    }));
    const result = extractJsonLd(html(JSON.stringify(objects)));
    expect(result.entities).toHaveLength(100);
    expect(result.limitations.join(" ")).toMatch(/limit of 100/u);
  });

  it("does not fetch @id or sameAs URLs", () => {
    const result = extractJsonLd(
      html(
        JSON.stringify({
          "@type": "Organization",
          "@id": "https://example.com/id",
          sameAs: ["https://other.example/profile"],
          name: "Static only",
        }),
      ),
    );
    expect(result.entities[0]).toMatchObject({
      id: "https://example.com/id",
      sameAs: ["https://other.example/profile"],
    });
  });
});
