import type { DomainContextV1 } from "../contracts/index.js";
import type { DomainPackV1 } from "./domain-pack.js";

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export function mergeDomainPacks(packs: DomainPackV1[]): DomainContextV1 {
  const warnings: string[] = [];
  const templates = new Map<string, DomainPackV1["queryTemplates"][number]>();

  for (const pack of packs) {
    for (const template of pack.queryTemplates) {
      const existing = templates.get(template.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(template)) {
        warnings.push(`Conflicting query template preserved from first pack: ${template.id}`);
        continue;
      }
      templates.set(template.id, template);
    }
  }

  return {
    packIds: packs.map((pack) => pack.id),
    vocabulary: unique(packs.flatMap((pack) => pack.vocabulary)),
    entityTypes: unique(packs.flatMap((pack) => pack.entityTypes)),
    buyerTitles: unique(packs.flatMap((pack) => pack.buyerTitles)),
    userTitles: unique(packs.flatMap((pack) => pack.userTitles)),
    painKeywords: unique(packs.flatMap((pack) => pack.painKeywords)),
    buyingTriggerKeywords: unique(packs.flatMap((pack) => pack.buyingTriggerKeywords)),
    competitorKeywords: unique(packs.flatMap((pack) => pack.competitorKeywords)),
    workaroundKeywords: unique(packs.flatMap((pack) => pack.workaroundKeywords)),
    exclusionKeywords: unique(packs.flatMap((pack) => pack.exclusionKeywords)),
    preferredSourceZones: unique(
      packs.flatMap((pack) => [
        ...pack.preferredSourceZones,
        ...pack.queryTemplates.map((template) => template.sourceZone),
      ]),
    ),
    riskySourceZones: unique(packs.flatMap((pack) => pack.riskySourceZones)),
    preferredSignalIntents: unique(packs.flatMap((pack) => pack.preferredSignalIntents)),
    queryTemplates: [...templates.values()],
    notes: packs.flatMap((pack) => pack.notes),
    warnings,
  };
}
