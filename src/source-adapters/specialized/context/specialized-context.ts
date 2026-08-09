import type { DiscoveryRequestV1 } from "../../../contracts/discovery-request.js";
import {
  SpecializedSourceContextArtifactV1Schema,
  type SpecializedDesiredSignalV1,
  type SpecializedSourceContextArtifactV1,
} from "../../contracts/specialized.js";
import { deterministicSpecializedContextId } from "../../contracts/specialized-identity.js";

export const SPECIALIZED_CONTEXT_RULES_VERSION = "c1-j5.specialized-context.v1";

type IndustryRule = {
  industryId: string;
  label: string;
  pattern: RegExp;
  subIndustry?: { id: string; label: string; pattern: RegExp };
};

const INDUSTRY_RULES: IndustryRule[] = [
  {
    industryId: "artificial_intelligence",
    label: "Artificial Intelligence",
    pattern:
      /\b(ai|artificial intelligence|machine learning|llm|large language model|foundation model|generative ai)\b/iu,
    subIndustry: {
      id: "machine_learning",
      label: "Machine Learning",
      pattern: /\b(machine learning|llm|model|benchmark|neural|transformer)\b/iu,
    },
  },
  {
    industryId: "technology",
    label: "Technology",
    pattern:
      /\b(technology|tech company|developer tool|cloud|computing|semiconductor|data center)\b/iu,
    subIndustry: {
      id: "developer_tools",
      label: "Developer Tools",
      pattern: /\b(developer|software engineer|api|sdk|github|code|coding)\b/iu,
    },
  },
  {
    industryId: "software",
    label: "Software",
    pattern: /\b(software|saas|crm|erp|platform|application|app\b)/iu,
    subIndustry: {
      id: "software_infrastructure",
      label: "Software Infrastructure",
      pattern: /\b(infrastructure|database|cloud|devops|api|platform)\b/iu,
    },
  },
  {
    industryId: "human_resources",
    label: "Human Resources",
    pattern:
      /\b(human resources|\bhr\b|employment law|employee|workplace|workforce|people ops|people operations)\b/iu,
    subIndustry: {
      id: "employment_compliance",
      label: "Employment Compliance",
      pattern: /\b(compliance|employment law|policy|regulation|workplace law|employee rights)\b/iu,
    },
  },
  {
    industryId: "healthcare",
    label: "Healthcare",
    pattern:
      /\b(healthcare|health care|medical|clinic|hospital|dental|dentist|pharma|pharmaceutical|patient)\b/iu,
    subIndustry: {
      id: "dental_services",
      label: "Dental Services",
      pattern: /\b(dental|dentist|oral health)\b/iu,
    },
  },
  {
    industryId: "construction",
    label: "Construction",
    pattern: /\b(construction|contractor|building project|jobsite|job site|civil engineering)\b/iu,
    subIndustry: {
      id: "construction_safety",
      label: "Construction Safety",
      pattern: /\b(safety|osha|hse|incident|inspection)\b/iu,
    },
  },
  {
    industryId: "finance",
    label: "Finance",
    pattern: /\b(finance|financial|bank|banking|fintech|investment|insurance|payments)\b/iu,
  },
  {
    industryId: "legal",
    label: "Legal",
    pattern: /\b(legal|law firm|lawyer|attorney|solicitor|barrister)\b/iu,
  },
  {
    industryId: "real_estate",
    label: "Real Estate",
    pattern: /\b(real estate|property|realtor|brokerage|commercial property)\b/iu,
  },
  {
    industryId: "cybersecurity",
    label: "Cybersecurity",
    pattern:
      /\b(cybersecurity|cyber security|infosec|security operations|vulnerability|ransomware)\b/iu,
  },
  {
    industryId: "manufacturing",
    label: "Manufacturing",
    pattern: /\b(manufacturing|factory|industrial production|plant operations)\b/iu,
  },
  {
    industryId: "logistics",
    label: "Logistics",
    pattern: /\b(logistics|freight|shipping|warehouse|supply chain|transportation)\b/iu,
  },
  {
    industryId: "hospitality",
    label: "Hospitality",
    pattern: /\b(hospitality|hotel|restaurant|tourism)\b/iu,
  },
  {
    industryId: "education",
    label: "Education",
    pattern: /\b(education|school|university|college|edtech|learning)\b/iu,
  },
  {
    industryId: "retail",
    label: "Retail",
    pattern: /\b(retail|store|merchant|consumer goods)\b/iu,
  },
  {
    industryId: "ecommerce",
    label: "Ecommerce",
    pattern: /\b(ecommerce|e-commerce|online store|shopify|marketplace seller)\b/iu,
  },
  {
    industryId: "energy",
    label: "Energy",
    pattern: /\b(energy|oil|gas|renewable|solar|wind power|utility)\b/iu,
  },
  {
    industryId: "telecommunications",
    label: "Telecommunications",
    pattern: /\b(telecom|telecommunications|mobile network|carrier|5g)\b/iu,
  },
  {
    industryId: "automotive",
    label: "Automotive",
    pattern: /\b(automotive|vehicle|car manufacturer|ev\b|electric vehicle)\b/iu,
  },
  {
    industryId: "professional_services",
    label: "Professional Services",
    pattern: /\b(consulting|consultancy|professional services|accounting|advisory)\b/iu,
  },
  {
    industryId: "government",
    label: "Government",
    pattern: /\b(government|public sector|municipality|agency|public procurement)\b/iu,
  },
  {
    industryId: "agriculture",
    label: "Agriculture",
    pattern: /\b(agriculture|farming|farm|agri|crop|livestock)\b/iu,
  },
];

