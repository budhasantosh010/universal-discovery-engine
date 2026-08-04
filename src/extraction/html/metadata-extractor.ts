import type { HTMLElement } from "node-html-parser";
import type { JsonLdEntityV1, PageMetadataV1 } from "../contracts/index.js";

function clean(value: string | undefined, maximum = 5_000): string | undefined {
  const normalized = value?.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, maximum) : undefined;
}

function meta(root: HTMLElement, key: string): string | undefined {
  const escaped = key.replace(/'/gu, "\\'");
  return clean(
    root.querySelector(`meta[property='${escaped}']`)?.getAttribute("content") ??
      root.querySelector(`meta[name='${escaped}']`)?.getAttribute("content"),
  );
}

function isoDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function absoluteUrl(value: string | undefined, finalUrl: string): string | undefined {
  if (value === undefined) return undefined;
  try {
    const url = new URL(value, finalUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export async function extractPageMetadata(
  root: HTMLElement,
  finalUrl: string,
  structuredData: JsonLdEntityV1[],
  validateCanonical: (value: string) => Promise<string | undefined>,
): Promise<PageMetadataV1 | undefined> {
  const jsonLdArticle = structuredData.find((entity) =>
    entity.types.some((type) =>
      ["Article", "NewsArticle", "BlogPosting", "WebPage"].includes(type),
    ),
  );
  const ogTitle = meta(root, "og:title");
  const documentTitle = clean(root.querySelector("title")?.textContent, 2_000);
  const headingTitle = clean(root.querySelector("h1")?.textContent, 2_000);
  const title = ogTitle ?? documentTitle ?? headingTitle;
  const standardDescription = meta(root, "description");
  const ogDescription = meta(root, "og:description");
  const paragraphDescription = clean(root.querySelector("article p, main p, p")?.textContent);
  const description = standardDescription ?? ogDescription ?? paragraphDescription;
  const ogUrl = absoluteUrl(meta(root, "og:url"), finalUrl);
  const linkedCanonical = absoluteUrl(
    root.querySelector("link[rel='canonical']")?.getAttribute("href"),
    finalUrl,
  );
  const canonicalUrl = await validateCanonical(linkedCanonical ?? ogUrl ?? finalUrl);
  const publisherName = structuredData.find(
    (entity) => entity.publisherName !== undefined,
  )?.publisherName;
  const standardAuthor = meta(root, "author");
  const articleAuthor = meta(root, "article:author");
  const author = standardAuthor ?? articleAuthor ?? jsonLdArticle?.authorNames?.[0];
  const ogSiteName = meta(root, "og:site_name");
  const siteName = ogSiteName ?? publisherName ?? new URL(finalUrl).hostname;
  const language = clean(root.querySelector("html")?.getAttribute("lang"), 50);
  const publishedAt =
    jsonLdArticle?.datePublished ??
    isoDate(meta(root, "article:published_time")) ??
    isoDate(meta(root, "date"));
  const modifiedAt =
    jsonLdArticle?.dateModified ??
    isoDate(meta(root, "article:modified_time")) ??
    isoDate(meta(root, "last-modified"));
  const ogType = meta(root, "og:type");
  const imageUrl = absoluteUrl(meta(root, "og:image"), finalUrl);
  const openGraphUrl = ogUrl;
  const openGraph = {
    ...(ogTitle === undefined ? {} : { title: ogTitle }),
    ...(ogDescription === undefined ? {} : { description: ogDescription }),
    ...(ogType === undefined ? {} : { type: ogType }),
    ...(openGraphUrl === undefined ? {} : { url: openGraphUrl }),
    ...(ogSiteName === undefined ? {} : { siteName: ogSiteName }),
    ...(imageUrl === undefined ? {} : { imageUrl }),
  };
  const twitterCardValue = meta(root, "twitter:card");
  const twitterTitle = meta(root, "twitter:title");
  const twitterDescription = meta(root, "twitter:description");
  const twitterCard = {
    ...(twitterCardValue === undefined ? {} : { card: twitterCardValue }),
    ...(twitterTitle === undefined ? {} : { title: twitterTitle }),
    ...(twitterDescription === undefined ? {} : { description: twitterDescription }),
  };
  const metadata: PageMetadataV1 = {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(canonicalUrl === undefined ? {} : { canonicalUrl }),
    ...(author === undefined ? {} : { author }),
    ...(siteName.length === 0 ? {} : { siteName }),
    ...(language === undefined ? {} : { language }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(modifiedAt === undefined ? {} : { modifiedAt }),
    ...(Object.keys(openGraph).length === 0 ? {} : { openGraph }),
    ...(Object.keys(twitterCard).length === 0 ? {} : { twitterCard }),
  };
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}
