import type {
  DiscoveryRequestV1,
  DomainContextV1,
  SearchSubproblemV1,
  SignalIntent,
} from "../contracts/index.js";
import { buildFalsificationPlan } from "./falsification-planner.js";
import { renderQueryTemplate } from "./query-template-renderer.js";

export interface GeneratedQuery {
  query: string;
  templateId: string;
  signalIntent: DomainContextV1["preferredSignalIntents"][number];
  sourceZone: DomainContextV1["preferredSourceZones"][number];
  negative: boolean;
}

export interface QueryGenerationResult {
  queries: GeneratedQuery[];
  skippedTemplates: Array<{ templateId: string; unresolved: string[] }>;
}

function allowedSignalIntents(subproblem: SearchSubproblemV1): SignalIntent[] {
  if (subproblem.signalIntent === "complaint") {
    return ["complaint", "manual_workaround", "competitor_switching", "recommendation_request"];
  }
  if (subproblem.signalIntent === "hiring") return ["hiring", "procurement"];
  return [subproblem.signalIntent];
}

export function generateQueries(
  request: DiscoveryRequestV1,
  subproblem: SearchSubproblemV1,
  context: DomainContextV1,
  maximumQueries: number,
): QueryGenerationResult {
  const subject = request.subject.name ?? request.subject.description;
  const variables = {
    subject,
    buyer: request.buyerHypotheses?.[0] ?? context.entityTypes[0] ?? "organization",
    pain: context.painKeywords[0],
    competitor: context.competitorKeywords[0],
    workaround: context.workaroundKeywords[0],
    country: request.geography?.country ?? "global",
    region: request.geography?.region ?? request.geography?.country ?? "global",
    city: request.geography?.city ?? request.geography?.region ?? "global",
    signal: context.buyingTriggerKeywords[0] ?? subproblem.signalIntent,
  };
  const skippedTemplates: QueryGenerationResult["skippedTemplates"] = [];
  const queries: GeneratedQuery[] = [];
  const allowedIntents = allowedSignalIntents(subproblem);

  for (const template of context.queryTemplates) {
    if (!allowedIntents.includes(template.signalIntent)) continue;
    const rendered = renderQueryTemplate(template.template, variables);
    if (!rendered.query) {
      skippedTemplates.push({ templateId: template.id, unresolved: rendered.unresolved });
      continue;
    }
    queries.push({
      query: rendered.query,
      templateId: template.id,
      signalIntent: template.signalIntent,
      sourceZone: template.sourceZone,
      negative: false,
    });
  }

  if (subproblem.negative) {
    for (const [index, query] of buildFalsificationPlan(
      subject,
      request.buyerHypotheses ?? context.entityTypes,
    ).negativeQueries.entries()) {
      queries.push({
        query,
        templateId: `falsification-${String(index + 1)}`,
        signalIntent: "negative_evidence",
        sourceZone: "company_websites",
        negative: true,
      });
    }
  }

  const deduped = [...new Map(queries.map((item) => [item.query.toLowerCase(), item])).values()];
  return { queries: deduped.slice(0, maximumQueries), skippedTemplates };
}
