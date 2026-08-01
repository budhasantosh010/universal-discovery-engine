import type { DomainPackV1 } from "../domain/domain-pack.js";

export interface DomainContextV1 {
  packIds: string[];
  vocabulary: string[];
  entityTypes: string[];
  buyerTitles: string[];
  userTitles: string[];
  painKeywords: string[];
  buyingTriggerKeywords: string[];
  competitorKeywords: string[];
  workaroundKeywords: string[];
  exclusionKeywords: string[];
  preferredSourceZones: DomainPackV1["preferredSourceZones"];
  riskySourceZones: DomainPackV1["riskySourceZones"];
  preferredSignalIntents: DomainPackV1["preferredSignalIntents"];
  queryTemplates: DomainPackV1["queryTemplates"];
  notes: string[];
  warnings: string[];
}
