import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";
import type { HiringProviderIdV1 } from "../../contracts/hiring.js";

export interface DetectedAtsUrl {
  providerId: HiringProviderIdV1;
  canonicalUrl: string;
  boardSlug?: string;
  providerRegion?: string;
}

function pathSegments(url: URL): string[] {
  return url.pathname
    .split("/")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function detectAtsUrl(value: string): DetectedAtsUrl | undefined {
  let canonicalUrl: string;
  try {
    canonicalUrl = canonicalizePublicUrl(value);
  } catch {
    return undefined;
  }
  const url = new URL(canonicalUrl);
  const hostname = url.hostname.toLowerCase();
  const segments = pathSegments(url);

  if (["boards.greenhouse.io", "job-boards.greenhouse.io"].includes(hostname)) {
    const boardSlug = segments[0];
    return boardSlug === undefined
      ? undefined
      : { providerId: "greenhouse_public_jobs", canonicalUrl, boardSlug };
  }
  if (hostname === "boards-api.greenhouse.io") {
    const boardIndex = segments.indexOf("boards");
    const boardSlug = boardIndex >= 0 ? segments[boardIndex + 1] : undefined;
    return boardSlug === undefined
      ? undefined
      : { providerId: "greenhouse_public_jobs", canonicalUrl, boardSlug };
  }
  if (hostname === "jobs.ashbyhq.com") {
    const boardSlug = segments[0];
    return boardSlug === undefined
      ? undefined
      : { providerId: "ashby_public_jobs", canonicalUrl, boardSlug };
  }
  if (hostname === "api.ashbyhq.com") {
    const boardIndex = segments.indexOf("job-board");
    const boardSlug = boardIndex >= 0 ? segments[boardIndex + 1] : undefined;
    return boardSlug === undefined
      ? undefined
      : { providerId: "ashby_public_jobs", canonicalUrl, boardSlug };
  }
  if (["jobs.lever.co", "api.lever.co", "jobs.eu.lever.co", "api.eu.lever.co"].includes(hostname)) {
    const postingsIndex = segments.indexOf("postings");
    const boardSlug = postingsIndex >= 0 ? segments[postingsIndex + 1] : segments[0];
    return boardSlug === undefined
      ? undefined
      : {
          providerId: "lever_public_jobs",
          canonicalUrl,
          boardSlug,
          providerRegion: hostname.includes(".eu.") ? "eu" : "global",
        };
  }
  if (hostname === "apply.workable.com" || hostname === "www.workable.com") {
    const accountsIndex = segments.indexOf("accounts");
    const boardSlug = accountsIndex >= 0 ? segments[accountsIndex + 1] : segments[0];
    return boardSlug === undefined
      ? undefined
      : { providerId: "workable_public_jobs", canonicalUrl, boardSlug };
  }
  if (hostname === "careers.smartrecruiters.com") {
    const boardSlug = segments[0];
    return boardSlug === undefined
      ? undefined
      : { providerId: "smartrecruiters_posting_api", canonicalUrl, boardSlug };
  }
  if (hostname === "api.smartrecruiters.com") {
    const companyIndex = segments.indexOf("companies");
    const boardSlug = companyIndex >= 0 ? segments[companyIndex + 1] : undefined;
    return boardSlug === undefined
      ? undefined
      : { providerId: "smartrecruiters_posting_api", canonicalUrl, boardSlug };
  }
  return undefined;
}

export function isCareersLikeUrl(value: string): boolean {
  try {
    const url = new URL(canonicalizePublicUrl(value));
    return /(?:^|[-_/])(careers?|jobs?|join-us|open-positions|vacancies)(?:[-_/]|$)/iu.test(
      `${url.hostname}${url.pathname}`,
    );
  } catch {
    return false;
  }
}
