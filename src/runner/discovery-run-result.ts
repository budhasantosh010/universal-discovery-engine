import type { SearchResultsArtifactV2 } from "../contracts/index.js";
import type { ExecutionRecordV1 } from "../execution/index.js";

export interface DiscoveryRunResult {
  artifact: SearchResultsArtifactV2;
  executions: ExecutionRecordV1[];
  duplicateGroups: number;
  skippedTemplates: number;
}
