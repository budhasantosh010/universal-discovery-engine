import type {
  ProviderCategory,
  RawSearchResultV1,
  SearchExecutionPlanV1,
} from "../contracts/index.js";
import type { ProviderCapabilityV1 } from "./provider-capability.js";

export interface DiscoveryProvider {
  id: string;
  category: ProviderCategory;
  capabilities: ProviderCapabilityV1;
  search(input: {
    plan: SearchExecutionPlanV1;
    signal?: AbortSignal;
  }): Promise<RawSearchResultV1[]>;
}