const SIGNAL_RULES: Array<{
  signalType: SpecializedDesiredSignalV1;
  pattern: RegExp;
  importance: number;
}> = [
  {
    signalType: "regulation_change",
    pattern: /\b(regulation|regulatory|law change|legislation|rule change)\b/iu,
    importance: 0.95,
  },
  {
    signalType: "compliance_guidance",
    pattern: /\b(compliance|guidance|policy requirement|employment law|safety requirement)\b/iu,
    importance: 0.95,
  },
  {
    signalType: "enforcement_event",
    pattern: /\b(enforcement|fine|penalty|violation|prosecution)\b/iu,
    importance: 0.9,
  },
  {
    signalType: "inspection_or_quality",
    pattern: /\b(inspection|quality record|quality rating|safety inspection)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "tender",
    pattern: /\b(tender|rfp|request for proposal|bid opportunity)\b/iu,
    importance: 0.9,
  },
  {
    signalType: "procurement_notice",
    pattern: /\b(procurement|public contract|government contract)\b/iu,
    importance: 0.9,
  },
  {
    signalType: "contract_award",
    pattern: /\b(contract award|awarded contract|won contract)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "project_award",
    pattern: /\b(project award|project awarded|new project)\b/iu,
    importance: 0.8,
  },
  {
    signalType: "association_update",
    pattern: /\b(association|professional body|trade body)\b/iu,
    importance: 0.72,
  },
  {
    signalType: "standard_change",
    pattern: /\b(standard|iso |ansi |standard change)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "certification_or_licensing",
    pattern: /\b(certification|licensing|licence|license|registered provider)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "conference_activity",
    pattern: /\b(conference|expo|summit|industry event)\b/iu,
    importance: 0.65,
  },
  {
    signalType: "research",
    pattern: /\b(research|paper|study|academic|arxiv)\b/iu,
    importance: 0.9,
  },
  {
    signalType: "new_method",
    pattern: /\b(new method|novel method|algorithm|approach)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "benchmark",
    pattern: /\b(benchmark|evaluation|eval|performance test)\b/iu,
    importance: 0.85,
  },
  {
    signalType: "technical_development",
    pattern: /\b(technical|technology|model release|api release|software release|developer)\b/iu,
    importance: 0.82,
  },
  {
    signalType: "technology_attention",
    pattern: /\b(ai|technology|tech|emerging|trend)\b/iu,
    importance: 0.7,
  },
  {
    signalType: "directory_or_registry",
    pattern: /\b(directory|registry|registered|list of companies|list of clinics)\b/iu,
    importance: 0.72,
  },
  {
    signalType: "company_event",
    pattern: /\b(company|product launch|funding|acquisition|merger|release)\b/iu,
    importance: 0.68,
  },
  {
    signalType: "market_activity",
    pattern: /\b(market|industry activity|growth|demand|activity)\b/iu,
    importance: 0.68,
  },
];

