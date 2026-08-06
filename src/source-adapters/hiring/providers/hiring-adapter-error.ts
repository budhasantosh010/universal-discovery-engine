import { ProviderHttpError } from "../../../http/provider-http-error.js";
import type { HiringProviderIdV1 } from "../../contracts/hiring.js";

const PREFIX: Record<HiringProviderIdV1, string> = {
  greenhouse_public_jobs: "GREENHOUSE",
  ashby_public_jobs: "ASHBY",
  lever_public_jobs: "LEVER",
  workable_public_jobs: "WORKABLE",
  smartrecruiters_posting_api: "SMARTRECRUITERS",
  jobposting_jsonld: "JOBPOSTING_JSONLD",
  generic_careers_page: "GENERIC_CAREERS",
};

export class HiringAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly providerId: HiringProviderIdV1,
    readonly details: {
      statusCode?: number;
      retryable?: boolean;
      rateLimited?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "HiringAdapterError";
  }
}

export function mapHiringProviderError(
  providerId: HiringProviderIdV1,
  error: unknown,
): HiringAdapterError {
  if (error instanceof HiringAdapterError) return error;
  const prefix = PREFIX[providerId];
  if (error instanceof ProviderHttpError) {
    if (error.code === "PROVIDER_REQUEST_TIMEOUT") {
      return new HiringAdapterError(
        `${prefix}_TIMEOUT`,
        `${providerId} exceeded the configured timeout.`,
        providerId,
        { retryable: true },
      );
    }
    if (error.details.rateLimited || error.details.statusCode === 429) {
      return new HiringAdapterError(
        `${prefix}_RATE_LIMITED`,
        `${providerId} was rate limited.`,
        providerId,
        { statusCode: 429, retryable: true, rateLimited: true },
      );
    }
    if (error.details.statusCode === 404) {
      return new HiringAdapterError(
        `${prefix}_${providerId === "workable_public_jobs" ? "ACCOUNT" : providerId === "smartrecruiters_posting_api" ? "COMPANY" : "BOARD"}_NOT_FOUND`,
        `${providerId} target was not found.`,
        providerId,
        { statusCode: 404 },
      );
    }
    if (error.details.statusCode === 401 || error.details.statusCode === 403) {
      return new HiringAdapterError(
        providerId === "smartrecruiters_posting_api"
          ? "SMARTRECRUITERS_AUTH_FAILED"
          : `${prefix}_HTTP_ERROR`,
        `${providerId} denied the request.`,
        providerId,
        { statusCode: error.details.statusCode },
      );
    }
    if (
      error.code === "PROVIDER_RESPONSE_SCHEMA_MISMATCH" ||
      error.code === "PROVIDER_RESPONSE_INVALID_JSON"
    ) {
      return new HiringAdapterError(
        `${prefix}_SCHEMA_DRIFT`,
        `${providerId} returned an unexpected response shape.`,
        providerId,
      );
    }
    if (error.code === "PROVIDER_RESPONSE_TOO_LARGE") {
      return new HiringAdapterError(
        `${prefix}_RESPONSE_TOO_LARGE`,
        `${providerId} exceeded the response-size limit.`,
        providerId,
      );
    }
    return new HiringAdapterError(
      `${prefix}_HTTP_ERROR`,
      `${providerId} request failed.`,
      providerId,
      {
        ...(error.details.statusCode === undefined ? {} : { statusCode: error.details.statusCode }),
        retryable: error.details.retryable,
        rateLimited: error.details.rateLimited,
      },
    );
  }
  return new HiringAdapterError(
    `${prefix}_HTTP_ERROR`,
    `${providerId} request failed.`,
    providerId,
  );
}
