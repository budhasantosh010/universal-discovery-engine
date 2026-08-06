import type { RoleFamilyV1, SeniorityLevelV1 } from "../../contracts/hiring.js";

export const ROLE_TAXONOMY_VERSION = "role-taxonomy@1.0.0";
export const SENIORITY_TAXONOMY_VERSION = "seniority-taxonomy@1.0.0";

interface RoleRule {
  id: string;
  family: RoleFamilyV1;
  patterns: RegExp[];
  departmentPatterns?: RegExp[];
  weight: number;
}

const ROLE_RULES: RoleRule[] = [
  {
    id: "executive-title",
    family: "executive",
    patterns: [/\b(?:chief|ceo|cto|cfo|coo|cmo|president|general manager)\b/iu],
    weight: 0.95,
  },
  {
    id: "engineering-core",
    family: "engineering",
    patterns: [
      /\b(?:software|frontend|front-end|backend|back-end|full[- ]?stack|platform|mobile|ios|android|devops|site reliability|sre|quality assurance|qa|engineer|developer)\b/iu,
    ],
    departmentPatterns: [/\bengineering\b/iu],
    weight: 0.82,
  },
  {
    id: "data-ai-core",
    family: "data_ai",
    patterns: [
      /\b(?:data scientist|data engineer|machine learning|artificial intelligence|\bai\b|ml engineer|analytics engineer|computer vision|nlp|large language model|llm)\b/iu,
    ],
    departmentPatterns: [/\b(?:data|ai|machine learning|analytics)\b/iu],
    weight: 0.9,
  },
  {
    id: "security-core",
    family: "it_security",
    patterns: [
      /\b(?:security|cybersecurity|information security|infosec|soc analyst|penetration tester|identity and access|iam|it administrator|systems administrator|network engineer)\b/iu,
    ],
    departmentPatterns: [/\b(?:security|information technology|\bit\b)\b/iu],
    weight: 0.88,
  },
  {
    id: "sales-core",
    family: "sales",
    patterns: [
      /\b(?:sales|account executive|business development|sales development|sdr|bdr|revenue operations|sales operations)\b/iu,
    ],
    departmentPatterns: [/\b(?:sales|revenue|business development)\b/iu],
    weight: 0.86,
  },
  {
    id: "marketing-core",
    family: "marketing",
    patterns: [
      /\b(?:marketing|growth marketer|content strategist|brand|demand generation|seo|paid media|communications|public relations)\b/iu,
    ],
    departmentPatterns: [/\b(?:marketing|growth|communications)\b/iu],
    weight: 0.86,
  },
  {
    id: "customer-success-core",
    family: "customer_success",
    patterns: [
      /\b(?:customer success|client success|account manager|implementation manager|onboarding specialist|customer experience)\b/iu,
    ],
    departmentPatterns: [/\b(?:customer success|client success)\b/iu],
    weight: 0.88,
  },
  {
    id: "operations-core",
    family: "operations",
    patterns: [
      /\b(?:operations|business operations|program manager|project manager|supply chain|logistics|workforce management)\b/iu,
    ],
    departmentPatterns: [/\boperations\b/iu],
    weight: 0.8,
  },
  {
    id: "finance-core",
    family: "finance",
    patterns: [
      /\b(?:finance|financial analyst|accountant|controller|treasury|tax|audit|bookkeeper)\b/iu,
    ],
    departmentPatterns: [/\b(?:finance|accounting)\b/iu],
    weight: 0.9,
  },
  {
    id: "people-hr-core",
    family: "people_hr",
    patterns: [
      /\b(?:human resources|\bhr\b|people operations|talent acquisition|recruiter|compensation|benefits|learning and development)\b/iu,
    ],
    departmentPatterns: [/\b(?:people|human resources|talent)\b/iu],
    weight: 0.88,
  },
  {
    id: "legal-core",
    family: "legal_compliance",
    patterns: [/\b(?:legal|counsel|attorney|compliance|privacy officer|regulatory)\b/iu],
    departmentPatterns: [/\b(?:legal|compliance)\b/iu],
    weight: 0.9,
  },
  {
    id: "product-core",
    family: "product",
    patterns: [/\b(?:product manager|product owner|product operations|product strategy)\b/iu],
    departmentPatterns: [/\bproduct\b/iu],
    weight: 0.88,
  },
  {
    id: "design-core",
    family: "design",
    patterns: [/\b(?:designer|ux|ui\/ux|user experience|visual design|creative director)\b/iu],
    departmentPatterns: [/\b(?:design|creative)\b/iu],
    weight: 0.84,
  },
  {
    id: "support-core",
    family: "support",
    patterns: [
      /\b(?:customer support|technical support|support engineer|help desk|service desk)\b/iu,
    ],
    departmentPatterns: [/\bsupport\b/iu],
    weight: 0.86,
  },
  {
    id: "procurement-core",
    family: "procurement",
    patterns: [/\b(?:procurement|purchasing|sourcing manager|vendor management)\b/iu],
    departmentPatterns: [/\b(?:procurement|purchasing|sourcing)\b/iu],
    weight: 0.88,
  },
  {
    id: "research-core",
    family: "research",
    patterns: [
      /\b(?:research scientist|researcher|research associate|r&d|research and development)\b/iu,
    ],
    departmentPatterns: [/\b(?:research|r&d)\b/iu],
    weight: 0.84,
  },
];

