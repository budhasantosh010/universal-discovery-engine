import { domainToASCII } from "node:url";
import { canonicalizePublicUrl } from "../../../extraction/security/url-canonicalizer.js";

const COMMON_TWO_LABEL_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "com.br",
  "com.mx",
  "co.jp",
  "co.kr",
  "com.sg",
  "com.hk",
  "co.in",
  "com.cn",
  "com.tw",
  "co.za",
  "com.tr",
  "com.ar",
]);

const GENERIC_DIRECTORY_HOSTS = new Set([
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "monster.com",
  "wellfound.com",
  "builtin.com",
  "careerbuilder.com",
  "simplyhired.com",
]);

export function normalizedHostname(value: string): string {
  const source = value.includes("://") ? new URL(canonicalizePublicUrl(value)).hostname : value;
  return domainToASCII(
    source
      .replace(/^\[|\]$/gu, "")
      .replace(/\.$/u, "")
      .toLowerCase(),
  );
}

export function registrableDomain(value: string): string {
  const hostname = normalizedHostname(value);
  const labels = hostname.split(".").filter(Boolean);
  if (labels.length <= 2) return hostname;
  const suffix = labels.slice(-2).join(".");
  return COMMON_TWO_LABEL_SUFFIXES.has(suffix)
    ? labels.slice(-3).join(".")
    : labels.slice(-2).join(".");
}

export function sameRegistrableDomain(left: string, right: string): boolean {
  return registrableDomain(left) === registrableDomain(right);
}

export function isGenericDirectoryDomain(value: string): boolean {
  const domain = registrableDomain(value);
  return GENERIC_DIRECTORY_HOSTS.has(domain);
}

export function domainLooksOfficial(input: {
  candidateUrl: string;
  claimedDomain?: string;
  companyName?: string;
}): { accepted: boolean; confidence: number; reasons: string[] } {
  const reasons: string[] = [];
  const candidateDomain = registrableDomain(input.candidateUrl);
  if (isGenericDirectoryDomain(candidateDomain)) {
    return {
      accepted: false,
      confidence: 0.1,
      reasons: ["The candidate is a generic directory domain."],
    };
  }
  let confidence = 0.35;
  if (
    input.claimedDomain !== undefined &&
    sameRegistrableDomain(candidateDomain, input.claimedDomain)
  ) {
    confidence += 0.45;
    reasons.push("Candidate and claimed company domain share the same registrable domain.");
  }
  if (input.companyName !== undefined) {
    const companyToken = input.companyName.toLowerCase().replace(/[^a-z0-9]+/gu, "");
    const hostToken = candidateDomain.split(".")[0]?.replace(/[^a-z0-9]+/gu, "") ?? "";
    if (
      companyToken.length >= 3 &&
      (companyToken.includes(hostToken) || hostToken.includes(companyToken))
    ) {
      confidence += 0.15;
      reasons.push("The company name and registrable-domain label are consistent.");
    }
  }
  return { accepted: confidence >= 0.6, confidence: Math.min(1, confidence), reasons };
}
