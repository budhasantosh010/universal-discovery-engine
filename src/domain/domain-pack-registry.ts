import type { DomainPackV1 } from "./domain-pack.js";
import { agriculturePack } from "./packs/agriculture.js";
import { bioSciencePack } from "./packs/bio-science.js";
import { constructionPack } from "./packs/construction.js";
import { contentProductionPack } from "./packs/content-production.js";
import { documentAutomationFunctionPack } from "./packs/document-automation-function.js";
import { genericBusinessPack } from "./packs/generic-business.js";
import { governmentProcurementPack } from "./packs/government-procurement.js";
import { newJerseyGeographyPack } from "./packs/new-jersey-geography.js";
import { operationsFunctionPack } from "./packs/operations-function.js";
import { realEstatePack } from "./packs/real-estate.js";
import { saasGtmPack } from "./packs/saas-gtm.js";
import { technologyFunctionPack } from "./packs/technology-function.js";

export const DEFAULT_DOMAIN_PACKS = [
  genericBusinessPack,
  contentProductionPack,
  saasGtmPack,
  constructionPack,
  agriculturePack,
  governmentProcurementPack,
  realEstatePack,
  bioSciencePack,
  technologyFunctionPack,
  operationsFunctionPack,
  newJerseyGeographyPack,
  documentAutomationFunctionPack,
];

export class DomainPackRegistry {
  private readonly packs = new Map<string, DomainPackV1>();

  constructor(packs: DomainPackV1[] = DEFAULT_DOMAIN_PACKS) {
    for (const pack of packs) this.register(pack);
  }

  register(pack: DomainPackV1): void {
    if (this.packs.has(pack.id)) throw new Error(`Duplicate domain pack: ${pack.id}`);
    this.packs.set(pack.id, pack);
  }

  get(id: string): DomainPackV1 | undefined {
    return this.packs.get(id);
  }

  require(id: string): DomainPackV1 {
    const pack = this.get(id);
    if (!pack) throw new Error(`Missing domain pack: ${id}`);
    return pack;
  }

  list(): DomainPackV1[] {
    return [...this.packs.values()];
  }
}
