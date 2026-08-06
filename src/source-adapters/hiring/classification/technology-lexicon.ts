import type { TechnologyMentionV1 } from "../../contracts/hiring.js";

export const TECHNOLOGY_LEXICON_VERSION = "technology-lexicon@1.0.0";

interface TechnologyEntry {
  canonicalName: string;
  category: TechnologyMentionV1["category"];
  aliases: RegExp[];
}

const TECHNOLOGIES: TechnologyEntry[] = [
  { canonicalName: "Salesforce", category: "crm", aliases: [/\bsalesforce\b/giu, /\bsfdc\b/giu] },
  { canonicalName: "HubSpot", category: "crm", aliases: [/\bhubspot\b/giu] },
  {
    canonicalName: "Microsoft Dynamics 365",
    category: "crm",
    aliases: [/\bdynamics\s*365\b/giu, /\bmicrosoft dynamics\b/giu],
  },
  {
    canonicalName: "AWS",
    category: "cloud",
    aliases: [/\baws\b/giu, /\bamazon web services\b/giu],
  },
  {
    canonicalName: "Microsoft Azure",
    category: "cloud",
    aliases: [/\bmicrosoft azure\b/giu, /\bazure\b/giu],
  },
  {
    canonicalName: "Google Cloud",
    category: "cloud",
    aliases: [/\bgoogle cloud(?: platform)?\b/giu, /\bgcp\b/giu],
  },
  { canonicalName: "Snowflake", category: "data", aliases: [/\bsnowflake\b/giu] },
  { canonicalName: "Databricks", category: "data", aliases: [/\bdatabricks\b/giu] },
  {
    canonicalName: "Apache Spark",
    category: "data",
    aliases: [/\bapache spark\b/giu, /\bpyspark\b/giu],
  },
  { canonicalName: "dbt", category: "data", aliases: [/\bdbt\b/giu] },
  {
    canonicalName: "PostgreSQL",
    category: "data",
    aliases: [/\bpostgresql\b/giu, /\bpostgres\b/giu],
  },
  { canonicalName: "MySQL", category: "data", aliases: [/\bmysql\b/giu] },
  { canonicalName: "MongoDB", category: "data", aliases: [/\bmongodb\b/giu] },
  { canonicalName: "OpenAI", category: "ai_ml", aliases: [/\bopenai\b/giu] },
  { canonicalName: "Anthropic", category: "ai_ml", aliases: [/\banthropic\b/giu] },
  { canonicalName: "PyTorch", category: "ai_ml", aliases: [/\bpytorch\b/giu] },
  { canonicalName: "TensorFlow", category: "ai_ml", aliases: [/\btensorflow\b/giu] },
  { canonicalName: "Hugging Face", category: "ai_ml", aliases: [/\bhugging\s*face\b/giu] },
  { canonicalName: "LangChain", category: "ai_ml", aliases: [/\blangchain\b/giu] },
  { canonicalName: "CrowdStrike", category: "security", aliases: [/\bcrowdstrike\b/giu] },
  { canonicalName: "Okta", category: "security", aliases: [/\bokta\b/giu] },
  { canonicalName: "Splunk", category: "security", aliases: [/\bsplunk\b/giu] },
  {
    canonicalName: "Palo Alto Networks",
    category: "security",
    aliases: [/\bpalo alto networks\b/giu],
  },
  { canonicalName: "SAP", category: "erp", aliases: [/\bsap\b/giu, /\bs\/4hana\b/giu] },
  { canonicalName: "Oracle", category: "erp", aliases: [/\boracle\b/giu] },
  { canonicalName: "NetSuite", category: "erp", aliases: [/\bnetsuite\b/giu] },
  { canonicalName: "Workday", category: "hris", aliases: [/\bworkday\b/giu] },
  { canonicalName: "BambooHR", category: "hris", aliases: [/\bbamboohr\b/giu] },
  { canonicalName: "Marketo", category: "marketing", aliases: [/\bmarketo\b/giu] },
  { canonicalName: "Braze", category: "marketing", aliases: [/\bbraze\b/giu] },
  { canonicalName: "Python", category: "programming", aliases: [/\bpython\b/giu] },
  {
    canonicalName: "JavaScript",
    category: "programming",
    aliases: [/\bjavascript\b/giu, /\becmascript\b/giu],
  },
  { canonicalName: "TypeScript", category: "programming", aliases: [/\btypescript\b/giu] },
  { canonicalName: "Java", category: "programming", aliases: [/\bjava\b/giu] },
  {
    canonicalName: "C#",
    category: "programming",
    aliases: [/(?<![A-Za-z0-9])C#(?![A-Za-z0-9])/gu],
  },
  {
    canonicalName: "C++",
    category: "programming",
    aliases: [/(?<![A-Za-z0-9])C\+\+(?![A-Za-z0-9])/gu],
  },
  { canonicalName: "Ruby", category: "programming", aliases: [/\bruby\b/giu] },
  { canonicalName: "Rust", category: "programming", aliases: [/\brust\b/giu] },
  {
    canonicalName: "Go",
    category: "programming",
    aliases: [/\bGolang\b/giu, /\bGo\s+(?:developer|engineer|programming|language|codebase)\b/giu],
  },
  { canonicalName: "React", category: "programming", aliases: [/\breact(?:\.js|js)?\b/giu] },
  { canonicalName: "Angular", category: "programming", aliases: [/\bangular\b/giu] },
  { canonicalName: "Node.js", category: "programming", aliases: [/\bnode(?:\.js|js)\b/giu] },
  {
    canonicalName: "Kubernetes",
    category: "infrastructure",
    aliases: [/\bkubernetes\b/giu, /\bk8s\b/giu],
  },
  { canonicalName: "Docker", category: "infrastructure", aliases: [/\bdocker\b/giu] },
  { canonicalName: "Terraform", category: "infrastructure", aliases: [/\bterraform\b/giu] },
  { canonicalName: "Ansible", category: "infrastructure", aliases: [/\bansible\b/giu] },
  { canonicalName: "Tableau", category: "analytics", aliases: [/\btableau\b/giu] },
  { canonicalName: "Power BI", category: "analytics", aliases: [/\bpower\s*bi\b/giu] },
  { canonicalName: "Looker", category: "analytics", aliases: [/\blooker\b/giu] },
  { canonicalName: "Amplitude", category: "analytics", aliases: [/\bamplitude\b/giu] },
];

export function extractTechnologyMentions(input: {
  title: string;
  description?: string;
  requirements?: string;
  metadata?: string;
}): TechnologyMentionV1[] {
  const fields: Array<[TechnologyMentionV1["sourceField"], string]> = [
    ["title", input.title],
    ["description", input.description ?? ""],
    ["requirements", input.requirements ?? ""],
    ["metadata", input.metadata ?? ""],
  ];
  const mentions = new Map<string, TechnologyMentionV1>();
  for (const entry of TECHNOLOGIES) {
    for (const [sourceField, text] of fields) {
      if (text.length === 0) continue;
      let observedText: string | undefined;
      for (const pattern of entry.aliases) {
        pattern.lastIndex = 0;
        const match = pattern.exec(text);
        if (match?.[0] !== undefined) {
          observedText = match[0];
          break;
        }
      }
      if (observedText === undefined) continue;
      const key = `${entry.canonicalName}\n${sourceField}`;
      if (!mentions.has(key)) {
        mentions.set(key, {
          canonicalName: entry.canonicalName,
          observedText,
          category: entry.category,
          sourceField,
          confidence: sourceField === "title" ? 0.98 : sourceField === "requirements" ? 0.92 : 0.88,
        });
      }
    }
  }
  return [...mentions.values()]
    .sort(
      (left, right) =>
        left.canonicalName.localeCompare(right.canonicalName) ||
        left.sourceField.localeCompare(right.sourceField),
    )
    .slice(0, 100);
}
