import type { DiscoveryRequestV1, SearchSubproblemV1 } from "../contracts/index.js";
import { createStableRequestId } from "./request-id.js";
import { normalizeDiscoveryRequest } from "./request-normalizer.js";
import { parseDiscoveryRequest } from "./request-parser.js";
import { generateSubproblems } from "./subproblem-generator.js";

export interface DiscoveryRequestIR {
  request: DiscoveryRequestV1 & { requestId: string };
  originalDescription: string;
  subproblems: SearchSubproblemV1[];
}

function readOriginalDescription(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || !("description" in input)) return undefined;
  const description = (input as { description?: unknown }).description;
  return typeof description === "string" ? description : undefined;
}

export function compileDiscoveryRequest(input: unknown): DiscoveryRequestIR {
  const originalDescription = readOriginalDescription(input);
  const parsed = parseDiscoveryRequest(input);
  const normalized = normalizeDiscoveryRequest(parsed);
  const requestId = normalized.requestId ?? createStableRequestId(normalized);
  const request = { ...normalized, requestId };
  return {
    request,
    originalDescription: originalDescription ?? parsed.description,
    subproblems: generateSubproblems(request),
  };
}
