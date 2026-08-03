import { ProviderHttpError } from "../../http/index.js";

export function mappedProviderErrorCode(
  provider: "SEARXNG" | "DDG" | "STARTPAGE",
  error: unknown,
): string {
  if (!(error instanceof ProviderHttpError)) return `${provider}_FAILURE`;
  if (error.code === "PROVIDER_REQUEST_TIMEOUT") return `${provider}_TIMEOUT`;
  if (error.code === "PROVIDER_RATE_LIMITED") return `${provider}_RATE_LIMITED`;
  if (error.code === "PROVIDER_RESPONSE_TOO_LARGE") {
    return provider === "DDG"
      ? "DDG_RESPONSE_TOO_LARGE"
      : provider === "STARTPAGE"
        ? "STARTPAGE_RESPONSE_TOO_LARGE"
        : "FREE_SEARCH_RESPONSE_TOO_LARGE";
  }
  if (error.code === "PROVIDER_RESPONSE_INVALID_JSON") return "SEARXNG_INVALID_JSON";
  if (error.code === "PROVIDER_RESPONSE_SCHEMA_MISMATCH") {
    return provider === "SEARXNG" ? "SEARXNG_SCHEMA_DRIFT" : `${provider}_SCHEMA_DRIFT`;
  }
  if (error.code === "PROVIDER_RESPONSE_CONTENT_TYPE_INVALID") {
    return provider === "SEARXNG" ? "SEARXNG_JSON_DISABLED" : `${provider}_INVALID_HTML`;
  }
  if (error.code === "PROVIDER_NETWORK_FAILURE") {
    return provider === "SEARXNG" ? "SEARXNG_CONNECTION_REFUSED" : `${provider}_HTTP_ERROR`;
  }
  if (error.code === "PROVIDER_HTTP_STATUS") return `${provider}_HTTP_ERROR`;
  if (error.code === "PROVIDER_REQUEST_ABORTED") return "PROVIDER_REQUEST_ABORTED";
  return error.code;
}
