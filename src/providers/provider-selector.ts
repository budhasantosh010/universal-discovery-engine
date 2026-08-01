import type { SearchExecutionPlanV1 } from "../contracts/index.js";
import type { DiscoveryProvider } from "./discovery-provider.js";
import { ProviderError } from "./provider-error.js";
import type { ProviderRegistry } from "./provider-registry.js";

function categoryOrder(preference: SearchExecutionPlanV1["providerPreference"]): string[] {
  if (preference === "fixture_only") return ["fixture"];
  if (preference === "free_first") return ["free"];
  if (preference === "paid_allowed") return ["free", "paid"];
  if (preference === "paid_only") return ["paid"];
  return ["manual"];
}

export function selectProvider(
  plan: SearchExecutionPlanV1,
  registry: ProviderRegistry,
): DiscoveryProvider {
  const allowedCategories = categoryOrder(plan.providerPreference);
  const compatible = registry
    .list()
    .filter(
      (provider) =>
        allowedCategories.includes(provider.category) &&
        provider.capabilities.sourceZones.includes(plan.sourceZone) &&
        provider.capabilities.searchMethods.includes(plan.searchMethod),
    )
    .sort(
      (left, right) =>
        allowedCategories.indexOf(left.category) - allowedCategories.indexOf(right.category) ||
        left.id.localeCompare(right.id),
    );

  const selected = compatible[0];
  if (!selected) {
    throw new ProviderError(
      "NO_COMPATIBLE_PROVIDER",
      `No compatible ${plan.providerPreference} provider for ${plan.sourceZone}/${plan.searchMethod}`,
    );
  }
  return selected;
}
