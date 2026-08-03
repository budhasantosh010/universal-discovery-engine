import type { ProviderPolicyTraceV1, SearchResultsArtifactV2 } from "../contracts/index.js";
import type { ExecutionRecordV1, LiveProviderExecutionRecordV1 } from "../execution/index.js";

export interface DiscoveryRunResult {
  artifact: SearchResultsArtifactV2;
  executions: ExecutionRecordV1[];
  providerExecutions: LiveProviderExecutionRecordV1[];
  policyTrace?: ProviderPolicyTraceV1;
  duplicateGroups: number;
  skippedTemplates: number;
}
