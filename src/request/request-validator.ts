import { DiscoveryRequestV1Schema, type DiscoveryRequestV1 } from "../contracts/index.js";

export function validateDiscoveryRequest(request: unknown): DiscoveryRequestV1 {
  return DiscoveryRequestV1Schema.parse(request);
}