function missionText(request: DiscoveryRequestV1): string {
  return [
    request.description,
    request.subject.name,
    request.subject.description,
    request.subject.type,
    ...(request.targetEntityTypes ?? []),
    ...(request.buyerHypotheses ?? []),
    ...(request.domainPackIds ?? []),
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ");
}

function concepts(value: string): string[] {
  return [...new Set(value.toLowerCase().match(/[a-z0-9][a-z0-9+._-]{2,}/gu) ?? [])].slice(0, 30);
}

function geography(request: DiscoveryRequestV1): SpecializedSourceContextArtifactV1["geographies"] {
  const geo = request.geography;
  if (geo === undefined) return [{ type: "global", label: "Global", confidence: 0.8 }];
  const country =
    geo.country === undefined
      ? undefined
      : {
          type: "country" as const,
          ...(countryCode(geo.country) === undefined ? {} : { code: countryCode(geo.country) }),
          label: geo.country,
          confidence: 1,
        };
  if (geo.city !== undefined)
    return [
      { type: "city", label: geo.city, confidence: 1 },
      ...(country === undefined ? [] : [country]),
    ];
  if (geo.region !== undefined)
    return [
      { type: "region", label: geo.region, confidence: 1 },
      ...(country === undefined ? [] : [country]),
    ];
  if (country !== undefined) return [country];
  return [{ type: "global", label: "Global", confidence: 0.6 }];
}

function countryCode(country: string): string | undefined {
  const normalized = country.trim().toLowerCase();
  const mapping: Record<string, string> = {
    "united kingdom": "GB",
    uk: "GB",
    britain: "GB",
    australia: "AU",
    "united states": "US",
    usa: "US",
    canada: "CA",
    germany: "DE",
    france: "FR",
    india: "IN",
    "united arab emirates": "AE",
    uae: "AE",
  };
  return mapping[normalized];
}

function entityType(
  request: DiscoveryRequestV1,
): SpecializedSourceContextArtifactV1["entityHints"][number]["type"] {
  const type = request.subject.type.toLowerCase();
  if (type.includes("company")) return "company";
  if (type.includes("product") || type.includes("software")) return "product";
  if (type.includes("technology") || type.includes("tech")) return "technology";
  if (type.includes("market")) return "market";
  if (type.includes("industry")) return "industry";
  return "organization";
}

export function buildSpecializedSourceContext(
  request: DiscoveryRequestV1,
): SpecializedSourceContextArtifactV1 {
  const requestId = request.requestId ?? "request";
  const mission = missionText(request);
  const matchedIndustries = INDUSTRY_RULES.filter((rule) => rule.pattern.test(mission));
  const industries =
    matchedIndustries.length > 0
      ? matchedIndustries.slice(0, 5).map((rule, index) => ({
          industryId: rule.industryId,
          label: rule.label,
          confidence: Math.max(0.6, 0.95 - index * 0.08),
        }))
      : [{ industryId: "other", label: request.subject.type || "Other", confidence: 0.45 }];
  const subIndustries = matchedIndustries.flatMap((rule) =>
    rule.subIndustry !== undefined && rule.subIndustry.pattern.test(mission)
      ? [
          {
            subIndustryId: rule.subIndustry.id,
            label: rule.subIndustry.label,
            parentIndustryId: rule.industryId,
            confidence: 0.88,
          },
        ]
      : [],
  );
  const matchedSignals = SIGNAL_RULES.filter((rule) => rule.pattern.test(mission));
  const fallbackSignals: SpecializedDesiredSignalV1[] = industries.some((entry) =>
    ["technology", "artificial_intelligence", "software"].includes(entry.industryId),
  )
    ? ["technical_development", "industry_news"]
    : ["industry_news", "market_activity"];
  const desiredSignals = (
    matchedSignals.length > 0
      ? matchedSignals.map((rule) => ({
          signalType: rule.signalType,
          importance: rule.importance,
          concepts: concepts(mission),
        }))
      : fallbackSignals.map((signalType, index) => ({
          signalType,
          importance: index === 0 ? 0.7 : 0.6,
          concepts: concepts(mission),
        }))
  )
    .filter(
      (entry, index, values) =>
        values.findIndex((candidate) => candidate.signalType === entry.signalType) === index,
    )
    .slice(0, 12);
  const entityHints: SpecializedSourceContextArtifactV1["entityHints"] = [
    ...(request.subject.name === undefined
      ? []
      : [{ type: entityType(request), name: request.subject.name }]),
    ...industries.map((industry) => ({ type: "industry" as const, name: industry.label })),
  ].slice(0, 20);
  const withoutId: Omit<SpecializedSourceContextArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "specialized_source_context.v1",
    requestId,
    industries,
    subIndustries,
    geographies: geography(request),
    desiredSignals,
    entityHints,
    languagePreferences: request.languages ?? ["en"],
    derivation: {
      sourceArtifactKind: "discovery_request.v1",
      sourceRequestId: requestId,
      rulesVersion: SPECIALIZED_CONTEXT_RULES_VERSION,
    },
    limitations: [
      "Specialized source context is a deterministic mission-routing companion and does not modify or override discovery_request.v1.",
      ...(matchedIndustries.length === 0
        ? [
            "No seeded industry classifier matched confidently; the extensible industry ID 'other' preserves unknown-industry routing and may trigger dynamic source discovery.",
          ]
        : []),
    ],
  };
  return SpecializedSourceContextArtifactV1Schema.parse({
    ...withoutId,
    artifactId: deterministicSpecializedContextId(withoutId),
  });
}
