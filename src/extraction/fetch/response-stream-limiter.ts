import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { IncomingMessage } from "node:http";
import type { Readable } from "node:stream";
import { ExtractionError } from "./extraction-error.js";

function decodedStream(response: IncomingMessage): Readable {
  const encoding = response.headers["content-encoding"]?.toLowerCase().trim();
  if (encoding === "gzip" || encoding === "x-gzip") return response.pipe(createGunzip());
  if (encoding === "deflate") return response.pipe(createInflate());
  if (encoding === "br") return response.pipe(createBrotliDecompress());
  return response;
}

export async function readLimitedDecompressedBody(
  response: IncomingMessage,
  maximumBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const declared = Number(response.headers["content-length"] ?? "0");
  if (Number.isFinite(declared) && declared > maximumBytes) {
    response.destroy();
    throw new ExtractionError(
      "EXTRACTION_RESPONSE_TOO_LARGE",
      "The page exceeds the configured response-size limit.",
    );
  }
  const stream = decodedStream(response);
  const chunks: Buffer[] = [];
  let total = 0;
  const onAbort = () =>
    stream.destroy(new ExtractionError("EXTRACTION_CANCELLED", "Extraction was cancelled."));
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += bytes.byteLength;
      if (total > maximumBytes) {
        stream.destroy();
        throw new ExtractionError(
          "EXTRACTION_RESPONSE_TOO_LARGE",
          "The decompressed page exceeds the configured response-size limit.",
        );
      }
      chunks.push(bytes);
    }
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError(
      "EXTRACTION_HTTP_ERROR",
      "The response body could not be read safely.",
      {
        retryable: true,
      },
    );
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  return new Uint8Array(Buffer.concat(chunks));
}
