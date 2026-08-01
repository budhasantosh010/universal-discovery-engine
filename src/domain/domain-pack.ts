import type { SignalIntent, SourceZone } from "../contracts/index.js";

export interface DomainPackV1 {
  id: string;
  label: string;
  packType: "industry" | "function" | "entity" | "geography" | "regulation" | "source" | "language";
  vocabulary: string[];
  entityTypes: string[];
  buyerTitles: string[];
  userTitles: string[];
  painKeywords: string[];
  buyingTriggerKeywords: string[];
  competitorKeywords: string[];
  workaroundKeywords: string[];
  exclusionKeywords: string[];
  preferredSourceZones: SourceZone[];
  riskySourceZones: SourceZone[];
  preferredSignalIntents: SignalIntent[];
  queryTemplates: Array<{
    id: string;
    signalIntent: SignalIntent;
    sourceZone: SourceZone;
    template: string;
  }>;
  notes: string[];
}
