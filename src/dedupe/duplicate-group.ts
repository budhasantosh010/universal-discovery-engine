import type { NormalizedDiscoveryResultV2 } from "../contracts/index.js";

export interface DuplicateGroupV1 {
  canonical: NormalizedDiscoveryResultV2;
  duplicateCount: number;
  duplicateSourceIds: string[];
}
