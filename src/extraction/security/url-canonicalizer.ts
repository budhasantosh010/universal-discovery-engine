import { domainToASCII } from "node:url";
import { ExtractionError } from "../fetch/extraction-error.js";

const MAXIMUM_URL_LENGTH = 4_096;
const TRACKING_PARAMETERS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "fbclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref_src",
]);

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
]);

function cleanHostname(hostname: string): string {
  return hostname
    .replace(/^\[|\]$/gu, "")
    .replace(/\.$/u, "")
    .toLowerCase();
}

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint < 32 || codePoint === 127) return true;
  }
  return false;
}

export function hostnameIsBlocked(hostname: string): boolean {
  const normalized = cleanHostname(hostname);
  return BLOCKED_HOSTS.has(normalized) || normalized.endsWith(".localhost");
}

export function canonicalizePublicUrl(value: string): string {
  if (value.length > MAXIMUM_URL_LENGTH) {
    throw new ExtractionError("URL_TOO_LONG", "The URL exceeds the 4,096-character limit.");
  }
  if (containsControlCharacter(value)) {
    throw new ExtractionError("URL_INVALID", "The URL contains control characters.");
  }
  if (/%(?![0-9a-fA-F]{2})/u.test(value)) {
    throw new ExtractionError("URL_INVALID", "The URL contains invalid percent encoding.");
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ExtractionError("URL_INVALID", "The URL is not a valid absolute URL.");
  }
  if (!(url.protocol === "http:" || url.protocol === "https:")) {
    throw new ExtractionError("URL_SCHEME_BLOCKED", "Only public HTTP and HTTPS URLs are allowed.");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new ExtractionError(
      "URL_CREDENTIALS_BLOCKED",
      "URLs containing credentials are blocked.",
    );
  }
  const asciiHostname = domainToASCII(cleanHostname(url.hostname));
  if (asciiHostname.length === 0) {
    throw new ExtractionError("URL_INVALID", "The URL hostname is invalid.");
  }
  if (hostnameIsBlocked(asciiHostname)) {
    throw new ExtractionError("URL_HOST_BLOCKED", "The destination hostname is not public.");
  }
  url.hostname = asciiHostname;
  url.hash = "";
  if (
    (url.protocol === "http:" && url.port === "80") ||
    (url.protocol === "https:" && url.port === "443")
  ) {
    url.port = "";
  }
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMETERS.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname.length === 0) url.pathname = "/";
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/u, "");
  const canonical = url.toString();
  if (canonical.length > MAXIMUM_URL_LENGTH) {
    throw new ExtractionError(
      "URL_TOO_LONG",
      "The canonical URL exceeds the 4,096-character limit.",
    );
  }
  return canonical;
}

export function publicUrlHostname(value: string): string {
  return cleanHostname(new URL(value).hostname);
}
