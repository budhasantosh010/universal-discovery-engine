import type { SignalIntent, SourceZone } from "../../contracts/index.js";

export interface FixtureCatalogRecord {
  id: string;
  domainPackId: string;
  sourceZone: SourceZone;
  signalIntent: SignalIntent;
  title: string;
  snippet: string;
  url: string;
  authorOrCompany: string;
  publishedAt?: string;
  language: string;
  country: string;
  region?: string;
  city?: string;
  credibility: "low" | "medium" | "high" | "official";
  riskLevel: "low" | "medium" | "high";
  keywords: string[];
  targetEntityTypes: string[];
  duplicateOf?: string;
}

interface DomainFixtureDefinition {
  packId: string;
  label: string;
  entity: string;
  country: string;
  region: string;
  subject: string;
  strongZone: SourceZone;
  hiringZone: SourceZone;
  entityTypes: string[];
}

const DEFINITIONS: DomainFixtureDefinition[] = [
  {
    packId: "content-production",
    label: "content production",
    entity: "Fixture Frame Studio",
    country: "US",
    region: "California",
    subject: "video editing",
    strongZone: "forums_communities",
    hiringZone: "job_boards",
    entityTypes: ["agency", "media_company"],
  },
  {
    packId: "saas-gtm",
    label: "SaaS sales",
    entity: "Fixture Pipeline Labs",
    country: "US",
    region: "New York",
    subject: "sales pipeline",
    strongZone: "company_websites",
    hiringZone: "job_boards",
    entityTypes: ["saas_company"],
  },
  {
    packId: "construction",
    label: "construction",
    entity: "Fixture Build Works",
    country: "GB",
    region: "London",
    subject: "project delivery",
    strongZone: "procurement_tenders",
    hiringZone: "job_boards",
    entityTypes: ["contractor", "construction_company"],
  },
  {
    packId: "agriculture",
    label: "agriculture",
    entity: "Fixture Green Fields",
    country: "AU",
    region: "Victoria",
    subject: "irrigation",
    strongZone: "industry_publications",
    hiringZone: "equipment_marketplaces",
    entityTypes: ["farm", "agriculture_business"],
  },
  {
    packId: "government-procurement",
    label: "government procurement",
    entity: "Fixture Civic Department",
    country: "US",
    region: "Virginia",
    subject: "document automation",
    strongZone: "procurement_tenders",
    hiringZone: "public_records",
    entityTypes: ["government_agency", "department"],
  },
  {
    packId: "real-estate",
    label: "real estate",
    entity: "Fixture Land Partners",
    country: "US",
    region: "New Jersey",
    subject: "land development",
    strongZone: "public_records",
    hiringZone: "permits_licenses_inspections",
    entityTypes: ["developer", "property_owner"],
  },
  {
    packId: "bio-science",
    label: "bio science",
    entity: "Fixture Genomics Lab",
    country: "DE",
    region: "Berlin",
    subject: "lab software",
    strongZone: "research_patents_trials",
    hiringZone: "academic_lab_pages",
    entityTypes: ["research_lab", "biotech_company"],
  },
];

