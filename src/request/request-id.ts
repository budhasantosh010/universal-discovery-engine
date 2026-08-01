import { createHash } from "node:crypto";
import type { DiscoveryRequestV1 } from "../contracts/index.js";

export function createStableRequestId(request: DiscoveryRequestV1): string {
  const canonical = JSON.stringify({ ...request, requestId: undefined });
  return `req_${createHash("sha256").update(canonical).digest("hex").slice(0, 16)}`;
}
