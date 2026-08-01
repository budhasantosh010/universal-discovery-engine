import type { DomainContextV1, SearchExecutionPlanV1, SourceZone } from "../contracts/index.js";
import type { DiscoveryRequestIR } from "../request/index.js";
import { generateQueries } from "./query-generator.js";
import { planSearchDepth } from "./search-depth-planner.js";
import { planSearchMethod } from "./search-method-planner.js";
import { buildStopPolicy } from "./stop-policy-builder.js";

export interface SearchPlanBuildResult {
  plans: SearchExecutionPlanV1[];
  skippedTemplates: Array<{ templateId: string; unresolved: string[] }>;
  skippedSourceZones: Array<{ sourceZone: SourceZone; reason: string }>;
}

export function buildSearchPlans(
  ir: DiscoveryRequestIR,
  context: DomainContextV1,
  availableSourceZones?: SourceZone[],
): SearchPlanBuildResult {
  const stopPolicy = buildStopPolicy(ir.request);
  const plans: SearchExecutionPlanV1[] = [];
  const planKeys = new Set<string>();
  const skippedTemplates: SearchPlanBuildResult["skippedTemplates"] = [];
  const skippedSourceZones = new Map<SourceZone, string>();

  for (const subproblem of ir.subproblems) {
    const generated = generateQueries(ir.request, subproblem, context, stopPolicy.maximumQueries);
    skippedTemplates.push(...generated.skippedTemplates);

    for (const query of generated.queries) {
      if (availableSourceZones && !availableSourceZones.includes(query.sourceZone)) {
        skippedSourceZones.set(
          query.sourceZone,
          "No compiled Source Atlas entry supports this source zone.",
        );
        continue;
      }

      const searchMethod = planSearchMethod(query.sourceZone);
      const planKey = [
        query.query.toLowerCase(),
        query.sourceZone,
        searchMethod,
        query.signalIntent,
      ].join("|");
      if (planKeys.has(planKey)) continue;
      planKeys.add(planKey);

      plans.push({
        id: `${ir.request.requestId}_plan_${String(plans.length + 1)}`,
        requestId: ir.request.requestId,
        subproblemId: subproblem.id,
        discoveryGoal: ir.request.goal,
        query: query.query,
        sourceZone: query.sourceZone,
        searchMethod,
        signalIntent: query.signalIntent,
        searchDepth: planSearchDepth(ir.request),
        providerPreference: ir.request.providerPreference,
        domainPackIds: context.packIds,
        maximumResults: Math.min(stopPolicy.maximumResults, 20),
        stopPolicy,
        ...(ir.request.geography
          ? {
              geography: {
                ...(ir.request.geography.country ? { country: ir.request.geography.country } : {}),
                ...(ir.request.geography.region ? { region: ir.request.geography.region } : {}),
                ...(ir.request.geography.city ? { city: ir.request.geography.city } : {}),
              },
            }
          : {}),
        ...(ir.request.languages ? { languages: ir.request.languages } : {}),
        negative: query.negative,
      });
    }
  }

  return {
    plans: plans.slice(0, stopPolicy.maximumQueries),
    skippedTemplates,
    skippedSourceZones: [...skippedSourceZones].map(([sourceZone, reason]) => ({
      sourceZone,
      reason,
    })),
  };
}
