import { request as httpRequest, type IncomingHttpHeaders, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { performance } from "node:perf_hooks";
import { ExtractionError } from "../fetch/extraction-error.js";
import { readLimitedDecompressedBody } from "../fetch/response-stream-limiter.js";
import { normalizeRemoteAddress } from "./ip-range-policy.js";
import type { ValidatedPublicUrl } from "./url-safety-validator.js";

export interface SafeConnectorRequest {
  destination: ValidatedPublicUrl;
  headers: Readonly<Record<string, string>>;
  timeoutMs: number;
  maximumBytes: number;
  signal?: AbortSignal;
  addressIndex?: number;
}

export interface SafeConnectorResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Uint8Array;
  durationMs: number;
}

export interface SafePublicConnector {
  request(input: SafeConnectorRequest): Promise<SafeConnectorResponse>;
}

function pinnedLookup(address: string, family: 4 | 6): LookupFunction {
  return ((
    _hostname: string,
    options: { all?: boolean } | number,
    callback: (
      error: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void,
  ) => {
    if (typeof options === "object" && options.all === true) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  }) as LookupFunction;
}

export function assertPinnedRemoteAddress(
  remoteAddress: string | undefined,
  pinnedAddress: string,
): void {
  if (
    remoteAddress === undefined ||
    normalizeRemoteAddress(remoteAddress) !== normalizeRemoteAddress(pinnedAddress)
  ) {
    throw new ExtractionError(
      "REMOTE_ADDRESS_MISMATCH",
      "The connected address did not match the DNS-pinned public destination.",
    );
  }
}

function safeNetworkError(error: unknown): ExtractionError {
  if (error instanceof ExtractionError) return error;
  const rawCode =
    error !== null && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  const code = typeof rawCode === "string" ? rawCode : "";
  const retryable = new Set([
    "ECONNRESET",
    "ECONNREFUSED",
    "EAI_AGAIN",
    "ENETUNREACH",
    "ETIMEDOUT",
    "EPIPE",
  ]).has(code);
  return new ExtractionError(
    retryable ? "EXTRACTION_HTTP_ERROR" : "EXTRACTION_INTERNAL_INVARIANT_FAILED",
    retryable
      ? "The public page connection failed temporarily."
      : "The safe public connection could not be completed.",
    { retryable },
  );
}

export class NodeSafePublicConnector implements SafePublicConnector {
  async request(input: SafeConnectorRequest): Promise<SafeConnectorResponse> {
    const started = performance.now();
    const selected =
      input.destination.addresses[(input.addressIndex ?? 0) % input.destination.addresses.length];
    if (selected === undefined) {
      throw new ExtractionError(
        "DNS_RESOLUTION_FAILED",
        "No approved public address is available.",
      );
    }
    const url = input.destination.url;
    const options: RequestOptions = {
      protocol: url.protocol,
      hostname: input.destination.hostname,
      port: url.port.length > 0 ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: { ...input.headers, Host: url.host },
      lookup: pinnedLookup(selected.address, selected.family),
      agent: false,
      ...(url.protocol === "https:" ? { servername: input.destination.hostname } : {}),
    };

    return await new Promise<SafeConnectorResponse>((resolveResponse, rejectResponse) => {
      const requestFunction = url.protocol === "https:" ? httpsRequest : httpRequest;
      const request = requestFunction(options);
      let settled = false;
      let timedOut = false;
      const finishReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        rejectResponse(safeNetworkError(error));
      };
      const timer = setTimeout(() => {
        timedOut = true;
        request.destroy(
          new ExtractionError(
            "EXTRACTION_TIMEOUT",
            "The public page exceeded the configured timeout.",
            { retryable: true },
          ),
        );
      }, input.timeoutMs);
      const onAbort = () =>
        request.destroy(new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled."));
      input.signal?.addEventListener("abort", onAbort, { once: true });

      request.once("socket", (socket) => {
        const event = url.protocol === "https:" ? "secureConnect" : "connect";
        socket.once(event, () => {
          try {
            assertPinnedRemoteAddress(socket.remoteAddress, selected.address);
          } catch (error) {
            request.destroy(error instanceof Error ? error : undefined);
          }
        });
      });

      request.once("response", (response) => {
        void (async () => {
          try {
            const body = await readLimitedDecompressedBody(
              response,
              input.maximumBytes,
              input.signal,
            );
            if (settled) return;
            settled = true;
            resolveResponse({
              statusCode: response.statusCode ?? 0,
              headers: response.headers,
              body,
              durationMs: Math.max(0, Math.round(performance.now() - started)),
            });
          } catch (error) {
            finishReject(error);
          } finally {
            clearTimeout(timer);
            input.signal?.removeEventListener("abort", onAbort);
          }
        })();
      });
      request.once("error", (error) => {
        clearTimeout(timer);
        input.signal?.removeEventListener("abort", onAbort);
        if (timedOut && !(error instanceof ExtractionError)) {
          finishReject(
            new ExtractionError(
              "EXTRACTION_TIMEOUT",
              "The public page exceeded the configured timeout.",
              {
                retryable: true,
              },
            ),
          );
          return;
        }
        finishReject(error);
      });
      request.end();
    });
  }
}
