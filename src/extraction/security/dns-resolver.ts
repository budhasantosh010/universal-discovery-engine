import { lookup } from "node:dns/promises";
import { ExtractionError } from "../fetch/extraction-error.js";
import { assertPublicIpAddress } from "./ip-range-policy.js";

export interface ResolvedPublicAddress {
  address: string;
  family: 4 | 6;
}

export interface ExtractionDnsResolver {
  resolve(hostname: string, signal?: AbortSignal): Promise<ResolvedPublicAddress[]>;
}

async function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) return await promise;
  if (signal.aborted)
    throw new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled.");
  return await Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      signal.addEventListener(
        "abort",
        () => reject(new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled.")),
        { once: true },
      );
    }),
  ]);
}

export class NodeExtractionDnsResolver implements ExtractionDnsResolver {
  async resolve(hostname: string, signal?: AbortSignal): Promise<ResolvedPublicAddress[]> {
    let records: Array<{ address: string; family: 4 | 6 }>;
    try {
      records = (await abortable(
        lookup(hostname, { all: true, verbatim: true }),
        signal,
      )) as Array<{ address: string; family: 4 | 6 }>;
    } catch (error) {
      if (error instanceof ExtractionError) throw error;
      throw new ExtractionError(
        "DNS_RESOLUTION_FAILED",
        "The destination hostname could not be resolved.",
        {
          retryable: true,
        },
      );
    }
    if (records.length === 0) {
      throw new ExtractionError(
        "DNS_RESOLUTION_FAILED",
        "The destination hostname resolved to no addresses.",
        {
          retryable: true,
        },
      );
    }
    const approved = records.map((record) => ({
      address: record.address,
      family: record.family,
    }));
    for (const record of approved) assertPublicIpAddress(record.address);
    return [
      ...new Map(
        approved.map((record) => [`${String(record.family)}:${record.address}`, record]),
      ).values(),
    ].sort(
      (left, right) => left.family - right.family || left.address.localeCompare(right.address),
    );
  }
}