function createDomainRecords(definition: DomainFixtureDefinition): FixtureCatalogRecord[] {
  const prefix = definition.packId;
  const common = {
    domainPackId: definition.packId,
    authorOrCompany: definition.entity,
    language: "en",
    country: definition.country,
    region: definition.region,
    targetEntityTypes: definition.entityTypes,
  };
  return [
    {
      ...common,
      id: `${prefix}-direct`,
      sourceZone: definition.strongZone,
      signalIntent:
        definition.packId === "government-procurement" ? "procurement" : "direct_purchase",
      title: `Fixture direct demand at ${definition.entity}`,
      snippet: `Fixture data only: ${definition.entity} is actively seeking ${definition.subject} support.`,
      url: `https://${prefix}.invalid/signals/direct-demand`,
      publishedAt: "2026-07-29T10:00:00.000Z",
      credibility:
        definition.strongZone === "procurement_tenders" ||
        definition.strongZone === "public_records" ||
        definition.strongZone === "research_patents_trials"
          ? "official"
          : "high",
      riskLevel: "low",
      keywords: [definition.subject, definition.label, "seeking", "active", "support"],
    },
    {
      ...common,
      id: `${prefix}-hiring`,
      sourceZone: definition.hiringZone,
      signalIntent: definition.packId === "government-procurement" ? "procurement" : "hiring",
      title: `Fixture hiring or procurement signal at ${definition.entity}`,
      snippet: `Fixture data only: ${definition.entity} opened a current ${definition.subject} capacity requirement.`,
      url: `https://${prefix}.invalid/signals/capacity-role`,
      publishedAt: "2026-07-20T10:00:00.000Z",
      credibility: "high",
      riskLevel: "low",
      keywords: [definition.subject, "hiring", "procurement", "capacity"],
    },
    {
      ...common,
      id: `${prefix}-complaint`,
      sourceZone: "review_sites",
      signalIntent: "complaint",
      title: `Fixture complaint about ${definition.subject}`,
      snippet: `Fixture data only: a public review describes slow, manual ${definition.subject} work and repeated delays.`,
      url: `https://${prefix}.invalid/reviews/manual-delay`,
      publishedAt: "2026-06-30T10:00:00.000Z",
      credibility: "medium",
      riskLevel: "medium",
      keywords: [definition.subject, "manual", "slow", "delay", "complaint"],
    },
    {
      ...common,
      id: `${prefix}-weak`,
      sourceZone: "business_directories",
      signalIntent: "general_relevance",
      title: `Fixture directory listing for ${definition.entity}`,
      snippet: `Fixture data only: a weak directory record confirms the entity operates in ${definition.label}.`,
      url: `https://${prefix}.invalid/directory/profile`,
      credibility: "low",
      riskLevel: "low",
      keywords: [definition.label, definition.entity],
    },
    {
      ...common,
      id: `${prefix}-stale`,
      sourceZone: "industry_publications",
      signalIntent: "general_relevance",
      title: `Fixture stale article about ${definition.entity}`,
      snippet: `Fixture data only: an old article mentioned possible ${definition.subject} expansion.`,
      url: `https://${prefix}.invalid/archive/old-expansion`,
      publishedAt: "2021-01-15T10:00:00.000Z",
      credibility: "high",
      riskLevel: "low",
      keywords: [definition.subject, "expansion", "old", "stale"],
    },
    {
      ...common,
      id: `${prefix}-negative`,
      sourceZone: "company_websites",
      signalIntent: "negative_evidence",
      title: `Fixture disconfirming update from ${definition.entity}`,
      snippet: `Fixture data only: ${definition.entity} states it already built a complete internal team and signed a long-term vendor.`,
      url: `https://${prefix}.invalid/updates/internal-team`,
      publishedAt: "2026-07-25T10:00:00.000Z",
      credibility: "official",
      riskLevel: "low",
      keywords: [definition.subject, "internal team", "long-term vendor", "already", "negative"],
    },
    {
      ...common,
      id: `${prefix}-duplicate`,
      duplicateOf: `${prefix}-direct`,
      sourceZone: definition.strongZone,
      signalIntent:
        definition.packId === "government-procurement" ? "procurement" : "direct_purchase",
      title: `Fixture direct demand at ${definition.entity}`,
      snippet: `Fixture data only: ${definition.entity} is actively seeking ${definition.subject} support with extra context.`,
      url: `https://${prefix}.invalid/signals/direct-demand?utm_source=fixture#copy`,
      publishedAt: "2026-07-29T10:00:00.000Z",
      credibility: "high",
      riskLevel: "low",
      keywords: [definition.subject, definition.label, "seeking", "active", "support"],
    },
  ];
}

export const FIXTURE_CATALOG: FixtureCatalogRecord[] = DEFINITIONS.flatMap(createDomainRecords);