export interface RoleClassification {
  family: RoleFamilyV1;
  confidence: number;
  matchedRules: string[];
}

export function classifyRoleFamily(input: {
  title: string;
  department?: string;
  team?: string;
  function?: string;
  description?: string;
}): RoleClassification {
  const title = input.title;
  const organization = [input.department, input.team, input.function].filter(Boolean).join(" ");
  const description = input.description?.slice(0, 5_000) ?? "";
  const scores = new Map<RoleFamilyV1, { score: number; rules: string[] }>();
  for (const rule of ROLE_RULES) {
    const titleMatch = rule.patterns.some((pattern) => pattern.test(title));
    const orgMatch =
      rule.departmentPatterns?.some((pattern) => pattern.test(organization)) ?? false;
    const descriptionMatch = rule.patterns.some((pattern) => pattern.test(description));
    if (!titleMatch && !orgMatch) continue;
    let score = rule.weight;
    if (titleMatch && orgMatch) score = Math.min(1, score + 0.1);
    if (descriptionMatch) score = Math.min(1, score + 0.04);
    const existing = scores.get(rule.family);
    if (existing === undefined || score > existing.score)
      scores.set(rule.family, { score, rules: [rule.id] });
    else if (!existing.rules.includes(rule.id)) existing.rules.push(rule.id);
  }
  const ordered = [...scores.entries()].sort(
    (a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]),
  );
  const winner = ordered[0];
  if (winner === undefined) return { family: "unknown", confidence: 0.2, matchedRules: [] };
  if (ordered[1] !== undefined && Math.abs(winner[1].score - ordered[1][1].score) < 0.08) {
    return {
      family: "other",
      confidence: 0.45,
      matchedRules: [...winner[1].rules, ...ordered[1][1].rules],
    };
  }
  return { family: winner[0], confidence: winner[1].score, matchedRules: winner[1].rules };
}

export interface SeniorityClassification {
  level: SeniorityLevelV1;
  confidence: number;
  matchedRules: string[];
}

const SENIORITY_RULES: Array<{
  id: string;
  level: SeniorityLevelV1;
  pattern: RegExp;
  confidence: number;
}> = [
  {
    id: "c-suite",
    level: "c_suite",
    pattern: /\b(?:chief|ceo|cto|cfo|coo|cmo|cio|ciso)\b/iu,
    confidence: 0.98,
  },
  {
    id: "vice-president",
    level: "vice_president",
    pattern: /\b(?:vice president|vp|svp|evp|avp)\b/iu,
    confidence: 0.95,
  },
  { id: "director", level: "director", pattern: /\b(?:director|head of)\b/iu, confidence: 0.92 },
  {
    id: "manager",
    level: "manager",
    pattern: /\b(?:manager|management lead)\b/iu,
    confidence: 0.88,
  },
  {
    id: "staff-principal",
    level: "staff_principal",
    pattern: /\b(?:staff|principal|distinguished|fellow)\b/iu,
    confidence: 0.9,
  },
  {
    id: "senior",
    level: "senior",
    pattern: /\b(?:senior|sr\.?|experienced)\b/iu,
    confidence: 0.82,
  },
  { id: "intern", level: "intern", pattern: /\b(?:intern|internship|co-op)\b/iu, confidence: 0.95 },
  {
    id: "entry",
    level: "entry",
    pattern: /\b(?:junior|jr\.?|entry[- ]level|graduate|associate)\b/iu,
    confidence: 0.76,
  },
];

export function classifySeniority(title: string): SeniorityClassification {
  const matches = SENIORITY_RULES.filter((rule) => rule.pattern.test(title));
  const winner = matches[0];
  if (winner === undefined) {
    if (/\blead\b/iu.test(title))
      return { level: "unknown", confidence: 0.35, matchedRules: ["ambiguous-lead"] };
    return { level: "unknown", confidence: 0.2, matchedRules: [] };
  }
  return {
    level: winner.level,
    confidence: winner.confidence,
    matchedRules: matches.map((rule) => rule.id),
  };
}
