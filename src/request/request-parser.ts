import { DiscoveryRequestV1Schema, type DiscoveryRequestV1 } from "../contracts/index.js";

export function parseDiscoveryRequest(input: unknown): DiscoveryRequestV1 {
  return DiscoveryRequestV1Schema.parse(input);
}
