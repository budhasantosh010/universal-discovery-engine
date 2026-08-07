const SUBREDDIT = /^[A-Za-z0-9_]{2,21}$/u;
const POST_PATH = /^\/r\/([A-Za-z0-9_]{2,21})\/comments\/([A-Za-z0-9]+)(?:\/[^/?#]*)?\/?$/iu;
const COMMENT_PATH =
  /^\/r\/([A-Za-z0-9_]{2,21})\/comments\/([A-Za-z0-9]+)(?:\/[^/?#]*)?\/([A-Za-z0-9]+)\/?$/iu;
const SAFETY_NAME =
  /(?:^|_)(?:nsfw|porn|porno|xxx|sex|sexual|gonewild|hentai|onlyfans|selfharm|suicide|suicidal)(?:$|_)/iu;

export function validSubredditName(value: string): boolean {
  return SUBREDDIT.test(value);
}
export function normalizeSubredditName(value: string): string | undefined {
  const normalized = value.trim().replace(/^r\//iu, "");
  return validSubredditName(normalized) ? normalized : undefined;
}
export function subredditSafetyExcluded(value: string): boolean {
  return SAFETY_NAME.test(value);
}

export function canonicalRedditThreadUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value, "https://www.reddit.com");
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (host !== "reddit.com" && host !== "www.reddit.com" && host !== "old.reddit.com")
    return undefined;
  const match = POST_PATH.exec(url.pathname);
  if (match?.[1] === undefined || match[2] === undefined) return undefined;
  return `https://www.reddit.com/r/${match[1]}/comments/${match[2].toLowerCase()}/`;
}

export function redditPostRef(value: string): { subreddit: string; postId: string } | undefined {
  const canonical = canonicalRedditThreadUrl(value);
  if (canonical === undefined) return undefined;
  const match = POST_PATH.exec(new URL(canonical).pathname);
  return match?.[1] !== undefined && match[2] !== undefined
    ? { subreddit: match[1], postId: match[2].toLowerCase() }
    : undefined;
}

export function canonicalRedditCommentUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value, "https://www.reddit.com");
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (!["reddit.com", "www.reddit.com", "old.reddit.com"].includes(host)) return undefined;
  const match = COMMENT_PATH.exec(url.pathname);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined)
    return undefined;
  return `https://www.reddit.com/r/${match[1]}/comments/${match[2].toLowerCase()}/_/${match[3].toLowerCase()}/`;
}

export function subredditFromRedditUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!/[.]?reddit\.com$/iu.test(url.hostname)) return undefined;
    const match = /^\/r\/([A-Za-z0-9_]{2,21})(?:\/|$)/iu.exec(url.pathname);
    return match?.[1];
  } catch {
    return undefined;
  }
}
